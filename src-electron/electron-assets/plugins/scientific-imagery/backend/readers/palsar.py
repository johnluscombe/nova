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
            header = source.read(12)
            if not header:
                break
            if len(header) != 12:
                raise ValueError("Truncated PALSAR leader record")
            number, a, b, c, d, size = struct.unpack(">I4BI", header)
            if number != sequence or not 12 < size <= MAX_HEADER_BYTES:
                raise ValueError("Invalid PALSAR leader record")
            if (a, b, c, d) in ((18, 10, 18, 20), (10, 10, 18, 20)):
                body = source.read(size - 12)
                if len(body) != size - 12:
                    raise ValueError("Truncated PALSAR dataset summary")
                record = header + body
                return {
                    name: field(record, offset, length)
                    for name, (offset, length) in SUMMARY_FIELDS.items()
                }
            source.seek(size - 12, 1)

    raise ValueError("PALSAR CEOS leader has no dataset summary")


class PalsarReader:
    """Read one selected polarization from a complete local native CEOS product."""

    def __init__(self, file_path: PathInput, band: int, max_pixels: int) -> None:
        """Resolve companions, validate the selected layout, and own its source handle.

        Args:
            file_path: Native VOL-, LED-, or IMG-polarization entry path.
            band: One-based polarization selector.
            max_pixels: Maximum source pixels; zero disables the limit.
        """

        entry = Path(file_path)
        match = NATIVE_NAME.fullmatch(entry.name)
        if match is None:
            raise ValueError("Expected a native ALOS PALSAR or PALSAR-2 CEOS filename")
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
        mission = str(self.info["Mission"]).upper().replace("-", "").replace(" ", "")
        expected = "ALOS2" if self.product.upper().startswith("ALOS2") else "ALOS"
        if mission != expected:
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
            (pol, siblings[f"IMG-{pol}-{self.product}".casefold()])
            for pol in ("HH", "HV", "VH", "VV")
            if f"IMG-{pol}-{self.product}".casefold() in siblings
        ]
        if not self.layers:
            raise ValueError(
                "PALSAR CEOS requires matching IMG-HH/HV/VH/VV measurement files"
            )
        if type(band) is not int or not 1 <= band <= len(self.layers):
            raise ValueError("PALSAR polarization is outside the available layer range")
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

        descriptor = self.source.read(720)
        if len(descriptor) != 720 or struct.unpack(">I4BI", descriptor[:12]) not in (
            (1, 50, 192, 18, 18, 720),
            (1, 63, 192, 18, 18, 720),
        ):
            raise ValueError("Invalid PALSAR CEOS image descriptor")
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
        self.reader_type = ReaderType.PALSAR if self.level == "1.1" else ReaderType.TIFF
        self.sample_dtype = np.complex128 if self.level == "1.1" else np.float64
        if (
            int(field(descriptor, 233, 4)) != 1
            or int(field(descriptor, 273, 2)) != 1
            or field(descriptor, 269, 4) != "BSQ"
        ):
            raise ValueError(
                "PALSAR CEOS requires one channel and one data record per line"
            )
        if any(
            int(field(descriptor, offset, 4) or "0") for offset in (245, 257, 261, 265)
        ):
            raise ValueError("PALSAR CEOS border-pixel layouts are not supported")
        data_bytes = int(field(descriptor, 281, 8))
        suffix = int(field(descriptor, 289, 4) or "0")
        self.prefix = self.record_size - data_bytes - suffix
        declared_prefix = int(field(descriptor, 277, 4))
        self.width = int(field(descriptor, 249, 8))
        if (
            min(self.height, self.width) <= 0
            or data_bytes != self.width * self.dtype.itemsize
            or not 12 <= self.prefix <= MAX_HEADER_BYTES
            or suffix < 0
            or declared_prefix not in (self.prefix, self.prefix - 12)
        ):
            raise ValueError("Inconsistent PALSAR CEOS dimensions or record lengths")
        if int(field(descriptor, 225, 4)) != self.dtype.itemsize:
            raise ValueError(
                "PALSAR CEOS sample-group size does not match its encoding"
            )
        self.source.seek(0, 2)
        if self.source.tell() < 720 + self.height * self.record_size:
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

        r0, r1, rs = rows.indices(self.height)
        c0, c1, cs = columns.indices(self.width)
        if rs <= 0 or cs <= 0 or index != 0:
            raise ValueError(
                "PALSAR CEOS reads require positive strides and image index zero"
            )
        result = np.empty(
            (len(range(r0, r1, rs)), len(range(c0, c1, cs))), dtype=self.sample_dtype
        )
        for out, row in enumerate(range(r0, r1, rs)):
            start = 720 + row * self.record_size
            self.source.seek(start)
            header = self.source.read(12)
            if len(header) != 12:
                raise ValueError("Truncated PALSAR CEOS line header")
            number, a, b, c, d, size = struct.unpack(">I4BI", header)
            if (
                number != row + 2
                or (a, b, c, d) not in ((50, 10, 18, 20), (50, 11, 18, 20))
                or size != self.record_size
            ):
                raise ValueError("Invalid PALSAR CEOS line record")
            # Chunk long rows as well as height; slices and polygon statistics stay bounded.
            for left in range(c0, c1, 65536):
                right = min(c1, left + 65536)
                first = c0 + ((left - c0 + cs - 1) // cs) * cs
                if first >= right:
                    continue
                self.source.seek(start + self.prefix + left * self.dtype.itemsize)
                raw = self.source.read((right - left) * self.dtype.itemsize)
                if len(raw) != (right - left) * self.dtype.itemsize:
                    raise ValueError("Truncated PALSAR CEOS source samples")
                values = np.frombuffer(raw, dtype=self.dtype)[first - left :: cs]
                target = (first - c0) // cs
                result[out, target : target + len(values)] = values
        return result

    def metadata(self) -> Metadata:
        """Describe stored values and retain acquisition/spacing annotations."""

        return {
            **self.info,
            "Format": "ALOS-2 PALSAR-2 CEOS"
            if self.product.upper().startswith("ALOS2")
            else "ALOS PALSAR CEOS",
            "Product": self.product,
            "Product level": self.level,
            "Polarization": self.polarization,
            "Values": "Stored complex DN (I + jQ)"
            if self.level == "1.1"
            else "Stored detected DN",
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
            "rasterBandNames": [pol for pol, _ in self.layers],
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
