"""Create detected, planar SIDD products from source complex SICD samples."""

from __future__ import annotations

import math
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Final

import numpy as np
from constants import MAX_PIXEL_SPACING_METERS
from enums import SiddContrast, SiddInterpolation

if TYPE_CHECKING:
    from contracts import (
        JsonObject,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )


SIDD_SCHEMA_URN_TEMPLATE: Final = "urn:SIDD:{version}.0.0"
SIDD_STATISTICS_MAX_SIDE: Final = 1024
SIDD_MIN_AMPLITUDE: Final = 1e-12
SIDD_FIT_ATTEMPTS: Final = 8
SIDD_FIT_SPACING_GROWTH: Final = 1.02
SIDD_PROCESSING_BLOCK_SIZE: Final = 16
SIDD_VERSIONS: Final = (2, 3)
SIDD_BIT_DEPTHS: Final = (8, 16)
SIDD_MAX_OUTPUT_PIXELS: Final = 16_777_216
SIDD_MAX_OUTPUT_SIDE: Final = 16384


@dataclass(frozen=True)
class SiddSettings:
    """Validated detected-product preferences, independent of the JSON field names.

    Attributes:
        version: Supported SIDD schema major version.
        bit_depth: Output display sample depth in bits.
        contrast: Display remapping algorithm.
        interpolation: Resampling method for the projected image.
        pixel_spacing: Output spacing in meters; zero chooses automatic spacing.
    """

    version: int
    bit_depth: int
    contrast: SiddContrast
    interpolation: SiddInterpolation
    pixel_spacing: float


def validate_settings(value: object) -> SiddSettings:
    """Validate SIDD version, output depth, contrast, interpolation, and meter spacing.

    Args:
        value: Value to validate or interpret.
    """

    if (
        not isinstance(value, dict)
        or type(value.get("version")) is not int
        or value["version"] not in SIDD_VERSIONS
        or type(value.get("bitDepth")) is not int
        or value["bitDepth"] not in SIDD_BIT_DEPTHS
        or type(value.get("pixelSpacing")) not in (int, float)
        or not math.isfinite(value["pixelSpacing"])
        or not 0 <= value["pixelSpacing"] <= MAX_PIXEL_SPACING_METERS
    ):
        raise ValueError("Invalid SIDD creation settings")

    try:
        contrast = SiddContrast(value.get("contrast"))
        interpolation = SiddInterpolation(value.get("interpolation"))
    except (ValueError, TypeError) as error:
        raise ValueError("Invalid SIDD creation settings") from error

    return SiddSettings(
        version=value["version"],
        bit_depth=value["bitDepth"],
        contrast=contrast,
        interpolation=interpolation,
        pixel_spacing=float(value["pixelSpacing"]),
    )


