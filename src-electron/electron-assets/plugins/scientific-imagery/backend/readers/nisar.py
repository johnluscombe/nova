"""Windowed NISAR complex imagery, covariance, and interferometric products."""

from __future__ import annotations

from types import SimpleNamespace
from typing import TYPE_CHECKING, Final

import h5py
import numpy as np
from enums import ReaderType, ScalingMode

if TYPE_CHECKING:
    from typing import Any

    from contracts import (
        ImageAxes,
        JsonObject,
        Metadata,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )


NISAR_INSTRUMENTS: Final = ("LSAR", "SSAR")
NISAR_FREQUENCIES: Final = ("A", "B")
NISAR_SCIENCE_GROUP: Final = "science"
NISAR_FREQUENCY_PREFIX: Final = "frequency"
PRODUCT_RSLC: Final = "RSLC"
PRODUCT_GSLC: Final = "GSLC"
PRODUCT_GCOV: Final = "GCOV"
INTERFEROMETRIC_PRODUCTS: Final = ("RIFG", "RUNW", "GUNW")
OFFSET_PRODUCTS: Final = ("ROFF", "GOFF")
RADAR_GRID_PRODUCTS: Final = (PRODUCT_RSLC, "RIFG", "RUNW", "ROFF")
HDF5_IDENTIFICATION_GROUP: Final = "identification"
HDF5_SWATHS_GROUP: Final = "swaths"
HDF5_GRIDS_GROUP: Final = "grids"
HDF5_MISSION_ID_FIELD: Final = "missionId"
HDF5_PRODUCT_TYPE_FIELD: Final = "productType"
HDF5_FILL_VALUE_ATTRIBUTE: Final = "_FillValue"
HDF5_UNITS_ATTRIBUTE: Final = "units"
HDF5_PROJECTION_FIELD: Final = "projection"
HDF5_X_COORDINATES_FIELD: Final = "xCoordinates"
HDF5_Y_COORDINATES_FIELD: Final = "yCoordinates"
HDF5_SLANT_RANGE_FIELD: Final = "slantRange"
HDF5_ZERO_DOPPLER_TIME_FIELD: Final = "zeroDopplerTime"
HDF5_COMPLEX_REAL_FIELD: Final = "r"
HDF5_COMPLEX_IMAGINARY_FIELD: Final = "i"
HDF5_COMPLEX_COMPONENT_FIELDS: Final = (
    HDF5_COMPLEX_REAL_FIELD,
    HDF5_COMPLEX_IMAGINARY_FIELD,
)
MISSION_NISAR: Final = "NISAR"
UNAVAILABLE: Final = "Unavailable"
NISAR_COORDINATE_BLOCK_SAMPLES: Final = 65536
NISAR_MAX_SCALAR_BYTES: Final = 10_000
NISAR_MAX_METADATA_CHARACTERS: Final = 10_000
NISAR_COORDINATE_RELATIVE_TOLERANCE: Final = 1e-5
NISAR_COORDINATE_ROUNDING_ULPS: Final = 4


POLARIZATIONS = ("HH", "HV", "VH", "VV", "LH", "LV", "RH", "RV")
# Products store upper-triangle terms; do not invent their missing conjugates.
GCOV_CROSS_TERMS = (
    "HHHV",
    "HHVH",
    "HHVV",
    "HVVH",
    "HVVV",
    "VHVV",
    "LHLV",
    "RHRV",
)


def local(root: h5py.Group, path: str) -> h5py.Group | h5py.Dataset | None:
    """Resolve only hard links and self-contained datasets within this HDF5 file.

    Args:
        root: Owning product directory or HDF5 container.
        path: Dataset or file path relative to its owning container.
    """

    value = root

    for part in path.strip("/").split("/"):
        if not isinstance(value, h5py.Group) or part not in value:
            return None

        if not isinstance(value.get(part, getlink=True), h5py.HardLink):
            raise ValueError(
                "NISAR external and soft HDF5 links are not supported"
            )

        value = value[part]

    if isinstance(value, h5py.Dataset) and (value.is_virtual or value.external):
        raise ValueError(
            "NISAR datasets must be stored inside the product file"
        )

    return value


