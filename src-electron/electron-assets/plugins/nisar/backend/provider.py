"""nisar family detection and source-reader registration."""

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

    from readers.nisar import local, scalar
    import h5py

    with h5py.File(file_path, "r") as source:
        return any(
            isinstance(
                group := local(source, f"science/{instrument}/identification"),
                h5py.Group,
            )
            and scalar(group, "missionId") == "NISAR"
            for instrument in ("LSAR", "SSAR")
        )


def open_reader(file_path: PathInput, band: int, max_pixels: int) -> Reader:
    """Open the selected family measurement using shared source contracts.

    Args:
        file_path: Local source product or main annotation.
        band: One-based source measurement selector.
        max_pixels: Source pixel limit; zero disables the limit.
    """

    from readers.nisar import NisarReader

    from source_adapter import SourceAdapter

    reader = NisarReader(file_path, band)
    return SourceAdapter(
        reader,
        sample_kind="detected" if reader.reader_type == "TIFF" else "complex",
    )
