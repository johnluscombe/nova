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


def write_detected(
    file: str | Path, kind: str = "GEO", width: int = 32, height: int = 24
) -> Path:
    """Write a synthetic Capella GEC/GEO TIFF and its matching metadata companions."""

    if kind not in ("GEC", "GEO"):
        raise ValueError("Expected GEC or GEO")
    file = Path(file)
    rows, columns = np.indices((height, width))
    values = (rows * 100 + columns + 1).astype("uint16")
    values[0, 0] = 65535
    values[1, 1] = 0
    metadata = dict(
        product_type=kind,
        satellite="CAPELLA-SYNTHETIC",
        collect=dict(
            start_timestamp="2026-01-01T00:00:00Z",
            stop_timestamp="2026-01-01T00:00:01Z",
            polarization="HH",
            image=dict(
                rows=height,
                columns=width,
                scale_factor=0.125,
                radiometry="sigma_nought",
                image_geometry=dict(type="map_plane"),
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
        dtype="uint16",
        nodata=65535,
        crs="EPSG:32632",
        transform=rasterio.transform.from_origin(500000, 6000000, 2, 3),
        tiled=True,
        compress="deflate",
    ) as dataset:
        dataset.write(values, 1)
        dataset.update_tags(TIFFTAG_IMAGEDESCRIPTION=json.dumps(metadata))
    file.with_name(file.stem + "_extended.json").write_text(
        json.dumps(metadata, indent=2) + "\n"
    )
    file.with_suffix(".json").write_text(
        json.dumps(
            dict(
                type="Feature",
                stac_version="1.0.0",
                id=file.stem,
                properties={
                    "constellation": "capella",
                    "sar:product_type": kind,
                },
                geometry=None,
                links=[],
                assets={"image": {"href": file.name}},
            ),
            indent=2,
        )
        + "\n"
    )
    return file


if __name__ == "__main__":
    write_capella(Path(__file__).with_name("synthetic-capella-slc.tif"))
    for kind in ("GEC", "GEO"):
        write_detected(
            Path(__file__).with_name(f"synthetic-capella-{kind.lower()}.tif"),
            kind,
        )
