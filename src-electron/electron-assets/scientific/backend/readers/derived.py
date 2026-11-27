"""Shared detected-intensity previews and source reads for SIDD and TIFF."""

from __future__ import annotations

from load_progress import report_load_progress

import base64
import math
from typing import TYPE_CHECKING

from constants import (
    DERIVED_INTENSITY_LABEL,
    DISPLAY_STRETCH_PERCENTILES,
    ERROR_COMPLEX_SCALING_UNAVAILABLE,
    FLAT_PREVIEW_LEVEL,
    PNG_DATA_URL_PREFIX,
    PREVIEW_MAX_SIDE,
    REC709_LUMINANCE_WEIGHTS,
    RGB_LUMINANCE_LABEL,
    SLICE_MAX_SAMPLES,
    SOURCE_INTENSITY_LABEL,
    UINT8_MAX,
)
from enums import ReaderType, ScalingMode
from imaging import png_preview
from ribbon.view.statistics import image_statistics


if TYPE_CHECKING:
    from contracts import ColorScale, FloatArray, JsonObject, Reader, Samples


def derived_values(
    samples: Samples, kind: str = ReaderType.SIDD
) -> tuple[FloatArray, str]:
    """Convert detected source samples to intensity or Rec. 709 RGB luminance.

    Fully transparent pixels become NaN so they do not enter source statistics.

    Args:
        samples: Source samples; complex and detected arrays retain their stored
            numerical meaning.
        kind: Source format identifier or output container kind.
    """

    import numpy as np

    if samples.ndim == 2:
        return samples.astype(np.float64), (
            SOURCE_INTENSITY_LABEL
            if kind == ReaderType.TIFF
            else DERIVED_INTENSITY_LABEL
        )

    if samples.ndim == 3 and samples.shape[-1] == 1:
        return samples[..., 0].astype(np.float64), (
            SOURCE_INTENSITY_LABEL
            if kind == ReaderType.TIFF
            else DERIVED_INTENSITY_LABEL
        )

    if samples.ndim == 3 and samples.shape[-1] in (3, 4):
        values = samples[..., :3].astype(np.float64) @ np.array(
            REC709_LUMINANCE_WEIGHTS
        )

        if samples.shape[-1] == 4:
            values = np.where(samples[..., 3] == 0, np.nan, values)

        return values, RGB_LUMINANCE_LABEL

    raise ValueError("Unsupported derived image bands")


