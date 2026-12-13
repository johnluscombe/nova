"""Validated scalar clipping and RGB gradients shared by preview and export."""

from __future__ import annotations
import math
import re
from typing import TYPE_CHECKING, Final
import numpy as np
from constants import DISPLAY_STRETCH_PERCENTILES

if TYPE_CHECKING:
    from contracts import ColorScale, PixelArray, Samples


MIN_COLOR_STOPS: Final = 2
MAX_COLOR_STOPS: Final = 8
FLAT_COLOR_FRACTION: Final = 0.5
RGB_CHANNEL_COUNT: Final = 3


def validate_scale(scale: ColorScale) -> ColorScale:
    """Require finite optional limits and 2–8 RGB stops before allocating colors.

    Args:
        scale: Source-unit clipping limits and ordered RGB palette.
    """

    if not isinstance(scale, dict):
        raise ValueError("Invalid color scale")

    limits = [scale.get("minimum"), scale.get("maximum")]
    if any(
        value is not None
        and (type(value) not in (int, float) or not math.isfinite(value))
        for value in limits
    ):
        raise ValueError("Color scale limits must be finite")

    if all(value is not None for value in limits) and limits[0] >= limits[1]:
        raise ValueError("Color scale minimum must be below maximum")

    colors = scale.get("colors")
    if (
        not isinstance(colors, list)
        or not MIN_COLOR_STOPS <= len(colors) <= MAX_COLOR_STOPS
        or not all(
            isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color)
            for color in colors
        )
    ):
        raise ValueError("Choose 2–8 RGB colors")

    return scale


def color_bounds(
    reference: Samples, scale: ColorScale, logarithmic: bool = False
) -> tuple[float, float]:
    """Resolve automatic percentile limits once, retaining the preview's amplitude log mapping.

    Args:
        reference: Sampled source values used to establish fixed display limits.
        scale: Source-unit clipping limits and ordered RGB palette.
        logarithmic: Whether display limits and interpolation use logarithmic values.
    """

    validate_scale(scale)
    data = np.asarray(reference, dtype=np.float64)
    valid = np.isfinite(data) & (data > 0 if logarithmic else True)
    display = np.log1p(data[valid]) if logarithmic else data[valid]
    low, high = (
        np.percentile(display, DISPLAY_STRETCH_PERCENTILES)
        if display.size
        else (0, 0)
    )

    for key in ("minimum", "maximum"):
        value = scale[key]
        if value is not None:
            if logarithmic and value < 0:
                raise ValueError(
                    "Amplitude color scale limits cannot be negative"
                )

            value = math.log1p(value) if logarithmic else value
            if key == "minimum":
                low = value
            else:
                high = value

    if low > high or (
        low == high
        and any(scale[key] is not None for key in ("minimum", "maximum"))
    ):
        raise ValueError("Resolved color scale minimum must be below maximum")

    return low, high


def apply_colors(
    values: Samples,
    scale: ColorScale,
    bounds: tuple[float, float],
    logarithmic: bool = False,
) -> PixelArray:
    """Interpolate RGB stops and clip out-of-range values, leaving invalid samples black.

    Args:
        values: Numerical array for this processing stage.
        scale: Source-unit clipping limits and ordered RGB palette.
        bounds: Fixed minimum and maximum display values.
        logarithmic: Whether display limits and interpolation use logarithmic values.
    """

    data = np.asarray(values, dtype=np.float64)
    valid = np.isfinite(data) & (data >= 0 if logarithmic else True)
    display_values = np.where(valid, data, 0)
    if logarithmic:
        display_values = np.log1p(display_values)

    low, high = bounds
    has_display_range = high > low
    if has_display_range:
        fraction = np.clip((display_values - low) / (high - low), 0, 1)
    else:
        fraction = np.full(data.shape, FLAT_COLOR_FRACTION)

    color_stops = np.array(
        [
            [int(color[offset : offset + 2], 16) for offset in (1, 3, 5)]
            for color in scale["colors"]
        ]
    )
    stop_positions = np.linspace(0, 1, len(color_stops))
    rgb = np.stack(
        [
            np.interp(fraction, stop_positions, color_stops[:, channel])
            for channel in range(RGB_CHANNEL_COUNT)
        ],
        axis=-1,
    )

    return np.where(valid[..., None], np.floor(rgb + 0.5), 0).astype(np.uint8)


def colorize(
    values: Samples, scale: ColorScale, logarithmic: bool = False
) -> PixelArray:
    """Color a bounded preview using its own automatic reference limits.

    Args:
        values: Numerical array for this processing stage.
        scale: Source-unit clipping limits and ordered RGB palette.
        logarithmic: Whether display limits and interpolation use logarithmic values.
    """

    return apply_colors(
        values, scale, color_bounds(values, scale, logarithmic), logarithmic
    )
