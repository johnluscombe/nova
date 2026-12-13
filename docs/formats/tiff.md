# TIFF, GeoTIFF, BigTIFF, and local COG

## Storage and dispatch

TIFF stores image directory entries pointing to tags and strip/tile pixel data.
It may contain multiple pages, band/sample types, compression schemes, and embedded
metadata. BigTIFF changes container offset/size representation; it is not a new
radiometric quantity. GeoTIFF adds georeferencing, while a COG arranges TIFF data
for efficient access. Nova Imagery's local COG reader is not a remote URL streaming client.

[`Raster's provider`](../../src-electron/electron-assets/plugins/raster/backend/provider.py)
recognizes both endian orders of classic TIFF and BigTIFF signatures. TIFF
opening tries [`open_geotiff()`](../../src-electron/electron-assets/plugins/raster/backend/readers/geotiff.py)
first. A CRS, nonidentity transform, GCPs, or RPC tags selects the Rasterio path;
otherwise [`TiffReader`](../../src-electron/electron-assets/plugins/raster/backend/readers/tiff.py)
uses Pillow. Recognized external product families can take ownership before the
ordinary raster fallback; a scientific TIFF's meaning is not inferred from its
extension alone.

## Ordinary first-page TIFF

`TiffReader.__init__()` opens page zero, checks width × height against
`maxTiffPixels`, and retains a Pillow image. `tiff_decode_guard()` temporarily
changes Pillow's decompression-bomb heuristic and restores its previous value;
Nova Imagery's explicit pixel limit is a separate check, not a preview-size limit.
The configured default source limit is one billion pixels; zero disables it.

`read()` crops the requested source rectangle and applies row/column strides.
It supports grayscale integer/float, RGB/RGBA, and conversions for palette,
monochrome, CMYK/YCbCr/RGBX, and luminance-alpha modes. Unsupported Pillow modes
fail rather than being interpreted as arbitrary scientific samples. Pillow may
still decode the complete source internally, so a cropped read does not guarantee
small decoding memory. Multi-page opening exposes only the first page.

The detected-source adapter preserves real source intensities for numerical
analysis. Color analysis uses the shared color/luminance semantics rather than
complex I/Q; transparent/masked values must not become invented measurements.

## GeoTIFF source bands

`GeoTiffReader` opens Rasterio/GDAL read-only, validates one-based band selection,
limits bands to 4096, and rejects int64/uint64 and complex data in the ordinary
Raster path. External family adapters may explicitly opt into complex access.

`read()` normalizes positive-stride source slices and reads row windows in bounded
column blocks. GDAL masks/NoData are returned as NaN, and subsampling retains the
requested original indices rather than substituting overview samples. Tiles or
compression can still increase underlying decode work. Scale/offset are metadata;
stored values are not automatically converted to calibrated physical values.

For a known, unrotated affine grid with no GCP/RPC model, axes describe centers:

```text
column_origin = affine.c + 0.5 * affine.a
row_origin    = affine.f + 0.5 * affine.e
coordinate(i) = origin + i * spacing
```

Geographic coordinates use degrees; projected coordinates are converted to meters
using the CRS unit factor. Shear/rotation, missing/unsupported CRS, or GCP/RPC
georeferencing leave physical axes unavailable. Reading coordinate metadata does
not reproject the image.

## Metadata and output

Summary metadata distinguishes source bands, CRS/WKT, affine transform, bounds,
NoData, scale/offset, tiles, and overview factors. The raw extraction path uses
Pillow EXIF/IFDs and TIFF tags; it is not an exhaustive GDAL object dump.

[`adapt_reader()`](../../src-electron/electron-assets/plugins/raster/backend/readers/tiff.py)
adds detected-source capabilities and native TIFF cropping.
[`raster_crop.py`](../../src-electron/electron-assets/plugins/raster/backend/readers/raster_crop.py)
and `GeoTiffReader.crop()` distinguish Pillow crops from multiband GDAL copies.
GeoTIFF crops retain raw bands and supported masks/descriptions/NoData/affine
coordinates, shifting the transform to the crop origin. GCP/RPC crops are rejected
rather than silently dropping non-affine georeferencing. A display export instead
bakes the selected view/palette into a visual raster.

## Tests and boundaries

- [TIFF tests](../../tests/unit/python/tiff-reader.test.py),
  [GeoTIFF tests](../../tests/unit/python/geotiff-reader.test.py),
  [crop tests](../../tests/unit/python/crop.test.py), and
  [metadata tests](../../tests/unit/python/raw-metadata.test.py).
- [User scope and pixel-limit configuration](../raster-plugin.md).

Support depends on the actual Pillow/GDAL codecs in the packaged runtime. Do not
advertise every TIFF tag, compression codec, page, complex encoding, or geographic
model as supported merely because TIFF/BigTIFF opens in one fixture.
