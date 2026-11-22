"""Shared detected-intensity previews and source reads for SIDD and TIFF."""

import base64
import math
from image_statistics import image_statistics
from imaging import png_preview
from .sidd import sidd_axes, sidd_metadata


def derived_values(samples, kind="SIDD"):
    """Convert detected source samples to intensity or Rec. 709 RGB luminance.

    Fully transparent pixels become NaN so they do not enter source statistics.
    """

    import numpy as np

    if samples.ndim == 2:
        return samples.astype(np.float64), (
            "Source intensity" if kind == "TIFF" else "Derived image intensity"
        )

    if samples.ndim == 3 and samples.shape[-1] == 1:
        return samples[..., 0].astype(np.float64), (
            "Source intensity" if kind == "TIFF" else "Derived image intensity"
        )

    if samples.ndim == 3 and samples.shape[-1] in (3, 4):
        values = samples[..., :3].astype(np.float64) @ np.array(
            [0.2126, 0.7152, 0.0722]
        )

        if samples.shape[-1] == 4:
            values = np.where(samples[..., 3] == 0, np.nan, values)

        return values, "Source RGB luminance (0–255)"

    raise ValueError("Unsupported derived image bands")


def render_derived(reader, color_scale=None):
    """Build a bounded preview and sampled percentiles for the first SIDD image or TIFF page."""

    import numpy as np

    metadata = reader.get_sidds_as_tuple()[0] if reader.reader_type == "SIDD" else None
    height, width = reader.get_data_size_as_tuple()[0][:2]

    if width <= 0 or height <= 0:
        raise ValueError("Invalid derived image dimensions")

    step = max(1, math.ceil(max(width, height) / 1600))
    # Read one sampled row at a time, preserving RGB channels and bounding memory.
    preview = None

    for out_row, row in enumerate(range(0, height, step)):
        samples = reader.read(
            slice(row, row + 1), slice(0, width, step), index=0, squeeze=False
        )

        if preview is None:
            preview = np.empty(
                (math.ceil(height / step),) + samples.shape[1:], dtype=samples.dtype
            )

        preview[out_row] = samples[0]

    values, value_label = derived_values(preview, reader.reader_type)
    value_label = getattr(reader, "value_label", value_label)
    info = sidd_metadata(metadata) if metadata is not None else reader.metadata()
    info["Statistics quantity"] = value_label

    if metadata is not None:
        info["Image selection"] = (
            f"First of {len(reader.get_sidds_as_tuple())} derived image(s)"
        )

    if preview.dtype == np.uint8:
        pixels = (
            preview[..., 0] if preview.ndim == 3 and preview.shape[-1] == 1 else preview
        )
        info["Preview"] = "Display values (no additional stretch)"
    else:
        finite = np.isfinite(values)
        pixels = np.zeros(values.shape, dtype=np.uint8)

        if finite.any():
            low, high = np.percentile(values[finite], [1, 99])

            if high > low:
                pixels = np.clip(
                    np.where(finite, (values - low) / (high - low), 0) * 255, 0, 255
                ).astype(np.uint8)
            else:
                pixels[finite] = 127

        info["Preview"] = "Intensity, 1st–99th percentile stretch"

    if color_scale is not None:
        from color_scale import colorize

        pixels = colorize(values, color_scale)
        info["Preview"] = "Custom color scale, source intensity limits"

    axes = reader.axes() if hasattr(reader, "axes") else sidd_axes(metadata)

    return {
        "width": int(width),
        "height": int(height),
        "metadata": info,
        "statistics": image_statistics(values),
        **(
            {"rasterBand": reader.band, "rasterBandCount": reader.dataset.count}
            if hasattr(reader, "band")
            else {}
        ),
        **({"axes": axes} if axes else {}),
        "previewDataUrl": "data:image/png;base64,"
        + base64.b64encode(png_preview(pixels)).decode("ascii"),
        **(reader.output_info() if hasattr(reader, "output_info") else {}),
    }


def derived_slice(reader, orientation, index, scaling):
    """Read detected source values along a row or column using bounded sample counts."""

    import numpy as np

    if scaling != "amplitude":
        raise ValueError("Derived image pixels do not support complex scaling")

    height, width = reader.get_data_size_as_tuple()[0][:2]
    horizontal = orientation == "horizontal"
    limit, length = (height, width) if horizontal else (width, height)

    if not 0 <= index < limit:
        raise ValueError("Slice index is outside the image")

    step = max(1, math.ceil(length / 4096))
    rows, columns = (
        (slice(index, index + 1), slice(0, width, step))
        if horizontal
        else (slice(0, height, step), slice(index, index + 1))
    )
    values, label = derived_values(
        reader.read(rows, columns, index=0, squeeze=False), reader.reader_type
    )

    return {
        "points": [
            {
                "position": position,
                "value": float(value) if np.isfinite(value) else None,
            }
            for position, value in zip(range(0, length, step), values.reshape(-1))
        ],
        "positionLabel": "Column (pixel)" if horizontal else "Row (pixel)",
        "valueLabel": getattr(reader, "value_label", label),
    }


def derived_pixel(reader, row, column, scaling):
    """Read a detected source pixel, preserving its intensity or RGB luminance meaning."""

    import numpy as np

    if scaling != "amplitude":
        raise ValueError("Derived image pixels do not support complex scaling")

    height, width = reader.get_data_size_as_tuple()[0][:2]

    if not (0 <= row < height and 0 <= column < width):
        raise ValueError("Pixel is outside the image")

    values, label = derived_values(
        reader.read(
            slice(row, row + 1), slice(column, column + 1), index=0, squeeze=False
        ),
        reader.reader_type,
    )
    value = float(values[0, 0])

    return {
        "value": value if np.isfinite(value) else None,
        "valueLabel": getattr(reader, "value_label", label),
    }
