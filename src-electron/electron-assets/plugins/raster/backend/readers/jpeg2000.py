"""Nova presentation adapter for shared jpeg2000 source reading."""

from __future__ import annotations
from typing import Any
from scientific_io_raster import jpeg2000 as _source
from scientific_io_raster.jpeg2000 import EXTENSIONS as EXTENSIONS

JsonObject = dict[str, Any]


class Jpeg2000Reader(_source.Jpeg2000Reader):
    """Expose shared source operations through Nova's raster interface."""

    reader_type = "TIFF"

    def output_info(self) -> JsonObject:
        """Expose composite and source-band choices without losing native values."""
        names = [
            self.dataset.descriptions[index] or f"Band {index + 1}"
            for index in range(self.dataset.count)
        ]
        if self.has_composite:
            names.insert(0, "RGB composite")
        return {
            "sourceSelectorLabel": "JPEG 2000 view",
            "rasterBand": self.selection,
            "rasterBandCount": len(names),
            "rasterBandNames": names,
            "supportsNativeSave": len(self.dataset.files) == 1,
        }


def raw_metadata(file_path: str) -> dict[str, Any]:
    """Serialize shared JPEG 2000 source metadata for Nova's metadata viewer.

    Args:
        file_path: Local JPEG 2000 container or codestream.

    Returns:
        A formatted metadata document for the host viewer.
    """
    from metadata_json import document

    return document(_source.raw_metadata(file_path))
