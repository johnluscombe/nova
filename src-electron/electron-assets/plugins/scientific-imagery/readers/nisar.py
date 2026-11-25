"""Windowed NISAR RSLC/GSLC imagery and GCOV real/complex covariance layers."""

from types import SimpleNamespace
import h5py
import numpy as np

POLARIZATIONS = ("HH", "HV", "VH", "VV", "LH", "LV", "RH", "RV")
# Products store upper-triangle terms; do not invent their missing conjugates.
GCOV_CROSS_TERMS = ("HHHV", "HHVH", "HHVV", "HVVH", "HVVV", "VHVV", "LHLV", "RHRV")


def local(root, path):
    """Resolve only hard links and self-contained datasets within this HDF5 file."""
    value = root
    for part in path.strip("/").split("/"):
        if not isinstance(value, h5py.Group) or part not in value:
            return None
        if not isinstance(value.get(part, getlink=True), h5py.HardLink):
            raise ValueError("NISAR external and soft HDF5 links are not supported")
        value = value[part]
    if isinstance(value, h5py.Dataset) and (value.is_virtual or value.external):
        raise ValueError("NISAR datasets must be stored inside the product file")
    return value


def scalar(group, name, default="Unavailable"):
    """Read a bounded scalar metadata field without loading raster arrays."""
    data = local(group, name)
    if (
        not isinstance(data, h5py.Dataset)
        or data.size != 1
        or data.dtype.itemsize > 10000
    ):
        return default
    value = np.asarray(data[()]).reshape(-1)[0]
    if isinstance(value, bytes):
        value = value.decode("utf8", errors="replace")
    return str(value)[:10000]


def complex_dtype(dtype):
    """Recognize native complex and NISAR's paired half-precision r/i storage."""
    return dtype.kind == "c" or (
        dtype.names == ("r", "i")
        and all(
            dtype.fields[name][0].kind == "f"
            and dtype.fields[name][0].itemsize in (2, 4, 8)
            for name in dtype.names
        )
    )


def decode(values):
    """Promote paired complex components without losing their source precision."""
    if values.dtype.names == ("r", "i"):
        return values["r"].astype(np.float64) + 1j * values["i"].astype(np.float64)
    return values.astype(np.complex128 if values.dtype.kind == "c" else np.float64)


def coordinate(group, name, length):
    """Validate a full uniform center-coordinate vector in bounded blocks."""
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
    for start in range(0, length, 65536):
        values = data[start : start + 65536].astype(np.float64)
        expected = first + np.arange(start, start + len(values)) * step
        if not np.all(np.isfinite(values)) or not np.allclose(
            values,
            expected,
            rtol=0,
            atol=max(
                abs(step) * 1e-5,
                4 * np.finfo(np.float64).eps * max(abs(first), abs(last), 1),
            ),
        ):
            return None
    return first, step


