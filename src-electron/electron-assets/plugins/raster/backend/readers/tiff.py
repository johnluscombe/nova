"""First-page TIFF source access, metadata, and configurable decode limits."""

from __future__ import annotations

import contextlib
from typing import TYPE_CHECKING, Final

from ..constants import FORMAT_TIFF

if TYPE_CHECKING:
    from collections.abc import Iterator

    from contracts import Metadata, PathInput, Samples


DEFAULT_SOURCE_PIXEL_LIMIT: Final = 1_000_000_000
MAX_METADATA_CHARACTERS: Final = 10_000


MAX_TIFF_PIXELS = DEFAULT_SOURCE_PIXEL_LIMIT


@contextlib.contextmanager
def tiff_decode_guard() -> Iterator[None]:
    """Temporarily disable Pillow's pixel-count heuristic after the plugin limit check.

    The previous Pillow setting is restored even when decoding raises an exception.
    """

    from PIL import Image

    previous_limit = Image.MAX_IMAGE_PIXELS

    try:
        Image.MAX_IMAGE_PIXELS = None
        yield
    finally:
        Image.MAX_IMAGE_PIXELS = previous_limit


class TiffReader:
    """Adapt first-page Pillow TIFF access to the common scientific reader interface."""

    sample_kind = "detected"

    reader_type = FORMAT_TIFF

    def __init__(
        self, file_path: PathInput, max_pixels: int | None = None
    ) -> None:
        """Open the first TIFF page and enforce the configured source-pixel limit.

        Args:
            file_path: Local source product path; the input is never overwritten.
            max_pixels: Maximum width × height; zero disables the source-pixel limit.
        """

        from PIL import Image

        limit = MAX_TIFF_PIXELS if max_pixels is None else max_pixels

        if not isinstance(limit, int) or isinstance(limit, bool) or limit < 0:
            raise ValueError("maxTiffPixels must be a nonnegative integer")

        # Read the TIFF header before applying our explicit per-plugin limit.
        # Restore Pillow's global guard before any other image can be opened.
        with tiff_decode_guard():
            self.image = Image.open(file_path)

        pixels = self.image.width * self.image.height

        if limit and pixels > limit:
            self.image.close()

            raise ValueError(
                f"TIFF has {pixels:,} pixels; maxTiffPixels is {limit:,}. Raise parameters.maxTiffPixels in plugin.json (0 disables the limit)."
            )

        if self.image.format != FORMAT_TIFF:
            self.image.close()

            raise ValueError("Expected a TIFF image")

        self.image.seek(0)

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return a SarPy-compatible tuple of (rows, columns) for the first TIFF page."""

        return ((self.image.height, self.image.width),)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read a first-page TIFF crop and apply the requested row and column strides.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        import numpy as np

        row_start, row_stop, row_step = rows.indices(self.image.height)
        col_start, col_stop, col_step = columns.indices(self.image.width)

        with (
            tiff_decode_guard(),
            self.image.crop((col_start, row_start, col_stop, row_stop)) as chip,
        ):
            has_palette_transparency = (
                chip.mode == "P" and "transparency" in self.image.info
            )
            mode = "RGBA" if has_palette_transparency else "RGB"

            if chip.mode in ("P", "CMYK", "YCbCr", "RGBX"):
                chip = chip.convert(mode)
            elif chip.mode == "1":
                chip = chip.convert("L")
            elif chip.mode == "LA":
                chip = chip.convert("RGBA")
            elif chip.mode not in (
                "L",
                "RGB",
                "RGBA",
                "I",
                "F",
                "I;16",
                "I;16B",
                "I;16L",
            ):
                raise ValueError(f"Unsupported TIFF pixel mode: {chip.mode}")

            return np.array(chip)[::row_step, ::col_step]

    def metadata(self) -> Metadata:
        """Return first-page TIFF dimensions, pixel mode, and available descriptive tags."""

        with tiff_decode_guard():
            result = {
                "Format": FORMAT_TIFF,
                "Pixel type": self.image.mode,
                "Image selection": f"First of {getattr(self.image, 'n_frames', 1)} page(s)",
            }

            for label, tag in (
                ("Compression", 259),
                ("Bits per sample", 258),
                ("Description", 270),
                ("Software", 305),
                ("Date/time", 306),
            ):
                value = self.image.tag_v2.get(tag)

                if value is not None:
                    result[label] = str(value)[:MAX_METADATA_CHARACTERS]

            return result

    def close(self) -> None:
        """Release the underlying Pillow image and its source file handle."""

        self.image.close()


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
