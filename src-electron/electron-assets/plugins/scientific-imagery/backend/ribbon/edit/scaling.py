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


CALIBRATION_FIELDS: Final[dict[ScalingMode, str]] = {
    ScalingMode.RCS: "RCSSFPoly",
    ScalingMode.SIGMA_ZERO: "SigmaZeroSFPoly",
    ScalingMode.BETA_ZERO: "BetaZeroSFPoly",
    ScalingMode.GAMMA_ZERO: "GammaZeroSFPoly",
}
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
    radiometric = getattr(metadata, "Radiometric", None)
    grid = getattr(metadata, "Grid", None)
    image = getattr(metadata, "ImageData", None)

    # Calibration polynomials use physical coordinates relative to the SCP.
    if getattr(image, "SCPPixel", None) is not None and all(
        valid_spacing(getattr(getattr(grid, axis, None), "SS", None))
        for axis in ("Row", "Col")
    ):
        for mode, field in CALIBRATION_FIELDS.items():
            if getattr(radiometric, field, None) is not None:
                options.extend([mode, ScalingMode(mode + "-db")])

    return options


def scale_samples(
    samples: Samples,
    metadata: ScientificMetadata,
    rows: Sequence[int] | IndexArray,
    columns: Sequence[int] | IndexArray,
    scaling: str,
) -> FloatArray:
    """Convert complex source samples to the requested numerical quantity.

    Rows and columns are zero-based source indices. SICD calibration polynomials use
    physical coordinates relative to the scene-center pixel, including chip offsets.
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
    calibration_mode = scaling.removesuffix("-db")

    if calibration_mode in CALIBRATION_FIELDS:
        image, grid = metadata.ImageData, metadata.Grid
        row_coordinates = (
            np.asarray(rows) + image.FirstRow - image.SCPPixel.Row
        ) * grid.Row.SS
        column_coordinates = (
            np.asarray(columns) + image.FirstCol - image.SCPPixel.Col
        ) * grid.Col.SS
        row_grid, col_grid = np.broadcast_arrays(
            row_coordinates[:, None], column_coordinates[None, :]
        )
        calibration_factor = getattr(
            metadata.Radiometric, CALIBRATION_FIELDS[calibration_mode]
        )(row_grid, col_grid)
        power = np.where(
            np.isfinite(calibration_factor) & (calibration_factor > 0),
            power * calibration_factor,
            np.nan,
        )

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
