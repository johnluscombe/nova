"""Pixel Values workflow: inspect an original source sample in the selected scaling."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import numpy as np
from constants import POWER_DECIBEL_FACTOR
from enums import ReaderType, ScalingMode
from readers import reader_session
from readers.derived import derived_pixel
from source_context import SourceContext

from ribbon.edit.scaling import SCALING_LABELS, scale_samples

if TYPE_CHECKING:
    from contracts import (
        JsonObject,
        PathInput,
    )


def pixel_image(
    file_path: PathInput,
    row: int,
    column: int,
    scaling: str = ScalingMode.AMPLITUDE,
    peak_power: float | None = None,
) -> JsonObject:
    """Read one original complex or detected pixel.

    For relative power, peak_power is the image preview reference rather than the
    selected pixel's own power. Nonfinite numerical results are returned as null.

    Args:
        file_path: Local source product path; the input is never overwritten.
        row: Zero-based source row index.
        column: Zero-based source column index.
        scaling: Worker scaling identifier selecting the numerical quantity.
        peak_power: Sampled whole-image peak reference for relative-power scaling.
    """

    with reader_session(file_path) as reader:
        if reader.reader_type in (ReaderType.SIDD, ReaderType.TIFF):
            return derived_pixel(reader, row, column, scaling)

        source = SourceContext.from_reader(reader)
        metadata = source.metadata

        if not (0 <= row < source.height and 0 <= column < source.width):
            raise ValueError("Pixel is outside the image")

        samples = reader.read(
            slice(row, row + 1),
            slice(column, column + 1),
            index=0,
            squeeze=False,
        )

        if scaling == ScalingMode.RELATIVE_POWER:
            power = float(np.abs(samples.astype(np.complex128)[0, 0]) ** 2)
            has_power_reference = (
                peak_power is not None and peak_power > 0 and power > 0
            )
            value = (
                POWER_DECIBEL_FACTOR * math.log10(power / peak_power)
                if has_power_reference
                else float("nan")
            )
        else:
            value = float(
                scale_samples(samples, metadata, [row], [column], scaling)[0, 0]
            )

        coordinate_reader = getattr(reader, "pixel_coordinates", None)
        coordinates = (
            coordinate_reader(row, column) if coordinate_reader else []
        )
        return {
            **({"coordinates": coordinates} if coordinates else {}),
            "value": value if math.isfinite(value) else None,
            "valueLabel": SCALING_LABELS[scaling],
        }
