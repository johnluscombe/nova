"""TIFF crop encoding and GeoTIFF reference updates."""

from __future__ import annotations
from typing import TYPE_CHECKING
import numpy as np

if TYPE_CHECKING:
    from contracts import Reader, PathInput, FloatArray, Samples, DecodeGuard
from typing import Final

TIFF_TAG_MODEL_TIEPOINT: Final = 33922
TIFF_TAG_MODEL_TRANSFORMATION: Final = 34264
TIFF_CROP_PRESERVED_TAGS: Final = (
    270,
    274,
    33550,
    TIFF_TAG_MODEL_TIEPOINT,
    TIFF_TAG_MODEL_TRANSFORMATION,
    34735,
    34736,
    34737,
)
GEOTIFF_TIEPOINT_COMPONENTS: Final = 6


def crop_tiff(
    reader: Reader,
    output: PathInput,
    left: int,
    top: int,
    width: int,
    height: int,
    guard: DecodeGuard,
) -> None:
    """Crop first-page TIFF pixels and shift supported GeoTIFF raster-to-model references.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        output: Destination path for the generated file.
        left: Inclusive left source-pixel edge.
        top: Inclusive top source-pixel edge.
        width: Source or output column count.
        height: Source or output row count.
        guard: Context-manager factory controlling TIFF decoder limits.
    """

    if hasattr(reader, "crop"):
        reader.crop(output, left, top, width, height)
        return

    from PIL.TiffImagePlugin import ImageFileDirectory_v2

    tags = ImageFileDirectory_v2()
    source = reader.image.tag_v2

    for key in TIFF_CROP_PRESERVED_TAGS:
        if key in source:
            tags[key] = source[key]

    if TIFF_TAG_MODEL_TIEPOINT in tags:
        ties = list(tags[TIFF_TAG_MODEL_TIEPOINT])

        for index in range(0, len(ties), GEOTIFF_TIEPOINT_COMPONENTS):
            ties[index] -= left
            ties[index + 1] -= top

        tags[TIFF_TAG_MODEL_TIEPOINT] = tuple(ties)

    if TIFF_TAG_MODEL_TRANSFORMATION in tags:
        matrix = (
            np.asarray(tags[TIFF_TAG_MODEL_TRANSFORMATION], dtype=float)
            .reshape(4, 4)
            .copy()
        )
        matrix[:, 3] += matrix[:, 0] * left + matrix[:, 1] * top
        tags[TIFF_TAG_MODEL_TRANSFORMATION] = tuple(matrix.reshape(-1))

    with (
        guard(),
        reader.image.crop((left, top, left + width, top + height)) as image,
    ):
        image.save(output, format="TIFF", tiffinfo=tags)
