"""Generate legacy ICEYE HDF5 and complex-band COG layouts, not mission products."""

import json
from pathlib import Path
import h5py
import numpy as np
import rasterio
from rasterio.shutil import copy
import tempfile


def write_iceye(file, width=128, height=96):
    """Write integer I/Q with known sample values and identity metadata."""
    rows, columns = np.indices((height, width))
    with h5py.File(file, "w") as data:
        data["s_i"] = (columns + 1).astype("int16")
        data["s_q"] = (rows + 2).astype("int16")
        for name, value in dict(
            satellite_name="ICEYE-SYNTHETIC",
            product_name="Synthetic SLC",
            number_of_azimuth_samples=height,
            number_of_range_samples=width,
            range_spacing=0.75,
            azimuth_spacing=0.5,
            polarization="VV",
            calibration_factor=0.125,
        ).items():
            data[name] = np.bytes_(value) if isinstance(value, str) else value
    return file


def write_iceye_cog(file, width=128, height=96):
    """Write a TIFF whose second band holds explicit complex measurements."""
    rows, columns = np.indices((height, width))
    values = ((columns + 1) + 1j * (rows + 2)).astype("complex64")
    with tempfile.TemporaryDirectory() as directory:
        source = Path(directory) / "source.tif"
        with rasterio.open(
            source,
            "w",
            driver="GTiff",
            width=width,
            height=height,
            count=2,
            dtype="complex64",
        ) as data:
            data.write(np.abs(values).astype("complex64"), 1)
            data.write(values, 2)
            data.update_tags(
                TIFFTAG_IMAGEDESCRIPTION=json.dumps(
                    {
                        "properties": {
                            "constellation": "ICEYE",
                            "sar:product_type": "SLC-COG",
                            "iceye:orientation": "shadows-down",
                            "sar:pixel_spacing_range": 0.75,
                            "sar:pixel_spacing_azimuth": 0.5,
                        }
                    }
                )
            )
        copy(source, file, driver="COG", compress="DEFLATE")
    return file


if __name__ == "__main__":
    root = Path(__file__).parent
    write_iceye(root / "synthetic-iceye-slc.h5")
    write_iceye_cog(root / "synthetic-iceye-complex-slc.tif")
