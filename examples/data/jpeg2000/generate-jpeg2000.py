"""Generate redistributable JPEG 2000 fixtures with known source samples."""

from pathlib import Path
import numpy as np
import rasterio
from rasterio.enums import ColorInterp
from rasterio.transform import from_origin


def write_examples(directory: str | Path) -> Path:
    """Write byte RGB, georeferenced uint16, lossy, and raw codestream products."""
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    rows, columns = np.indices((24, 32))
    rgb = np.stack((columns * 7, rows * 9, (columns + rows) * 4)).astype(
        "uint8"
    )
    values = (rows * 100 + columns + 1000).astype("uint16")
    for name, samples, georeferenced, lossy in [
        ("rgb.jp2", rgb, False, False),
        ("lossy.jp2", rgb, False, True),
        ("georeferenced-uint16.jp2", values[None, ...], True, False),
        ("raw.j2k", values[None, ...], False, False),
    ]:
        options = dict(
            driver="JP2OpenJPEG",
            width=32,
            height=24,
            count=samples.shape[0],
            dtype=samples.dtype,
            REVERSIBLE="NO" if lossy else "YES",
            QUALITY=60 if lossy else 100,
            RESOLUTIONS=3,
            CODEC="J2K" if name.endswith("j2k") else "JP2",
        )
        if georeferenced:
            options.update(
                crs="EPSG:32630", transform=from_origin(500000, 4500000, 10, 20)
            )
        with rasterio.open(directory / name, "w", **options) as output:
            output.write(samples)
            if len(samples) == 3:
                output.colorinterp = (
                    ColorInterp.red,
                    ColorInterp.green,
                    ColorInterp.blue,
                )
    return directory


if __name__ == "__main__":
    write_examples(Path(__file__).resolve().parent)
