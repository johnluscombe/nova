"""Bounded CPU backprojection of monostatic FX CPHD onto a local ground plane.

No radiometric calibration, autofocus, or terrain correction is inferred.
"""

from __future__ import annotations

import base64
import json
import math
import os
import struct
import tempfile
import zlib
from pathlib import Path
from typing import TYPE_CHECKING, Final

import numpy as np
from constants import (
    CRC32_MASK,
    DISPLAY_STRETCH_PERCENTILES,
    FLAT_PREVIEW_LEVEL,
    MAX_PIXEL_SPACING_METERS,
    PNG_BIT_DEPTH,
    PNG_COLOR_GRAYSCALE,
    PNG_COMPRESSION_DEFLATE,
    PNG_DATA_CHUNK,
    PNG_DATA_URL_PREFIX,
    PNG_END_CHUNK,
    PNG_FILTER_ADAPTIVE,
    PNG_HEADER_CHUNK,
    PNG_HEADER_LAYOUT,
    PNG_INTERLACE_NONE,
    PNG_SIGNATURE,
    PNG_UINT32_LAYOUT,
    UINT8_MAX,
)
from contracts import PreparedAperture
from enums import FormationWindow
from readers import reader_session

if TYPE_CHECKING:
    from collections.abc import Sequence

    from contracts import (
        FloatArray,
        FormationSettings,
        IndexArray,
        JsonObject,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )


SICD_SCHEMA_URN: Final = "urn:SICD:1.3.0"
FORMATION_APPLICATION: Final = "Nova CPU backprojection"
FORMATION_PREVIEW_SUFFIX: Final = ".formation.json"
SPEED_OF_LIGHT_M_PER_SECOND: Final = 299792458.0
FORMATION_IMAGE_SIZES: Final = (64, 128, 256, 512)
FORMATION_MIN_VECTORS: Final = 8
FORMATION_MAX_VECTORS: Final = 4096
FORMATION_MIN_SAMPLES: Final = 4
FORMATION_MAX_SAMPLES: Final = 262144
MIN_VECTOR_NORM: Final = 1e-8
MIN_SPATIAL_BANDWIDTH: Final = 1e-8
MIN_SCENE_ECEF_RADIUS_METERS: Final = 6e6
MAX_PLATFORM_SPEED_METERS_PER_SECOND: Final = 12000
AUTO_SPACING_BANDWIDTH_FACTOR: Final = 0.8
FORMATION_THUMBNAIL_MAX_SIDE: Final = 512
FORMATION_DIAGNOSTIC_MAX_VECTORS: Final = 256
FORMATION_DIAGNOSTIC_SAMPLES: Final = 512
FORMATION_DELAY_NYQUIST_FRACTION: Final = 0.49
MAX_TRAJECTORY_FIT_ERROR_METERS: Final = 0.001
HANN_IMPULSE_RESPONSE_FACTOR: Final = 1.44
UNIFORM_IMPULSE_RESPONSE_FACTOR: Final = 0.886
PREVIEW_ABSOLUTE_CONTRAST_TOLERANCE: Final = 1e-12
PREVIEW_RELATIVE_CONTRAST_TOLERANCE: Final = 1e-6
FORMATION_WEIGHT_FLOOR: Final = 1e-30
FORMATION_RANGE_FFT_OVERSAMPLING: Final = 4
FORMATION_MAX_TRAJECTORY_DEGREE: Final = 5
FORMATION_DIAGNOSTIC_PERCENTAGES: Final = (25, 50, 75)
NANOSECONDS_PER_SECOND: Final = 1e9


# Conventional symbol retained in the phase and propagation-delay equations.
C = SPEED_OF_LIGHT_M_PER_SECOND


def validate_settings(value: object) -> FormationSettings:
    """Validate CPU backprojection settings independently of the renderer and IPC host.

    Args:
        value: Value to validate or interpret.
    """

    if not isinstance(value, dict):
        raise ValueError("Invalid image formation settings")

    size, spacing, count = (
        value.get(key) for key in ("imageSize", "pixelSpacing", "maxVectors")
    )

    if (
        value.get("algorithm") != "backprojection"
        or type(size) is not int
        or size not in FORMATION_IMAGE_SIZES
        or type(spacing) not in (int, float)
        or not math.isfinite(spacing)
        or not 0 <= spacing <= MAX_PIXEL_SPACING_METERS
        or type(count) is not int
        or not FORMATION_MIN_VECTORS <= count <= FORMATION_MAX_VECTORS
    ):
        raise ValueError("Invalid image formation settings")

    try:
        window = FormationWindow(value.get("window"))
    except (ValueError, TypeError) as error:
        raise ValueError("Invalid image formation settings") from error

    return {**value, "window": window}


def unit(vector: FloatArray) -> FloatArray:
    """Normalize a finite geometry vector, rejecting degenerate image-plane directions.

    Args:
        vector: Geometry vector to normalize.
    """

    norm = np.linalg.norm(vector)

    if not np.isfinite(norm) or norm < MIN_VECTOR_NORM:
        raise ValueError("CPHD geometry cannot define an image plane")

    return vector / norm


