"""SICD complex-image access, collection metadata, and source-coordinate axes."""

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


def image_metadata(metadata: ScientificMetadata) -> Metadata:
    """Extract SICD collection, image-formation, and radiometric context.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    fields = {
        "Collector": "CollectionInfo.CollectorName",
        "Collection": "CollectionInfo.CoreName",
        "Classification": "CollectionInfo.Classification",
        "Radar mode": "CollectionInfo.RadarMode.ModeType",
        "Collection time (UTC)": "Timeline.CollectStart",
        "Duration (seconds)": "Timeline.CollectDuration",
        "Pixel type": "ImageData.PixelType",
        "Image formation algorithm": "ImageFormation.ImageFormAlgo",
        "Image formation application": "ImageCreation.Application",
        "Image plane": "Grid.ImagePlane",
        "Grid type": "Grid.Type",
        "Row spacing (m)": "Grid.Row.SS",
        "Column spacing (m)": "Grid.Col.SS",
        "Polarization": "ImageFormation.TxRcvPolarizationProc",
        "Side of track": "SCPCOA.SideOfTrack",
        "Grazing angle (degrees)": "SCPCOA.GrazeAng",
    }
    result = {
        "Format": "SICD / NITF",
        "Preview": "Log magnitude, 1st–99th percentile stretch",
    }

    for label, field in fields.items():
        value = metadata

        for part in field.split("."):
            value = getattr(value, part, None)

        if value is not None:
            result[label] = str(value)

    return result


def image_axes(metadata: ScientificMetadata) -> ImageAxes | None:
    """Return SICD source-coordinate axes in meters using the actual grid directions.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    grid, image = (
        getattr(metadata, "Grid", None),
        getattr(metadata, "ImageData", None),
    )
    center = getattr(image, "SCPPixel", None)

    if grid is None or center is None:
        return None

    grid_type = getattr(grid, "Type", None)
    # Preserve the actual grid directions; arbitrary planes cannot be relabeled
    # as range/cross-range without resampling the image.
    labels = {
        "XRGYCR": ("Down-range", "Cross-range"),
        "RGAZIM": ("Down-range", "Cross-range (azimuth)"),
        "RGZERO": ("Down-range", "Cross-range (azimuth)"),
        "XCTYAT": ("Cross-track", "Along-track"),
    }.get(grid_type, ("Row distance", "Column distance"))
    axes = {}

    for key, direction, first, label in zip(
        ("row", "column"), ("Row", "Col"), ("FirstRow", "FirstCol"), labels
    ):
        spacing = getattr(getattr(grid, direction, None), "SS", None)
        offset, scp = (
            getattr(image, first, None),
            getattr(center, direction, None),
        )

        if not valid_spacing(spacing) or offset is None or scp is None:
            return None

        origin = (offset - scp) * spacing

        if not math.isfinite(origin):
            return None

        axes[key] = {
            "label": label,
            "unit": "m",
            "origin": origin,
            "spacing": spacing,
        }

    return axes


def open_reader(file_path: PathInput) -> Reader:
    """Open complex SICD samples and their embedded metadata through SarPy.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    from sarpy.io.complex.sicd import SICDReader

    return SICDReader(file_path)
