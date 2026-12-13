"""Create a small synthetic, two-band GeoTIFF for exploring Nova's image tools."""

from pathlib import Path
import numpy as np
import rasterio
from rasterio.transform import from_origin


def main() -> None:
    """Write illustrative elevation and backscatter bands with a shared NoData area."""
    output = Path(__file__).with_name("synthetic-geotiff.tif")
    rows, columns = np.mgrid[0:192, 0:256]
    x, y = (columns - 128) / 80, (rows - 96) / 60
    elevation = 100 + 350 * np.exp(-(x * x + y * y)) + 20 * np.sin(x * 5)
    backscatter = (
        -30
        + 22 * np.exp(-((x - 0.5) ** 2 + (y + 0.3) ** 2))
        + 3 * np.cos(y * 8)
    )
    values = np.stack([elevation, backscatter]).astype("float32")
    missing = (rows < 40) & (columns < 55)
    values[:, missing] = -9999

    with rasterio.open(
        output,
        "w",
        driver="GTiff",
        width=256,
        height=192,
        count=2,
        dtype="float32",
        crs="EPSG:32630",
        transform=from_origin(500000, 4500000, 10, 10),
        nodata=-9999,
        compress="deflate",
        tiled=True,
        blockxsize=128,
        blockysize=128,
    ) as data:
        data.write(values)
        data.set_band_description(1, "Synthetic elevation")
        data.set_band_description(2, "Synthetic backscatter")
        data.units = ("m", "dB")
        data.update_tags(
            TITLE="Nova GeoTIFF example",
            DESCRIPTION="Synthetic demonstration only; not real terrain or radar measurements.",
        )
    from rasterio.shutil import copy

    copy(
        output,
        output.with_name("synthetic-cog.tif"),
        driver="COG",
        compress="DEFLATE",
    )
    print(output)


if __name__ == "__main__":
    main()
