"""Bounded finite-sample histograms shared by whole-image and polygon analysis."""

from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from contracts import JsonObject, Samples


def image_histogram(samples: Samples) -> JsonObject:
    """Count finite source samples in 256 equal-width intervals.

    Args:
        samples: Source values after the selected scaling and polygon mask.
    """
    import numpy as np

    values = samples[np.isfinite(samples)].astype(np.float64)
    if not values.size:
        return {"counts": [], "edges": []}

    low, high = float(values.min()), float(values.max())
    if low == high or high - low < max(abs(low), abs(high)) * 1e-12:
        padding = max(0.5, max(abs(low), abs(high)) * 1e-6)
        limit = np.finfo(np.float64).max
        low = max(-limit, low - padding)
        high = min(limit, high + padding)

    fractions = np.linspace(0, 1, 257)
    edges = low * (1 - fractions) + high * fractions
    indices = np.clip(np.searchsorted(edges, values, side="right") - 1, 0, 255)
    counts = np.bincount(indices, minlength=256)
    return {"counts": counts.tolist(), "edges": edges.tolist()}
