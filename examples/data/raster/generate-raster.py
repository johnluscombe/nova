"""Generate ordinary raster examples, including high-depth numerical TIFF samples."""

from pathlib import Path
import numpy as np
from PIL import Image


def main():
    """Write matching PNG/JPEG color images and an unreferenced 16-bit intensity TIFF."""
    root = Path(__file__).resolve().parent
    rows, columns = np.indices((192, 256))
    red = np.broadcast_to(columns, rows.shape)
    green = rows * 255 / 191
    blue = 127 + 127 * np.sin(columns / 18) * np.cos(rows / 24)
    image = Image.fromarray(
        np.stack((red, green, blue), axis=-1).astype("uint8")
    )
    image.save(root / "color-pattern.png")
    image.save(root / "color-pattern.jpg", quality=95)
    intensity = (
        65535 * np.exp(-((columns - 128) ** 2 + (rows - 96) ** 2) / 4000)
    ).astype("uint16")
    Image.fromarray(intensity).save(
        root / "intensity-16bit.tif", compression="tiff_lzw"
    )


if __name__ == "__main__":
    main()
