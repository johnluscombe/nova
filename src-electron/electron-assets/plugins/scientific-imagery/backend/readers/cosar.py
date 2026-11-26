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
COSAR_ANNOTATION_LINES: Final = 4
COSAR_ITEM_BYTES: Final = 4
COSAR_RANGE_PREFIX_BYTES: Final = 8
COSAR_FIRST_VALID_AZIMUTH_LINE: Final = 2
COSAR_LAST_VALID_AZIMUTH_LINE: Final = 3


def valid_spans(first: np.ndarray, last: np.ndarray, size: int) -> np.ndarray:
    """Validate one-based inclusive spans, treating zero/filler annotations as invalid.

    Args:
        first: First valid sample indices.
        last: Last valid sample indices.
        size: Number of source samples in this dimension.
    """

    empty = (
        (first == 0)
        | (last == 0)
        | (first == COSAR_FILLER)
        | (last == COSAR_FILLER)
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
                total_lines,
                magic,
                self.version,
                _oversample,
                self.scaling_rate,
            ) = COSAR_HEADER.unpack(header)

            if magic != b"CSAR" or self.version not in (1, 2):
                raise ValueError(
                    "Expected COSAR version 1 or 2 complex samples"
                )

            minimum_record_size = max(
                COSAR_HEADER.size, (self.width + 2) * COSAR_ITEM_BYTES
            )
            if (
                min(self.width, self.height) <= 0
                or self.record_size < minimum_record_size
            ):
                raise ValueError(
                    "Invalid COSAR dimensions or single-burst layout"
                )

            # BIB can be filler for Stripmap products. RTNB × TNL describes the file.
            expected_lines = self.height + COSAR_ANNOTATION_LINES
            expected_file_size = self.record_size * expected_lines
            self.source.seek(0, 2)
            file_size = self.source.tell()

            if file_size < expected_file_size:
                raise ValueError("Truncated COSAR measurement")
            if file_size != expected_file_size or total_lines != expected_lines:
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

        self.source.seek(
            line * self.record_size
            + COSAR_RANGE_PREFIX_BYTES
            + left * COSAR_ITEM_BYTES
        )
        byte_count = (right - left) * COSAR_ITEM_BYTES
        raw = self.source.read(byte_count)
        if len(raw) != byte_count:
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

        row_start, row_stop, row_step = rows.indices(self.height)
        column_start, column_stop, column_step = columns.indices(self.width)
        if row_step <= 0 or column_step <= 0 or index != 0:
            raise ValueError(
                "COSAR reads require positive strides and image index zero"
            )

        source_rows = range(row_start, row_stop, row_step)
        source_columns = range(column_start, column_stop, column_step)
        invalid_sample = complex(np.nan, np.nan)
        result = np.full(
            (len(source_rows), len(source_columns)),
            invalid_sample,
            dtype=np.complex128,
        )

        for left in range(column_start, column_stop, COSAR_BLOCK_COLUMNS):
            right = min(column_stop, left + COSAR_BLOCK_COLUMNS)
            first_column = (
                column_start
                + ((left - column_start + column_step - 1) // column_step)
                * column_step
            )
            if first_column >= right:
                continue

            # Annotation and image columns must use the identical source stride.
            selection = slice(first_column - left, None, column_step)
            first_valid_azimuth = self.annotation(
                COSAR_FIRST_VALID_AZIMUTH_LINE, left, right
            )[selection]
            last_valid_azimuth = self.annotation(
                COSAR_LAST_VALID_AZIMUTH_LINE, left, right
            )[selection]
            azimuth_span_valid = valid_spans(
                first_valid_azimuth, last_valid_azimuth, self.height
            )
            source_indices = np.arange(first_column, right, column_step) + 1
            output_column = (first_column - column_start) // column_step

            for output_row, source_row in enumerate(source_rows):
                line_offset = (
                    source_row + COSAR_ANNOTATION_LINES
                ) * self.record_size
                first_valid_range, last_valid_range, range_span_valid = (
                    self._range_validity(line_offset)
                )
                values = self._sample_block(line_offset, left, right, selection)

                # COSAR annotations use one-based, inclusive bounds in both directions.
                valid = (
                    range_span_valid
                    & (source_indices >= first_valid_range)
                    & (source_indices <= last_valid_range)
                    & azimuth_span_valid
                    & (source_row + 1 >= first_valid_azimuth)
                    & (source_row + 1 <= last_valid_azimuth)
                )
                result[
                    output_row, output_column : output_column + len(values)
                ] = np.where(valid, values, invalid_sample)

        return result

    def _range_validity(self, line_offset: int) -> tuple[int, int, np.bool_]:
        """Read and validate the inclusive range bounds of one source line.

        Args:
            line_offset: Byte offset of the line's range annotation prefix.
        """

        self.source.seek(line_offset)
        header = self.source.read(COSAR_RANGE_PREFIX_BYTES)
        if len(header) != COSAR_RANGE_PREFIX_BYTES:
            raise ValueError("Truncated COSAR range annotation")

        first_valid, last_valid = struct.unpack(">2I", header)
        span_valid = valid_spans(
            np.asarray([first_valid]), np.asarray([last_valid]), self.width
        )[0]

        return first_valid, last_valid, span_valid

    def _sample_block(
        self, line_offset: int, left: int, right: int, selection: slice
    ) -> Samples:
        """Decode a bounded I/Q block using the caller's exact column selection.

        Args:
            line_offset: Byte offset of the source line including its annotations.
            left: Inclusive zero-based range column of the block.
            right: Exclusive zero-based range column of the block.
            selection: Strided column selection relative to the decoded block.
        """

        self.source.seek(
            line_offset + COSAR_RANGE_PREFIX_BYTES + left * COSAR_ITEM_BYTES
        )
        byte_count = (right - left) * COSAR_ITEM_BYTES
        raw = self.source.read(byte_count)
        if len(raw) != byte_count:
            raise ValueError("Truncated COSAR source samples")

        components = (
            np.frombuffer(raw, dtype=self.dtype)
            .reshape(-1, 2)[selection]
            .astype(np.float64)
        )

        return components[:, 0] + 1j * components[:, 1]

    def close(self) -> None:
        """Release the local measurement handle."""

        self.source.close()