def render_derived(
    reader: Reader, color_scale: ColorScale | None = None
) -> JsonObject:
    """Build a bounded preview and sampled percentiles for the first SIDD image or TIFF page.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    import numpy as np

    if reader.reader_type == ReaderType.SIDD:
        from .sidd import sidd_axes, sidd_metadata

    metadata = (
        reader.get_sidds_as_tuple()[0]
        if reader.reader_type == ReaderType.SIDD
        else None
    )
    height, width = reader.get_data_size_as_tuple()[0][:2]

    if width <= 0 or height <= 0:
        raise ValueError("Invalid derived image dimensions")

    step = max(1, math.ceil(max(width, height) / PREVIEW_MAX_SIDE))
    # Read one sampled row at a time, preserving RGB channels and bounding memory.
    preview = None

    for out_row, row in enumerate(range(0, height, step)):
        samples = reader.read(
            slice(row, row + 1), slice(0, width, step), index=0, squeeze=False
        )

        if preview is None:
            preview = np.empty(
                (math.ceil(height / step),) + samples.shape[1:],
                dtype=samples.dtype,
            )

        preview[out_row] = samples[0]
        report_load_progress(
            5 + int(85 * (out_row + 1) / math.ceil(height / step))
        )

    values, value_label = derived_values(preview, reader.reader_type)
    value_label = getattr(reader, "value_label", value_label)
    info = (
        sidd_metadata(metadata) if metadata is not None else reader.metadata()
    )
    info["Statistics quantity"] = value_label

    if metadata is not None:
        info["Image selection"] = (
            f"First of {len(reader.get_sidds_as_tuple())} derived image(s)"
        )

    if preview.dtype == np.uint8:
        pixels = (
            preview[..., 0]
            if preview.ndim == 3 and preview.shape[-1] == 1
            else preview
        )
        info["Preview"] = "Display values (no additional stretch)"
    else:
        finite = np.isfinite(values)
        pixels = np.zeros(values.shape, dtype=np.uint8)

        if finite.any():
            low, high = np.percentile(
                values[finite], DISPLAY_STRETCH_PERCENTILES
            )

            if high > low:
                pixels = np.clip(
                    np.where(finite, (values - low) / (high - low), 0)
                    * UINT8_MAX,
                    0,
                    UINT8_MAX,
                ).astype(np.uint8)
            else:
                pixels[finite] = FLAT_PREVIEW_LEVEL

        info["Preview"] = "Intensity, 1st–99th percentile stretch"

    if color_scale is not None:
        from ribbon.edit.color_scale import colorize

        pixels = colorize(values, color_scale)
        info["Preview"] = "Custom color scale, source intensity limits"

    axes = (
        reader.axes()
        if hasattr(reader, "axes")
        else (sidd_axes(metadata) if metadata is not None else None)
    )
    source_selection = {}
    if hasattr(reader, "band"):
        source_selection = {
            "rasterBand": reader.band,
            "rasterBandCount": reader.dataset.count,
        }

    return {
        "width": int(width),
        "height": int(height),
        "metadata": info,
        "statistics": image_statistics(values),
        **source_selection,
        **({"axes": axes} if axes else {}),
        "previewDataUrl": PNG_DATA_URL_PREFIX
        + base64.b64encode(png_preview(pixels)).decode("ascii"),
        **(reader.output_info() if hasattr(reader, "output_info") else {}),
    }


def derived_slice(
    reader: Reader, orientation: str, index: int, scaling: str
) -> JsonObject:
    """Read detected source values along a row or column using bounded sample counts.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        orientation: Horizontal row slice or vertical column slice.
        index: Zero-based source image/channel index.
        scaling: Worker scaling identifier selecting the numerical quantity.
    """

    import numpy as np

    if scaling != ScalingMode.AMPLITUDE:
        raise ValueError(ERROR_COMPLEX_SCALING_UNAVAILABLE)

    height, width = reader.get_data_size_as_tuple()[0][:2]
    horizontal = orientation == "horizontal"
    limit, length = (height, width) if horizontal else (width, height)

    if not 0 <= index < limit:
        raise ValueError("Slice index is outside the image")

    step = max(1, math.ceil(length / SLICE_MAX_SAMPLES))
    selected_line = slice(index, index + 1)
    if horizontal:
        rows, columns = selected_line, slice(0, width, step)
    else:
        rows, columns = slice(0, height, step), selected_line

    values, label = derived_values(
        reader.read(rows, columns, index=0, squeeze=False), reader.reader_type
    )

    return {
        "points": [
            {
                "position": position,
                "value": float(value) if np.isfinite(value) else None,
            }
            for position, value in zip(
                range(0, length, step), values.reshape(-1)
            )
        ],
        "positionLabel": "Column (pixel)" if horizontal else "Row (pixel)",
        "valueLabel": getattr(reader, "value_label", label),
    }


def derived_pixel(
    reader: Reader, row: int, column: int, scaling: str
) -> JsonObject:
    """Read a detected source pixel, preserving its intensity or RGB luminance meaning.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        row: Zero-based source row index.
        column: Zero-based source column index.
        scaling: Worker scaling identifier selecting the numerical quantity.
    """

    import numpy as np

    if scaling != ScalingMode.AMPLITUDE:
        raise ValueError(ERROR_COMPLEX_SCALING_UNAVAILABLE)

    height, width = reader.get_data_size_as_tuple()[0][:2]

    if not (0 <= row < height and 0 <= column < width):
        raise ValueError("Pixel is outside the image")

    values, label = derived_values(
        reader.read(
            slice(row, row + 1),
            slice(column, column + 1),
            index=0,
            squeeze=False,
        ),
        reader.reader_type,
    )
    value = float(values[0, 0])

    return {
        "value": value if np.isfinite(value) else None,
        "valueLabel": getattr(reader, "value_label", label),
    }
