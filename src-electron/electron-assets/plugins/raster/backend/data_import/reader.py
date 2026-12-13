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
from scientific_io_arrays.plane import ArrayReader as SourceArrayReader
from .schemas import ImportConfiguration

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

    ImportConfiguration.model_validate(config)


class ArrayReader(SourceArrayReader):
    """Validate Nova's persisted descriptor and expose host presentation."""

    def __init__(
        self, config: dict, band: int = 1, max_pixels: int = 0
    ) -> None:
        """Bind a validated Nova import descriptor to shared source reading.

        Args:
            config: Persisted source interpretation from the import dialog.
            band: One-based selection along an additional dimension.
            max_pixels: Maximum plane pixel count; zero disables the bound.
        """
        validate_configuration(config)
        self.source_configuration = dict(config)
        super().__init__(config, band, max_pixels)

    def output_info(self) -> dict:
        """Persist the import interpretation and expose a bounded slice selector."""
        result = {
            "sourcePath": str(self.config.source),
            "sourceConfiguration": self.source_configuration,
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
