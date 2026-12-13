# Raster plugin

For parser architecture, file structures, and implementation details, see the
[developer format guide](formats/README.md).

The bundled `nova.raster` plugin owns JPEG, PNG, WebP, GIF, BMP, AVIF, ICO, ordinary TIFF (`.tif`/`.tiff`), JPEG 2000, ENVI, and configured numeric data imports.
Install the optional [Capella Reader](../../nova-capella-reader/docs/capella.md) for native Capella
TIFF interpretation.
Its source decoders now live in `scientific-io-raster`: `tiff.py` handles ordinary
TIFF, `reader.py` handles GeoTIFF, `envi.py` handles header/data pairs, and
`jpeg2000.py` handles JP2/codestreams. The files under Nova's
`plugins/raster/backend/readers/` are presentation adapters. GeoTIFF, ENVI and
JPEG 2000 use windowed Rasterio/GDAL reads. Ordinary TIFF uses Pillow and may
decode the full source internally.

`scientific-io-arrays` owns raw/NumPy/MATLAB/HDF5/CSV container inspection and
numerical planes. Nova retains the importer dialog, persisted `.novaarray`
descriptors, preview rendering and JSON transport. Backend requirements pin
scientific-io GitHub release wheels by URL and SHA-256. Update those requirements
together when adopting a release. Runtime builds download the dependencies;
installed applications carry them in the private Python runtime and do not need
a scientific-io checkout or network access to read local files.

These images use the **Image** ribbon tab. Controls follow image capabilities:
TIFF, JPEG 2000, and ENVI provide numerical source samples and scientific analysis controls.
Standard images use the ordinary editor: eyedropper, zoom, crop, rotate/flip, and
Adjust. Standard-image import, inspection, crop, rotation, adjustments, and PNG/JPEG
export require no Python. GIF and animated WebP/AVIF inputs open as a still image
from the first frame; ICO opens its default selected image. Frame/animation editing
is not supported. Original-format Export copies the source bytes, preserving an
unedited animation; edited images are lossless PNGs.

PNG/JPEG use Electron's native decoder. WebP, GIF, BMP, AVIF, and ICO use Chromium
in an isolated hidden decoder window so their import does not depend on operating
system image codecs. Previews and analysis use a frozen PNG, keeping the eyedropper
and editing tools consistent. New-format sources are limited to 128 MB, 64
megapixels, and 16,384 pixels per side. The decoder is closed after each operation.
These are display images, not HDR or scientific-value-preserving imports. HEIC/HEIF,
RAW-camera files, and WebM video are not supported by this reader.

## TIFF setup

TIFF uses Pillow, NumPy, and Rasterio through the shared numerical worker. Configure
`parameters.python` and `parameters.maxTiffPixels` in
`src-electron/electron-assets/plugins/raster/plugin.json` during development.
Packaged Nova Imagery includes the runtime and dependencies; `parameters.python: "auto"`
selects them without user setup. For development or custom interpreter overrides,
install the TIFF dependencies into the chosen environment:

```sh
<venv>/bin/python -m pip install -r src-electron/electron-assets/plugins/raster/backend/requirements.txt
```

Use the environment's `Scripts/python.exe` on Windows. Home-relative paths are
supported. On installed applications, user overrides live under the plugins
folder reported by Nova Imagery; restart after changes. Raster reuses the shared worker
from `electron-assets/scientific`, outside the plugin directories. Custom Raster
entries should resolve shared tools through the host's `context.scientific.module`
URL rather than assume a sibling toolkit copy. TIFF operations do not require SarPy.

## ENVI header/data pairs

Open an ENVI `.hdr` header or its `.dat`, `.img`, `.bin`, `.raw`, `.bil`, `.bip`,
`.bsq`, `.sli`, or `.envi` binary file. Keep both files together. Header names may
replace the data extension (`cube.dat` + `cube.hdr`) or append it
(`cube.dat` + `cube.dat.hdr`). Extensionless data can be opened through its header.
If more than one binary matches a header, open the intended binary explicitly.
Other formats that happen to use these extensions are rejected.

ENVI uses the existing Raster Python environment and dependencies. BSQ, BIL,
and BIP layouts, either byte order, and header offsets are supported. Integer
and floating-point bands use windowed source reads; complex and 64-bit integer
bands are currently rejected. The existing `maxTiffPixels` setting also bounds
ENVI width × height.

Use **Image → View → Metadata → ENVI band** to choose a named band. Selection
persists with workspaces and remains independent for each widget and existing
slice graph. Metadata includes interleave, band names, wavelengths and units,
FWHM and good-band flags when present, and GDAL's CRS/affine information.
Bad-band flags are informational; those bands can still be inspected.