def scalar(group: h5py.Group, name: str, default: str = UNAVAILABLE) -> str:
    """Read a bounded scalar metadata field without loading raster arrays.

    Args:
        group: Owning HDF5 group.
        name: Metadata or dataset field name.
        default: Fallback when the requested optional field is absent.
    """

    data = local(group, name)
    if (
        not isinstance(data, h5py.Dataset)
        or data.size != 1
        or data.dtype.itemsize > NISAR_MAX_SCALAR_BYTES
    ):
        return default

    value = np.asarray(data[()]).reshape(-1)[0]
    if isinstance(value, bytes):
        value = value.decode("utf8", errors="replace")

    return str(value)[:NISAR_MAX_METADATA_CHARACTERS]


def complex_dtype(dtype: np.dtype[Any]) -> bool:
    """Recognize native complex and NISAR's paired half-precision r/i storage.

    Args:
        dtype: Stored NumPy sample layout.
    """

    return dtype.kind == "c" or (
        dtype.names == HDF5_COMPLEX_COMPONENT_FIELDS
        and all(
            dtype.fields[name][0].kind == "f"
            and dtype.fields[name][0].itemsize in (2, 4, 8)
            for name in dtype.names
        )
    )


def decode(values: Samples) -> Samples:
    """Promote paired complex components without losing their source precision.

    Args:
        values: Numerical array for this processing stage.
    """

    if values.dtype.names == HDF5_COMPLEX_COMPONENT_FIELDS:
        real_values = values[HDF5_COMPLEX_REAL_FIELD].astype(np.float64)
        imaginary_values = values[HDF5_COMPLEX_IMAGINARY_FIELD].astype(
            np.float64
        )
        return real_values + 1j * imaginary_values

    return values.astype(
        np.complex128 if values.dtype.kind == "c" else np.float64
    )


def coordinate(
    group: h5py.Group, name: str, length: int
) -> tuple[float, float] | None:
    """Validate a full uniform center-coordinate vector in bounded blocks.

    Args:
        group: Owning HDF5 group.
        name: Metadata or dataset field name.
        length: Expected number of source coordinates.
    """

    data = local(group, name)
    if (
        not isinstance(data, h5py.Dataset)
        or data.shape != (length,)
        or data.dtype.kind not in "fiu"
        or length < 2
    ):
        return None

    first, last = float(data[0]), float(data[-1])
    # Adjacent subtraction at a large time/range origin can accumulate rounding
    # error across long vectors. Fit the endpoints, then verify every sample.
    step = (last - first) / (length - 1)
    if not np.isfinite(first) or not np.isfinite(step) or step == 0:
        return None

    # Allow both grid-spacing tolerance and floating-point error at large origins.
    absolute_tolerance = max(
        abs(step) * NISAR_COORDINATE_RELATIVE_TOLERANCE,
        NISAR_COORDINATE_ROUNDING_ULPS
        * np.finfo(np.float64).eps
        * max(abs(first), abs(last), 1),
    )

    for start in range(0, length, NISAR_COORDINATE_BLOCK_SAMPLES):
        values = data[start : start + NISAR_COORDINATE_BLOCK_SAMPLES].astype(
            np.float64
        )
        expected = first + np.arange(start, start + len(values)) * step
        if not np.all(np.isfinite(values)) or not np.allclose(
            values,
            expected,
            rtol=0,
            atol=absolute_tolerance,
        ):
            return None

    return first, step


