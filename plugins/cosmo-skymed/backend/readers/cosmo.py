"""Native COSMO-SkyMed/CSG SCS HDF5 complex imagery in stored source order."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING, Final

import h5py
import numpy as np
from enums import ReaderType

from .hdf_sources import local

if TYPE_CHECKING:
    from contracts import ImageAxes, JsonObject, Metadata, PathInput, Samples


BLOCK_COLUMNS: Final = 65536
MAX_LAYERS: Final = 4096
MAX_ATTRIBUTE_CHARACTERS: Final = 8192
PRODUCT_FIELDS: Final = (
    "Mission ID",
    "Product Type",
    "Satellite ID",
    "Acquisition Mode",
    "Look Side",
    "Orbit Direction",
    "Scene Sensing Start UTC",
    "Scene Sensing Stop UTC",
)


def attribute(
    group: h5py.Group | h5py.Dataset, name: str, default: str = ""
) -> str:
    """Read bounded scalar annotation values without converting raster datasets.

    Args:
        group: Owning HDF5 group or measurement dataset.
        name: Scalar attribute name.
        default: Value returned for an absent annotation.
    """

    if name not in group.attrs:
        return default

    data = np.asarray(group.attrs[name])
    if data.size != 1:
        raise ValueError(f"COSMO-SkyMed {name} must be a scalar attribute")

    result = data.reshape(-1)[0]
    if isinstance(result, bytes):
        result = result.decode("utf-8", errors="strict")

    text = str(result)
    if len(text) > MAX_ATTRIBUTE_CHARACTERS:
        raise ValueError(f"COSMO-SkyMed {name} metadata exceeds the size limit")

    return text


def is_cosmo_hdf5(file_path: PathInput) -> bool:
    """Identify COSMO-SkyMed/CSG by native HDF5 mission attributes.

    Args:
        file_path: Local HDF5 product selected by the user.
    """

    with h5py.File(file_path, "r") as source:
        return attribute(source, "Mission ID") in ("CSK", "CSG")


class CosmoReader:
    """Read the selected native SCS swath/polarization as bounded complex samples."""

    reader_type = ReaderType.NATIVE_SLC

    def __init__(
        self, file_path: PathInput, band: int, max_pixels: int
    ) -> None:
        """Discover known mission datasets and validate the selected I/Q encoding.

        Args:
            file_path: Native CSK/CSG HDF5 product file.
            band: One-based source swath/polarization selection.
            max_pixels: Maximum source pixels; zero disables the source-pixel limit.
        """

        self.file = h5py.File(file_path, "r")

        try:
            self.mission = attribute(self.file, "Mission ID")
            product_type = attribute(self.file, "Product Type")
            if self.mission not in (
                "CSK",
                "CSG",
            ) or not product_type.startswith("SCS"):
                raise ValueError(
                    "COSMO-SkyMed/CSG requires a native SCS complex product"
                )

            measurement_name = "SBI" if self.mission == "CSK" else "IMG"
            self.layers = []
            self._discover_layers(measurement_name)

            if type(band) is not int or not 1 <= band <= len(self.layers):
                raise ValueError(
                    "COSMO-SkyMed layer is outside the available range"
                )

            self.selected = band
            self.swath, self.polarization, self.dataset = self.layers[band - 1]
            self.shape = self.dataset.shape[:2]
            if max_pixels and self.shape[0] * self.shape[1] > max_pixels:
                raise ValueError("COSMO-SkyMed SCS exceeds maxTiffPixels")

            self._read_fill_value()

        except Exception:
            self.close()
            raise

    def _discover_layers(self, measurement_name: str) -> None:
        """Load validated source swaths in their deterministic native group order.

        Args:
            measurement_name: Mission-specific I/Q dataset name, SBI or IMG.
        """

        for name in sorted(self.file.keys()):
            if not re.fullmatch(r"S[0-9]+", name):
                continue
            group, dataset = self._measurement_dataset(name, measurement_name)
            polarization = self._measurement_polarization(group, dataset, name)

            self.layers.append((name, polarization, dataset))
            if len(self.layers) > MAX_LAYERS:
                raise ValueError(
                    "COSMO-SkyMed layer count exceeds the supported limit"
                )

    def _measurement_dataset(
        self, name: str, measurement_name: str
    ) -> tuple[h5py.Group, h5py.Dataset]:
        """Resolve a local swath dataset and validate its paired I/Q layout.

        Args:
            name: Native swath group name.
            measurement_name: Mission-specific measurement dataset name.
        """

        group = local(self.file, name)
        if not isinstance(group, h5py.Group):
            raise ValueError("COSMO-SkyMed swaths must be local HDF5 groups")
        dataset = local(group, measurement_name)
        if not isinstance(dataset, h5py.Dataset):
            raise ValueError(
                f"COSMO-SkyMed swath {name} is missing {measurement_name}"
            )
        if (
            dataset.ndim != 3
            or dataset.shape[-1] != 2
            or min(dataset.shape[:2]) <= 0
            or (dataset.dtype.kind, dataset.dtype.itemsize)
            not in (("i", 2), ("f", 4))
        ):
            raise ValueError(
                "COSMO-SkyMed measurements require row × column × 2 int16 or float32 I/Q"
            )

        return group, dataset

    def _measurement_polarization(
        self, group: h5py.Group, dataset: h5py.Dataset, name: str
    ) -> str:
        """Apply native polarization annotation precedence for one validated swath.

        Args:
            group: Owning swath group.
            dataset: Validated I/Q measurement dataset.
            name: Swath name used in missing-polarization diagnostics.
        """

        annotations = [self.file, group]
        beam = local(group, "B0001")
        if isinstance(beam, h5py.Group):
            annotations.append(beam)
        annotations.append(dataset)
        polarization = ""
        for owner in annotations:
            if "Polarisation" in owner.attrs:
                polarization = attribute(owner, "Polarisation")
            elif "Polarization" in owner.attrs:
                polarization = attribute(owner, "Polarization")
        if polarization not in ("HH", "HV", "VH", "VV"):
            raise ValueError(
                f"Missing or unsupported COSMO-SkyMed polarization in {name}"
            )
        return polarization

    def _read_fill_value(self) -> None:
        """Retain only an explicit scalar fill annotation on the selected dataset."""

        self.fill_value = None
        if "_FillValue" in self.dataset.attrs:
            declared_fill = np.asarray(self.dataset.attrs["_FillValue"])
            if declared_fill.size != 1 or declared_fill.dtype.kind not in "iuf":
                raise ValueError(
                    "COSMO-SkyMed _FillValue must be a numeric scalar"
                )
            self.fill_value = float(declared_fill.reshape(-1)[0])

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return original source dimensions without transposition or reversal."""

        return (self.shape,)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact source I/Q samples, casting components before arithmetic.

        Args:
            rows: Source row slice including its positive stride.
            columns: Source column slice including its positive stride.
            index: Source image index; the selected swath is always index zero.
            squeeze: Whether singleton dimensions may be removed; output stays two-dimensional.
        """

        row_start, row_stop, row_step = rows.indices(self.shape[0])
        column_start, column_stop, column_step = columns.indices(self.shape[1])
        if row_step <= 0 or column_step <= 0 or index != 0:
            raise ValueError(
                "COSMO-SkyMed reads require positive strides and image index zero"
            )

        source_rows = range(row_start, row_stop, row_step)
        source_columns = range(column_start, column_stop, column_step)
        output = np.empty(
            (len(source_rows), len(source_columns)),
            dtype=np.complex128,
        )

        for output_row, source_row in enumerate(source_rows):
            for left in range(column_start, column_stop, BLOCK_COLUMNS):
                right = min(column_stop, left + BLOCK_COLUMNS)
                first_column = (
                    column_start
                    + ((left - column_start + column_step - 1) // column_step)
                    * column_step
                )
                if first_column >= right:
                    continue

                # Keep component promotion before complex arithmetic, including int16 data.
                components = self.dataset[
                    source_row, first_column:right:column_step, :
                ].astype(np.float64)
                values = components[:, 0] + 1j * components[:, 1]
                if self.fill_value is not None:
                    values = np.where(
                        np.all(components == self.fill_value, axis=1),
                        complex(np.nan, np.nan),
                        values,
                    )

                output_start = (first_column - column_start) // column_step
                output[
                    output_row, output_start : output_start + len(values)
                ] = values

        return output

    def metadata(self) -> Metadata:
        """Retain native collection annotations and disclose source DN interpretation."""

        info = {
            name: attribute(self.file, name)
            for name in PRODUCT_FIELDS
            if name in self.file.attrs
        }
        format_name = (
            "COSMO-SkyMed SCS"
            if self.mission == "CSK"
            else "COSMO-SkyMed CSG SCS"
        )

        return {
            **info,
            "Format": format_name,
            "Swath": self.swath,
            "Polarization": self.polarization,
            "Pixel type": str(self.dataset.dtype),
            "Values": "Stored complex DN; calibration and rescaling attributes are not applied",
            "Calibration": "No RCS, sigma-zero, beta-zero or gamma-zero conversion",
            "Orientation": "Stored row/column order; no transpose, reversal or geocoding",
            "Coordinate notice": "Source pixel axes; no orbit-based range/azimuth geometry is inferred",
        }

    def axes(self) -> ImageAxes | None:
        """Keep source pixel axes without a mission geometry conversion."""

        return None

    def output_info(self) -> JsonObject:
        """Expose native swath/polarization choices and disable native SCS cropping."""

        return {
            "supportsCrop": False,
            "rasterBand": self.selected,
            "rasterBandCount": len(self.layers),
            "rasterBandNames": [
                f"{name} / {polarization} ({index})"
                for index, (name, polarization, _) in enumerate(self.layers, 1)
            ],
        }

    def close(self) -> None:
        """Release the HDF5 source and its selected measurement dataset."""

        self.file.close()
