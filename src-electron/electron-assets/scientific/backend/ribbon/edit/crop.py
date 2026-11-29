"""Shared crop bounds, geometry, and atomic publication."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import TYPE_CHECKING, Final

import numpy as np
from readers import reader_session

if TYPE_CHECKING:
    from contracts import (
        DecodeGuard,
        FloatArray,
        JsonObject,
        PathInput,
        ReaderFactory,
        Samples,
    )


COPY_BLOCK_BYTES: Final = 8 * 1024 * 1024


def validate_crop(
    value: object, width: int, height: int
) -> tuple[int, int, int, int]:
    """Validate integer source-pixel edges and dimensions against the decoded image grid.

    Args:
        value: Value to validate or interpret.
        width: Source or output column count.
        height: Source or output row count.
    """

    if not isinstance(value, dict):
        raise ValueError("Invalid crop rectangle")

    keys = ("left", "top", "width", "height", "sourceWidth", "sourceHeight")

    if any(type(value.get(key)) is not int for key in keys):
        raise ValueError("Crop coordinates must be integer source pixels")

    left, top, crop_width, crop_height = (value[key] for key in keys[:4])

    if (
        min(left, top) < 0
        or min(crop_width, crop_height) < 1
        or left + crop_width > width
        or top + crop_height > height
        or value["sourceWidth"] != width
        or value["sourceHeight"] != height
    ):
        raise ValueError("Crop rectangle is outside the source image")

    return left, top, crop_width, crop_height


def clip_polygon(
    points: Samples, left: int, top: int, right: int, bottom: int
) -> FloatArray:
    """Clip row/column vertices to an inclusive rectangular source-coordinate boundary.

    Args:
        points: Coordinates to transform or clip.
        left: Inclusive left source-pixel edge.
        top: Inclusive top source-pixel edge.
        right: Exclusive right source-pixel edge.
        bottom: Exclusive bottom source-pixel edge.
    """

    result = [np.asarray(point, dtype=float) for point in points]

    for axis, boundary, is_lower_boundary in (
        (0, top, True),
        (0, bottom, False),
        (1, left, True),
        (1, right, False),
    ):
        previous, previous_vertices = result[-1] if result else None, result
        result = []

        for current in previous_vertices:
            is_inside = (
                current[axis] >= boundary
                if is_lower_boundary
                else current[axis] <= boundary
            )
            previous_inside = (
                previous[axis] >= boundary
                if is_lower_boundary
                else previous[axis] <= boundary
            )

            if is_inside != previous_inside:
                intersection_fraction = (boundary - previous[axis]) / (
                    current[axis] - previous[axis]
                )
                result.append(
                    previous + intersection_fraction * (current - previous)
                )

            if is_inside:
                result.append(current)

            previous = current

    return np.asarray(result)


def crop_image(
    file_path: PathInput,
    directory: PathInput,
    selection: object,
    open_reader: ReaderFactory,
    tiff_guard: DecodeGuard,
) -> JsonObject:
    """Create a native crop using the owning provider's writer.

    The original source is unchanged. A completed temporary product is published
    without overwrite, and the source reader is always closed.

    Args:
        file_path: Local source product path; the input is never overwritten.
        directory: Directory in which to publish the generated product.
        selection: One-based product layer or measurement index.
        open_reader: Factory opening a source reader that this operation must close.
        tiff_guard: Context-manager factory controlling TIFF decoder limits.
    """

    with reader_session(file_path, open_reader) as reader:
        extension = getattr(reader, "crop_extension", None)
        writer = getattr(reader, "write_crop", None)
        if not extension or not callable(writer):
            raise ValueError(
                getattr(
                    reader,
                    "crop_error",
                    "Native cropping is not supported for this source",
                )
            )

        height, width = reader.get_data_size_as_tuple()[0]
        left, top, crop_width, crop_height = validate_crop(
            selection, width, height
        )
        output = Path(directory) / (Path(file_path).stem + "-crop" + extension)

        with tempfile.TemporaryDirectory(
            prefix=".nova-crop-", dir=directory
        ) as temporary:
            generated = Path(temporary) / ("crop" + extension)

            writer(generated, left, top, crop_width, crop_height)

            os.link(generated, output)

        return {"path": str(output)}
