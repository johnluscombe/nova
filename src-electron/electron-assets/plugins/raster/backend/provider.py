"""Raster-owned numerical container recognition, selection, and decode settings."""

from __future__ import annotations
from pathlib import Path
from typing import Any


def worker_settings() -> Any:
    """Provide the raster decoder's legacy worker resource settings."""
    from raster.backend.readers import tiff

    return tiff


def matches(file_path: str) -> bool:
    """Recognize numerical rasters without claiming standard display images.

    Args:
        file_path: Local raster path.
    """
    if Path(file_path).suffix.lower() == ".novaarray":
        return True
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
        return True
    with open(file_path, "rb") as source:
        header = source.read(12)
        return (
            header[:4]
            in (
                b"II*\x00",
                b"MM\x00*",
                b"II+\x00",
                b"MM\x00+",
            )
            or header == b"\x00\x00\x00\x0cjP  \r\n\x87\n"
            or header[:4] == b"\xff\x4f\xff\x51"
        )


def _open_reader(file_path: str, band: int, max_pixels: int) -> Any:
    """Open the selected numerical raster and expose native TIFF cropping.

    Args:
        file_path: Local container or paired raster entry.
        band: One-based source band.
        max_pixels: Maximum permitted source pixels, or zero for unlimited.
    """
    from raster.backend.readers import tiff

    if Path(file_path).suffix.lower() == ".novaarray":
        from raster.backend.data_import.reader import open_descriptor

        return open_descriptor(file_path, band, max_pixels)
    from raster.backend.readers.envi import EnviReader
    from raster.backend.readers.geotiff import open_geotiff
    from raster.backend.readers.jpeg2000 import EXTENSIONS, Jpeg2000Reader

    if Path(file_path).suffix.lower() in EXTENSIONS:
        from raster.backend.readers.raster_crop import crop_tiff
        from source_adapter import SourceAdapter

        reader = Jpeg2000Reader(file_path, max_pixels, band)
        return SourceAdapter(
            reader,
            sample_kind="detected",
            crop_extension=".tiff",
            crop=lambda output, left, top, width, height: crop_tiff(
                reader, output, left, top, width, height, tiff.tiff_decode_guard
            ),
        )
    if Path(file_path).suffix.lower() not in (".tif", ".tiff"):
        return tiff.adapt_reader(EnviReader(file_path, max_pixels, band))
    return tiff.adapt_reader(
        open_geotiff(file_path, max_pixels, band)
        or tiff.TiffReader(file_path, max_pixels)
    )


def raw_metadata(file_path: str) -> dict:
    """Extract embedded metadata without generating a display preview.

    Args:
        file_path: Local source product.
    """
    if Path(file_path).suffix.lower() == ".novaarray":
        from raster.backend.data_import.reader import (
            raw_metadata as array_metadata,
        )

        return array_metadata(file_path)
    from raster.backend.readers.jpeg2000 import (
        EXTENSIONS,
    )
    from raster.backend.readers.jpeg2000 import (
        raw_metadata as jpeg_metadata,
    )

    if Path(file_path).suffix.lower() in EXTENSIONS:
        return jpeg_metadata(file_path)

    from PIL import ExifTags, Image
    from metadata_json import document
    from raster.backend.readers.tiff import tiff_decode_guard

    if Path(file_path).suffix.lower() not in (
        ".tif",
        ".tiff",
        ".png",
        ".jpg",
        ".jpeg",
        ".webp",
        ".gif",
        ".bmp",
        ".avif",
        ".ico",
    ):
        from raster.backend.readers.envi import EnviReader

        reader = EnviReader(file_path, 0, 1)
        try:
            headers = [
                Path(name)
                for name in reader.dataset.files
                if Path(name).suffix.lower() == ".hdr"
            ]
            if len(headers) != 1:
                raise ValueError("Could not identify the original ENVI header")
            return {"format": "text", "content": headers[0].read_text()}
        finally:
            reader.close()
    with tiff_decode_guard(), Image.open(file_path) as image:
        exif = image.getexif()
        result = {
            "format": image.format,
            "mode": image.mode,
            "size": image.size,
            "info": image.info,
            "EXIF": {
                str(k): {"name": ExifTags.TAGS.get(k, str(k)), "value": v}
                for k, v in exif.items()
            },
        }
        for key in (34665, 34853, 40965):
            if key in exif:
                result["EXIF"][str(key)]["IFD"] = {
                    str(k): {"name": ExifTags.TAGS.get(k, str(k)), "value": v}
                    for k, v in exif.get_ifd(key).items()
                }
        if hasattr(image, "tag_v2"):
            result["TIFF tags"] = dict(image.tag_v2)
    return document(result)


def open_reader(file_path: str, band: int, max_pixels: int) -> Any:
    """Adapt source bounds failures to Nova's configured pixel-limit setting.

    Args:
        file_path: Local source raster or persisted import descriptor.
        band: One-based source band or plane selection.
        max_pixels: Maximum source pixel count; zero disables the bound.

    Returns:
        A reader adapted to Nova's scientific worker.
    """
    from scientific_io_core.errors import SourcePixelLimitError

    try:
        return _open_reader(file_path, band, max_pixels)
    except SourcePixelLimitError as cause:
        raise ValueError(
            "Raster exceeds maxTiffPixels; raise the configured limit"
        ) from cause
