"""SIDD-in-NITF access and detected-product metadata and coordinate mappings."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

from ribbon.edit.scaling import valid_spacing

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        Metadata,
        PathInput,
        Reader,
        ScientificMetadata,
    )


def sidd_metadata(metadata: ScientificMetadata) -> Metadata:
    """Extract readable SIDD product, classification, pixel-type, and spacing fields.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    fields = {
        "Product": "ProductCreation.ProductName",
        "Product class": "ProductCreation.ProductClass",
        "Classification": "ProductCreation.Classification.classification",
        "Pixel type": "Display.PixelType",
        "Row spacing (m)": "Measurement.PlaneProjection.SampleSpacing.Row",
        "Column spacing (m)": "Measurement.PlaneProjection.SampleSpacing.Col",
        "Projection": "Measurement.ProjectionType",
    }
    result = {"Format": "SIDD / NITF", "Image selection": "First derived image"}

    for label, field in fields.items():
        value = metadata

        for part in field.split("."):
            value = getattr(value, part, None)

        if value is not None:
            result[label] = str(value)

    collections = getattr(
        getattr(metadata, "ExploitationFeatures", None), "Collections", None
    )

    if collections:
        information = getattr(collections[0], "Information", None)

        for label, field in (
            ("Sensor", "SensorName"),
            ("Collection time (UTC)", "CollectionDateTime"),
            ("Duration (seconds)", "CollectionDuration"),
        ):
            value = getattr(information, field, None)

            if value is not None:
                result[label] = str(value)

    return result


def sidd_axes(metadata: ScientificMetadata) -> ImageAxes | None:
    """Derive meter axes from a planar SIDD reference pixel and sample spacing.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    measurement = getattr(metadata, "Measurement", None)
    plane = getattr(measurement, "PlaneProjection", None)
    spacing = getattr(plane, "SampleSpacing", None)
    reference = getattr(getattr(plane, "ReferencePoint", None), "Point", None)

    if spacing is None or reference is None:
        return None

    axes = {}

    for key, direction in (("row", "Row"), ("column", "Col")):
        step, center = (
            getattr(spacing, direction, None),
            getattr(reference, direction, None),
        )

        if (
            not valid_spacing(step)
            or center is None
            or not math.isfinite(center)
        ):
            return None

        axes[key] = {
            "label": "Row distance" if key == "row" else "Column distance",
            "unit": "m",
            "origin": -center * step,
            "spacing": step,
        }

    return axes


def read_details(file_path: PathInput) -> ScientificMetadata:
    """Probe NITF for SIDD metadata before choosing the detected-image reader.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    from sarpy.io.product.sidd import SIDDDetails

    return SIDDDetails(file_path)


def open_reader(details: ScientificMetadata) -> Reader:
    """Open detected samples after SIDD metadata has been identified successfully.

    Args:
        details: Parsed source container details.
    """

    from sarpy.io.product.sidd import SIDDReader

    return SIDDReader(details)
