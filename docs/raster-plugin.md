# Raster plugin

The bundled `nova.raster` plugin owns JPG/JPEG, PNG, and TIFF (`.tif`/`.tiff`).
Its TIFF implementation is `src-electron/electron-assets/plugins/raster/tiff.py`.
The shared worker imports this module for TIFF operations.
These images use the **Image** ribbon tab. Controls follow image capabilities:
TIFF provides original numerical samples, while PNG/JPEG use preview-based
inspection, slicing, and statistics. PNG/JPEG decoding requires no Python.

## TIFF setup

TIFF uses Pillow and NumPy through the shared numerical worker. Configure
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

Multi-page TIFF files open the first page, identified in Metadata. Axes use pixel
coordinates; GeoTIFF georeferencing is not interpreted. Complex scaling remains
disabled. Files work with Add Image, drag and drop, and scenario restoration.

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
