"""Configured source planes shared by raw, NumPy, MATLAB, HDF5, and CSV imports."""

from __future__ import annotations

import base64
import io
import json
import math
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from .sources import numeric, open_array

MAX_COORDINATES = 32768


def validate_configuration(config: dict) -> None:
    """Reject invalid descriptor geometry before reading a source dataset.

    Args:
        config: Persisted importer interpretation.
    """
    if (
        not isinstance(config, dict)
        or config.get("kind") != "nova-data-import-v1"
        or not Path(config.get("source", "")).is_absolute()
    ):
        raise ValueError("Invalid data import configuration")
    if config.get("format") not in ("raw", "npy", "npz", "mat", "hdf5", "csv"):
        raise ValueError("Unsupported data import format")
    if (
        type(config.get("offset")) is not int
        or config["offset"] < 0
        or config.get("byteOrder") not in ("little", "big")
    ):
        raise ValueError(
            "Choose a nonnegative raw header offset and valid byte order"
        )
    shape = config.get("shape")
    indices = config.get("indices")
    if (
        not isinstance(shape, list)
        or len(shape) > 16
        or any(type(size) is not int or size < 1 for size in shape)
    ):
        raise ValueError("Choose positive source dimensions")
    if (
        not isinstance(indices, list)
        or len(indices) != len(shape)
        or any(
            type(index) is not int or not 0 <= index < shape[axis]
            for axis, index in enumerate(indices)
        )
    ):
        raise ValueError("A slice index is outside its source dimension")
    row, column = config.get("rowAxis"), config.get("columnAxis")
    if (
        any(
            type(axis) is not int or not -1 <= axis < len(shape)
            for axis in (row, column)
        )
        or row >= 0
        and row == column
    ):
        raise ValueError("Choose different row and column dimensions")
    for axis in ("row", "column"):
        origin, spacing = (
            config.get(axis + "Origin", 0),
            config.get(axis + "Spacing", 1),
        )
        if (
            not all(
                type(value) in (int, float) and math.isfinite(value)
                for value in (origin, spacing)
            )
            or spacing == 0
        ):
            raise ValueError(
                "Coordinate origins and nonzero spacings must be finite"
            )
        label = config.get(axis + "Label", "")
        if not isinstance(label, str) or not label.strip() or len(label) > 100:
            raise ValueError("Axis labels must contain 1–100 characters")
        if config.get(axis + "Unit", "pixel") not in (
            "pixel",
            "m",
            "s",
            "Hz",
            "degree",
        ):
            raise ValueError("Unsupported coordinate unit")


