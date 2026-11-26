"""Windowed JAXA ALOS PALSAR/PALSAR-2 CEOS Level 1.1 and 1.5 samples.

Offsets are one-based CEOS fields from JAXA's product format description,
Tables 3.3-3 and 3.3-13. No radiometric correction or geocoding is applied.
"""

from __future__ import annotations

import re
import struct
from pathlib import Path
from types import SimpleNamespace
from typing import TYPE_CHECKING, Final

import numpy as np
from enums import ReaderType

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        JsonObject,
        Metadata,
        PathInput,
        Samples,
        ScientificMetadata,
    )


NATIVE_NAME: Final = re.compile(
    r"^(?:VOL-|LED-|IMG-(?:HH|HV|VH|VV)-)((?:ALPSR|ALOS2).+)$", re.IGNORECASE
)
MAX_HEADER_BYTES: Final = 1024 * 1024
MAX_LEADER_RECORDS: Final = 256
CEOS_RECORD_HEADER: Final = struct.Struct(">I4BI")
IMAGE_DESCRIPTOR_BYTES: Final = 720
PALSAR_BLOCK_COLUMNS: Final = 65536
DATASET_SUMMARY_TYPES: Final = ((18, 10, 18, 20), (10, 10, 18, 20))
IMAGE_LINE_TYPES: Final = ((50, 10, 18, 20), (50, 11, 18, 20))
SUMMARY_FIELDS: Final = {
    "Mission": (397, 16),
    "Sensor": (413, 32),
    "Acquisition time": (69, 32),
    "Orbit": (445, 8),
    "Ellipsoid": (165, 16),
    "Line spacing (m)": (1687, 16),
    "Pixel spacing (m)": (1703, 16),
}


def is_palsar_path(file_path: PathInput) -> bool:
    """Recognize native product entry names; opening still validates CEOS records.

    Args:
        file_path: Local product entry path.
    """

    return NATIVE_NAME.fullmatch(Path(file_path).name) is not None


def field(record: bytes, offset: int, length: int) -> str:
    """Read one fixed-width ASCII field, rejecting truncated records.

    Args:
        record: Complete CEOS record including its twelve-byte header.
        offset: One-based field byte offset.
        length: Field byte length.
    """

    if offset < 1 or offset - 1 + length > len(record):
        raise ValueError("Truncated PALSAR CEOS field")

    return record[offset - 1 : offset - 1 + length].decode("ascii").strip()


def leader_metadata(file_path: Path) -> Metadata:
    """Read the bounded dataset summary without following any embedded filenames.

    Args:
        file_path: Matching local CEOS leader file.
    """

    with file_path.open("rb") as source:
        for sequence in range(1, MAX_LEADER_RECORDS + 1):
            header = source.read(CEOS_RECORD_HEADER.size)
            if not header:
                break
            if len(header) != CEOS_RECORD_HEADER.size:
                raise ValueError("Truncated PALSAR leader record")

            header_fields = CEOS_RECORD_HEADER.unpack(header)
            record_number = header_fields[0]
            record_type = header_fields[1:5]
            record_size = header_fields[5]
            if (
                record_number != sequence
                or not CEOS_RECORD_HEADER.size < record_size <= MAX_HEADER_BYTES
            ):
                raise ValueError("Invalid PALSAR leader record")

            body_size = record_size - CEOS_RECORD_HEADER.size
            if record_type in DATASET_SUMMARY_TYPES:
                body = source.read(body_size)
                if len(body) != body_size:
                    raise ValueError("Truncated PALSAR dataset summary")

                record = header + body
                return {
                    name: field(record, offset, length)
                    for name, (offset, length) in SUMMARY_FIELDS.items()
                }

            source.seek(body_size, 1)

    raise ValueError("PALSAR CEOS leader has no dataset summary")


