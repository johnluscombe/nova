"""Interpret affine sample coordinates from selected-channel CPHD per-vector metadata."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from contracts import ImageAxis


def sample_axis(
    domain: str, origin: float, spacing: float, length: int
) -> ImageAxis | None:
    """Express a valid frequency or relative-delay mapping in readable units.

    Args:
        domain: CPHD DomainType; FX is frequency and TOA is relative arrival time.
        origin: SC0 coordinate at sample zero, in Hz or seconds.
        spacing: Signed SCSS increment between samples, in Hz or seconds.
        length: Number of source samples in this vector.
    """
    end = origin + spacing * (length - 1)
    if (
        not all(math.isfinite(value) for value in (origin, spacing, end))
        or spacing == 0
    ):
        return None
    magnitude = max(abs(origin), abs(end), abs(spacing))
    if domain == "FX":
        label = "Frequency"
        choices = ((1e9, "GHz"), (1e6, "MHz"), (1e3, "kHz"), (1, "Hz"))
    elif domain == "TOA":
        label = "Relative arrival time"
        choices = ((1, "s"), (1e-3, "ms"), (1e-6, "µs"), (1e-9, "ns"))
    else:
        return None
    factor, unit = next(
        (entry for entry in choices if magnitude >= entry[0]), choices[-1]
    )
    return {
        "label": label,
        "unit": unit,
        "origin": origin / factor,
        "spacing": spacing / factor,
    }