class NisarReader:
    """Expose a deterministic one-based instrument/frequency/science-layer selection."""

    def __init__(self, file_path: PathInput, selection: int = 1) -> None:
        """Identify the mission/product and validate only supported science layers.

        Args:
            file_path: Local source product path; the input is never overwritten.
            selection: One-based product layer or measurement index.
        """

        self.file = h5py.File(file_path, "r")

        try:
            self.products = []

            for instrument in NISAR_INSTRUMENTS:
                self._collect_instrument(instrument)

            # Append new terms after every legacy layer, preserving saved band numbers.
            self.products.sort(key=lambda item: item["off_diagonal"])
            if not self.products:
                raise ValueError(
                    "Expected a NISAR supported imagery/interferometric HDF5 product with science layers"
                )

            if type(selection) is not int or not 1 <= selection <= len(
                self.products
            ):
                raise ValueError(
                    "NISAR layer selection is outside the available range"
                )

            self.selection = selection
            self.product = self.products[selection - 1]
            self.dataset = self.product["data"]
            uses_scalar_values = (
                self.product["kind"] == PRODUCT_GCOV
                and not self.product["off_diagonal"]
            ) or self.product.get("sample_kind") in ("real", "category")
            self.reader_type = (
                ReaderType.TIFF if uses_scalar_values else ReaderType.NISAR
            )
            self.value_label = self.product.get(
                "value_label", "GCOV backscatter power (stored linear values)"
            )
            if self.product.get("layer") == "wrappedInterferogram":
                self.default_scaling = ScalingMode.PHASE
            self._axes = self._grid_axes()
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return the selected raster's source rows and columns."""

        return (self.dataset.shape,)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read source windows, decoding complex32 and honoring explicit fill values.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        # Callers bound sampled rows and region blocks; never load whole rasters.
        values = decode(self.dataset[rows, columns])
        fill = self.dataset.attrs.get(HDF5_FILL_VALUE_ATTRIBUTE)
        if fill is not None and np.asarray(fill).size == 1:
            missing = decode(np.asarray(fill)).reshape(-1)[0]
            values = np.where(values == missing, np.nan, values)

        return np.where(np.isfinite(values), values, np.nan)

    def axes(self) -> ImageAxes | None:
        """Return source-center axes when their coordinate vectors are supported."""

        return self._axes

    def output_info(self) -> JsonObject:
        """Offer named layers through Nova's saved source-selection contract."""

        return dict(
            rasterBand=self.selection,
            rasterBandCount=len(self.products),
            rasterBandNames=[
                f"{product['instrument']} / {product['frequency']} / "
                f"{product['term']} ({selection})"
                for selection, product in enumerate(self.products, 1)
            ],
            supportsCrop=False,
        )

    def metadata(self) -> Metadata:
        """Describe stored samples and acquisition metadata without applying calibration."""

        product = self.product
        if self.reader_type == ReaderType.TIFF:
            value_description = (
                "Stored GCOV diagonal power; no additional calibration applied"
            )
        elif product["off_diagonal"]:
            value_description = "Stored complex GCOV covariance cross-term; no additional calibration applied"
        else:
            value_description = (
                "Stored complex DN; calibration and noise LUTs not applied"
            )

        if self._axes:
            coordinate_description = "Source center-coordinate vectors"
        else:
            coordinate_description = (
                "Source pixels (missing or unsupported coordinate vectors/CRS)"
            )

        info = {
            "Format": f"NISAR {product['kind']}",
            "Instrument": product["instrument"],
            "Frequency": product["frequency"],
            "Polarization / term": product["term"],
            "Layer selection": f"{self.selection} of {len(self.products)}",
            "Dataset": self.dataset.name,
            "Pixel type": str(self.dataset.dtype),
            "Values": value_description,
            "Coordinates": coordinate_description,
            "Masking": "Explicit _FillValue and nonfinite samples; quality flags are not applied",
            "Native crop": "Unavailable; export a display raster instead",
        }

        if "layer" in product:
            info["Layer"] = product["layer"]
            info["Polarization"] = product["polarization"]
            info["Grid group"] = product["section"]
            info["Values"] = (
                product["value_label"]
                + "; stored source values, no displacement conversion"
            )
            info["Corrections"] = (
                "No ionospheric, atmospheric, or tidal corrections applied by Nova"
            )
            info["Masking"] = (
                "Explicit _FillValue and nonfinite samples only; masks are separately viewable, not automatically applied"
            )
            if product["sample_kind"] == "category":
                info["Category interpretation"] = (
                    "Raw integer codes/labels; numeric percentiles do not represent a continuous physical quantity"
                )
            units = self.dataset.attrs.get(HDF5_UNITS_ATTRIBUTE)
            if units is not None:
                info["Stored units"] = (
                    units.decode("utf8", errors="replace")
                    if isinstance(units, bytes)
                    else str(units)
                )[:NISAR_MAX_METADATA_CHARACTERS]
        if "estimation_layer" in product:
            info["Offset estimation layer"] = product["estimation_layer"]
            info["Offset interpretation"] = (
                "Stored image-matching offsets, not velocity or a three-dimensional displacement vector"
            )

        for key, label in (
            (HDF5_PRODUCT_TYPE_FIELD, "Product type"),
            ("productVersion", "Product version"),
            ("productSpecificationVersion", "Product specification version"),
            ("absoluteOrbitNumber", "Absolute orbit number"),
            ("trackNumber", "Track number"),
            ("frameNumber", "Frame number"),
            ("orbitPassDirection", "Orbit direction"),
            ("lookDirection", "Look direction"),
            (
                "referenceZeroDopplerStartTime",
                "Reference acquisition start (UTC)",
            ),
            ("referenceZeroDopplerEndTime", "Reference acquisition end (UTC)"),
            (
                "secondaryZeroDopplerStartTime",
                "Secondary acquisition start (UTC)",
            ),
            ("secondaryZeroDopplerEndTime", "Secondary acquisition end (UTC)"),
            ("zeroDopplerStartTime", "Acquisition start (UTC)"),
            ("zeroDopplerEndTime", "Acquisition end (UTC)"),
        ):
            value = scalar(product["identification"], key)
            if value != UNAVAILABLE:
                info[label] = value

        if product["kind"] not in RADAR_GRID_PRODUCTS:
            info["EPSG"] = scalar(product["group"], HDF5_PROJECTION_FIELD)
        else:
            time = local(product["container"], HDF5_ZERO_DOPPLER_TIME_FIELD)
            if isinstance(time, h5py.Dataset):
                units = time.attrs.get(
                    HDF5_UNITS_ATTRIBUTE, "Seconds; reference unavailable"
                )
                if isinstance(units, bytes):
                    time_reference = units.decode("utf8", errors="replace")
                else:
                    time_reference = str(units)

                info["Time reference"] = time_reference[
                    :NISAR_MAX_METADATA_CHARACTERS
                ]

        if product["kind"] == PRODUCT_GCOV:
            info["Layer scope"] = (
                "Available real diagonal and complex upper-triangle covariance terms; ancillary layers are not exposed"
            )

        if product["off_diagonal"]:
            info["Complex quantity"] = (
                "Cij cross-covariance, not complex scattering amplitude or coherence"
            )
            info["Scaling interpretation"] = (
                "Amplitude is |Cij|; power is |Cij| squared, not channel backscatter power; phase is arg(Cij)"
            )

        return info

    def close(self) -> None:
        """Release the product file and all dataset handles."""

        self.file.close()

    def crop(self, *args: object) -> None:
        """Reject native crops that would discard product metadata and calibration LUTs.

        Args:
            args: Unused crop request; native product cropping is unavailable.
        """

        raise ValueError(
            "Native NISAR cropping is not supported; export a display raster instead"
        )

    def _collect_instrument(self, instrument: str) -> None:
        """Discover supported science groups for one instrument.

        Args:
            instrument: NISAR instrument group identifier (LSAR or SSAR).
        """

        root = local(self.file, f"{NISAR_SCIENCE_GROUP}/{instrument}")
        if not isinstance(root, h5py.Group):
            return

        identification = local(root, HDF5_IDENTIFICATION_GROUP)
        if (
            not isinstance(identification, h5py.Group)
            or scalar(identification, HDF5_MISSION_ID_FIELD) != MISSION_NISAR
        ):
            return

        kind = scalar(identification, HDF5_PRODUCT_TYPE_FIELD)
        if kind not in (
            PRODUCT_RSLC,
            PRODUCT_GSLC,
            PRODUCT_GCOV,
            *INTERFEROMETRIC_PRODUCTS,
            *OFFSET_PRODUCTS,
        ):
            raise ValueError(
                f"NISAR {kind} is not supported; choose RSLC, GSLC, GCOV, RIFG, RUNW, GUNW, ROFF, or GOFF"
            )

        storage_group = (
            HDF5_SWATHS_GROUP
            if kind in RADAR_GRID_PRODUCTS
            else HDF5_GRIDS_GROUP
        )
        container = local(root, f"{kind}/{storage_group}")
        if not isinstance(container, h5py.Group):
            raise ValueError(
                "NISAR product is missing its science raster group"
            )

        for frequency in NISAR_FREQUENCIES:
            self._collect_frequency(
                instrument, kind, frequency, container, identification
            )

    def _collect_frequency(
        self,
        instrument: str,
        kind: str,
        frequency: str,
        container: h5py.Group,
        identification: h5py.Group,
    ) -> None:
        """Validate one frequency and append its supported science layers.

        Args:
            instrument: NISAR instrument group identifier (LSAR or SSAR).
            kind: Source format identifier or output container kind.
            frequency: NISAR frequency identifier (A or B).
            container: Owning HDF5 swaths or grids group.
            identification: HDF5 identification group containing mission and acquisition
                fields.
        """

        group = local(container, f"{NISAR_FREQUENCY_PREFIX}{frequency}")
        if not isinstance(group, h5py.Group):
            return

        if kind in OFFSET_PRODUCTS:
            from .nisar_offsets import discover_offsets

            self.products.extend(
                discover_offsets(
                    group, kind, instrument, frequency, identification
                )
            )
            return

        if kind in INTERFEROMETRIC_PRODUCTS:
            from .nisar_insar import discover_layers

            self.products.extend(
                discover_layers(
                    group, kind, instrument, frequency, identification
                )
            )
            return

        polarizations = sorted(POLARIZATIONS)
        if kind == PRODUCT_GCOV:
            diagonal_terms = [
                polarization * 2 for polarization in polarizations
            ]
            terms = diagonal_terms + list(GCOV_CROSS_TERMS)
        else:
            terms = polarizations

        gcov_shape = None

        for term in terms:
            off_diagonal = kind == PRODUCT_GCOV and term in GCOV_CROSS_TERMS
            data = local(group, term)
            if data is None:
                continue

            if (
                not isinstance(data, h5py.Dataset)
                or data.ndim != 2
                or min(data.shape) < 1
            ):
                raise ValueError(
                    "NISAR science layers must be nonempty two-dimensional datasets"
                )

            if kind == PRODUCT_GCOV:
                if gcov_shape is not None and data.shape != gcov_shape:
                    raise ValueError(
                        "NISAR GCOV covariance layers must share a grid within each frequency"
                    )

                gcov_shape = data.shape

            if kind == PRODUCT_GCOV and not off_diagonal:
                if data.dtype.kind != "f" or data.dtype.itemsize not in (
                    4,
                    8,
                ):
                    raise ValueError(
                        "NISAR GCOV diagonal layers must contain real floating-point power"
                    )
            elif not complex_dtype(data.dtype):
                raise ValueError(
                    "NISAR complex layers must contain complex floating-point samples"
                )

            self.products.append(
                dict(
                    off_diagonal=off_diagonal,
                    instrument=instrument,
                    kind=kind,
                    frequency=frequency,
                    term=term,
                    data=data,
                    group=group,
                    container=container,
                    identification=identification,
                )
            )

    def _grid_axes(self) -> ImageAxes | None:
        """Use uniform source vectors, never substituting geolocation LUTs for a map."""

        product = self.product
        height, width = self.dataset.shape
        group = product["group"]
        if product["kind"] in RADAR_GRID_PRODUCTS:
            column_coordinates = coordinate(
                group, HDF5_SLANT_RANGE_FIELD, width
            )
            row_coordinates = coordinate(
                product["container"], HDF5_ZERO_DOPPLER_TIME_FIELD, height
            )
            if not column_coordinates or not row_coordinates:
                return None

            return {
                "column": dict(
                    label="Slant range",
                    unit="m",
                    origin=column_coordinates[0],
                    spacing=column_coordinates[1],
                ),
                "row": dict(
                    label="Zero-Doppler time",
                    unit="s",
                    origin=row_coordinates[0],
                    spacing=row_coordinates[1],
                ),
            }

        column_coordinates, row_coordinates = (
            coordinate(group, HDF5_X_COORDINATES_FIELD, width),
            coordinate(group, HDF5_Y_COORDINATES_FIELD, height),
        )
        if not column_coordinates or not row_coordinates:
            return None

        from rasterio.crs import CRS
        from rasterio.errors import CRSError

        try:
            crs = CRS.from_epsg(int(scalar(group, HDF5_PROJECTION_FIELD)))
        except (ValueError, CRSError):
            return None

        if crs.is_geographic:
            labels, unit, factor = ("Longitude", "Latitude"), "degree", 1
        elif crs.is_projected:
            labels, unit, factor = (
                ("Easting", "Northing"),
                "m",
                crs.linear_units_factor[1],
            )
        else:
            return None

        return {
            key: dict(
                label=label,
                unit=unit,
                origin=values[0] * factor,
                spacing=values[1] * factor,
            )
            for key, label, values in zip(
                ("column", "row"), labels, (column_coordinates, row_coordinates)
            )
        }


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Adapt complex source dimensions without inventing SICD calibration geometry.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    height, width = reader.get_data_size_as_tuple()[0]

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width), nisar=reader
    )
