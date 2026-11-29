"""Slice workflow: sample an original source row or column for graphing."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

import numpy as np
from constants import SLICE_MAX_SAMPLES
from enums import ReaderType, ScalingMode
from readers import reader_session
from readers.derived import derived_slice
from source_context import SourceContext

from ribbon.edit.scaling import SCALING_LABELS, scale_samples

if TYPE_CHECKING:
    from contracts import (
        JsonObject,
        PathInput,
    )


def slice_image(
    file_path: PathInput,
    orientation: str,
    index: int,
    scaling: str = ScalingMode.AMPLITUDE,
) -> JsonObject:
    """Read bounded source samples along a zero-based row or column in the requested scaling.

    Args:
        file_path: Local source product path; the input is never overwritten.
        orientation: Horizontal row slice or vertical column slice.
        index: Zero-based source image/channel index.
        scaling: Worker scaling identifier selecting the numerical quantity.
    """

    if orientation not in ("horizontal", "vertical"):
        raise ValueError("Invalid slice orientation")

    with reader_session(file_path) as reader:
        if reader.reader_type in (ReaderType.SIDD, ReaderType.TIFF):
            return derived_slice(reader, orientation, index, scaling)

        source = SourceContext.from_reader(reader)
        metadata = source.metadata
        height, width = source.height, source.width
        is_horizontal = orientation == "horizontal"
        line_count, sample_count = (
            (height, width) if is_horizontal else (width, height)
        )

        if index < 0 or index >= line_count:
            raise ValueError("Slice index is outside the image")

        step = max(1, math.ceil(sample_count / SLICE_MAX_SAMPLES))
        selected_line = slice(index, index + 1)
        if is_horizontal:
            rows, columns = selected_line, slice(0, width, step)
        else:
            rows, columns = slice(0, height, step), selected_line

        samples = reader.read(rows, columns, index=0, squeeze=False)
        values = scale_samples(
            samples,
            metadata,
            range(*rows.indices(height)),
            range(*columns.indices(width)),
            scaling,
        ).reshape(-1)

        is_signal_matrix = reader.reader_type in (
            ReaderType.CPHD,
            ReaderType.CRSD,
        )
        if is_signal_matrix:
            position_label = (
                "Sample (pixel)" if is_horizontal else "Vector (pixel)"
            )
        else:
            position_label = (
                "Column (pixel)" if is_horizontal else "Row (pixel)"
            )

        slice_axis = getattr(reader, "slice_axis", None)
        axis = slice_axis(orientation, index) if slice_axis else None
        return {
            **({"positionAxis": axis} if axis is not None else {}),
            "points": [
                {
                    "position": int(position),
                    "value": float(value) if np.isfinite(value) else None,
                }
                for position, value in zip(range(0, sample_count, step), values)
            ],
            "positionLabel": position_label,
            "valueLabel": SCALING_LABELS[scaling],
        }