class ArrayReader:
    """Expose one configured numeric plane using read-only, windowed source access."""

    value_label = "Source value"

    def __init__(
        self, config: dict, band: int = 1, max_pixels: int = 0
    ) -> None:
        """Bind a source variable, plane dimensions, and optional slice selector.

        Args:
            config: Persisted source interpretation from the import dialog.
            band: One-based selection along the first additional dimension.
            max_pixels: Maximum displayed plane pixels; zero disables the limit.
        """
        validate_configuration(config)
        self.config = config
        self.owner = None
        self.array, self.owner, self.reversed = open_array(config)
        try:
            self.shape = (
                tuple(reversed(self.array.shape))
                if self.reversed
                else self.array.shape
            )
            if tuple(config["shape"]) != tuple(self.shape):
                raise ValueError(
                    "Source dimensions changed; import this file again to choose a new layout"
                )
            self.compound = self.reversed and set(
                self.array.dtype.names or ()
            ) == {"real", "imag"}
            if not numeric(self.array.dtype) and not self.compound:
                raise ValueError(
                    "Only dense numeric arrays are supported; object, string, and structured arrays cannot be opened"
                )
            self.sample_kind = (
                "complex"
                if self.compound or self.array.dtype.kind == "c"
                else "detected"
            )
            self.row_axis, self.column_axis = (
                config["rowAxis"],
                config["columnAxis"],
            )
            self.height = self.shape[self.row_axis] if self.row_axis >= 0 else 1
            self.width = (
                self.shape[self.column_axis] if self.column_axis >= 0 else 1
            )
            if max_pixels and self.height * self.width > max_pixels:
                raise ValueError(
                    "Imported plane exceeds Raster's maxTiffPixels limit"
                )
            self.indices = list(config["indices"])
            self.slice_axis = next(
                (
                    axis
                    for axis, size in enumerate(self.shape)
                    if axis not in (self.row_axis, self.column_axis)
                    and 1 < size <= 4096
                ),
                None,
            )
            if self.slice_axis is not None:
                if (
                    type(band) is not int
                    or not 1 <= band <= self.shape[self.slice_axis]
                ):
                    raise ValueError(
                        "Source slice is outside the available range"
                    )
                self.indices[self.slice_axis] = band - 1
            self.band = band
            self._axes = self._coordinate_axes()
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple:
        """Return the configured image plane dimensions."""
        return ((self.height, self.width),)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Any:
        """Read an exact plane window without changing the source array.

        Args:
            rows: Source row slice and positive stride.
            columns: Source column slice and positive stride.
            index: Image index; only zero is supported.
            squeeze: Whether singleton output dimensions may be removed.
        """
        if index != 0 or (rows.step or 1) < 1 or (columns.step or 1) < 1:
            raise ValueError(
                "Array reads require image index zero and positive strides"
            )
        key = [
            rows
            if axis == self.row_axis
            else columns
            if axis == self.column_axis
            else self.indices[axis]
            for axis in range(len(self.shape))
        ]
        value = np.asarray(
            self.array[tuple(reversed(key)) if self.reversed else tuple(key)]
        )
        if self.compound:
            value = value["real"] + 1j * value["imag"]
        if self.reversed and value.ndim > 1:
            value = value.transpose(tuple(reversed(range(value.ndim))))
        if (
            self.row_axis >= 0
            and self.column_axis >= 0
            and self.row_axis > self.column_axis
        ):
            value = value.T
        row_count = len(range(*rows.indices(self.height)))
        column_count = len(range(*columns.indices(self.width)))
        value = value.reshape(row_count, column_count)
        if (
            value.dtype.kind in "iu"
            and value.dtype.itemsize == 8
            and value.size
            and (
                np.any(value > 2**53)
                or value.dtype.kind == "i"
                and np.any(value < -(2**53))
            )
        ):
            raise ValueError(
                "Integer samples outside ±2^53 cannot be represented exactly by Nova's numerical readouts"
            )
        return np.squeeze(value) if squeeze else value

    def _coordinate_axes(self) -> dict:
        """Resolve explicit coordinate arrays or regular user-supplied axes."""
        axes = {}
        for name, length in (("row", self.height), ("column", self.width)):
            axis = {
                "label": self.config.get(name + "Label", name.title()),
                "unit": self.config.get(name + "Unit", "pixel"),
                "origin": self.config.get(name + "Origin", 0),
                "spacing": self.config.get(name + "Spacing", 1),
            }
            dataset = self.config.get(name + "Coordinates", "")
            if (
                name == "column"
                and self.config["format"] == "csv"
                and self.config.get("csvLayout") == "columns"
                and self.config.get("xColumn", -1) >= 0
            ):
                dataset = "__csv_x__"
            if dataset:
                if length > MAX_COORDINATES:
                    raise ValueError(
                        "Exact coordinate arrays are limited to 32768 values; use regular coordinates or pixel indices"
                    )
                values, owner, _ = open_array(self.config, dataset)
                try:
                    if math.prod(values.shape) != length:
                        raise ValueError(
                            f"{name.title()} coordinate array length does not match the display dimension"
                        )
                    vector = np.asarray(
                        values[()] if hasattr(values, "file") else values
                    ).reshape(-1)
                    if (
                        vector.dtype.kind not in "buif"
                        or len(vector) != length
                        or not np.isfinite(vector).all()
                    ):
                        raise ValueError(
                            f"{name.title()} coordinates must be a finite real vector matching the displayed dimension"
                        )
                    axis["values"] = vector.astype(float).tolist()
                    axis["origin"] = float(vector[0])
                finally:
                    if owner is not None:
                        owner.close()
                    mapping = getattr(values, "_mmap", None)
                    if mapping is not None:
                        mapping.close()
            axes[name] = axis
        return axes

    def axes(self) -> dict:
        """Return configured coordinates without inferring unsupported physical units."""
        return self._axes

    def metadata(self) -> dict:
        """Describe source identity, exact layout, and selected plane."""
        return {
            "Format": self.config["format"].upper() + " data",
            "Source file": self.config["source"],
            "Dataset": self.config["dataset"] or "Raw array",
            "Source shape": " × ".join(map(str, self.shape)) or "Scalar",
            "Pixel type": str(self.array.dtype),
            "Row dimension": self.row_axis,
            "Column dimension": self.column_axis,
            "Slice indices": json.dumps(self.indices),
            "Values": "Stored numeric samples; no calibration inferred",
        }

    def output_info(self) -> dict:
        """Persist the import interpretation and expose a bounded slice selector."""
        result = {
            "sourcePath": self.config["source"],
            "sourceConfiguration": self.config,
            "supportsCrop": False,
            "supportsNativeSave": False,
        }
        if self.slice_axis is not None:
            result.update(
                rasterBand=self.band,
                rasterBandCount=self.shape[self.slice_axis],
                sourceSelectorLabel=f"Dimension {self.slice_axis} slice",
                rasterBandNames=[
                    str(index) for index in range(self.shape[self.slice_axis])
                ],
            )
        return result

    def close(self) -> None:
        """Release the source file owner without writing or flushing source samples."""
        if self.owner is not None:
            self.owner.close()
            self.owner = None
        mapping = getattr(getattr(self, "array", None), "_mmap", None)
        if mapping is not None:
            mapping.close()


