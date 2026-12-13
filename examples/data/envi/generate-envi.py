"""Generate a small georeferenced ENVI BIP cube with named spectral bands."""

from pathlib import Path
import numpy as np
import rasterio
from rasterio.transform import from_origin


def write_envi(file: str | Path) -> None:
    """Write three float bands and NoData for manual and automated inspection."""
    rows, columns = np.indices((96, 128))
    values = np.stack(
        [rows + columns, 2 * rows + columns, rows + 2 * columns]
    ).astype("float32")
    values[:, :8, :8] = -9999
    with (
        rasterio.Env(GDAL_PAM_ENABLED="NO"),
        rasterio.open(
            file,
            "w",
            driver="ENVI",
            width=128,
            height=96,
            count=3,
            dtype="float32",
            interleave="bip",
            nodata=-9999,
            crs="EPSG:32630",
            transform=from_origin(500000, 4500000, 10, 10),
        ) as data,
    ):
        data.write(values)
        for band, name in enumerate(
            ("Red", "Near infrared", "Shortwave infrared"), 1
        ):
            data.set_band_description(band, name)
        data.update_tags(
            ns="ENVI",
            description="Synthetic ENVI demonstration cube",
            wavelength="{650, 850, 1650}",
            wavelength_units="Nanometers",
            sensor_type="Synthetic demonstration",
        )


if __name__ == "__main__":
    write_envi(Path(__file__).parent / "envi-demo.dat")
