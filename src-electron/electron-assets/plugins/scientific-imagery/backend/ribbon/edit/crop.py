"""Lossless rectangular crops of source SICD, SIDD, and TIFF pixels."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path
from typing import TYPE_CHECKING, Final

import numpy as np
from enums import ReaderType
from readers import reader_session

if TYPE_CHECKING:
    from contracts import (
        DecodeGuard,
        FloatArray,
        JsonObject,
        PathInput,
        Reader,
        ReaderFactory,
        Samples,
    )


SCIENTIFIC_CROP_EXTENSIONS: Final[dict[str, str]] = {
    ReaderType.SICD: ".sicd",
    ReaderType.SIDD: ".sidd",
    ReaderType.TIFF: ".tiff",
}
COPY_BLOCK_BYTES: Final = 8 * 1024 * 1024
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


def crop_sidd(
    reader: Reader,
    output: PathInput,
    left: int,
    top: int,
    width: int,
    height: int,
) -> None:
    """Write a planar SIDD chip while updating reference pixels, time polynomial, and footprint.

    Detected samples are copied in bounded blocks. Valid-data vertices remain clipped
    to the selected source rectangle, and adjusted metadata must pass schema validation.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        output: Destination path for the generated file.
        left: Inclusive left source-pixel edge.
        top: Inclusive top source-pixel edge.
        width: Source or output column count.
        height: Source or output row count.
    """

    from sarpy.geometry.geocoords import ecf_to_geodetic
    from sarpy.io.product.sidd import SIDDWriter

    original = reader.sidd_meta[0]
    metadata = original.copy()
    measurement = metadata.Measurement
    plane = measurement.PlaneProjection

    if plane is None:
        raise ValueError(
            "SIDD cropping currently requires a plane-projected product"
        )

    # Geolocate directly on the source product's own image plane.
    source_plane = original.Measurement.PlaneProjection

    def geolocate(points: Samples) -> FloatArray:
        """Map original row/column coordinates through the product plane to latitude/longitude.

        Args:
            points: Coordinates to transform or clip.
        """

        offsets = (
            np.asarray(points) - source_plane.ReferencePoint.Point.get_array()
        )
        earth_fixed_coordinates = (
            source_plane.ReferencePoint.ECEF.get_array()
            + offsets[:, 0, None]
            * source_plane.SampleSpacing.Row
            * source_plane.ProductPlane.RowUnitVector.get_array()
            + offsets[:, 1, None]
            * source_plane.SampleSpacing.Col
            * source_plane.ProductPlane.ColUnitVector.get_array()
        )

        return ecf_to_geodetic(earth_fixed_coordinates)[:, :2]

    corners = np.array(
        [
            [top, left],
            [top, left + width - 1],
            [top + height - 1, left + width - 1],
            [top + height - 1, left],
        ]
    )
    geo_corners = geolocate(corners)
    measurement.PixelFootprint.Row, measurement.PixelFootprint.Col = (
        height,
        width,
    )
    plane.ReferencePoint.Point.Row -= top
    plane.ReferencePoint.Point.Col -= left
    plane.TimeCOAPoly = plane.TimeCOAPoly.shift(
        t1_shift=-top, t2_shift=-left, return_poly=False
    )

    if getattr(measurement, "ValidData", None) is not None:
        valid_vertices = clip_polygon(
            original.Measurement.ValidData.get_array(dtype=np.float64),
            left,
            top,
            left + width - 1,
            top + height - 1,
        )

        if len(valid_vertices) < 3:
            raise ValueError("Crop contains no valid SIDD image region")

        measurement.ValidData = valid_vertices - [top, left]

    if getattr(metadata, "GeoData", None) is not None:
        metadata.GeoData.ImageCorners = geo_corners
        has_valid_polygon = getattr(measurement, "ValidData", None) is not None
        metadata.GeoData.ValidData = (
            geolocate(valid_vertices) if has_valid_polygon else geo_corners
        )
    else:
        metadata.GeographicAndTarget.GeographicCoverage.Footprint = geo_corners

    # Old downstream pixel-processing records no longer describe this chip.
    if hasattr(metadata, "DownstreamReprocessing"):
        metadata.DownstreamReprocessing = None

    from sarpy.io.product.sidd_schema import get_schema_path
    from sarpy.io.xml.base import validate_xml_from_string

    schema_urn = metadata.get_des_details()["DESSHTN"]

    if not validate_xml_from_string(
        metadata.to_xml_bytes(), get_schema_path(schema_urn)
    ):
        raise ValueError("Cropped SIDD metadata failed XML schema validation")

    with SIDDWriter(str(output), metadata) as writer:
        rows_per_block = max(1, (COPY_BLOCK_BYTES) // (width * 8))

        for row in range(0, height, rows_per_block):
            stop = min(height, row + rows_per_block)
            data = reader.read(
                slice(top + row, top + stop),
                slice(left, left + width),
                index=0,
                squeeze=False,
            )
            writer.write_chip(data, start_indices=(row, 0), index=0)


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
        image.save(output, format=ReaderType.TIFF, tiffinfo=tags)


def crop_image(
    file_path: PathInput,
    directory: PathInput,
    selection: object,
    open_reader: ReaderFactory,
    tiff_guard: DecodeGuard,
) -> JsonObject:
    """Create a lossless source-pixel SICD, planar SIDD, or TIFF crop in the assigned directory.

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
        from readers.palsar import PalsarReader

        if isinstance(reader, PalsarReader):
            raise ValueError(
                "Native PALSAR CEOS cropping is not supported; export a display raster instead"
            )

        if type(reader).__name__ == "UavsarReader":
            raise ValueError(
                "Native UAVSAR cropping is not supported; export a display raster instead"
            )

        if reader.reader_type == ReaderType.NISAR:
            raise ValueError(
                "Native NISAR cropping is not supported; export a display raster instead"
            )

        height, width = reader.get_data_size_as_tuple()[0]
        left, top, crop_width, crop_height = validate_crop(
            selection, width, height
        )
        reader_type = reader.reader_type
        extension = SCIENTIFIC_CROP_EXTENSIONS.get(reader_type)

        if extension is None:
            raise ValueError(
                "Cropping currently supports formed images, not CPHD phase history"
            )

        output = Path(directory) / (Path(file_path).stem + "-crop" + extension)

        with tempfile.TemporaryDirectory(
            prefix=".nova-crop-", dir=directory
        ) as temporary:
            generated = Path(temporary) / ("crop" + extension)

            if reader_type == ReaderType.SICD:
                from sarpy.utils.chip_sicd import create_chip

                create_chip(
                    reader,
                    temporary,
                    output_file=generated.name,
                    row_limits=(top, top + crop_height),
                    col_limits=(left, left + crop_width),
                    preserve_nitf_information=True,
                )
            elif reader_type == ReaderType.SIDD:
                crop_sidd(reader, generated, left, top, crop_width, crop_height)
            else:
                crop_tiff(
                    reader,
                    generated,
                    left,
                    top,
                    crop_width,
                    crop_height,
                    tiff_guard,
                )

            os.link(generated, output)

        return {"path": str(output)}