def preview_source(config: dict) -> dict:
    """Render a bounded amplitude preview and a small exact-value table.

    Args:
        config: Proposed source interpretation to validate.
    """
    slice_axis = next(
        (
            axis
            for axis, size in enumerate(config["shape"])
            if axis not in (config["rowAxis"], config["columnAxis"])
            and 1 < size <= 4096
        ),
        None,
    )
    band = config["indices"][slice_axis] + 1 if slice_axis is not None else 1
    reader = ArrayReader(config, band)
    try:
        values = reader.read(
            slice(0, reader.height, max(1, math.ceil(reader.height / 128))),
            slice(0, reader.width, max(1, math.ceil(reader.width / 192))),
        )
        amplitudes = (
            np.abs(values).astype(float)
            if np.iscomplexobj(values)
            else values.astype(float)
        )
        finite = np.isfinite(amplitudes)
        image = np.zeros(amplitudes.shape, dtype=np.uint8)
        if finite.any():
            low, high = np.percentile(amplitudes[finite], (1, 99))
            if high > low:
                image = (
                    np.clip(
                        np.where(finite, (amplitudes - low) / (high - low), 0),
                        0,
                        1,
                    )
                    * 255
                ).astype(np.uint8)
            else:
                image[finite] = 128
        buffer = io.BytesIO()
        Image.fromarray(image).save(buffer, format="PNG")
        cells = reader.read(
            slice(0, min(6, reader.height)), slice(0, min(8, reader.width))
        )
        table = [
            [
                str(value)
                if np.iscomplexobj(cells)
                else float(value)
                if np.isfinite(value)
                else None
                for value in row
            ]
            for row in cells
        ]
        return {
            "width": reader.width,
            "height": reader.height,
            "dtype": str(reader.array.dtype),
            "previewDataUrl": "data:image/png;base64,"
            + base64.b64encode(buffer.getvalue()).decode(),
            "values": table,
        }
    finally:
        reader.close()


def open_descriptor(file_path: str, band: int, max_pixels: int) -> Any:
    """Open a persisted interpretation through the generic scientific source adapter.

    Args:
        file_path: Host-managed JSON descriptor path.
        band: One-based source slice selection.
        max_pixels: Maximum displayed plane size; zero disables the limit.
    """
    from source_adapter import SourceAdapter

    file = Path(file_path)
    if file.stat().st_size > 65536:
        raise ValueError("Data import descriptor exceeds 64 KiB")
    config = json.loads(file.read_text())
    reader = ArrayReader(config, band, max_pixels)
    return SourceAdapter(reader, sample_kind=reader.sample_kind)


def raw_metadata(file_path: str) -> dict:
    """Describe the configured variable and original source metadata without sample arrays.

    Args:
        file_path: Host-owned import descriptor path.
    """
    from metadata_json import document
    from .sources import inspect_source

    file = Path(file_path)
    if file.stat().st_size > 65536:
        raise ValueError("Data import descriptor exceeds 64 KiB")
    config = json.loads(file.read_text())
    validate_configuration(config)
    inspection_options = {
        key: config[key]
        for key in ("delimiter", "headerRows", "csvLayout", "dtype")
    }
    result = {
        "configuration": config,
        "source": inspect_source(config["source"], inspection_options),
    }
    if config["format"] in ("mat", "hdf5"):
        import h5py

        if h5py.is_hdf5(config["source"]):
            from .sources import local_dataset

            with h5py.File(config["source"], "r") as source:
                dataset = local_dataset(source, config["dataset"])
                result["root_attributes"] = dict(source.attrs)
                result["dataset_attributes"] = dict(dataset.attrs)
    return document(result)
