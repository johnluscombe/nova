"""Shared numerical and worker contracts, independent of optional format decoders.

Third-party metadata remains dynamic at the SarPy/SARkit boundary. Source arrays,
reader operations, settings, and JSON results have explicit application contracts.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from os import PathLike
from typing import (
    Any,
    Literal,
    NamedTuple,
    Protocol,
    TypeAlias,
    TypedDict,
    NotRequired,
)

import numpy as np
from enums import FormationWindow
from numpy.typing import NDArray

PathInput: TypeAlias = str | PathLike[str]
Samples: TypeAlias = NDArray[Any]
FloatArray: TypeAlias = NDArray[np.float64]
BoolArray: TypeAlias = NDArray[np.bool_]
IndexArray: TypeAlias = NDArray[np.int_]
PixelArray: TypeAlias = NDArray[np.uint8]
ScientificMetadata: TypeAlias = Any
JsonValue: TypeAlias = (
    "None | bool | int | float | str | list[JsonValue] | dict[str, JsonValue]"
)
JsonObject: TypeAlias = dict[str, JsonValue]
Metadata: TypeAlias = dict[str, str | int | float | bool | None]
Statistics: TypeAlias = dict[str, float | None]


class ImageAxis(TypedDict):
    """Affine or exact-table coordinates at original source pixel centers."""

    label: str
    unit: Literal[
        "m", "degree", "pixel", "s", "ms", "µs", "ns", "Hz", "kHz", "MHz", "GHz"
    ]
    origin: float
    spacing: float
    values: NotRequired[list[float]]


class ImageAxes(TypedDict):
    """Independent row and column source-coordinate mappings."""

    row: ImageAxis
    column: ImageAxis


class Vertex(TypedDict):
    """A polygon vertex in source-pixel edge coordinates, not preview pixels."""

    row: float
    column: float


class ColorScale(TypedDict):
    """Source-unit clipping limits and an ordered list of hexadecimal RGB colors."""

    minimum: float | None
    maximum: float | None
    colors: list[str]


class Reader(Protocol):
    """Windowed source access shared by native readers and third-party adapters."""

    reader_type: str

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return source (rows, columns) for each available image/channel."""

        ...

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read a source window.

        Args:
            rows: Zero-based source row slice.
            columns: Zero-based source column slice.
            index: Image/channel index, normally zero for selected adapters.
            squeeze: Whether the implementation may remove singleton dimensions.

        Returns:
            Numerical samples with source rows and columns as their first axes.
        """

        ...

    def close(self) -> None:
        """Release all source file handles and memory mappings."""

        ...


ReaderFactory: TypeAlias = Callable[[PathInput], Reader]
DecodeGuard: TypeAlias = Callable[[], AbstractContextManager[None]]


class FormationSettings(TypedDict):
    """Validated CPU backprojection settings; pixelSpacing=0 requests automatic spacing."""

    algorithm: Literal["backprojection"]
    imageSize: int
    pixelSpacing: float
    maxVectors: int
    window: FormationWindow


class PreparedAperture(NamedTuple):
    """Validated first-channel aperture and ground-plane geometry.

    Attributes:
        metadata: Source CPHD collection and acquisition metadata.
        indices: Selected zero-based source-vector indices.
        sample_count: Frequency samples in each source vector.
        pvp: Per-vector positions, times, frequency coordinates, and support limits.
        times: Midpoint transmit/receive times, in seconds from the collection epoch.
        center: ECEF reference point of the local image plane, in meters.
        row: Unit vector along the ground-plane row direction.
        column: Unit vector along the ground-plane column direction.
        spacing: Output pixel spacing along both image axes, in meters.
        bandwidths: Spatial-frequency bandwidth along the row and column axes.
        spectra: Spatial-frequency coordinates used to establish those bandwidths.

    Tuple ordering remains compatible with existing processing callers.
    """

    metadata: ScientificMetadata
    indices: IndexArray
    sample_count: int
    pvp: dict[str, FloatArray]
    times: FloatArray
    center: FloatArray
    row: FloatArray
    column: FloatArray
    spacing: float
    bandwidths: Sequence[float]
    spectra: Sequence[FloatArray]
