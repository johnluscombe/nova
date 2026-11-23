"""Generate a synthetic complex Capella-layout TIFF with embedded extended metadata."""

import json
from pathlib import Path
import numpy as np
import rasterio


def write_capella(file, width=128, height=96):
    """Write known complex samples, spacing, and a deliberately unapplied scale factor."""
    rows, columns = np.indices((height, width))
    values = ((columns + 1) + 1j * (rows + 2)).astype("complex64")
    metadata = dict(
        product_type="SLC",
        collect=dict(
            start_timestamp="2026-01-01T00:00:00Z",
            stop_timestamp="2026-01-01T00:00:01Z",
            image=dict(
                rows=height,
                columns=width,
                pixel_spacing_row=0.5,
                pixel_spacing_column=0.75,
                scale_factor=0.125,
                image_geometry=dict(type="slant_plane"),
            ),
        ),
    )
    with rasterio.open(
        file,
        "w",
        driver="GTiff",
        width=width,
        height=height,
        count=1,
        dtype="complex64",
        tiled=True,
        compress="deflate",
    ) as image:
        image.write(values, 1)
        image.update_tags(TIFFTAG_IMAGEDESCRIPTION=json.dumps(metadata))
    return file


if __name__ == "__main__":
    write_capella(Path(__file__).with_name("synthetic-capella-slc.tif"))
