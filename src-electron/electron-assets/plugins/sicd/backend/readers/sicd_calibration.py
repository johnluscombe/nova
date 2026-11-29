"""SICD radiometric polynomial interpretation in scene-center coordinates."""

from __future__ import annotations
from typing import Any, Final
from enums import ScalingMode
from ribbon.edit.scaling import valid_spacing

CALIBRATION_FIELDS: Final[dict[ScalingMode, str]] = {
    ScalingMode.RCS: "RCSSFPoly",
    ScalingMode.SIGMA_ZERO: "SigmaZeroSFPoly",
    ScalingMode.BETA_ZERO: "BetaZeroSFPoly",
    ScalingMode.GAMMA_ZERO: "GammaZeroSFPoly",
}


class Calibration:
    """Interpret a SICD's calibration polynomials without exposing them to the toolkit."""

    def __init__(self, metadata: Any) -> None:
        """Borrow source calibration metadata.

        Args:
            metadata: SICD metadata including image offsets and grid spacing.
        """
        self.metadata = metadata

    def options(self) -> list:
        """Return only calibrated quantities defined by valid SICD metadata."""
        metadata = self.metadata
        options = []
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

    def apply(self, power: Any, rows: Any, columns: Any, scaling: str) -> Any:
        """Apply the SICD scale polynomial at original source indices.

        Args:
            power: Uncalibrated source power samples.
            rows: Original source row indices.
            columns: Original source column indices.
            scaling: Requested calibrated quantity, including optional dB suffix.
        """
        import numpy as np

        metadata = self.metadata
        calibration_mode = scaling.removesuffix("-db")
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

        return power
