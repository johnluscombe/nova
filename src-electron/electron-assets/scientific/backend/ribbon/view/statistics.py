"""Finite-value percentile summaries shared by previews and polygon analysis."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from contracts import Samples, Statistics


def image_statistics(magnitude: Samples) -> Statistics:
    """Compute percentiles 0 through 100 over finite values; empty input yields nulls.

    Args:
        magnitude: Numerical samples; only finite values enter the summary.
    """

    import numpy as np

    values = magnitude[np.isfinite(magnitude)].astype(np.float64)
    percentiles = list(range(101))

    def label(value: int) -> str:
        """Format the ordinal label for an integer percentile.

        Args:
            value: Value to validate or interpret.
        """

        is_teen_ordinal = 10 <= value % 100 <= 20
        if is_teen_ordinal:
            suffix = "th"
        else:
            suffix = {1: "st", 2: "nd", 3: "rd"}.get(value % 10, "th")

        return f"{value}{suffix} percentile"

    labels = [label(value) for value in percentiles]

    if not values.size:
        return dict.fromkeys(labels)

    return dict(zip(labels, map(float, np.percentile(values, percentiles))))