def validate_formation_source(meta: ScientificMetadata) -> None:
    """Require supported monostatic, uncompressed FX-domain metadata.

    Args:
        meta: Third-party source metadata describing the acquisition and geometry.
    """

    if not hasattr(meta, "SceneCoordinates") or meta.Global.DomainType != "FX":
        raise ValueError(
            "Image formation currently requires FX-domain CPHD 1.x"
        )

    if meta.CollectionID.CollectType != "MONOSTATIC":
        raise ValueError("Image formation currently requires monostatic CPHD")

    if getattr(
        getattr(meta.CollectionID, "RadarMode", None), "ModeType", None
    ) not in (
        "SPOTLIGHT",
        "STRIPMAP",
        "DYNAMIC STRIPMAP",
    ):
        raise ValueError("CPHD is missing its radar collection mode")

    if meta.Global.SGN not in (-1, 1):
        raise ValueError("CPHD is missing its phase sign convention")

    if getattr(meta.Data, "SignalCompressionID", None):
        raise ValueError("Compressed CPHD signal arrays are not supported")


def formation_aperture(
    reader: Reader, settings: FormationSettings
) -> tuple[IndexArray, int]:
    """Choose a centered contiguous source-vector aperture.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        settings: Validated CPU backprojection settings.
    """

    vector_count, sample_count = reader.get_data_size_as_tuple()[0]

    if (
        vector_count < FORMATION_MIN_VECTORS
        or sample_count < FORMATION_MIN_SAMPLES
        or sample_count > FORMATION_MAX_SAMPLES
    ):
        raise ValueError(
            "Image formation requires at least 8 vectors and 4–262144 samples per vector"
        )

    count = min(vector_count, settings["maxVectors"])
    start = (vector_count - count) // 2
    indices = np.arange(start, start + count)

    return indices, sample_count


def read_aperture_pvp(
    reader: Reader, start: int, count: int
) -> dict[str, FloatArray]:
    """Read finite per-vector position, timing, and frequency arrays.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        start: First selected source-vector index.
        count: Number of selected aperture vectors.
    """

    pvp = {}

    for field in (
        "TxPos",
        "RcvPos",
        "SRPPos",
        "TxTime",
        "RcvTime",
        "SC0",
        "SCSS",
        "FX1",
        "FX2",
    ):
        values = reader.read_pvp_variable(field, 0, (start, start + count, 1))
        shape = (count, 3) if field.endswith("Pos") else (count,)

        if (
            values is None
            or np.shape(values) != shape
            or not np.all(np.isfinite(values))
        ):
            raise ValueError(
                f"CPHD is missing finite per-vector {field} coordinates"
            )

        pvp[field] = np.asarray(values, dtype=np.float64)

    return pvp


def validate_aperture_support(pvp: dict[str, FloatArray], ns: int) -> None:
    """Validate monostatic geometry and clip support to source frequency bins.

    Args:
        pvp: Finite per-vector position, timing, and frequency arrays.
        ns: Source frequency-sample count per vector.
    """

    if (
        np.any(pvp["SCSS"] <= 0)
        or np.any(pvp["SC0"] <= 0)
        or np.any(pvp["FX2"] <= pvp["FX1"])
    ):
        raise ValueError(
            "CPHD frequency coordinates must have positive spacing and valid support"
        )

    # A SICD monostatic ARP cannot describe distinct transmit/receive tracks.
    # Permit only the small platform displacement during the round-trip time.
    separation = np.linalg.norm(pvp["TxPos"] - pvp["RcvPos"], axis=1)
    travel = np.abs(pvp["RcvTime"] - pvp["TxTime"])

    if np.any(
        separation
        > np.maximum(1.0, MAX_PLATFORM_SPEED_METERS_PER_SECOND * travel)
    ):
        raise ValueError(
            "Transmit/receive geometry is outside monostatic support"
        )

    pvp["FX1"] = np.maximum(pvp["FX1"], pvp["SC0"])
    pvp["FX2"] = np.minimum(pvp["FX2"], pvp["SC0"] + (ns - 1) * pvp["SCSS"])

    if np.any(pvp["FX2"] <= pvp["FX1"]) or np.any(
        pvp["RcvTime"] < pvp["TxTime"]
    ):
        raise ValueError(
            "CPHD has invalid frequency support or transmit/receive times"
        )


def aperture_times(
    reader: Reader, start: int, count: int, pvp: dict[str, FloatArray]
) -> FloatArray:
    """Reject invalid signal flags and require increasing midpoint times.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        start: First selected source-vector index.
        count: Number of selected aperture vectors.
        pvp: Finite per-vector position, timing, and frequency arrays.
    """

    signal = reader.read_pvp_variable("SIGNAL", 0, (start, start + count, 1))

    if signal is not None and not np.all(signal == 1):
        raise ValueError(
            "Selected aperture contains vectors marked as invalid signal; choose a smaller aperture"
        )

    times = (pvp["TxTime"] + pvp["RcvTime"]) / 2

    if np.any(np.diff(times) <= 0):
        raise ValueError("CPHD vector times must be strictly increasing")

    return times


