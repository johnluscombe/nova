"""Values shared by multiple scientific readers and image operations.

Reader-specific constants live with their reader. Raster routing extensions stay
local so radar-only Scientific Imagery overrides remain usable.
"""

from typing import Final

from enums import ReaderType, ScalingMode

# Product structure and format-defined metadata fields.
SAFE_MANIFEST_NAME: Final = "manifest.safe"


# Persisted provenance and output encoding contracts.
PNG_DATA_URL_PREFIX: Final = "data:image/png;base64,"
PNG_SIGNATURE: Final = b"\x89PNG\r\n\x1a\n"
PNG_HEADER_CHUNK: Final = b"IHDR"
PNG_DATA_CHUNK: Final = b"IDAT"
PNG_END_CHUNK: Final = b"IEND"
PNG_HEADER_LAYOUT: Final = ">IIBBBBB"
PNG_UINT32_LAYOUT: Final = ">I"


# Numerical representations and shared source-value labels.
SOURCE_INTENSITY_LABEL: Final = "Source intensity"
DERIVED_INTENSITY_LABEL: Final = "Derived image intensity"
RGB_LUMINANCE_LABEL: Final = "Source RGB luminance (0–255)"

ERROR_COMPLEX_SCALING_UNAVAILABLE: Final = (
    "Derived image pixels do not support complex scaling"
)
ERROR_SCALING_UNAVAILABLE: Final = "Scaling is unavailable for this image"


# Header probes and routing tables do not import optional format decoders.
CPHD_SIGNATURE: Final[bytes] = ReaderType.CPHD.encode("ascii")
CRSD_SIGNATURE: Final[bytes] = ReaderType.CRSD.encode("ascii")
NITF_VERSION: Final = "NITF02.10"
NITF_SIGNATURE: Final[bytes] = NITF_VERSION.encode("ascii")
TIFF_SIGNATURES: Final = (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+")
NISAR_EXTENSIONS: Final = (".h5", ".hdf5", ".hdf")
ENVI_EXTENSIONS: Final = (
    ".hdr",
    ".dat",
    ".img",
    ".bin",
    ".raw",
    ".bil",
    ".bip",
    ".bsq",
    ".sli",
    ".envi",
)
UAVSAR_EXTENSIONS: Final = (".ann", ".slc", ".mlc", ".grd")

SCALING_LABELS: Final[dict[ScalingMode, str]] = {
    ScalingMode.AMPLITUDE: "Source amplitude",
    ScalingMode.REAL: "Real component",
    ScalingMode.IMAGINARY: "Imaginary component",
    ScalingMode.PHASE: "Phase (degrees)",
    ScalingMode.POWER: "Power (linear)",
    ScalingMode.LOG_POWER: "Power (dB, reference = 1 source power unit)",
    ScalingMode.RELATIVE_POWER: "Relative power (dB, sampled peak = 0)",
    ScalingMode.RCS: "RCS (m²)",
    ScalingMode.RCS_DB: "RCS (dBsm)",
    ScalingMode.SIGMA_ZERO: "Sigma-zero (linear)",
    ScalingMode.SIGMA_ZERO_DB: "Sigma-zero (dB)",
    ScalingMode.BETA_ZERO: "Beta-zero (linear)",
    ScalingMode.BETA_ZERO_DB: "Beta-zero (dB)",
    ScalingMode.GAMMA_ZERO: "Gamma-zero (linear)",
    ScalingMode.GAMMA_ZERO_DB: "Gamma-zero (dB)",
}


# Display mapping and bounded numerical sampling.
PREVIEW_MAX_SIDE: Final = 1600
SLICE_MAX_SAMPLES: Final = 4096
DISPLAY_STRETCH_PERCENTILES: Final = (1, 99)
UINT8_MAX: Final = 255
FLAT_PREVIEW_LEVEL: Final = 127
REC709_LUMINANCE_WEIGHTS: Final = (0.2126, 0.7152, 0.0722)
POWER_DECIBEL_FACTOR: Final = 10

# Source safety limits and bounded metadata reads.
DEFAULT_SOURCE_PIXEL_LIMIT: Final = 1_000_000_000
MAX_SIDECAR_BYTES: Final = 5 * 1024 * 1024


# Shared scientific processing constraints.
MAX_PIXEL_SPACING_METERS: Final = 1000


# Shared PNG wire values (ISO/IEC 15948).
PNG_BIT_DEPTH: Final = 8
PNG_COLOR_GRAYSCALE: Final = 0
PNG_COMPRESSION_DEFLATE: Final = 0
PNG_FILTER_ADAPTIVE: Final = 0
PNG_INTERLACE_NONE: Final = 0
CRC32_MASK: Final = 0xFFFFFFFF
