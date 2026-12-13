"""Pydantic schemas for importer messages and persisted descriptors."""

from __future__ import annotations
from pathlib import Path
from typing import Annotated, Literal, Self
from pydantic import Field, model_validator
from request_models import Finite, Nonnegative, Payload, Positive, SourcePath

Unit = Literal["pixel", "m", "s", "Hz", "degree"]


class InspectionOptions(Payload):
    """Optional parsing choices accepted before a source plane is selected."""

    delimiter: str = "auto"
    headerRows: Nonnegative = 0
    dtype: str = "float32"
    csvLayout: Literal["matrix", "columns"] = "matrix"


class ImportConfiguration(InspectionOptions):
    """Complete persisted selection, with strict source and dimension fields."""

    kind: Literal["nova-data-import-v1"]
    source: SourcePath
    format: Literal["raw", "npy", "npz", "mat", "hdf5", "csv"]
    dataset: str
    shape: Annotated[list[Positive], Field(max_length=16)]
    rowAxis: int
    columnAxis: int
    indices: list[Nonnegative]
    byteOrder: Literal["little", "big"]
    offset: Nonnegative
    valueColumn: Nonnegative
    xColumn: Annotated[int, Field(ge=-1)]
    rowCoordinates: str = ""
    columnCoordinates: str = ""
    rowLabel: Annotated[str, Field(min_length=1, max_length=100)]
    columnLabel: Annotated[str, Field(min_length=1, max_length=100)]
    rowUnit: Unit = "pixel"
    columnUnit: Unit = "pixel"
    rowOrigin: Finite = 0
    columnOrigin: Finite = 0
    rowSpacing: Finite = 1
    columnSpacing: Finite = 1

    @model_validator(mode="after")
    def source_geometry(self) -> Self:
        """Validate source identity and selected dimensions before source allocation.

        Returns:
            This configuration when its indices, dimensions and coordinates agree.
        """
        if not Path(self.source).is_absolute():
            raise ValueError("Data import source must be an absolute path")
        if len(self.indices) != len(self.shape) or any(
            index >= size for index, size in zip(self.indices, self.shape)
        ):
            raise ValueError("A slice index is outside its source dimension")
        if (
            any(
                not -1 <= axis < len(self.shape)
                for axis in (self.rowAxis, self.columnAxis)
            )
            or self.rowAxis >= 0
            and self.rowAxis == self.columnAxis
        ):
            raise ValueError("Choose different row and column dimensions")
        if self.rowSpacing == 0 or self.columnSpacing == 0:
            raise ValueError("Coordinate spacings must be nonzero")
        if not self.rowLabel.strip() or not self.columnLabel.strip():
            raise ValueError("Axis labels must contain text")
        return self
