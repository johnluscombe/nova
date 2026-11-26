"""Source header validation shared by image opening and processing."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING

from constants import (
    CPHD_SIGNATURE,
    CRSD_SIGNATURE,
    ENVI_EXTENSIONS,
    NITF_SIGNATURE,
    SAFE_MANIFEST_NAME,
    UAVSAR_EXTENSIONS,
)
from readers import NISAR_EXTENSIONS, TIFF_SIGNATURES
from readers.palsar import is_palsar_path
from readers.radarsat import is_radarsat_path
from readers.terrasar import is_terrasar_path

if TYPE_CHECKING:
    from contracts import (
        PathInput,
    )


def validate_image_source(file_path: PathInput) -> None:
    """Check the source header before invoking a scientific decoder.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    with open(file_path, "rb") as source:
        header = source.read(len(NITF_SIGNATURE))

        has_product_path = (
            is_radarsat_path(file_path)
            or is_terrasar_path(file_path)
            or is_palsar_path(file_path)
            or Path(file_path).name.lower() == SAFE_MANIFEST_NAME
            or Path(file_path).suffix.lower() in NISAR_EXTENSIONS
            or Path(file_path).suffix.lower()
            in (*UAVSAR_EXTENSIONS, *ENVI_EXTENSIONS)
        )

        if (
            not has_product_path
            and header != NITF_SIGNATURE
            and header[: len(CPHD_SIGNATURE)]
            not in (
                *TIFF_SIGNATURES,
                CPHD_SIGNATURE,
                CRSD_SIGNATURE,
            )
        ):
            raise ValueError(
                "Expected a SICD/SIDD NITF 2.1, CPHD, CRSD, or TIFF file"
            )
