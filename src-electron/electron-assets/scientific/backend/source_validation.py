"""Source header validation shared by image opening and processing."""

from __future__ import annotations

from typing import TYPE_CHECKING

from readers.registry import has_family_claim

if TYPE_CHECKING:
    from contracts import (
        PathInput,
    )


def validate_image_source(file_path: PathInput) -> None:
    """Check the source header before invoking a scientific decoder.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    with open(file_path, "rb"):
        pass
    if not has_family_claim(file_path):
        raise ValueError(
            "No installed scientific product family recognizes this file"
        )