class NisarReader:
    """Expose a deterministic one-based frequency/polarization image selection."""

    def __init__(self, file_path, selection=1):
        """Identify the mission/product and validate only supported science layers."""
        self.file = h5py.File(file_path, "r")
        try:
            self.products = []
            for instrument in ("LSAR", "SSAR"):
                root = local(self.file, f"science/{instrument}")
                if not isinstance(root, h5py.Group):
                    continue
                identification = local(root, "identification")
                if (
                    not isinstance(identification, h5py.Group)
                    or scalar(identification, "missionId") != "NISAR"
                ):
                    continue
                kind = scalar(identification, "productType")
                if kind not in ("RSLC", "GSLC", "GCOV"):
                    raise ValueError(
                        f"NISAR {kind} is not supported; choose RSLC, GSLC, or GCOV"
                    )
                container = local(
                    root, f"{kind}/{'swaths' if kind == 'RSLC' else 'grids'}"
                )
                if not isinstance(container, h5py.Group):
                    raise ValueError(
                        "NISAR product is missing its science raster group"
                    )
                for frequency in ("A", "B"):
                    group = local(container, f"frequency{frequency}")
                    if not isinstance(group, h5py.Group):
                        continue
                    terms = (
                        [p * 2 for p in sorted(POLARIZATIONS)] + list(GCOV_CROSS_TERMS)
                        if kind == "GCOV"
                        else sorted(POLARIZATIONS)
                    )
                    gcov_shape = None
                    for term in terms:
                        off_diagonal = kind == "GCOV" and term in GCOV_CROSS_TERMS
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
                        if kind == "GCOV":
                            if gcov_shape is not None and data.shape != gcov_shape:
                                raise ValueError(
                                    "NISAR GCOV covariance layers must share a grid within each frequency"
                                )
                            gcov_shape = data.shape
                        if kind == "GCOV" and not off_diagonal:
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
            # Append new terms after every legacy layer, preserving saved band numbers.
            self.products.sort(key=lambda item: item["off_diagonal"])
            if not self.products:
                raise ValueError(
                    "Expected a NISAR RSLC, GSLC, or GCOV HDF5 product with supported science layers"
                )
            if type(selection) is not int or not 1 <= selection <= len(self.products):
                raise ValueError("NISAR layer selection is outside the available range")
            self.selection = selection
            self.product = self.products[selection - 1]
            self.dataset = self.product["data"]
            self.reader_type = (
                "TIFF"
                if self.product["kind"] == "GCOV" and not self.product["off_diagonal"]
                else "NISAR"
            )
            self.value_label = "GCOV backscatter power (stored linear values)"
            self._axes = self.grid_axes()
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self):
        """Return the selected raster's source rows and columns."""
        return (self.dataset.shape,)

    def read(self, rows, columns, index=0, squeeze=False):
        """Read source windows, decoding complex32 and honoring explicit fill values."""
        # Callers bound sampled rows and region blocks; never load whole rasters.
        values = decode(self.dataset[rows, columns])
        fill = self.dataset.attrs.get("_FillValue")
        if fill is not None and np.asarray(fill).size == 1:
            missing = decode(np.asarray(fill)).reshape(-1)[0]
            values = np.where(values == missing, np.nan, values)
        return np.where(np.isfinite(values), values, np.nan)

    def grid_axes(self):
        """Use uniform source vectors, never substituting geolocation LUTs for a map."""
        product = self.product
        height, width = self.dataset.shape
        group = product["group"]
        if product["kind"] == "RSLC":
            x = coordinate(group, "slantRange", width)
            y = coordinate(product["container"], "zeroDopplerTime", height)
            if not x or not y:
                return None
            return {
                "column": dict(
                    label="Slant range", unit="m", origin=x[0], spacing=x[1]
                ),
                "row": dict(
                    label="Zero-Doppler time", unit="s", origin=y[0], spacing=y[1]
                ),
            }
        x, y = (
            coordinate(group, "xCoordinates", width),
            coordinate(group, "yCoordinates", height),
        )
        if not x or not y:
            return None
        from rasterio.crs import CRS
        from rasterio.errors import CRSError

        try:
            crs = CRS.from_epsg(int(scalar(group, "projection")))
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
            for key, label, values in zip(("column", "row"), labels, (x, y))
        }

    def axes(self):
        """Return source-center axes when their coordinate vectors are supported."""
        return self._axes

    def output_info(self):
        """Offer named layers through Nova's saved source-selection contract."""
        return dict(
            rasterBand=self.selection,
            rasterBandCount=len(self.products),
            rasterBandNames=[
                f"{p['instrument']} / {p['frequency']} / {p['term']} ({i})"
                for i, p in enumerate(self.products, 1)
            ],
            supportsCrop=False,
        )

    def metadata(self):
        """Describe stored samples and acquisition metadata without applying calibration."""
        product = self.product
        info = {
            "Format": f"NISAR {product['kind']}",
            "Instrument": product["instrument"],
            "Frequency": product["frequency"],
            "Polarization / term": product["term"],
            "Layer selection": f"{self.selection} of {len(self.products)}",
            "Dataset": self.dataset.name,
            "Pixel type": str(self.dataset.dtype),
            "Values": "Stored GCOV diagonal power; no additional calibration applied"
            if self.reader_type == "TIFF"
            else "Stored complex GCOV covariance cross-term; no additional calibration applied"
            if product["off_diagonal"]
            else "Stored complex DN; calibration and noise LUTs not applied",
            "Coordinates": "Source center-coordinate vectors"
            if self._axes
            else "Source pixels (missing or unsupported coordinate vectors/CRS)",
            "Masking": "Explicit _FillValue and nonfinite samples; quality flags are not applied",
            "Native crop": "Unavailable; export a display raster instead",
        }
        for key, label in (
            ("productType", "Product type"),
            ("productVersion", "Product version"),
            ("productSpecificationVersion", "Product specification version"),
            ("absoluteOrbitNumber", "Absolute orbit number"),
            ("trackNumber", "Track number"),
            ("frameNumber", "Frame number"),
            ("orbitPassDirection", "Orbit direction"),
            ("lookDirection", "Look direction"),
            ("zeroDopplerStartTime", "Acquisition start (UTC)"),
            ("zeroDopplerEndTime", "Acquisition end (UTC)"),
        ):
            value = scalar(product["identification"], key)
            if value != "Unavailable":
                info[label] = value
        if product["kind"] != "RSLC":
            info["EPSG"] = scalar(product["group"], "projection")
        else:
            time = local(product["container"], "zeroDopplerTime")
            if isinstance(time, h5py.Dataset):
                units = time.attrs.get("units", "Seconds; reference unavailable")
                info["Time reference"] = (
                    units.decode("utf8", errors="replace")
                    if isinstance(units, bytes)
                    else str(units)
                )[:10000]
        if product["kind"] == "GCOV":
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

    def close(self):
        """Release the product file and all dataset handles."""
        self.file.close()

    def crop(self, *args):
        """Reject native crops that would discard product metadata and calibration LUTs."""
        raise ValueError(
            "Native NISAR cropping is not supported; export a display raster instead"
        )


def complex_metadata(reader):
    """Adapt SLC dimensions and axes without inventing SICD calibration geometry."""
    height, width = reader.get_data_size_as_tuple()[0]
    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width), nisar=reader
    )
