"""Local ENVI header/data pairs using GDAL's windowed ENVI raster driver."""

from pathlib import Path
from .geotiff import GeoTiffReader

EXTENSIONS = {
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
}


def data_path(file_path):
    """Resolve a header to exactly one local binary file; never follow header paths."""
    file = Path(file_path)
    if file.suffix.lower() != ".hdr":
        return file
    if file.stat().st_size > 5 * 1024 * 1024:
        raise ValueError("ENVI header exceeds 5 MB")
    with file.open("rb") as source:
        if source.read(4) != b"ENVI":
            raise ValueError("Expected an ENVI header")
    stem = file.with_suffix("")
    candidates = [stem] if stem.is_file() else []
    candidates += [
        sibling
        for sibling in file.parent.iterdir()
        if sibling.is_file()
        and sibling != file
        and sibling.stem.casefold() == stem.name.casefold()
        and sibling.suffix.lower() in EXTENSIONS - {".hdr"}
    ]
    candidates = list(dict.fromkeys(candidates))
    if len(candidates) != 1:
        raise ValueError(
            "ENVI header requires exactly one matching local data file; open the binary file to resolve an ambiguous pair"
        )
    return candidates[0]


class EnviReader(GeoTiffReader):
    """Reuse source operations for real-valued ENVI bands, preserving stored values."""

    def __init__(self, file_path, max_pixels, band=1):
        """Open only the ENVI driver, rejecting unrelated .img/.dat containers."""
        super().__init__(data_path(file_path), max_pixels, band, driver="ENVI")

    def metadata(self):
        """Describe ENVI storage and selected-band spectral metadata alongside CRS."""
        info = super().metadata()
        tags = self.dataset.tags(ns="ENVI")
        info["Format"] = "ENVI"
        info["Storage layout"] = tags.get("interleave", "ENVI")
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

    def output_info(self):
        """Expose named bands without changing one-based scenario persistence."""
        return {
            "rasterBand": self.band,
            "rasterBandCount": self.dataset.count,
            "rasterBandNames": [
                (name or f"Band {index}")[:90] + f" ({index})"
                for index, name in enumerate(self.dataset.descriptions, 1)
            ],
        }

    def crop(self, output, left, top, width, height):
        """Write all source bands as a self-contained lossless GeoTIFF crop."""
        from rasterio.windows import Window
        import rasterio
        import numpy as np

        data = self.dataset
        if data.gcps[0] or data.tags(ns="RPC"):
            raise ValueError(
                "ENVI cropping requires affine coordinates, not GCP/RPC georeferencing"
            )
        window = Window(left, top, width, height)
        profile = dict(
            driver="GTiff",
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
                    target.set_band_description(band, data.descriptions[band - 1])
                target.update_tags(band, **data.tags(band))
                # Hyperspectral cubes may contain thousands of bands. Copy one
                # band in bounded tiles rather than allocating a whole row cube.
                tile_width = min(width, 65536)
                tile_height = max(
                    1,
                    (8 * 1024 * 1024)
                    // (tile_width * np.dtype(data.dtypes[band - 1]).itemsize),
                )
                for row in range(0, height, tile_height):
                    rows = min(tile_height, height - row)
                    for column in range(0, width, tile_width):
                        columns = min(tile_width, width - column)
                        target.write(
                            data.read(
                                band,
                                window=Window(left + column, top + row, columns, rows),
                            ),
                            band,
                            window=Window(column, row, columns, rows),
                        )
