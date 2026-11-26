"""PNG encoding shared by scientific preview renderers."""

from __future__ import annotations

import struct
import zlib
from typing import TYPE_CHECKING, Final

from constants import (
    CRC32_MASK,
    PNG_BIT_DEPTH,
    PNG_COLOR_GRAYSCALE,
    PNG_COMPRESSION_DEFLATE,
    PNG_DATA_CHUNK,
    PNG_END_CHUNK,
    PNG_FILTER_ADAPTIVE,
    PNG_HEADER_CHUNK,
    PNG_HEADER_LAYOUT,
    PNG_INTERLACE_NONE,
    PNG_SIGNATURE,
    PNG_UINT32_LAYOUT,
)

if TYPE_CHECKING:
    from contracts import PixelArray


PNG_COLOR_RGB: Final = 2
PNG_COLOR_RGBA: Final = 6
RGBA_CHANNEL_COUNT: Final = 4


def png_preview(pixels: PixelArray) -> bytes:
    """Encode an 8-bit grayscale, RGB, or RGBA array as PNG bytes without Pillow.

    Args:
        pixels: Eight-bit grayscale, RGB, or RGBA display samples.
    """

    height, width = pixels.shape[:2]
    is_color_image = pixels.ndim == 3
    color_type = PNG_COLOR_GRAYSCALE
    if is_color_image:
        has_alpha = pixels.shape[-1] == RGBA_CHANNEL_COUNT
        color_type = PNG_COLOR_RGBA if has_alpha else PNG_COLOR_RGB

    def chunk(kind: bytes, payload: bytes) -> bytes:
        """Encode one PNG chunk with its length and CRC checksum.

        Args:
            kind: Four-byte PNG chunk identifier.
            payload: Binary PNG chunk payload.
        """

        return (
            struct.pack(PNG_UINT32_LAYOUT, len(payload))
            + kind
            + payload
            + struct.pack(
                PNG_UINT32_LAYOUT, zlib.crc32(kind + payload) & CRC32_MASK
            )
        )

    scanlines = b"".join(b"\x00" + row.tobytes() for row in pixels)

    return (
        PNG_SIGNATURE
        + chunk(
            PNG_HEADER_CHUNK,
            struct.pack(
                PNG_HEADER_LAYOUT,
                width,
                height,
                PNG_BIT_DEPTH,
                color_type,
                PNG_COMPRESSION_DEFLATE,
                PNG_FILTER_ADAPTIVE,
                PNG_INTERLACE_NONE,
            ),
        )
        + chunk(PNG_DATA_CHUNK, zlib.compress(scanlines))
        + chunk(PNG_END_CHUNK, b"")
    )
