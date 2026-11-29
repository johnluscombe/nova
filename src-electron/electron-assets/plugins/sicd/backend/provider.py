"""sicd family detection and source-reader registration."""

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

    if Path(file_path).suffix.lower() not in (".sicd", ".nitf", ".ntf"):
        return False
    from sarpy.io.product.sidd import SIDDDetails
    from sarpy.io.general.base import SarpyIOError

    try:
        SIDDDetails(file_path)
        return False
    except (SarpyIOError, ValueError):
        return True


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers import sicd

    from source_adapter import SourceAdapter

    reader = sicd.open_reader(file_path)
    from readers.sicd import image_metadata, image_axes
    from readers.sicd_calibration import Calibration

    metadata = reader.get_sicds_as_tuple()[0]
    from sarpy.utils.chip_sicd import create_chip

    def write_crop(
        output: PathInput, left: int, top: int, width: int, height: int
    ) -> None:
        """Write a SICD chip using the original reader and preserved NITF metadata.

        Args:
            output: Assigned temporary output file.
            left: First source column.
            top: First source row.
            width: Selected column count.
            height: Selected row count.
        """
        create_chip(
            reader,
            str(Path(output).parent),
            output_file=Path(output).name,
            row_limits=(top, top + height),
            col_limits=(left, left + width),
            preserve_nitf_information=True,
        )

    return SourceAdapter(
        reader,
        metadata=lambda: image_metadata(metadata),
        axes=lambda: image_axes(metadata),
        calibration=Calibration(metadata),
        crop_extension=".sicd",
        crop=write_crop,
    )


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    from sarpy.io.complex.sicd import SICDDetails
    from metadata_json import document

    details = SICDDetails(file_path)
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
