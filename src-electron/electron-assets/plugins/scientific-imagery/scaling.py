"""Complex sample representations and metadata-driven radiometric calibration."""

import math

SCALING_LABELS = {
    "amplitude": "Source amplitude",
    "real": "Real component",
    "imaginary": "Imaginary component",
    "phase": "Phase (degrees)",
    "power": "Power (linear)",
    "log-power": "Power (dB, reference = 1 source power unit)",
    "relative-power": "Relative power (dB, sampled peak = 0)",
    "rcs": "RCS (m²)",
    "rcs-db": "RCS (dBsm)",
    "sigma-zero": "Sigma-zero (linear)",
    "sigma-zero-db": "Sigma-zero (dB)",
    "beta-zero": "Beta-zero (linear)",
    "beta-zero-db": "Beta-zero (dB)",
    "gamma-zero": "Gamma-zero (linear)",
    "gamma-zero-db": "Gamma-zero (dB)",
}
CALIBRATION_FIELDS = {
    "rcs": "RCSSFPoly",
    "sigma-zero": "SigmaZeroSFPoly",
    "beta-zero": "BetaZeroSFPoly",
    "gamma-zero": "GammaZeroSFPoly",
}


def valid_spacing(value):
    """Require a positive, finite scalar sample spacing."""

    return isinstance(value, (int, float)) and math.isfinite(value) and value > 0

def scaling_options(metadata):
    """List complex scaling modes and only the radiometric modes supported by source metadata."""

    options = list(SCALING_LABELS)[:7]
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
                options.extend([mode, mode + "-db"])

    return options

def scale_samples(samples, metadata, rows, columns, scaling):
    """Convert complex source samples to the requested numerical quantity.

    Rows and columns are zero-based source indices. SICD calibration polynomials use
    physical coordinates relative to the scene-center pixel, including chip offsets.
    Relative power uses the finite peak of the supplied sample array.
    """

    import numpy as np

    if scaling not in scaling_options(metadata):
        raise ValueError("Scaling is unavailable for this image")

    samples = np.asarray(samples, dtype=np.complex128)
    samples = np.where(
        np.isfinite(samples), samples, complex(float("nan"), float("nan"))
    )

    if scaling == "real":
        return samples.real

    if scaling == "imaginary":
        return samples.imag

    if scaling == "phase":
        return np.where(np.abs(samples) > 0, np.angle(samples, deg=True), np.nan)

    if scaling == "amplitude":
        return np.abs(samples)

    power = np.abs(samples) ** 2
    base = scaling.removesuffix("-db")

    if base in CALIBRATION_FIELDS:
        image, grid = metadata.ImageData, metadata.Grid
        row_coords = (
            np.asarray(rows) + image.FirstRow - image.SCPPixel.Row
        ) * grid.Row.SS
        col_coords = (
            np.asarray(columns) + image.FirstCol - image.SCPPixel.Col
        ) * grid.Col.SS
        row_grid, col_grid = np.broadcast_arrays(
            row_coords[:, None], col_coords[None, :]
        )
        factor = getattr(metadata.Radiometric, CALIBRATION_FIELDS[base])(
            row_grid, col_grid
        )
        power = np.where(np.isfinite(factor) & (factor > 0), power * factor, np.nan)

    if scaling == "relative-power":
        finite = power[np.isfinite(power) & (power > 0)]
        power = power / finite.max() if finite.size else np.full_like(power, np.nan)

    if scaling in ("log-power", "relative-power") or scaling.endswith("-db"):
        with np.errstate(divide="ignore", invalid="ignore"):
            return np.where(power > 0, 10 * np.log10(power), np.nan)

    return power
