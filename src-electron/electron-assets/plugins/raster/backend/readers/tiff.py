"""Nova presentation adapter for shared tiff source reading."""

from __future__ import annotations
from typing import Any
from scientific_io_core.types import PathInput
from scientific_io_raster import tiff as _source
from scientific_io_raster.tiff import MAX_TIFF_PIXELS, tiff_decode_guard

JsonObject = dict[str, Any]


class TiffReader(_source.TiffReader):
    """Expose shared source operations through Nova's raster interface."""

    reader_type = "TIFF"

    def __init__(
        self, file_path: PathInput, max_pixels: int | None = None
    ) -> None:
        """Apply the host's configured decode bound to the shared reader.

        Args:
            file_path: Local TIFF container to open.
            max_pixels: Explicit source bound, or the host's current default.
        """
        super().__init__(
            file_path, MAX_TIFF_PIXELS if max_pixels is None else max_pixels
        )


def adapt_reader(reader: object) -> object:
    """Expose detected numerical samples and native TIFF cropping.

    Args:
        reader: Owned selected raster reader.
    """
    from source_adapter import SourceAdapter
    from .raster_crop import crop_tiff

    return SourceAdapter(
        reader,
        sample_kind="detected",
        crop_extension=".tiff",
        output_info=lambda: {
            **(reader.output_info() if hasattr(reader, "output_info") else {}),
            **(
                {
                    "rasterBand": reader.band,
                    "rasterBandCount": reader.dataset.count,
                }
                if hasattr(reader, "band")
                else {}
            ),
        },
        crop=lambda output, left, top, width, height: crop_tiff(
            reader, output, left, top, width, height, tiff_decode_guard
        ),
    )
