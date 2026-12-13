"""Create deterministic, synthetic products for Nova's README screenshots."""

import sys
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_origin
from scipy.io import savemat
from scipy.ndimage import zoom


def generate(directory: Path) -> None:
    """Write numerical terrain and a standard RGB image without external assets.

    Args:
        directory: Directory receiving the generated screenshot fixtures.
    """
    directory.mkdir(parents=True, exist_ok=True)
    height, width = 512, 768
    y, x = np.mgrid[-1 : 1 : complex(height), -1.5 : 1.5 : complex(width)]
    ridge = np.sin(5 * x + 2 * np.sin(3 * y))
    detail = np.sin(19 * x + 11 * y) * np.cos(13 * y - 7 * x)
    valley = np.exp(-(((y - 0.38 * np.sin(2.6 * x)) / 0.11) ** 2))
    elevation = 1100 + 650 * ridge + 360 * np.cos(4 * y - x) + 85 * detail
    elevation -= 550 * valley
    # Multi-scale relief makes the demonstration readable at different zoom levels.
    random = np.random.default_rng(7)
    for rows, columns, amplitude in [
        (8, 12, 220),
        (16, 24, 110),
        (32, 48, 55),
        (64, 96, 28),
        (128, 192, 14),
    ]:
        relief = zoom(
            random.normal(size=(rows, columns)),
            (height / rows, width / columns),
            order=3,
        )
        elevation += amplitude * relief
    elevation = (elevation - elevation.min() + 120).astype("float32")

    for name in ["Terrain elevation.tif", "Terrain comparison.tif"]:
        with rasterio.open(
            directory / name,
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=1,
            dtype="float32",
            crs="EPSG:32611",
            transform=from_origin(500000, 4100000, 10, 10),
        ) as product:
            product.write(elevation, 1)
            product.set_band_description(1, "Synthetic elevation (m)")
            product.update_tags(
                Description="Synthetic terrain for documentation"
            )

    # A shaded RGB version demonstrates the standard image editor, not a reader plugin.
    normalized = (elevation - elevation.min()) / np.ptp(elevation)
    palette = np.array(
        [
            [22, 70, 96],
            [37, 128, 128],
            [130, 170, 110],
            [215, 190, 139],
            [245, 236, 215],
        ]
    )
    positions = np.linspace(0, 1, len(palette))
    rgb = np.stack(
        [
            np.interp(normalized, positions, palette[:, band])
            for band in range(3)
        ],
        axis=-1,
    )
    dy, dx = np.gradient(elevation)
    shade = np.clip(0.85 - dx / 50 + dy / 80, 0.5, 1.2)
    Image.fromarray(
        np.clip(rgb * shade[..., None], 0, 255).astype("uint8")
    ).save(directory / "Terrain illustration.png")
    savemat(directory / "Surface measurements.mat", {"elevation": elevation})


if __name__ == "__main__":
    generate(Path(sys.argv[1]))
