"""Bounded decoding of lossless CPHD channel streams into temporary sample storage."""

from __future__ import annotations

import bz2
import lzma
import tempfile
import zlib
from typing import TYPE_CHECKING, BinaryIO, Protocol

if TYPE_CHECKING:
    from contracts import PathInput

# Bound both compressed input and expanded output buffers independently of channel size.
DECODE_BLOCK_BYTES = 1024 * 1024
LZMA_MEMORY_LIMIT = 256 * 1024 * 1024


class SignalDecoder(Protocol):
    """Common incremental interface implemented by Python's lossless codecs."""

    eof: bool
    unused_data: bytes

    def decompress(self, data: bytes, max_length: int) -> bytes:
        """Decode at most a bounded number of bytes from the supplied input.

        Args:
            data: Next compressed input block, or empty bytes to drain buffered input.
            max_length: Maximum returned output size for this call.
        """
        ...


def signal_decoder(identifier: str) -> SignalDecoder:
    """Create a decoder for an explicitly named, single lossless stream.

    Args:
        identifier: Product-defined SignalCompressionID; aliases are case insensitive.
    """
    codec = identifier.strip().upper()
    if codec in ("GZIP", "GZ"):
        return zlib.decompressobj(16 + zlib.MAX_WBITS)
    if codec == "ZLIB":
        return zlib.decompressobj(zlib.MAX_WBITS)
    if codec in ("DEFLATE", "RAW-DEFLATE"):
        return zlib.decompressobj(-zlib.MAX_WBITS)
    if codec in ("BZIP2", "BZ2"):
        return bz2.BZ2Decompressor()
    if codec in ("XZ", "LZMA"):
        return lzma.LZMADecompressor(memlimit=LZMA_MEMORY_LIMIT)
    raise ValueError(
        f"Unsupported CPHD SignalCompressionID {identifier!r}. "
        "Supported lossless streams: GZIP, ZLIB, DEFLATE (raw), BZIP2, XZ/LZMA. "
        "Vendor encodings require a matching decoder."
    )


def decompress_signal(
    file_path: PathInput,
    offset: int,
    compressed_size: int,
    expected_size: int,
    identifier: str,
) -> BinaryIO:
    """Expand exactly one channel, refusing truncated, trailing, or oversized data.

    The returned file is owned by the caller and removed when closed. Output is
    streamed to disk so opening a large channel does not require its full RAM size.

    Args:
        file_path: Read-only CPHD source path.
        offset: Absolute byte offset of the selected compressed channel.
        compressed_size: Declared compressed byte count for that channel.
        expected_size: Exact byte count implied by its dimensions and I/Q format.
        identifier: Product's explicit lossless compression identifier.
    """
    decoder = signal_decoder(identifier)
    if offset < 0 or compressed_size < 1 or expected_size < 1:
        raise ValueError("Invalid CPHD compressed signal dimensions or offsets")

    output = tempfile.TemporaryFile(prefix="nova-cphd-", suffix=".iq")
    try:
        with open(file_path, "rb") as source:
            source.seek(offset)
            remaining = compressed_size
            written = 0
            pending = b""
            while not decoder.eof:
                # zlib returns unconsumed input; bz2/lzma retain it internally.
                needs_input = getattr(decoder, "needs_input", True)
                if not pending and needs_input:
                    if remaining == 0:
                        raise ValueError(
                            "Truncated CPHD compressed signal stream"
                        )
                    pending = source.read(min(DECODE_BLOCK_BYTES, remaining))
                    if not pending:
                        raise ValueError(
                            "Truncated CPHD compressed signal block"
                        )
                    remaining -= len(pending)
                block = decoder.decompress(
                    pending,
                    min(DECODE_BLOCK_BYTES, expected_size - written + 1),
                )
                pending = getattr(decoder, "unconsumed_tail", b"")
                written += len(block)
                if written > expected_size:
                    raise ValueError(
                        "CPHD decompressed signal exceeds declared sample size"
                    )
                output.write(block)
            if remaining or decoder.unused_data:
                raise ValueError(
                    "Trailing data in CPHD compressed signal stream"
                )
            if written != expected_size:
                raise ValueError(
                    "CPHD decompressed signal does not match declared sample size"
                )
        output.flush()
        output.seek(0)
        return output
    except BaseException:
        output.close()
        raise