class PalsarReader:
    """Read one selected polarization from a complete local native CEOS product."""

    def __init__(
        self, file_path: PathInput, band: int, max_pixels: int
    ) -> None:
        """Resolve companions, validate the selected layout, and own its source handle.

        Args:
            file_path: Native VOL-, LED-, or IMG-polarization entry path.
            band: One-based polarization selector.
            max_pixels: Maximum source pixels; zero disables the limit.
        """

        entry = Path(file_path)
        match = NATIVE_NAME.fullmatch(entry.name)
        if match is None:
            raise ValueError(
                "Expected a native ALOS PALSAR or PALSAR-2 CEOS filename"
            )

        self.product = match[1]

        # Resolve literal siblings only. CEOS records never supply paths to open.
        siblings = {
            item.name.casefold(): item
            for item in entry.parent.iterdir()
            if item.is_file()
        }
        leader = siblings.get(f"LED-{self.product}".casefold())
        if leader is None:
            raise ValueError(
                "PALSAR CEOS requires the matching LED- leader beside the IMG- files"
            )

        self.info = leader_metadata(leader)
        mission = (
            str(self.info["Mission"]).upper().replace("-", "").replace(" ", "")
        )
        expected_mission = (
            "ALOS2" if self.product.upper().startswith("ALOS2") else "ALOS"
        )
        if mission != expected_mission:
            raise ValueError(
                "CEOS leader mission does not match ALOS/PALSAR or ALOS-2/PALSAR-2"
            )

        level = re.search(r"(?:L|P)(1\.[015])", self.product, re.IGNORECASE)
        if level is None or level[1] not in ("1.1", "1.5"):
            raise ValueError(
                "PALSAR CEOS supports JAXA Level 1.1 complex and Level 1.5 detected products only"
            )

        self.level = level[1]
        self.layers = [
            (
                polarization,
                siblings[f"IMG-{polarization}-{self.product}".casefold()],
            )
            for polarization in ("HH", "HV", "VH", "VV")
            if f"IMG-{polarization}-{self.product}".casefold() in siblings
        ]
        if not self.layers:
            raise ValueError(
                "PALSAR CEOS requires matching IMG-HH/HV/VH/VV measurement files"
            )
        if type(band) is not int or not 1 <= band <= len(self.layers):
            raise ValueError(
                "PALSAR polarization is outside the available layer range"
            )

        self.selected = band
        self.polarization, measurement = self.layers[band - 1]
        self.source = measurement.open("rb")

        try:
            self._read_descriptor(max_pixels)
        except Exception:
            self.close()
            raise

    def _read_descriptor(self, max_pixels: int) -> None:
        """Validate fixed-length one-channel records before any sample allocation.

        Args:
            max_pixels: Maximum source pixels; zero disables the limit.
        """

        descriptor = self.source.read(IMAGE_DESCRIPTOR_BYTES)
        if len(
            descriptor
        ) != IMAGE_DESCRIPTOR_BYTES or CEOS_RECORD_HEADER.unpack(
            descriptor[: CEOS_RECORD_HEADER.size]
        ) not in (
            (1, 50, 192, 18, 18, 720),
            (1, 63, 192, 18, 18, 720),
        ):
            raise ValueError("Invalid PALSAR CEOS image descriptor")

        # Dimensions and record length are independent of the sample encoding.
        self.height = int(field(descriptor, 237, 8))
        self.record_size = int(field(descriptor, 187, 6))

        bits, components = (
            int(field(descriptor, 217, 4)),
            int(field(descriptor, 221, 4)),
        )
        encoding = (bits, components)
        if (self.level == "1.1" and encoding != (32, 2)) or (
            self.level == "1.5" and encoding != (16, 1)
        ):
            raise ValueError(
                "Unsupported PALSAR CEOS encoding; expected float32 I/Q or uint16 detected samples"
            )

        self.dtype = np.dtype(">c8" if self.level == "1.1" else ">u2")
        self.reader_type = (
            ReaderType.PALSAR if self.level == "1.1" else ReaderType.TIFF
        )
        self.sample_dtype = np.complex128 if self.level == "1.1" else np.float64

        # Each supported image record contains one channel and one complete source row.
        if (
            int(field(descriptor, 233, 4)) != 1
            or int(field(descriptor, 273, 2)) != 1
            or field(descriptor, 269, 4) != "BSQ"
        ):
            raise ValueError(
                "PALSAR CEOS requires one channel and one data record per line"
            )
        if any(
            int(field(descriptor, offset, 4) or "0")
            for offset in (245, 257, 261, 265)
        ):
            raise ValueError(
                "PALSAR CEOS border-pixel layouts are not supported"
            )

        # The prefix can be declared with or without the twelve-byte record header.
        data_bytes = int(field(descriptor, 281, 8))
        suffix = int(field(descriptor, 289, 4) or "0")
        self.prefix = self.record_size - data_bytes - suffix
        declared_prefix = int(field(descriptor, 277, 4))
        self.width = int(field(descriptor, 249, 8))
        if (
            min(self.height, self.width) <= 0
            or data_bytes != self.width * self.dtype.itemsize
            or not CEOS_RECORD_HEADER.size <= self.prefix <= MAX_HEADER_BYTES
            or suffix < 0
            or declared_prefix
            not in (self.prefix, self.prefix - CEOS_RECORD_HEADER.size)
        ):
            raise ValueError(
                "Inconsistent PALSAR CEOS dimensions or record lengths"
            )
        if int(field(descriptor, 225, 4)) != self.dtype.itemsize:
            raise ValueError(
                "PALSAR CEOS sample-group size does not match its encoding"
            )

        expected_file_size = (
            IMAGE_DESCRIPTOR_BYTES + self.height * self.record_size
        )
        self.source.seek(0, 2)
        if self.source.tell() < expected_file_size:
            raise ValueError("Truncated PALSAR CEOS measurement records")
        if max_pixels and self.height * self.width > max_pixels:
            raise ValueError("PALSAR CEOS exceeds maxTiffPixels")

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Expose the selected polarization's original source dimensions."""

        return ((self.height, self.width),)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read exact bounded source rows and preserve the requested sample stride.

        Args:
            rows: Source row slice including its positive stride.
            columns: Source column slice including its positive stride.
            index: Source image index; the selected polarization is always index zero.
            squeeze: Whether singleton dimensions may be removed; shape remains two-dimensional.
        """

        row_start, row_stop, row_step = rows.indices(self.height)
        column_start, column_stop, column_step = columns.indices(self.width)
        if row_step <= 0 or column_step <= 0 or index != 0:
            raise ValueError(
                "PALSAR CEOS reads require positive strides and image index zero"
            )

        result = np.empty(
            (
                len(range(row_start, row_stop, row_step)),
                len(range(column_start, column_stop, column_step)),
            ),
            dtype=self.sample_dtype,
        )

        for output_row, source_row in enumerate(
            range(row_start, row_stop, row_step)
        ):
            record_offset = (
                IMAGE_DESCRIPTOR_BYTES + source_row * self.record_size
            )
            self.source.seek(record_offset)
            header = self.source.read(CEOS_RECORD_HEADER.size)
            if len(header) != CEOS_RECORD_HEADER.size:
                raise ValueError("Truncated PALSAR CEOS line header")

            header_fields = CEOS_RECORD_HEADER.unpack(header)
            record_number = header_fields[0]
            record_type = header_fields[1:5]
            record_size = header_fields[5]
            if (
                record_number != source_row + 2
                or record_type not in IMAGE_LINE_TYPES
                or record_size != self.record_size
            ):
                raise ValueError("Invalid PALSAR CEOS line record")

            # Chunk long rows as well as height; slices and polygon statistics stay bounded.
            for left in range(column_start, column_stop, PALSAR_BLOCK_COLUMNS):
                right = min(column_stop, left + PALSAR_BLOCK_COLUMNS)
                first_column = (
                    column_start
                    + ((left - column_start + column_step - 1) // column_step)
                    * column_step
                )
                if first_column >= right:
                    continue

                self.source.seek(
                    record_offset + self.prefix + left * self.dtype.itemsize
                )
                byte_count = (right - left) * self.dtype.itemsize
                raw = self.source.read(byte_count)
                if len(raw) != byte_count:
                    raise ValueError("Truncated PALSAR CEOS source samples")

                values = np.frombuffer(raw, dtype=self.dtype)[
                    first_column - left :: column_step
                ]
                output_column = (first_column - column_start) // column_step
                result[
                    output_row, output_column : output_column + len(values)
                ] = values

        return result

    def metadata(self) -> Metadata:
        """Describe stored values and retain acquisition/spacing annotations."""

        format_name = (
            "ALOS-2 PALSAR-2 CEOS"
            if self.product.upper().startswith("ALOS2")
            else "ALOS PALSAR CEOS"
        )
        value_description = (
            "Stored complex DN (I + jQ)"
            if self.level == "1.1"
            else "Stored detected DN"
        )

        return {
            **self.info,
            "Format": format_name,
            "Product": self.product,
            "Product level": self.level,
            "Polarization": self.polarization,
            "Values": value_description,
            "Calibration": "Not applied; no sigma-zero, beta-zero, gamma-zero or RCS conversion",
            "Coordinate notice": "Original source pixel axes; spacing annotations are retained, without geocoding or inferred map coordinates",
        }

    def axes(self) -> ImageAxes | None:
        """Retain source pixel axes without inferring geometry from spacing alone."""

        return None

    def output_info(self) -> JsonObject:
        """Expose polarization selection and disable incomplete native-product cropping."""

        return {
            "supportsCrop": False,
            "rasterBand": self.selected,
            "rasterBandCount": len(self.layers),
            "rasterBandNames": [
                polarization for polarization, _ in self.layers
            ],
        }

    def close(self) -> None:
        """Release the selected measurement source handle."""

        self.source.close()


def complex_metadata(reader: PalsarReader) -> ScientificMetadata:
    """Adapt CEOS dimensions without inventing SICD calibration or geometry.

    Args:
        reader: Opened PALSAR source reader owned by its caller.
    """

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=reader.height, NumCols=reader.width),
        palsar=reader,
    )
