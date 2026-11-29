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


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    import h5py
    from metadata_json import document

    result = {}
    with h5py.File(file_path, "r") as source:
        result["/"] = {"attributes": dict(source.attrs)}

        def visit(name: str, item: object) -> None:
            """Describe every object without reading large image arrays.

            Args:
                name: Original HDF5 object path.
                item: Source group or dataset.
            """
            entry = {"attributes": dict(item.attrs)}
            if isinstance(item, h5py.Dataset):
                entry.update(shape=item.shape, dtype=str(item.dtype))
                if item.ndim < 2 and item.size <= 10000:
                    entry["value"] = item[()]
                else:
                    entry["values"] = (
                        "Not loaded: image data or large array; shape, type, and attributes shown"
                    )
            result[name] = entry

        source.visititems(visit)
    return document(result)
