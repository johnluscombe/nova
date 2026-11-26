"""Domain choices shared by scientific processing and worker protocol adapters."""

from enum import Enum


class StringEnum(str, Enum):
    """String protocol values with enum membership and plain-string formatting."""

    def __str__(self) -> str:
        """Return the wire value for logging, metadata, and third-party adapters."""

        return self.value


class ScalingMode(StringEnum):
    """Closed set of numerical representations supported by scientific readers."""

    AMPLITUDE = "amplitude"
    REAL = "real"
    IMAGINARY = "imaginary"
    PHASE = "phase"
    POWER = "power"
    LOG_POWER = "log-power"
    RELATIVE_POWER = "relative-power"
    RCS = "rcs"
    RCS_DB = "rcs-db"
    SIGMA_ZERO = "sigma-zero"
    SIGMA_ZERO_DB = "sigma-zero-db"
    BETA_ZERO = "beta-zero"
    BETA_ZERO_DB = "beta-zero-db"
    GAMMA_ZERO = "gamma-zero"
    GAMMA_ZERO_DB = "gamma-zero-db"


class FormationWindow(StringEnum):
    """Frequency and aperture taper choices for CPU backprojection."""

    HANN = "hann"
    UNIFORM = "uniform"


class ReaderType(StringEnum):
    """Reader-family dispatch identifiers, including third-party string values."""

    TIFF = "TIFF"
    SIDD = "SIDD"
    SICD = "SICD"
    CPHD = "CPHD"
    CRSD = "CRSD"
    NISAR = "NISAR"
    SENTINEL1 = "SENTINEL1"
    NATIVE_SLC = "NATIVE_SLC"
    UAVSAR = "UAVSAR"
    PALSAR = "PALSAR"
    TERRASAR = "TERRASAR"


class SiddContrast(StringEnum):
    """Supported SIDD display remaps, using their JSON protocol values."""

    DENSITY = "density"
    LINEAR = "linear"
    LOGARITHMIC = "logarithmic"


class SiddInterpolation(StringEnum):
    """Supported SIDD projection resamplers, using their JSON protocol values."""

    NEAREST = "nearest"
    BILINEAR = "bilinear"


class RasterEncoder(StringEnum):
    """Pillow output encoders supported by display raster export."""

    PNG = "PNG"
    JPEG = "JPEG"
    BMP = "BMP"
    WEBP = "WEBP"
    TIFF = "TIFF"
