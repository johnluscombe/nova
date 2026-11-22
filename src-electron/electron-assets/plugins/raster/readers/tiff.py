"""First-page TIFF source access, metadata, and configurable decode limits."""

import contextlib

MAX_TIFF_PIXELS = 1_000_000_000


@contextlib.contextmanager
def tiff_decode_guard():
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

    reader_type = "TIFF"

    def __init__(self, file_path, max_pixels=None):
        """Open the first TIFF page and enforce the configured source-pixel limit."""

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

        if self.image.format != "TIFF":
            self.image.close()

            raise ValueError("Expected a TIFF image")

        self.image.seek(0)

    def get_data_size_as_tuple(self):
        """Return a SarPy-compatible tuple of (rows, columns) for the first TIFF page."""

        return ((self.image.height, self.image.width),)

    def read(self, rows, columns, index=0, squeeze=False):
        """Read a first-page TIFF crop and apply the requested row and column strides."""

        import numpy as np

        row_start, row_stop, row_step = rows.indices(self.image.height)
        col_start, col_stop, col_step = columns.indices(self.image.width)

        with (
            tiff_decode_guard(),
            self.image.crop((col_start, row_start, col_stop, row_stop)) as chip,
        ):
            mode = (
                "RGBA"
                if chip.mode == "P" and "transparency" in self.image.info
                else "RGB"
            )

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

    def metadata(self):
        """Return first-page TIFF dimensions, pixel mode, and available descriptive tags."""

        with tiff_decode_guard():
            result = {
                "Format": "TIFF",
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
                    result[label] = str(value)[:10000]

            return result

    def close(self):
        """Release the underlying Pillow image and its source file handle."""

        self.image.close()
