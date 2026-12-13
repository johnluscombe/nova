"""Serialize shared array inspection models at Nova's JSON boundary."""

from __future__ import annotations
from typing import Any
from scientific_io_arrays.sources import inspect_source as inspect_array_source
from scientific_io_arrays.sources import local_dataset as local_dataset
from .schemas import InspectionOptions


def inspect_source(source: str, config: dict | None = None) -> dict[str, Any]:
    """Keep Nova's inspection payload stable while shared readers use models.

    Args:
        source: Original numerical source path.
        config: Optional raw or CSV parsing choices from the importer dialog.

    Returns:
        A JSON-compatible source inspection with the established field names.
    """
    options = (
        InspectionOptions.model_validate(config).model_dump(exclude_unset=True)
        if config is not None
        else None
    )
    return inspect_array_source(source, options).to_dict()
