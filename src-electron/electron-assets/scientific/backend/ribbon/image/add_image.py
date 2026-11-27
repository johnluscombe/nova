"""Add Image workflow: source rendering, preview mapping, and image information."""

from __future__ import annotations

import base64
import math
from typing import TYPE_CHECKING

import numpy as np
from constants import (
    DISPLAY_STRETCH_PERCENTILES,
    ERROR_COMPLEX_SCALING_UNAVAILABLE,
    FLAT_PREVIEW_LEVEL,
    PNG_DATA_URL_PREFIX,
    PREVIEW_MAX_SIDE,
    UINT8_MAX,
)
from enums import ReaderType, ScalingMode
from load_progress import report_load_progress
from imaging import png_preview
from readers import image_axes, image_metadata, reader_session
from readers.derived import render_derived
from source_context import SourceContext
from source_validation import validate_image_source

from ribbon.edit.scaling import SCALING_LABELS, scale_samples, scaling_options
from ribbon.view.statistics import image_statistics

if TYPE_CHECKING:
    from contracts import (
        ColorScale,
        JsonObject,
        PathInput,
        PixelArray,
        Reader,
        Samples,
        ScientificMetadata,
    )


def complex_preview_samples(
    reader: Reader, width: int, height: int
) -> tuple[Samples, int]:
    """Read sampled complex rows into a bounded preview grid.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        width: Source or output column count.
        height: Source or output row count.
    """

    step = max(1, math.ceil(max(width, height) / PREVIEW_MAX_SIDE))

    # Read one sampled row at a time, keeping complex sample memory bounded.
    complex_samples = np.empty(
        (math.ceil(height / step), math.ceil(width / step)), dtype=np.complex64
    )

    for output_row, source_row in enumerate(range(0, height, step)):
        samples = reader.read(
            slice(source_row, source_row + 1),
            slice(0, width, step),
            index=0,
            squeeze=False,
        )
        complex_samples[output_row] = samples.reshape(-1)
        report_load_progress(
            5 + int(85 * (output_row + 1) / len(complex_samples))
        )

    return complex_samples, step


def stretch_complex_preview(values: Samples, scaling: str) -> PixelArray:
    """Stretch the selected numerical quantity to an eight-bit preview.

    Args:
        values: Numerical array for this processing stage.
        scaling: Worker scaling identifier selecting the numerical quantity.
    """

    finite = np.isfinite(values) & (
        values > 0 if scaling == ScalingMode.AMPLITUDE else True
    )

    # Preserve the familiar log-amplitude preview. Other modes display their
    # selected numerical quantity with a percentile contrast stretch.
    display = np.log1p(values) if scaling == ScalingMode.AMPLITUDE else values
    pixels = np.zeros(values.shape, dtype=np.uint8)

    if finite.any():
        low, high = np.percentile(display[finite], DISPLAY_STRETCH_PERCENTILES)

        if high > low:
            stretched = np.where(finite, (display - low) / (high - low), 0)
            pixels = np.clip(stretched * UINT8_MAX, 0, UINT8_MAX).astype(
                np.uint8
            )
        else:
            pixels[finite] = FLAT_PREVIEW_LEVEL

    return pixels


def complex_preview_result(
    reader: Reader,
    metadata: ScientificMetadata,
    complex_samples: Samples,
    values: Samples,
    pixels: PixelArray,
    width: int,
    height: int,
    scaling: str,
    color_scale: ColorScale | None,
) -> JsonObject:
    """Describe the preview and retain its whole-image power reference.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
        complex_samples: Sampled complex source grid used for the preview and power
            reference.
        values: Numerical array for this processing stage.
        pixels: Eight-bit grayscale, RGB, or RGBA display samples.
        width: Source or output column count.
        height: Source or output row count.
        scaling: Worker scaling identifier selecting the numerical quantity.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    info = image_metadata(metadata)
    info["Scaling"] = SCALING_LABELS[scaling]
    info["Preview"] = (
        "Log amplitude"
        if scaling == ScalingMode.AMPLITUDE
        else SCALING_LABELS[scaling]
    ) + ", 1st–99th percentile stretch"
    if color_scale is not None:
        info["Preview"] = (
            "Custom color scale, "
            + SCALING_LABELS[scaling]
            + (
                " (logarithmic display)"
                if scaling == ScalingMode.AMPLITUDE
                else ""
            )
        )

    power = np.abs(complex_samples.astype(np.complex128)) ** 2
    finite_power = power[np.isfinite(power)]

    axes = image_axes(metadata)

    return {
        **(reader.output_info() if hasattr(reader, "output_info") else {}),
        **({"axes": axes} if axes else {}),
        "peakPower": float(finite_power.max()) if finite_power.size else 0,
        "scalingOptions": scaling_options(metadata),
        "scaling": scaling,
        "statistics": image_statistics(values),
        "metadata": info,
        "width": width,
        "height": height,
        "previewDataUrl": PNG_DATA_URL_PREFIX
        + base64.b64encode(png_preview(pixels)).decode("ascii"),
    }


def render_complex(
    reader: Reader, scaling: str, color_scale: ColorScale | None
) -> JsonObject:
    """Convert sampled complex source values into a scientific preview.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        scaling: Worker scaling identifier selecting the numerical quantity.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    source = SourceContext.from_reader(reader)
    metadata = source.metadata
    height, width = source.height, source.width

    if width <= 0 or height <= 0:
        raise ValueError("Invalid signal dimensions")

    complex_samples, step = complex_preview_samples(reader, width, height)
    values = scale_samples(
        complex_samples,
        metadata,
        range(0, height, step),
        range(0, width, step),
        scaling,
    )

    pixels = stretch_complex_preview(values, scaling)

    if color_scale is not None:
        from ribbon.edit.color_scale import colorize

        pixels = colorize(values, color_scale, scaling == ScalingMode.AMPLITUDE)

    return complex_preview_result(
        reader,
        metadata,
        complex_samples,
        values,
        pixels,
        width,
        height,
        scaling,
        color_scale,
    )


def render(
    file_path: PathInput,
    scaling: str | None = None,
    color_scale: ColorScale | None = None,
) -> JsonObject:
    """Render a bounded preview and close the source on success or failure.

    Args:
        file_path: Local source product path; the input is never overwritten.
        scaling: Optional representation; wrapped interferograms default to phase,
            while other sources default to amplitude.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    report_load_progress(0)
    validate_image_source(file_path)

    with reader_session(file_path) as reader:
        report_load_progress(5)
        if scaling is None:
            scaling = getattr(reader, "default_scaling", ScalingMode.AMPLITUDE)

        if reader.reader_type in (ReaderType.SIDD, ReaderType.TIFF):
            if scaling != ScalingMode.AMPLITUDE:
                raise ValueError(ERROR_COMPLEX_SCALING_UNAVAILABLE)

            result = render_derived(reader, color_scale)
        else:
            result = render_complex(reader, scaling, color_scale)
        report_load_progress(99)
        return result