def source_statistics(reader: Reader) -> tuple[float, float, float]:
    """Estimate global display parameters on a bounded source-amplitude grid.

    Supply these explicitly so remaps stay consistent across processing blocks,
    independent of SarPy versions' reader-statistics helper implementations.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    height, width = reader.get_data_size_as_tuple()[0]
    step = max(1, math.ceil(max(height, width) / SIDD_STATISTICS_MAX_SIDE))
    amplitude_total, sample_count = 0.0, 0
    minimum_amplitude, maximum_amplitude = float("inf"), 0.0

    for row in range(0, height, step):
        values = np.abs(
            reader.read(
                slice(row, row + 1),
                slice(0, width, step),
                index=0,
                squeeze=False,
            ).astype(np.complex128)
        )
        finite = values[np.isfinite(values)]

        if finite.size:
            amplitude_total += float(finite.sum())
            sample_count += finite.size
            minimum_amplitude = min(minimum_amplitude, float(finite.min()))
            maximum_amplitude = max(maximum_amplitude, float(finite.max()))

    if not sample_count:
        raise ValueError("SICD contains no finite samples for display mapping")

    return (
        max(amplitude_total / sample_count, SIDD_MIN_AMPLITUDE),
        min(minimum_amplitude, maximum_amplitude),
        max(maximum_amplitude, minimum_amplitude + SIDD_MIN_AMPLITUDE),
    )


MAX_OUTPUT_PIXELS = SIDD_MAX_OUTPUT_PIXELS
MAX_OUTPUT_SIDE = SIDD_MAX_OUTPUT_SIDE


def fit_output_grid(helper: ScientificMetadata, automatic: bool) -> Samples:
    """Fit full scene coverage by updating the helper's projection spacing in place.

    Args:
        helper: Orthorectification helper whose projected bounds are recomputed.
        automatic: Allow coarser spacing when True; preserve explicit spacing otherwise.

    Returns:
        Finite row/column bounds within the output area and side-length limits.

    Raises:
        ValueError: Invalid geometry, a degenerate projected image, or explicit
            spacing that exceeds the output limits.
    """

    for _ in range(SIDD_FIT_ATTEMPTS):
        bounds = np.asarray(helper.get_full_ortho_bounds(), dtype=np.float64)

        if bounds.shape != (4,) or not np.all(np.isfinite(bounds)):
            raise ValueError("SICD produced invalid projected image bounds")

        height, width = bounds[1] - bounds[0], bounds[3] - bounds[2]

        if min(height, width) < 2:
            raise ValueError(
                f"Projected SIDD is only {int(width)} × {int(height)} pixels; decrease SIDD pixel spacing in Settings or use 0 for automatic spacing"
            )

        spacing_factor = max(
            math.sqrt(height * width / MAX_OUTPUT_PIXELS),
            height / MAX_OUTPUT_SIDE,
            width / MAX_OUTPUT_SIDE,
        )

        if spacing_factor <= 1:
            return bounds

        projection = helper.proj_helper
        suggested_spacing = (
            max(projection.row_spacing, projection.col_spacing)
            * spacing_factor
            * SIDD_FIT_SPACING_GROWTH
        )

        if not automatic:
            raise ValueError(
                f"Projected SIDD is {int(width):,} × {int(height):,} pixels, exceeding the 16 megapixels / 16,384 pixels per side limit. Set SIDD pixel spacing to 0 for automatic sizing, or try at least {suggested_spacing:.6g} m."
            )

        projection.row_spacing *= spacing_factor * SIDD_FIT_SPACING_GROWTH
        projection.col_spacing *= spacing_factor * SIDD_FIT_SPACING_GROWTH

    raise ValueError(
        "Could not fit the projected SIDD within output limits; check source geometry or choose a larger SIDD pixel spacing"
    )


def create_sidd(
    file_path: PathInput, output_path: PathInput, options: object
) -> JsonObject:
    """Create a planar detected SIDD from original SICD samples and validated preferences.

    Automatic spacing fits the full scene within the output limits. Display parameters
    are fixed across processing blocks. The source SICD metadata is embedded, and the
    completed product is schema-validated before publication without overwrite.

    Args:
        file_path: Local source product path; the input is never overwritten.
        output_path: Destination path for the new product; existing files are preserved.
        options: Untrusted output settings received from the worker request.
    """

    settings = validate_settings(options)
    output = Path(output_path)

    if output.exists() or output.suffix.lower() != ".sidd":
        raise ValueError("SIDD output must be a new .sidd file")

    from sarpy.io.complex.sicd import SICDReader
    from sarpy.io.general.base import SarpyIOError
    from sarpy.io.product.sidd import SIDDDetails, SIDDReader
    from sarpy.io.product.sidd_schema import get_schema_path
    from sarpy.io.xml.base import validate_xml_from_string

    try:
        SIDDDetails(file_path)
    except (SarpyIOError, ValueError):
        pass
    else:
        raise ValueError(
            "Create SIDD requires a SICD source, not a SIDD product"
        )

    with tempfile.TemporaryDirectory(
        prefix=".nova-sidd-", dir=output.parent
    ) as temporary:
        # Matplotlib is an optional import in SarPy's display remap module.
        os.environ.setdefault("MPLCONFIGDIR", temporary)
        from sarpy.processing.ortho_rectify import (
            BivariateSplineMethod,
            NearestNeighborMethod,
            PGProjection,
        )
        from sarpy.processing.sidd.sidd_product_creation import (
            create_detected_image_sidd,
        )
        from sarpy.visualization.remap import Density, Linear, Logarithmic

        with SICDReader(file_path) as reader:
            metadata = reader.get_sicds_as_tuple()[0]

            try:
                spacing = settings.pixel_spacing or None
                projection = PGProjection(
                    metadata, row_spacing=spacing, col_spacing=spacing
                )
                uses_nearest_neighbor = (
                    settings.interpolation is SiddInterpolation.NEAREST
                )
                projection_method = (
                    NearestNeighborMethod
                    if uses_nearest_neighbor
                    else BivariateSplineMethod
                )
                orthorectification = projection_method(
                    reader,
                    index=0,
                    proj_helper=projection,
                    complex_valued=False,
                )
            except (AttributeError, ValueError, TypeError) as error:
                raise ValueError(
                    "SICD-to-SIDD requires valid image projection, trajectory, and scene geometry"
                ) from error

            fit_output_grid(orthorectification, settings.pixel_spacing == 0)
            mean_amplitude, minimum, maximum = source_statistics(reader)

            if settings.contrast is SiddContrast.DENSITY:
                remap = Density(
                    bit_depth=settings.bit_depth, data_mean=mean_amplitude
                )
            else:
                remap_type = (
                    Linear
                    if settings.contrast is SiddContrast.LINEAR
                    else Logarithmic
                )
                remap = remap_type(
                    bit_depth=settings.bit_depth,
                    min_value=minimum,
                    max_value=maximum,
                )

            temporary_output = Path(temporary) / "detected.sidd"
            create_detected_image_sidd(
                orthorectification,
                temporary,
                output_file=temporary_output.name,
                block_size=SIDD_PROCESSING_BLOCK_SIZE,
                version=settings.version,
                include_sicd=True,
                remap_function=remap,
            )

        with SIDDReader(str(temporary_output)) as product:
            sidd = product.sidd_meta[0]
            urn = SIDD_SCHEMA_URN_TEMPLATE.format(version=settings.version)

            if not validate_xml_from_string(
                sidd.to_xml_bytes(), get_schema_path(urn)
            ):
                raise ValueError(
                    "Generated SIDD metadata failed XML schema validation"
                )

        os.link(temporary_output, output)

    return {"path": str(output)}
