"""sidd family detection and source-reader registration."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from contracts import PathInput, Reader


def matches(file_path: PathInput) -> bool:
    """Recognize this family's identity without reading image sample arrays.

    Args:
        file_path: Local source product or main annotation.
    """

    if Path(file_path).suffix.lower() not in (".sidd", ".nitf", ".ntf"):
        return False
    from readers import sidd
    from sarpy.io.general.base import SarpyIOError

    try:
        sidd.read_details(file_path)
        return True
    except (SarpyIOError, ValueError):
        return False


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers import sidd

    from source_adapter import SourceAdapter

    reader = sidd.open_reader(sidd.read_details(file_path))
    from constants import DERIVED_INTENSITY_LABEL, RGB_LUMINANCE_LABEL

    metadata = reader.get_sidds_as_tuple()[0]

    def describe() -> dict:
        """Describe the selected derived image without changing selection policy."""
        result = sidd.sidd_metadata(metadata)
        result["Image selection"] = (
            f"First of {len(reader.get_sidds_as_tuple())} derived image(s)"
        )
        return result

    from readers.sidd_crop import crop_sidd

    return SourceAdapter(
        reader,
        sample_kind="detected",
        crop_extension=".sidd",
        crop=lambda output, left, top, width, height: crop_sidd(
            reader, output, left, top, width, height
        ),
        metadata=describe,
        axes=lambda: sidd.sidd_axes(metadata),
        value_label=RGB_LUMINANCE_LABEL
        if "RGB" in metadata.Display.PixelType
        else DERIVED_INTENSITY_LABEL,
    )


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    from sarpy.io.product.sidd import SIDDDetails
    from metadata_json import document

    details = SIDDDetails(file_path)
    try:
        extensions = []
        for i in range(len(details.des_segment_sizes)):
            payload = details.get_des_bytes(i)
            try:
                extensions.append(payload.decode("utf8"))
            except UnicodeDecodeError:
                extensions.append(payload)
        return document(
            {
                "NITF file header": details.nitf_header.to_json(),
                "Image headers": [
                    header.to_json() for header in details.img_headers
                ],
                "Data extensions": extensions,
            }
        )
    finally:
        details.close()