Values are stored source samples. Gain, offset, and reflectance factors are not
applied. NoData values become unavailable readouts and slice gaps and are
excluded from statistics. Supported unrotated CRS grids supply geographic or
projected axes; other datasets retain pixel axes.

ZIP imports retain both parts and open one widget per header. Workspaces reference
the imported copy, or the original pair for files opened directly. **Export** exports
the selected band's visual raster using its current color mapping. Native pair
copying is disabled. **Crop** creates a lossless GeoTIFF containing all source
bands, band descriptions, scale/offset, NoData, and adjusted affine coordinates;
it does not produce a new ENVI pair.

Try `examples/data/envi/envi-demo.hdr`. See [GDAL's ENVI driver](https://gdal.org/en/stable/drivers/raster/envi.html)
for format details.

## TIFF source data

The Raster plugin opens `.tif` and `.tiff` files using Pillow in the configured
Python environment. Install or update its `backend/requirements.txt` to include Pillow.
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
disabled. Files work with Add Image, drag and drop, and workspace restoration.

## GeoTIFF and local COG files

Open `.tif`/`.tiff` files with Add Image or drag and drop. Georeferenced TIFFs,
including local Cloud Optimized GeoTIFFs and BigTIFFs, use Rasterio's windowed
source reads. **View → Metadata → GeoTIFF band** selects a one-based band for
that widget; the default is band 1. Band selection is saved with the workspace.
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
parameter in **Raster**'s `plugin.json` and restart Nova Imagery:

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
and workspace restoration. This does not change the 1600-pixel preview limit.
Pillow can still decode the full TIFF internally, so larger files require more
memory even when their preview is small.

## Decoder ownership

Ordinary TIFFs belong to Raster. Recognized scientific TIFFs belong to their
product-family plugin, whose content probe takes precedence over Raster.
Development workspaces using the former all-formats `nova.sicd` identity should
be recreated; no legacy decoder migration is performed.

## Color and export

TIFF color limits use original source values, including 16-bit and floating-point
intensities. Raster exports apply those values and the selected palette rather
than recoloring an already stretched preview. Native TIFF saves preserve source
bytes. Crop preserves source samples and supported TIFF georeferencing tags.

## JPEG 2000

The built-in Raster plugin opens `.jp2` containers and raw `.j2k`, `.j2c`, and
`.jpc` codestreams through Rasterio's JP2OpenJPEG driver. Nova Imagery's packaged Python
runtime verifies this driver; no additional reader plugin is required. Custom
Python interpreters must provide a Rasterio build with that driver.

Lossy and lossless inputs are supported. Byte RGB/RGBA images initially show a
color composite, preserving transparency. **Metadata → JPEG 2000 view** selects
the composite or individual source bands. Higher-bit-depth and other multiband
images use numerical band views to preserve source precision. Statistics, pixel
values, slices, regions, numerical exports, and display color scales use the
selected view. RGB composite measurements use luminance.

Embedded map coordinates are exposed through the existing axes controls when
the source has a supported affine CRS. Raw codestreams without georeferencing
use pixel indices. Raw metadata includes driver information, tags, band types,
color interpretation, and coordinate definitions without loading all samples.

Save can copy a standalone native file unchanged, or export its selected display
view as PNG/JPEG/TIFF/BMP/WebP. Raw codestream suffixes are interchangeable for
native copies. Nova Imagery does not currently encode new JPEG 2000 products or convert
between JP2 containers and raw codestreams. Source files with required sidecars
are restricted to display exports by the normal companion-file save policy.
Crops preserve all source bands and supported coordinates in a lossless GeoTIFF.

This is support for the tested single-image JPEG 2000 workflows, not a claim of
full JPEG 2000 specification compliance. JPX compositions, multiple codestream
selection, and motion JPEG 2000 are not exposed.

[Examples](../examples/data/jpeg2000/README.md) include lossless RGB, lossy RGB,
16-bit georeferenced data, and a raw codestream. Run
`python tests/unit/python/jpeg2000-reader.test.py` in the configured environment
for source precision, color, alpha, metadata, limits, exports, and crop checks.

## Common numerical data imports

[Data Import](data-import.md) handles raw binary without ENVI headers, NPY/NPZ,
dense MATLAB variables, generic HDF5 datasets, and CSV. It shares dimension,
slice, coordinate, preview, and persistence controls across source types. These
imports use the existing source-based analysis tools and visual/numerical
exports. Original source files are read-only; workspace settings regenerate small
internal descriptors as needed.