def formation_geometry(
    meta: ScientificMetadata, pvp: dict[str, FloatArray], count: int
) -> tuple[FloatArray, FloatArray, FloatArray, list[float], list[FloatArray]]:
    """Define a finite local ground plane and its spatial bandwidth.

    Args:
        meta: Third-party source metadata describing the acquisition and geometry.
        pvp: Finite per-vector position, timing, and frequency arrays.
        count: Number of selected aperture vectors.
    """

    from sarpy.geometry.geocoords import wgs_84_norm

    try:
        center = np.asarray(
            meta.SceneCoordinates.IARP.ECF.get_array(), dtype=np.float64
        )
    except AttributeError as error:
        raise ValueError(
            "CPHD requires an ECEF scene reference point"
        ) from error

    if (
        not np.all(np.isfinite(center))
        or np.linalg.norm(center) < MIN_SCENE_ECEF_RADIUS_METERS
    ):
        raise ValueError("CPHD scene reference point is invalid")

    normal = wgs_84_norm(center)
    aperture_positions = (pvp["TxPos"] + pvp["RcvPos"]) / 2
    look_vector = center - aperture_positions[count // 2]
    row = unit(look_vector - np.dot(look_vector, normal) * normal)
    column = unit(np.cross(normal, row))
    two_way_direction = (center - pvp["TxPos"]) / np.linalg.norm(
        center - pvp["TxPos"], axis=1
    )[:, None]
    two_way_direction += (center - pvp["RcvPos"]) / np.linalg.norm(
        center - pvp["RcvPos"], axis=1
    )[:, None]
    frequencies = np.stack([pvp["FX1"], pvp["FX2"]], axis=1)
    spectra = [
        frequencies * (two_way_direction @ axis)[:, None] / C
        for axis in (row, column)
    ]
    bandwidths = [float(np.ptp(spectrum)) for spectrum in spectra]

    if min(bandwidths) < MIN_SPATIAL_BANDWIDTH:
        raise ValueError("Selected aperture has insufficient spatial bandwidth")

    return center, row, column, bandwidths, spectra


def formation_spacing(
    settings: FormationSettings, bandwidths: Sequence[float]
) -> float:
    """Choose automatic spacing or reject spatially undersampled output.

    Args:
        settings: Validated CPU backprojection settings.
        bandwidths: Spatial-frequency bandwidth along each output axis.
    """

    spacing = settings["pixelSpacing"] or AUTO_SPACING_BANDWIDTH_FACTOR / max(
        bandwidths
    )

    if spacing * max(bandwidths) > 1:
        raise ValueError(
            f"Pixel spacing is too coarse for this aperture; use automatic spacing or at most {1 / max(bandwidths):.6g} m"
        )

    return spacing


def prepare(reader: Reader, settings: FormationSettings) -> PreparedAperture:
    """Prepare a validated first-channel aperture for CPU backprojection.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        settings: Validated CPU backprojection settings.
    """

    metadata = reader.cphd_meta
    validate_formation_source(metadata)
    indices, sample_count = formation_aperture(reader, settings)
    start, count = int(indices[0]), len(indices)
    pvp = read_aperture_pvp(reader, start, count)
    validate_aperture_support(pvp, sample_count)
    times = aperture_times(reader, start, count, pvp)
    center, row, column, bandwidths, spectra = formation_geometry(
        metadata, pvp, count
    )
    spacing = formation_spacing(settings, bandwidths)

    return PreparedAperture(
        metadata,
        indices,
        sample_count,
        pvp,
        times,
        center,
        row,
        column,
        spacing,
        bandwidths,
        spectra,
    )


def diagnostic_preview(values: Samples) -> str:
    """Small, display-only log-amplitude PNG; never substitutes for source data.

    Args:
        values: Numerical array for this processing stage.
    """

    step = max(1, math.ceil(max(values.shape) / FORMATION_THUMBNAIL_MAX_SIDE))
    magnitude = np.log1p(np.abs(values[::step, ::step]).astype(np.float64))
    finite = np.isfinite(magnitude)
    pixels = np.zeros(magnitude.shape, dtype=np.uint8)

    if finite.any():
        low, high = np.percentile(
            magnitude[finite], DISPLAY_STRETCH_PERCENTILES
        )

        if high - low > max(
            PREVIEW_ABSOLUTE_CONTRAST_TOLERANCE,
            abs(high) * PREVIEW_RELATIVE_CONTRAST_TOLERANCE,
        ):
            pixels = np.clip(
                np.where(finite, (magnitude - low) / (high - low), 0)
                * UINT8_MAX,
                0,
                UINT8_MAX,
            ).astype(np.uint8)
        else:
            pixels[finite] = FLAT_PREVIEW_LEVEL

    def chunk(kind: bytes, data: bytes) -> bytes:
        """Encode a PNG chunk with its length and CRC checksum.

        Args:
            kind: Four-byte PNG chunk identifier.
            data: Binary payload to encode.
        """

        return (
            struct.pack(PNG_UINT32_LAYOUT, len(data))
            + kind
            + data
            + struct.pack(
                PNG_UINT32_LAYOUT, zlib.crc32(kind + data) & CRC32_MASK
            )
        )

    height, width = pixels.shape
    png = (
        PNG_SIGNATURE
        + chunk(
            PNG_HEADER_CHUNK,
            struct.pack(
                PNG_HEADER_LAYOUT,
                width,
                height,
                PNG_BIT_DEPTH,
                PNG_COLOR_GRAYSCALE,
                PNG_COMPRESSION_DEFLATE,
                PNG_FILTER_ADAPTIVE,
                PNG_INTERLACE_NONE,
            ),
        )
        + chunk(
            PNG_DATA_CHUNK,
            zlib.compress(b"".join(b"\0" + row.tobytes() for row in pixels)),
        )
        + chunk(PNG_END_CHUNK, b"")
    )

    return PNG_DATA_URL_PREFIX + base64.b64encode(png).decode("ascii")


def product(
    identifier: str, title: str, description: str, values: Samples
) -> JsonObject:
    """Build a display-only diagnostic record from a numerical processing array.

    Args:
        identifier: Stable diagnostic product identifier.
        title: Human-readable diagnostic title.
        description: Explanation of the diagnostic preview and its axes.
        values: Numerical array for this processing stage.
    """

    return dict(
        id=identifier,
        title=title,
        description=description,
        previewDataUrl=diagnostic_preview(values),
    )


def compress_vector(
    reader: Reader,
    prepared: PreparedAperture,
    i: int,
    points: Samples,
    taper: FloatArray,
    nfft: int,
) -> tuple[Samples, FloatArray, FloatArray, FloatArray, Samples, float]:
    """Range-compress one vector and retain its carrier and delay coordinates.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        i: Index within the selected aperture.
        points: Coordinates to transform or clip.
        taper: Frequency weights applied to each source vector.
        nfft: Transform length used for range compression.
    """

    metadata, indices, sample_count, pvp, *_ = prepared
    phase_sign = metadata.Global.SGN
    first_frequency, frequency_spacing = pvp["SC0"][i], pvp["SCSS"][i]
    frequencies = first_frequency + np.arange(sample_count) * frequency_spacing
    support = (frequencies >= pvp["FX1"][i]) & (frequencies <= pvp["FX2"][i])
    weights = taper * support

    if np.count_nonzero(weights) < 2:
        raise ValueError(
            "CPHD frequency support contains too few usable samples"
        )

    samples = reader.read(
        slice(int(indices[i]), int(indices[i]) + 1),
        slice(0, sample_count),
        index=0,
        squeeze=False,
    ).reshape(-1)

    if not np.all(np.isfinite(samples)):
        raise ValueError("CPHD signal contains nonfinite samples")

    reference = np.linalg.norm(
        pvp["TxPos"][i] - pvp["SRPPos"][i]
    ) + np.linalg.norm(pvp["RcvPos"][i] - pvp["SRPPos"][i])
    delay = (
        np.linalg.norm(points - pvp["TxPos"][i], axis=-1)
        + np.linalg.norm(points - pvp["RcvPos"][i], axis=-1)
        - reference
    ) / C
    bins = np.fft.fftshift(np.fft.fftfreq(nfft, frequency_spacing))

    if delay.min() < bins[0] or delay.max() > bins[-1]:
        raise ValueError(
            "Output scene exceeds the unambiguous delay interval; reduce output size or pixel spacing"
        )

    uses_inverse_transform = phase_sign == -1
    if uses_inverse_transform:
        profile = np.fft.ifft(samples * weights, nfft) * nfft
    else:
        profile = np.fft.fft(samples * weights, nfft)

    profile = np.fft.fftshift(profile)
    carrier_frequency = (
        first_frequency + (sample_count // 2) * frequency_spacing
    )

    # Interpolate the baseband envelope, then restore its carrier phase.
    profile *= np.exp(
        -phase_sign * 2j * np.pi * (first_frequency - carrier_frequency) * bins
    )

    return samples, weights, delay, bins, profile, carrier_frequency


class BackprojectionDiagnostics:
    """Bounded display-only previews, independent of the coherent image accumulator."""

    def __init__(
        self, indices: IndexArray, ns: int, pvp: dict[str, FloatArray]
    ) -> None:
        """Prepare common source and delay grids for diagnostic thumbnails.

        Args:
            indices: Zero-based source-vector indices in the selected aperture.
            ns: Source frequency-sample count per vector.
            pvp: Finite per-vector position, timing, and frequency arrays.
        """

        self.diagnostic_rows = np.unique(
            np.linspace(
                0,
                len(indices) - 1,
                min(FORMATION_DIAGNOSTIC_MAX_VECTORS, len(indices)),
            ).astype(int)
        )
        self.diagnostic_columns = np.unique(
            np.linspace(
                0, ns - 1, min(FORMATION_DIAGNOSTIC_SAMPLES, ns)
            ).astype(int)
        )
        self.input_samples = np.zeros(
            (len(self.diagnostic_rows), len(self.diagnostic_columns)),
            dtype=np.complex64,
        )
        self.windowed_samples = np.zeros_like(self.input_samples)
        self.range_samples = np.zeros(
            (len(self.diagnostic_rows), FORMATION_DIAGNOSTIC_SAMPLES),
            dtype=np.float64,
        )
        self.row_lookup = {
            int(value): i for i, value in enumerate(self.diagnostic_rows)
        }
        # All range-profile thumbnails share a delay grid despite per-vector SCSS.
        self.delay_extent = FORMATION_DELAY_NYQUIST_FRACTION / float(
            pvp["SCSS"].max()
        )
        self.diagnostic_delays = np.linspace(
            -self.delay_extent, self.delay_extent, FORMATION_DIAGNOSTIC_SAMPLES
        )
        self.checkpoints = {
            math.ceil(len(indices) * fraction / 100) - 1: fraction
            for fraction in FORMATION_DIAGNOSTIC_PERCENTAGES
        }
        self.partial_products = []

    def record(
        self,
        i: int,
        samples: Samples,
        weights: FloatArray,
        aperture_weight: float,
        bins: FloatArray,
        profile: Samples,
    ) -> None:
        """Retain sampled input, weighted input, and range-compressed envelopes.

        Args:
            i: Index within the selected aperture.
            samples: Source samples; complex and detected arrays retain their stored
                numerical meaning.
            weights: Frequency weights including the valid source support.
            aperture_weight: Weight of the current source vector in the coherent
                aperture.
            bins: Relative-delay coordinates for the range-compressed profile, in
                seconds.
            profile: Complex range-compressed source profile.
        """

        if i in self.row_lookup:
            row_index = self.row_lookup[i]
            self.input_samples[row_index] = samples[self.diagnostic_columns]
            self.windowed_samples[row_index] = (
                samples * weights * aperture_weight
            )[self.diagnostic_columns]
            self.range_samples[row_index] = np.interp(
                self.diagnostic_delays, bins, np.abs(profile)
            )

    def checkpoint(
        self, i: int, image: Samples, total_weight: float, indices: IndexArray
    ) -> None:
        """Append a normalized partial-aperture preview at fixed progress milestones.

        Args:
            i: Index within the selected aperture.
            image: Decoded display image to encode.
            total_weight: Accumulated frequency/aperture normalization weight.
            indices: Zero-based source-vector indices in the selected aperture.
        """

        if i in self.checkpoints:
            fraction = self.checkpoints[i]
            self.partial_products.append(
                product(
                    f"aperture-{fraction}",
                    f"{fraction}% aperture",
                    (
                        f"Coherent sum after {i + 1} of {len(indices)} selected vectors. "
                        "Horizontal: ground column; vertical: ground row. "
                        "Log-amplitude display with independent contrast stretch."
                    ),
                    image / max(total_weight, FORMATION_WEIGHT_FLOOR),
                )
            )

    def publish(
        self,
        products: list[JsonObject],
        settings: FormationSettings,
        image: Samples,
        indices: IndexArray,
    ) -> None:
        """Append the ordered input, intermediate, and final display products.

        Args:
            products: Optional list receiving display-only diagnostic processing
                previews.
            settings: Validated CPU backprojection settings.
            image: Decoded display image to encode.
            indices: Zero-based source-vector indices in the selected aperture.
        """

        products.extend(
            [
                product(
                    "input",
                    "Input phase history",
                    (
                        f"Selected first-channel aperture: vectors {indices[0]}–{indices[-1]}. "
                        "Horizontal: frequency sample index; vertical: vector index. "
                        "Sampled log-amplitude preview."
                    ),
                    self.input_samples,
                ),
                product(
                    "windowed",
                    "Windowed phase history",
                    (
                        f"{settings['window'].capitalize()} frequency and aperture weights, "
                        "including valid frequency support. "
                        "Horizontal: frequency sample index; vertical: vector index. "
                        "Sampled log-amplitude preview."
                    ),
                    self.windowed_samples,
                ),
                product(
                    "range-compressed",
                    "Range-compressed profiles",
                    (
                        "Before backprojection. Horizontal: relative delay from "
                        f"{-self.delay_extent * NANOSECONDS_PER_SECOND:.6g} to "
                        f"{self.delay_extent * NANOSECONDS_PER_SECOND:.6g} ns, "
                        "relative to each vector's SRP; vertical: vector index. "
                        "Sampled log-amplitude preview."
                    ),
                    self.range_samples,
                ),
                *self.partial_products,
                product(
                    "final",
                    "Uncalibrated SICD",
                    "Completed coherent sum on the local ground plane. Select this slide to use the image analysis tools.",
                    image,
                ),
            ]
        )


def backproject(
    reader: Reader,
    prepared: PreparedAperture,
    settings: FormationSettings,
    products: list[JsonObject] | None = None,
) -> Samples:
    """Coherently accumulate range-compressed vectors on a local ground-plane pixel grid.

    Reads one source vector at a time, respects per-vector frequency support and phase
    sign, and optionally appends bounded previews of intermediate processing stages.
    The returned complex64 image is normalized but not radiometrically calibrated.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        settings: Validated CPU backprojection settings.
        products: Optional list receiving display-only diagnostic processing previews.
    """

    (
        metadata,
        indices,
        sample_count,
        pvp,
        times,
        center,
        row_direction,
        column_direction,
        spacing,
        bandwidths,
        spectra,
    ) = prepared
    size, phase_sign = settings["imageSize"], metadata.Global.SGN
    pixel_offsets = (np.arange(size) - size // 2) * spacing
    points = (
        center
        + pixel_offsets[:, None, None] * row_direction
        + pixel_offsets[None, :, None] * column_direction
    )
    image = np.zeros((size, size), dtype=np.complex128)
    fft_size = 1 << math.ceil(
        math.log2(sample_count * FORMATION_RANGE_FFT_OVERSAMPLING)
    )
    uses_hann_window = settings["window"] == FormationWindow.HANN
    frequency_taper = (
        np.hanning(sample_count) if uses_hann_window else np.ones(sample_count)
    )
    aperture_weights = (
        np.hanning(len(indices)) if uses_hann_window else np.ones(len(indices))
    )
    total_weight = 0.0
    diagnostics = BackprojectionDiagnostics(indices, sample_count, pvp)

    for aperture_index, _source_vector in enumerate(indices):
        samples, weights, delay, bins, profile, carrier_frequency = (
            compress_vector(
                reader,
                prepared,
                aperture_index,
                points,
                frequency_taper,
                fft_size,
            )
        )

        if products is not None:
            diagnostics.record(
                aperture_index,
                samples,
                weights,
                aperture_weights[aperture_index],
                bins,
                profile,
            )

        values = np.interp(delay, bins, profile.real) + 1j * np.interp(
            delay, bins, profile.imag
        )
        image += (
            aperture_weights[aperture_index]
            * values
            * np.exp(-phase_sign * 2j * np.pi * carrier_frequency * delay)
        )
        total_weight += aperture_weights[aperture_index] * weights.sum()

        if products is not None:
            diagnostics.checkpoint(aperture_index, image, total_weight, indices)

    image /= total_weight

    # Shift the common spatial carrier to baseband before sampling/export.
    spatial_frequency_centers = [
        (float(s.min()) + float(s.max())) / 2 for s in spectra
    ]
    image *= np.exp(
        phase_sign
        * 2j
        * np.pi
        * (
            pixel_offsets[:, None] * spatial_frequency_centers[0]
            + pixel_offsets[None, :] * spatial_frequency_centers[1]
        )
    )

    if not np.all(np.isfinite(image)):
        raise ValueError("Image formation produced nonfinite samples")

    if products is not None:
        diagnostics.publish(products, settings, image, indices)

    return image.astype(np.complex64)


def fit_trajectory(
    pvp: dict[str, FloatArray], times: FloatArray
) -> list[FloatArray]:
    """Fit a millimeter-accurate monostatic platform trajectory.

    Args:
        pvp: Finite per-vector position, timing, and frequency arrays.
        times: Strictly increasing midpoint times of the selected aperture vectors, in
            seconds.
    """

    aperture_positions = (pvp["TxPos"] + pvp["RcvPos"]) / 2
    polynomials = [
        np.polynomial.Polynomial.fit(
            times,
            aperture_positions[:, axis],
            min(FORMATION_MAX_TRAJECTORY_DEGREE, len(times) - 1),
        )
        .convert()
        .coef
        for axis in range(3)
    ]
    fitted = np.stack(
        [
            np.polynomial.polynomial.polyval(times, polynomial)
            for polynomial in polynomials
        ],
        axis=1,
    )

    if (
        np.max(np.linalg.norm(fitted - aperture_positions, axis=1))
        > MAX_TRAJECTORY_FIT_ERROR_METERS
    ):
        raise ValueError(
            "Selected aperture trajectory cannot be represented accurately; choose a smaller aperture"
        )

    return polynomials


def channel_polarization(meta: ScientificMetadata) -> tuple[str, str]:
    """Map the selected CPHD channel polarization into SICD vocabulary.

    Args:
        meta: Third-party source metadata describing the acquisition and geometry.
    """

    parameters = getattr(meta.Channel, "Parameters", None)
    channel = next(
        (
            item
            for item in (parameters or [])
            if item.Identifier == meta.Data.Channels[0].Identifier
        ),
        None,
    )
    polarization = getattr(channel, "Polarization", None)
    transmit_polarization, receive_polarization = (
        getattr(polarization, "TxPol", "UNKNOWN"),
        getattr(polarization, "RcvPol", "UNKNOWN"),
    )
    # SICD does not accept CPHD's extended polarization vocabulary verbatim.
    transmit_polarization = (
        transmit_polarization
        if transmit_polarization in ("H", "V", "RHC", "LHC")
        else "UNKNOWN"
    )
    receive_polarization = (
        receive_polarization
        if receive_polarization in ("H", "V", "RHC", "LHC")
        else "UNKNOWN"
    )
    combined = (
        f"{transmit_polarization}:{receive_polarization}"
        if transmit_polarization != "UNKNOWN"
        and receive_polarization != "UNKNOWN"
        else "UNKNOWN"
    )

    return transmit_polarization, combined


def grid_directions(
    prepared: PreparedAperture, settings: FormationSettings
) -> list[dict[str, object]]:
    """Build bandwidth and weighting records for the two ground-plane axes.

    Args:
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        settings: Validated CPU backprojection settings.
    """

    metadata, _, _, _, _, _, row, column, spacing, bandwidths, spectra = (
        prepared
    )
    directions = []
    uses_hann_window = settings["window"] == FormationWindow.HANN
    window_name = "HANNING" if uses_hann_window else "UNIFORM"
    impulse_response_factor = (
        HANN_IMPULSE_RESPONSE_FACTOR
        if uses_hann_window
        else UNIFORM_IMPULSE_RESPONSE_FACTOR
    )

    for vector, bandwidth, spectrum in zip((row, column), bandwidths, spectra):
        directions.append(
            dict(
                UVectECF=vector,
                SS=spacing,
                Sgn=metadata.Global.SGN,
                ImpRespBW=bandwidth,
                ImpRespWid=impulse_response_factor / bandwidth,
                KCtr=(float(spectrum.min()) + float(spectrum.max())) / 2,
                DeltaK1=-bandwidth / 2,
                DeltaK2=bandwidth / 2,
                DeltaKCOAPoly=[[0]],
                WgtType={"WindowName": window_name},
            )
        )

    return directions


def image_corners(
    prepared: PreparedAperture, settings: FormationSettings
) -> list[FloatArray]:
    """Geolocate the four output pixel-center corners on the local plane.

    Args:
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        settings: Validated CPU backprojection settings.
    """

    from sarpy.geometry.geocoords import ecf_to_geodetic

    center, row, column, spacing = (
        prepared.center,
        prepared.row,
        prepared.column,
        prepared.spacing,
    )
    size = settings["imageSize"]
    corners = []

    for row_index, column_index in (
        (0, 0),
        (0, size - 1),
        (size - 1, size - 1),
        (size - 1, 0),
    ):
        geodetic_coordinates = ecf_to_geodetic(
            center
            + (row_index - size // 2) * spacing * row
            + (column_index - size // 2) * spacing * column
        )
        corners.append(geodetic_coordinates[:2])

    return corners


def sicd_collection_fields(
    meta: ScientificMetadata, indices: IndexArray
) -> dict[str, object]:
    """Describe the original collection and Nova formation provenance.

    Args:
        meta: Third-party source metadata describing the acquisition and geometry.
        indices: Zero-based source-vector indices in the selected aperture.
    """

    return {
        "CollectionInfo": {
            "CollectorName": meta.CollectionID.CollectorName,
            "CoreName": meta.CollectionID.CoreName + "_Nova_BP",
            "CollectType": "MONOSTATIC",
            "RadarMode": {"ModeType": meta.CollectionID.RadarMode.ModeType},
            "Classification": meta.CollectionID.Classification,
            "Parameters": {
                "SourceChannel": meta.Data.Channels[0].Identifier,
                "ImageFormation": FORMATION_APPLICATION,
                "Radiometry": "Uncalibrated",
                "SourceVectorStart": str(indices[0]),
                "SourceVectorCount": str(len(indices)),
            },
        },
        "ImageCreation": {
            "Application": FORMATION_APPLICATION,
            "DateTime": np.datetime64("now", "us"),
            "Profile": "Local ground plane",
        },
    }


def sicd_image_fields(
    prepared: PreparedAperture,
    settings: FormationSettings,
    directions: list[dict[str, object]],
    corners: list[FloatArray],
) -> dict[str, object]:
    """Describe the output image shape, ground grid, and geolocated corners.

    Args:
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        settings: Validated CPU backprojection settings.
        directions: Validated row/column bandwidth and weighting records for the output
            grid.
        corners: Latitude/longitude of the four output pixel-center corners.
    """

    size, center, times = settings["imageSize"], prepared.center, prepared.times

    return {
        "ImageData": {
            "PixelType": "RE32F_IM32F",
            "NumRows": size,
            "NumCols": size,
            "FirstRow": 0,
            "FirstCol": 0,
            "FullImage": [size, size],
            "SCPPixel": [size // 2, size // 2],
        },
        "GeoData": {"SCP": {"ECF": center}, "ImageCorners": corners},
        "Grid": {
            "ImagePlane": "GROUND",
            "Type": "PLANE",
            "TimeCOAPoly": [[float(times[len(times) // 2])]],
            "Row": directions[0],
            "Col": directions[1],
        },
    }


def sicd_acquisition_fields(
    prepared: PreparedAperture,
    collection_start: np.datetime64,
    polynomials: list[FloatArray],
    tx: str,
    combined: str,
) -> dict[str, object]:
    """Describe the aperture timing, platform trajectory, and radar processing.

    Args:
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        collection_start: UTC collection epoch from the source metadata.
        polynomials: ECEF platform-coordinate polynomial coefficients in ascending
            order.
        tx: Transmit polarization in the SICD vocabulary.
        combined: Combined transmit/receive polarization in the SICD vocabulary.
    """

    pvp, times = prepared.pvp, prepared.times
    minimum_frequency, maximum_frequency = (
        float(pvp["FX1"].min()),
        float(pvp["FX2"].max()),
    )

    return {
        "Timeline": {
            "CollectStart": collection_start,
            "CollectDuration": float(max(pvp["RcvTime"].max(), times.max())),
        },
        "Position": {"ARPPoly": dict(zip(("X", "Y", "Z"), polynomials))},
        "RadarCollection": {
            "TxFrequency": {"Min": minimum_frequency, "Max": maximum_frequency},
            "TxPolarization": tx,
            "RcvChannels": [{"index": 1, "TxRcvPolarization": combined}],
        },
        "ImageFormation": {
            "RcvChanProc": {"NumChanProc": 1, "ChanIndices": [1]},
            "TxRcvPolarizationProc": combined,
            "TStartProc": float(times[0]),
            "TEndProc": float(times[-1]),
            "TxFrequencyProc": {
                "MinProc": minimum_frequency,
                "MaxProc": maximum_frequency,
            },
            "ImageFormAlgo": "OTHER",
            "STBeamComp": "NO",
            "ImageBeamComp": "NO",
            "AzAutofocus": "NO",
            "RgAutofocus": "NO",
        },
    }


def sicd_metadata(
    prepared: PreparedAperture, settings: FormationSettings
) -> ScientificMetadata:
    """Construct SICD metadata for the formed local-plane image and validate its XML schema.

    The trajectory fit must retain millimeter accuracy over the selected aperture.
    Backprojection is recorded as OTHER and no radiometric calibration is inferred.

    Args:
        prepared: Validated aperture, per-vector coordinates, and ground-plane geometry.
        settings: Validated CPU backprojection settings.
    """

    from sarpy.io.complex.sicd_elements.SICD import SICDType

    metadata = prepared.metadata
    polynomials = fit_trajectory(prepared.pvp, prepared.times)
    collection_start = getattr(
        getattr(metadata.Global, "Timeline", None), "CollectionStart", None
    )

    if collection_start is None:
        raise ValueError("CPHD is missing its collection start time")

    transmit_polarization, combined_polarization = channel_polarization(
        metadata
    )
    directions = grid_directions(prepared, settings)
    corners = image_corners(prepared, settings)
    result = SICDType(
        **sicd_collection_fields(metadata, prepared.indices),
        **sicd_image_fields(prepared, settings, directions, corners),
        **sicd_acquisition_fields(
            prepared,
            collection_start,
            polynomials,
            transmit_polarization,
            combined_polarization,
        ),
    )
    result.derive()
    from sarpy.io.complex.sicd_schema import get_schema_path
    from sarpy.io.xml.base import validate_xml_from_string

    # OTHER is a schema-supported algorithm. SarPy's detailed checker treats
    # all OTHER algorithms as failures because it cannot validate their models.

    if not validate_xml_from_string(
        result.to_xml_bytes(), get_schema_path(SICD_SCHEMA_URN)
    ):
        raise ValueError("CPHD geometry could not produce valid SICD metadata")

    return result


def form_sicd(
    file_path: PathInput, output_path: PathInput, options: object
) -> JsonObject:
    """Form and publish a new SICD with retained diagnostic previews beside it.

    Complete temporary files are linked into place without replacing an existing
    product; source handles and temporary files are released on failure.

    Args:
        file_path: Local source product path; the input is never overwritten.
        output_path: Destination path for the new product; existing files are preserved.
        options: Untrusted output settings received from the worker request.
    """

    from sarpy.io.complex.sicd import SICDWriter
    from sarpy.io.phase_history.cphd import CPHDReader

    settings = validate_settings(options)
    output = Path(output_path)

    if output.exists() or output.suffix.lower() != ".sicd":
        raise ValueError("SICD output must be a new .sicd file")

    temporary = None
    preview_temporary = None

    try:
        with reader_session(file_path, CPHDReader) as reader:
            prepared = prepare(reader, settings)
            metadata = sicd_metadata(prepared, settings)
            products = []
            image = backproject(reader, prepared, settings, products)

            with tempfile.NamedTemporaryFile(
                prefix=".nova-formation-", dir=output.parent, delete=False
            ) as handle:
                temporary = handle.name

            with SICDWriter(
                temporary, metadata, check_existence=False
            ) as writer:
                writer.write_chip(image)

            # Publish only complete files and never replace an existing product.
            sidecar = Path(str(output) + FORMATION_PREVIEW_SUFFIX)

            # Both files must be complete before exposing the SICD to the application.
            with tempfile.NamedTemporaryFile(
                mode="w",
                encoding="utf-8",
                prefix=".nova-previews-",
                dir=output.parent,
                delete=False,
            ) as handle:
                preview_temporary = handle.name
                json.dump(
                    dict(version=1, products=products), handle, allow_nan=False
                )

            os.link(preview_temporary, sidecar)

            try:
                os.link(temporary, output)
            except Exception:
                sidecar.unlink()

                raise

            return {"path": str(output)}
    finally:
        if temporary is not None:
            os.unlink(temporary)

        if preview_temporary is not None:
            os.unlink(preview_temporary)
