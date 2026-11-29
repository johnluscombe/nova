"""Complex sample representations and metadata-driven radiometric calibration."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING, Final

from constants import ERROR_SCALING_UNAVAILABLE, POWER_DECIBEL_FACTOR
from constants import (
    SCALING_LABELS as SCALING_LABELS,
)
from enums import ScalingMode

if TYPE_CHECKING:
    from collections.abc import Sequence

    from contracts import FloatArray, IndexArray, Samples, ScientificMetadata


UNCALIBRATED_SCALING_MODES: Final = (
    ScalingMode.AMPLITUDE,
    ScalingMode.REAL,
    ScalingMode.IMAGINARY,
    ScalingMode.PHASE,
    ScalingMode.POWER,
    ScalingMode.LOG_POWER,
    ScalingMode.RELATIVE_POWER,
)


def valid_spacing(value: object) -> bool:
    """Require a positive, finite scalar sample spacing.

    Args:
        value: Value to validate or interpret.
    """

    return (
        isinstance(value, (int, float)) and math.isfinite(value) and value > 0
    )


def scaling_options(metadata: ScientificMetadata) -> list[ScalingMode]:
    """List complex scaling modes and only the radiometric modes supported by source metadata.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    options = list(UNCALIBRATED_SCALING_MODES)
    calibration = getattr(metadata, "calibration", None)
    if calibration is not None:
        options.extend(calibration.options())

    return options


def scale_samples(
    samples: Samples,
    metadata: ScientificMetadata,
    rows: Sequence[int] | IndexArray,
    columns: Sequence[int] | IndexArray,
    scaling: str,
) -> FloatArray:
    """Convert complex source samples to the requested numerical quantity.

    Rows and columns are zero-based source indices. Optional calibration is
    interpreted and applied by the owning plugin.
    Relative power uses the finite peak of the supplied sample array.

    Args:
        samples: Source samples; complex and detected arrays retain their stored
            numerical meaning.
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
        rows: Zero-based source row positions.
        columns: Zero-based source column positions.
        scaling: Worker scaling identifier selecting the numerical quantity.
    """

    import numpy as np

    if scaling not in scaling_options(metadata):
        raise ValueError(ERROR_SCALING_UNAVAILABLE)

    samples = np.asarray(samples, dtype=np.complex128)
    samples = np.where(
        np.isfinite(samples), samples, complex(float("nan"), float("nan"))
    )

    if scaling == ScalingMode.REAL:
        return samples.real

    if scaling == ScalingMode.IMAGINARY:
        return samples.imag

    if scaling == ScalingMode.PHASE:
        return np.where(
            np.abs(samples) > 0, np.angle(samples, deg=True), np.nan
        )

    if scaling == ScalingMode.AMPLITUDE:
        return np.abs(samples)

    power = np.abs(samples) ** 2
    calibration = getattr(metadata, "calibration", None)
    if calibration is not None and scaling in calibration.options():
        power = calibration.apply(power, rows, columns, scaling)

    if scaling == ScalingMode.RELATIVE_POWER:
        positive_finite_power = power[np.isfinite(power) & (power > 0)]
        power = (
            power / positive_finite_power.max()
            if positive_finite_power.size
            else np.full_like(power, np.nan)
        )

    if scaling in (
        ScalingMode.LOG_POWER,
        ScalingMode.RELATIVE_POWER,
    ) or scaling.endswith("-db"):
        with np.errstate(divide="ignore", invalid="ignore"):
            return np.where(
                power > 0, POWER_DECIBEL_FACTOR * np.log10(power), np.nan
            )

    return power
