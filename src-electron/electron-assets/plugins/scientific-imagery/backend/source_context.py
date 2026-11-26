"""Borrowed source interpretation shared by previews, exports, and region analysis."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from constants import (
    ERROR_COMPLEX_SCALING_UNAVAILABLE,
    ERROR_SCALING_UNAVAILABLE,
)
from enums import ReaderType, ScalingMode
from readers import complex_metadata
from ribbon.edit.scaling import scaling_options

if TYPE_CHECKING:
    from contracts import Reader, ScientificMetadata


@dataclass(frozen=True, eq=False)
class SourceContext:
    """Dimensions and numerical interpretation for one opened source selection.

    This object borrows its reader; the surrounding ReaderSession owns cleanup.
    Metadata is read once for this request, never cached across layer selections.
    """

    reader: Reader
    metadata: ScientificMetadata
    height: int
    width: int
    derived: bool

    @classmethod
    def from_reader(cls, reader: Reader) -> SourceContext:
        """Interpret one already opened detected or complex source.

        Args:
            reader: Borrowed source reader whose selection stays fixed for this request.

        Returns:
            Source dimensions and metadata without taking ownership of the handle.
        """

        derived = reader.reader_type in (ReaderType.SIDD, ReaderType.TIFF)
        metadata = None if derived else complex_metadata(reader)

        if derived:
            height, width = reader.get_data_size_as_tuple()[0][:2]
        else:
            height = int(metadata.ImageData.NumRows)
            width = int(metadata.ImageData.NumCols)

        return cls(reader, metadata, height, width, derived)

    def validate_scaling(self, scaling: str) -> None:
        """Require a numerical representation available for this source.

        Args:
            scaling: Requested worker scaling identifier.

        Raises:
            ValueError: Detected pixels receive complex scaling or metadata lacks it.
        """

        if self.derived and scaling != ScalingMode.AMPLITUDE:
            raise ValueError(ERROR_COMPLEX_SCALING_UNAVAILABLE)

        if not self.derived and scaling not in scaling_options(self.metadata):
            raise ValueError(ERROR_SCALING_UNAVAILABLE)
