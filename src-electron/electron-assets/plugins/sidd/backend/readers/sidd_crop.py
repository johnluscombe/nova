"""Native planar SIDD crop and projection metadata updates."""

from __future__ import annotations
from typing import TYPE_CHECKING
import numpy as np

if TYPE_CHECKING:
    from contracts import Reader, PathInput, FloatArray, Samples, DecodeGuard
from ribbon.edit.crop import clip_polygon, COPY_BLOCK_BYTES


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
