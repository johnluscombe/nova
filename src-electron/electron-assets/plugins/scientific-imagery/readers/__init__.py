"""Format detection and shared metadata adapters for scientific source readers."""

import contextlib
import importlib
from pathlib import Path
import sys
from . import cphd, crsd, sicd, sidd

TIFF_SIGNATURES = (b"II*\x00", b"MM\x00*", b"II+\x00", b"MM\x00+")
NISAR_EXTENSIONS = (".h5", ".hdf5")
_tiff_pixel_limit = None
_tiff_band = 1


def set_tiff_band(band):
    """Select a one-based GeoTIFF band for this isolated worker request."""
    global _tiff_band
    if type(band) is not int or band < 1:
        raise ValueError("GeoTIFF band must be a positive integer")
    _tiff_band = band


def set_tiff_pixel_limit(limit):
    """Retain the worker's TIFF setting without loading a TIFF decoder for radar inputs."""

    global _tiff_pixel_limit
    _tiff_pixel_limit = limit


def get_tiff_reader():
    """Load Raster's TIFF module only when TIFF data or TIFF limits are requested.

    Lazy loading keeps standalone Scientific Imagery overrides usable without a
    sibling Raster copy when they only process SICD, SIDD, CPHD, or CRSD sources.
    """

    plugins = str(Path(__file__).resolve().parents[2])
    if plugins not in sys.path:
        sys.path.insert(0, plugins)

    module = importlib.import_module("raster.readers.tiff")
    if _tiff_pixel_limit is not None:
        module.MAX_TIFF_PIXELS = _tiff_pixel_limit

    return module


@contextlib.contextmanager
def tiff_decode_guard():
    """Enter Raster's Pillow decode guard only for TIFF operations."""

    with get_tiff_reader().tiff_decode_guard():
        yield


def open_image_reader(file_path):
    """Detect the source container, probing SIDD before SICD when NITF embeds both."""

    if Path(file_path).suffix.lower() in (".ann", ".slc", ".mlc", ".grd"):
        from .uavsar import UavsarReader

        return UavsarReader(
            file_path,
            _tiff_band,
            _tiff_pixel_limit if _tiff_pixel_limit is not None else 1_000_000_000,
        )

    if Path(file_path).suffix.lower() in NISAR_EXTENSIONS:
        from .nisar import NisarReader
        from .native_slc import IceyeHdf5, is_iceye_hdf5

        if is_iceye_hdf5(file_path):
            return IceyeHdf5(
                file_path,
                _tiff_pixel_limit if _tiff_pixel_limit is not None else 1_000_000_000,
            )
        return NisarReader(file_path, _tiff_band)

    if Path(file_path).suffix.lower() in (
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
    ):
        tiff = get_tiff_reader()
        from raster.readers.envi import EnviReader

        return EnviReader(file_path, tiff.MAX_TIFF_PIXELS, _tiff_band)

    if Path(file_path).name.lower() == "manifest.safe":
        from . import sentinel1

        return sentinel1.open_reader(
            file_path,
            _tiff_band,
            _tiff_pixel_limit if _tiff_pixel_limit is not None else 1_000_000_000,
        )

    with open(file_path, "rb") as source:
        signature = source.read(4)
    if signature == b"CRSD":
        return crsd.CrsdReader(file_path)
    if signature == b"CPHD":
        return cphd.open_reader(file_path)
    if signature in TIFF_SIGNATURES:
        tiff = get_tiff_reader()
        from raster.readers.geotiff import open_geotiff
        from .native_slc import open_tiff

        native = open_tiff(file_path, tiff.MAX_TIFF_PIXELS)
        if native is not None:
            return native
        return open_geotiff(
            file_path, tiff.MAX_TIFF_PIXELS, _tiff_band
        ) or tiff.TiffReader(file_path)

    from sarpy.io.general.base import SarpyIOError

    try:
        details = sidd.read_details(file_path)
    except (SarpyIOError, ValueError):
        return sicd.open_reader(file_path)

    return sidd.open_reader(details)


def complex_metadata(reader):
    """Return SICD metadata or a CPHD/CRSD matrix adapter without inventing calibration."""

    if reader.reader_type == "UAVSAR":
        from .uavsar import complex_metadata

        return complex_metadata(reader)
    if reader.reader_type == "NATIVE_SLC":
        from .native_slc import complex_metadata

        return complex_metadata(reader)
    if reader.reader_type == "NISAR":
        from . import nisar

        return nisar.complex_metadata(reader)
    if reader.reader_type == "SENTINEL1":
        from . import sentinel1

        return sentinel1.complex_metadata(reader)
    if reader.reader_type == "CRSD":
        return crsd.complex_metadata(reader)
    if reader.reader_type == "CPHD":
        return cphd.complex_metadata(reader)
    return reader.get_sicds_as_tuple()[0]


def image_metadata(metadata):
    """Describe formed SICD imagery, CPHD phase history, or CRSD receive signals."""

    if hasattr(metadata, "uavsar"):
        return metadata.uavsar.metadata()
    if hasattr(metadata, "native_slc"):
        return metadata.native_slc.metadata()
    if hasattr(metadata, "nisar"):
        return metadata.nisar.metadata()
    if hasattr(metadata, "sentinel1"):
        return metadata.sentinel1.metadata()
    if hasattr(metadata, "received_signal"):
        return crsd.image_metadata(metadata.received_signal)
    if hasattr(metadata, "phase_history"):
        return cphd.cphd_metadata(metadata.phase_history)
    return sicd.image_metadata(metadata)


def image_axes(metadata):
    """Preserve SICD spatial axes and CPHD/CRSD vector/sample index axes."""

    if hasattr(metadata, "uavsar"):
        return metadata.uavsar.axes()
    if hasattr(metadata, "native_slc"):
        return metadata.native_slc.axes()
    if hasattr(metadata, "nisar"):
        return metadata.nisar.axes()
    if hasattr(metadata, "sentinel1"):
        return None
    if hasattr(metadata, "received_signal"):
        return crsd.image_axes()
    if hasattr(metadata, "phase_history"):
        return cphd.image_axes()
    return sicd.image_axes(metadata)
