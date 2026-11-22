"""PNG encoding shared by scientific preview renderers."""

import struct
import zlib


def png_preview(pixels):
    """Encode an 8-bit grayscale, RGB, or RGBA array as PNG bytes without Pillow."""

    height, width = pixels.shape[:2]
    color_type = (6 if pixels.shape[-1] == 4 else 2) if pixels.ndim == 3 else 0

    def chunk(kind, payload):
        """Encode one PNG chunk with its length and CRC checksum."""

        return (
            struct.pack(">I", len(payload))
            + kind
            + payload
            + struct.pack(">I", zlib.crc32(kind + payload) & 0xFFFFFFFF)
        )

    scanlines = b"".join(b"\x00" + row.tobytes() for row in pixels)

    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(scanlines))
        + chunk(b"IEND", b"")
    )
