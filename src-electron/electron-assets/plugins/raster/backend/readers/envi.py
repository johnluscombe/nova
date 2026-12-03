"""Local ENVI header/data pairs using GDAL's windowed ENVI raster driver."""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Final

from ..constants import COPY_BLOCK_BYTES, FORMAT_ENVI, RASTER_BLOCK_COLUMNS
from .geotiff import GeoTiffReader

if TYPE_CHECKING:
    from contracts import JsonObject, Metadata, PathInput


ENVI_HEADER_EXTENSION: Final = ".hdr"
ENVI_SIGNATURE: Final[bytes] = FORMAT_ENVI.encode("ascii")
DRIVER_GEOTIFF: Final = "GTiff"
ENVI_EXTENSIONS: Final = frozenset(
    {
        ENVI_HEADER_EXTENSION,
        ".dat",
        ".img",
        ".bin",
        ".raw",
        ".bil",
        ".bip",
        ".bsq",
        ".sli",
        ".envi",
    }
)
MAX_ENVI_HEADER_BYTES: Final = 5 * 1024 * 1024
MAX_BAND_NAME_CHARACTERS: Final = 90


EXTENSIONS = ENVI_EXTENSIONS


def data_path(file_path: PathInput) -> Path:
    """Resolve a header to exactly one local binary file; never follow header paths.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    file = Path(file_path)
    if file.suffix.lower() != ENVI_HEADER_EXTENSION:
        return file

    if file.stat().st_size > MAX_ENVI_HEADER_BYTES:
        raise ValueError("ENVI header exceeds 5 MB")

    with file.open("rb") as source:
        if source.read(4) != ENVI_SIGNATURE:
            raise ValueError("Expected an ENVI header")

    stem = file.with_suffix("")
    candidates = [stem] if stem.is_file() else []
    candidates += [
        sibling
        for sibling in file.parent.iterdir()
        if sibling.is_file()
        and sibling != file
        and sibling.stem.casefold() == stem.name.casefold()
        and sibling.suffix.lower() in EXTENSIONS - {ENVI_HEADER_EXTENSION}
    ]
    candidates = list(dict.fromkeys(candidates))
    if len(candidates) != 1:
        raise ValueError(
            "ENVI header requires exactly one matching local data file; open the binary file to resolve an ambiguous pair"
        )

    return candidates[0]


class EnviReader(GeoTiffReader):
    """Reuse source operations for real-valued ENVI bands, preserving stored values."""

    def __init__(
        self, file_path: PathInput, max_pixels: int, band: int = 1
    ) -> None:
        """Open only the ENVI driver, rejecting unrelated .img/.dat containers.

        Args:
            file_path: Local source product path; the input is never overwritten.
            max_pixels: Maximum width × height; zero disables the source-pixel limit.
            band: One-based source band index.
        """

        super().__init__(
            data_path(file_path), max_pixels, band, driver=FORMAT_ENVI
        )

    def metadata(self) -> Metadata:
        """Describe ENVI storage and selected-band spectral metadata alongside CRS."""

        info = super().metadata()
        tags = self.dataset.tags(ns=FORMAT_ENVI)

        info["Format"] = FORMAT_ENVI
        info["Storage layout"] = tags.get("interleave", FORMAT_ENVI)

        for key, label in (
            ("interleave", "Interleave"),
            ("byte_order", "Byte order"),
            ("header_offset", "Header offset"),
            ("sensor_type", "Sensor"),
            ("wavelength_units", "Wavelength units"),
        ):
            if key in tags:
                info[label] = tags[key]

        for key, label in (
            ("wavelength", "Wavelength"),
            ("fwhm", "FWHM"),
            ("bbl", "Good band flag"),
        ):
            if key in tags:
                values = tags[key].strip("{} ").split(",")
                if len(values) == self.dataset.count:
                    info[label] = values[self.band - 1].strip()

        info["Values"] = (
            "Stored source samples (gain, offset, and reflectance factors not applied)"
        )

        return info

    def output_info(self) -> JsonObject:
        """Expose named bands without changing one-based workspace persistence."""

        return {
            "sourceSelectorLabel": "ENVI band",
            "rasterBand": self.band,
            "rasterBandCount": self.dataset.count,
            "rasterBandNames": [
                (name or f"Band {index}")[:MAX_BAND_NAME_CHARACTERS]
                + f" ({index})"
                for index, name in enumerate(self.dataset.descriptions, 1)
            ],
        }

    def crop(
        self, output: PathInput, left: int, top: int, width: int, height: int
    ) -> None:
        """Write all source bands as a self-contained lossless GeoTIFF crop.

        Args:
            output: Destination path for the generated file.
            left: Inclusive left source-pixel edge.
            top: Inclusive top source-pixel edge.
            width: Source or output column count.
            height: Source or output row count.
        """

        import numpy as np
        import rasterio
        from rasterio.windows import Window

        data = self.dataset
        if data.gcps[0] or data.tags(ns="RPC"):
            raise ValueError(
                "ENVI cropping requires affine coordinates, not GCP/RPC georeferencing"
            )

        window = Window(left, top, width, height)
        profile = dict(
            driver=DRIVER_GEOTIFF,
            width=width,
            height=height,
            count=data.count,
            dtype=data.dtypes[0],
            crs=data.crs,
            transform=data.window_transform(window),
            nodata=data.nodata,
        )

        with rasterio.open(output, "w", **profile) as target:
            target.scales, target.offsets = data.scales, data.offsets

            for band in range(1, data.count + 1):
                if data.descriptions[band - 1]:
                    target.set_band_description(
                        band, data.descriptions[band - 1]
                    )

                target.update_tags(band, **data.tags(band))

                # Hyperspectral cubes may contain thousands of bands. Copy one
                # band in bounded tiles rather than allocating a whole row cube.
                tile_width = min(width, RASTER_BLOCK_COLUMNS)
                bytes_per_pixel = np.dtype(data.dtypes[band - 1]).itemsize
                tile_bytes_per_row = tile_width * bytes_per_pixel
                tile_height = max(1, COPY_BLOCK_BYTES // tile_bytes_per_row)

                for row in range(0, height, tile_height):
                    rows = min(tile_height, height - row)

                    for column in range(0, width, tile_width):
                        columns = min(tile_width, width - column)
                        target.write(
                            data.read(
                                band,
                                window=Window(
                                    left + column, top + row, columns, rows
                                ),
                            ),
                            band,
                            window=Window(column, row, columns, rows),
                        )
