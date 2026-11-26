"""Bounded COSAR v1 integer/v2 half-float I/Q reads with validity annotations.

The four annotation lines and two per-line range validity fields follow DLR
TX-GS-DD-3307 section 4.2. Invalid samples are represented as NaN, never as DN zero.
"""

from __future__ import annotations

import struct
from typing import TYPE_CHECKING, Final

import numpy as np

if TYPE_CHECKING:
    from contracts import PathInput, Samples


COSAR_HEADER: Final = struct.Struct(">7I4sIId")
COSAR_FILLER: Final = 0x7F7F7F7F
COSAR_BLOCK_COLUMNS: Final = 65536


def valid_spans(first: np.ndarray, last: np.ndarray, size: int) -> np.ndarray:
    """Validate one-based inclusive spans, treating zero/filler annotations as invalid.

    Args:
        first: First valid sample indices.
        last: Last valid sample indices.
        size: Number of source samples in this dimension.
    """

    empty = (
        (first == 0) | (last == 0) | (first == COSAR_FILLER) | (last == COSAR_FILLER)
    )
    malformed = ~empty & ((first < 1) | (last > size) | (first > last))
    if np.any(malformed):
        raise ValueError("Invalid COSAR sample validity annotations")
    return ~empty


class CosarSamples:
    """Own one local single-burst COSAR source in its stored azimuth-row order."""

    def __init__(self, file_path: PathInput, max_pixels: int) -> None:
        """Validate the header, file length, layout and source-pixel limit.

        Args:
            file_path: Local COSAR binary measurement.
            max_pixels: Maximum source pixels; zero disables the limit.
        """

        self.source = open(file_path, "rb")
        try:
            header = self.source.read(COSAR_HEADER.size)
            if len(header) != COSAR_HEADER.size:
                raise ValueError("Truncated COSAR header")
            (
                _burst_bytes,
                self.range_index,
                self.width,
                self.height,
                _burst_index,
                self.record_size,
                lines,
                magic,
                self.version,
                _oversample,
                self.scaling_rate,
            ) = COSAR_HEADER.unpack(header)
            if magic != b"CSAR" or self.version not in (1, 2):
                raise ValueError("Expected COSAR version 1 or 2 complex samples")
            if min(self.width, self.height) <= 0 or self.record_size < max(
                COSAR_HEADER.size, (self.width + 2) * 4
            ):
                raise ValueError("Invalid COSAR dimensions or single-burst layout")
            expected = self.record_size * (self.height + 4)
            self.source.seek(0, 2)
            if self.source.tell() < expected:
                raise ValueError("Truncated COSAR measurement")
            if self.source.tell() != expected or lines != self.height + 4:
                raise ValueError(
                    "COSAR multi-burst or inconsistent record layouts are not supported"
                )
            if max_pixels and self.height * self.width > max_pixels:
                raise ValueError("TerraSAR-X SSC exceeds maxTiffPixels")
            self.dtype = np.dtype(">i2" if self.version == 1 else ">f2")
        except Exception:
            self.close()
            raise

    def annotation(self, line: int, left: int, right: int) -> np.ndarray:
        """Read only the requested columns of one azimuth annotation line.

        Args:
            line: Annotation line index, one for ASRI, two for ASFV, three for ASLV.
            left: Inclusive zero-based range column.
            right: Exclusive zero-based range column.
        """

        self.source.seek(line * self.record_size + 8 + left * 4)
        raw = self.source.read((right - left) * 4)
        if len(raw) != (right - left) * 4:
            raise ValueError("Truncated COSAR annotation")
        return np.frombuffer(raw, dtype=">u4")

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact strided source samples and combine both validity dimensions.

        Args:
            rows: Source azimuth row slice with a positive stride.
            columns: Source range column slice with a positive stride.
            index: Image index; the selected measurement is always index zero.
            squeeze: Whether singleton dimensions may be removed; output stays two-dimensional.
        """

        r0, r1, rs = rows.indices(self.height)
        c0, c1, cs = columns.indices(self.width)
        if rs <= 0 or cs <= 0 or index != 0:
            raise ValueError(
                "COSAR reads require positive strides and image index zero"
            )
        result = np.full(
            (len(range(r0, r1, rs)), len(range(c0, c1, cs))),
            complex(np.nan, np.nan),
            dtype=np.complex128,
        )
        for left in range(c0, c1, COSAR_BLOCK_COLUMNS):
            right = min(c1, left + COSAR_BLOCK_COLUMNS)
            first = c0 + ((left - c0 + cs - 1) // cs) * cs
            if first >= right:
                continue
            selection = slice(first - left, None, cs)
            af, al = (
                self.annotation(2, left, right)[selection],
                self.annotation(3, left, right)[selection],
            )
            azimuth_valid = valid_spans(af, al, self.height)
            indices = np.arange(first, right, cs) + 1
            target = (first - c0) // cs
            for out, row in enumerate(range(r0, r1, rs)):
                start = (row + 4) * self.record_size
                self.source.seek(start)
                header = self.source.read(8)
                if len(header) != 8:
                    raise ValueError("Truncated COSAR range annotation")
                rf, rl = struct.unpack(">2I", header)
                span = valid_spans(np.asarray([rf]), np.asarray([rl]), self.width)[0]
                self.source.seek(start + 8 + left * 4)
                raw = self.source.read((right - left) * 4)
                if len(raw) != (right - left) * 4:
                    raise ValueError("Truncated COSAR source samples")
                parts = (
                    np.frombuffer(raw, dtype=self.dtype)
                    .reshape(-1, 2)[selection]
                    .astype(np.float64)
                )
                values = parts[:, 0] + 1j * parts[:, 1]
                valid = (
                    span
                    & (indices >= rf)
                    & (indices <= rl)
                    & azimuth_valid
                    & (row + 1 >= af)
                    & (row + 1 <= al)
                )
                result[out, target : target + len(values)] = np.where(
                    valid, values, complex(np.nan, np.nan)
                )
        return result

    def close(self) -> None:
        """Release the local measurement handle."""

        self.source.close()
