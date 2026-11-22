# Raster plugin

The bundled `nova.raster` plugin owns JPG/JPEG, PNG, and TIFF (`.tif`/`.tiff`).
Its ordinary TIFF implementation is `src-electron/electron-assets/plugins/raster/tiff.py`;
`geotiff.py` supplies windowed georeferenced raster reads through Rasterio/GDAL.
The shared worker imports these modules for TIFF operations.
These images use the **Image** ribbon tab. Controls follow image capabilities:
TIFF provides original numerical samples, while PNG/JPEG use preview-based
inspection, slicing, and statistics. PNG/JPEG decoding requires no Python.

## TIFF setup

TIFF uses Pillow, NumPy, and Rasterio through the shared numerical worker. Configure
`parameters.python` and `parameters.maxTiffPixels` in
`src-electron/electron-assets/plugins/raster/plugin.json` during development.
The existing interpreter and TIFF limit have been retained in that manifest.
Install the TIFF dependencies into the chosen environment:

```sh
<venv>/bin/python -m pip install -r src-electron/electron-assets/plugins/raster/requirements.txt
```

Use the environment's `Scripts/python.exe` on Windows. Home-relative paths are
supported. On installed applications, user overrides live under the plugins
folder reported by Nova; restart after changes. Raster reuses the shared worker
from the sibling `scientific-imagery` directory, so copy both complete folders
when creating a Raster user override. TIFF operations do not require SarPy.

## TIFF source data

The Raster plugin opens `.tif` and `.tiff` files using Pillow in the configured
Python environment. Install or update its `requirements.txt` to include Pillow.
Supported image modes include 8/16-bit grayscale, signed and floating-point
intensity, RGB/RGBA, palette, and monochrome images. Standard uncompressed, LZW,
PackBits, and Deflate TIFF files are covered by tests.

8-bit and color previews preserve display values and transparency. Higher-depth
intensity previews use a percentile contrast stretch, while statistics, slices,
and pixel inspection retain original source values. Color inspection uses RGB
luminance; fully transparent pixels have no value. Previews and slices use the
same sample limits as the radar formats. Pillow may decode the full source image
internally, so source decoding memory depends on the TIFF size and compression.

Multi-page ordinary TIFF files open the first page, identified in Metadata. Axes use pixel
coordinates unless a GeoTIFF supplies supported georeferencing. Complex scaling remains
disabled. Files work with Add Image, drag and drop, and scenario restoration.

## GeoTIFF and local COG files

Open `.tif`/`.tiff` files with Add Image or drag and drop. Georeferenced TIFFs,
including local Cloud Optimized GeoTIFFs and BigTIFFs, use Rasterio's windowed
source reads. **View → Metadata → GeoTIFF band** selects a one-based band for
that widget; the default is band 1. Band selection is saved with the scenario.
Other widgets and existing slice graphs retain their own selected bands.
Changing bands resets that image's custom color scale and recalculates its region.

Metadata includes CRS/WKT, affine transform, bounding box, band description,
NoData value, stored scale/offset, tiling, and overview information. CRS names,
types, and units are shown in readable form; full WKT is expandable. Overview
entries describe their reduction factors and pixel dimensions, or state that
none are stored. Values are
stored samples; scale and offset are reported rather than automatically applied.
NoData values and masks are excluded from percentiles and regions and return
unavailable pixels/gaps in slices. Invalid preview samples display black.

Unrotated projected grids provide Easting/Northing axes in meters (converted
from the CRS's linear units); geographic grids provide Longitude/Latitude in
degrees. Axes identify pixel centers, including the half-pixel offset from the
affine corner origin. Rotated/sheared grids and unsupported georeferencing use
pixel axes, with a notice and the original transform in Metadata. This does not
reproject imagery or provide a map view.

The initial reader displays a single real-valued band, with up to 4096 bands
available for selection. RGB composites, complex bands, 64-bit integer samples,
remote URL streaming, and additional TIFF image directories are not supported by
the GeoTIFF reader. The preview retains the existing 1600-pixel maximum edge.
COG tiles are read locally; source measurements do not substitute overview values.

GeoTIFF crops preserve all raw bands, CRS, shifted transform, NoData, masks, and
band descriptions in a lossless TIFF. GCP/RPC-based crops are rejected rather
than dropping their non-affine georeferencing. Visual exports use the selected band and
display mapping; native TIFF saves preserve the original file's bytes and bands.
Existing Python environments must install the updated Raster requirements.

```sh
python tests/unit/python/tiff-reader.test.py
```

### Large TIFF pixel limit

When `maxTiffPixels` is omitted, the shared worker allows up to **1,000,000,000 pixels** per TIFF page by default,
replacing Pillow's smaller decompression-bomb threshold. To change it, set the
parameter in **Raster**'s `plugin.json` and restart Nova:

```json
{
    "parameters": {
        "python": "/path/to/your/python3",
        "maxTiffPixels": 2000000000
    }
}
```

`maxTiffPixels` is a nonnegative integer measuring width × height, not file size.
Set it to `0` to remove the limit for TIFF files you trust. The limit is checked
before pixel decoding and applies to previews, source slices, pixel inspection,
and scenario restoration. This does not change the 1600-pixel preview limit.
Pillow can still decode the full TIFF internally, so larger files require more
memory even when their preview is small.

## Scenario compatibility

TIFF references previously saved with `nova.sicd` open through `nova.raster`.
Workspace saves then record the new owner while retaining geometry, metadata
attachments, color limits, and region selections. Legacy Scientific Imagery
user plugins that still advertise TIFF are secondary to Raster when both exist.

## Color and export

TIFF color limits use original source values, including 16-bit and floating-point
intensities. Raster exports apply those values and the selected palette rather
than recoloring an already stretched preview. Native TIFF saves preserve source
bytes. Crop preserves source samples and supported TIFF georeferencing tags.
