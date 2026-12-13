# Example imagery

SICD, SIDD, CPHD, and CRSD examples now live in the adjacent
[NGA Imagery Reader repository](../../../nova-nga-imagery-reader/examples/data/README.md).
Install that reader separately to open them.

All samples are synthetic and may be redistributed with Nova. They contain no real
acquisitions. Format aliases such as `.nitf`/`.ntf` and `.h5`/`.hdf5` do not need
duplicate files. Create or open a workspace, then use **Add Image** or drag a sample
into Nova. Keep paired files and annotation-owned directories intact.

| Folder      | Open                                                 | Demonstrates                                                               |
| ----------- | ---------------------------------------------------- | -------------------------------------------------------------------------- |
| `geotiff/`  | Either `.tif`                                        | Multiband source values, coordinates, NoData; tiled TIFF and local COG     |
| `envi/`     | `envi/envi-demo.hdr`                                 | Paired multiband data with georeferencing                                  |
| `raster/`   | PNG, JPG, WebP, GIF, BMP, AVIF, ICO, or TIFF         | Standard images, an animated GIF still-frame example, and 16-bit intensity |
| `video/`    | `moving-chart.mp4` or `moving-chart.webm`            | Synthetic moving color chart for video playback and seeking                |
| `vector/`   | `pattern.svg`                                        | Vector rendering                                                           |
| `metadata/` | Attach `color-pattern.json` to a color-pattern image | External JSON metadata                                                     |

Regenerate the variation and family examples from the repository root with the configured
Scientific Imagery Python environment and both plugins’ requirements installed:

```sh
python examples/data/generate.py
```

The generators run locally without downloads.

To exercise ZIP import, ZIP a complete ENVI pair or UAVSAR annotation and its
referenced rasters. Workspace files are workspace databases,
not image formats: create one locally so its source paths match your checkout.

## JPEG 2000

See [JPEG 2000 examples](jpeg2000/README.md) for RGB, lossy, georeferenced
16-bit, and raw-codestream inputs handled by the built-in Raster plugin.

## Numerical data imports

The [numeric examples](numeric/README.md) cover raw binary, NPY/NPZ, MATLAB,
generic HDF5, and CSV, including complex arrays and multi-dimensional slices.

## Raster and vector patterns

`raster/color-pattern.png` and `.jpg` show matching RGB patterns;
`raster/intensity-16bit.tif` contains a Gaussian intensity peak from 0–65535
without georeferencing. Regenerate with `python examples/data/raster/generate-raster.py`.
`vector/pattern.svg` and `metadata/color-pattern.json` are hand-authored examples.

## NISAR examples

NISAR HDF5 examples and their generators moved to the optional
[NISAR Reader repository](../../../nova-nisar-reader/examples/data/README.md).
Install that reader before opening the products.

## Synthetic ENVI cube

Open `envi/envi-demo.hdr` with `envi/envi-demo.dat` beside it. This is a 128 × 96,
three-band float32 BIP cube containing synthetic Red, Near infrared, and Shortwave
infrared bands at 650, 850, and 1650 nm. Coordinates use EPSG:32630 with 10-meter
spacing. The upper-left 8 × 8 pixels contain NoData (`-9999`). These are synthetic
values, not measured reflectance.

Use **Image → View → Metadata → ENVI band** to switch bands. Source inspection,
slices, and statistics use the selected band's stored samples.

Regenerate with the Raster Python requirements installed:

```sh
python examples/data/envi/generate-envi.py
```

## Synthetic GeoTIFF

`geotiff/synthetic-geotiff.tif` is a 256 × 192, two-band floating-point GeoTIFF:

- Band 1: synthetic elevation, in meters.
- Band 2: synthetic backscatter, in dB.
- CRS: EPSG:32630 (WGS 84 / UTM zone 30N), with 10-meter pixel spacing.
- The upper-left rectangle contains NoData samples (`-9999`).

These are generated demonstration values, not actual terrain or calibrated radar
measurements. The coordinates are illustrative.

Create a workspace in Nova and add the TIFF. Open **View → Metadata** to select a
band and inspect its CRS and description. Turn on **Axes**, **Statistics**, and
**Pixel Values** to explore source coordinates and values. The upper-left black
rectangle should report unavailable values and be excluded from statistics.

Regenerate the file using Python with the Raster requirements installed:

```sh
python examples/data/geotiff/generate-geotiff.py
```

## Capella examples

Capella examples and their generator moved into the optional
[Capella Reader repository](../../../nova-capella-reader/examples/data/README.md).
Install that reader for native product interpretation.

## UAVSAR examples

UAVSAR examples and their generator now live in the optional
[NASA Airborne SAR Reader repository](../../../nova-nasa-airborne-sar-reader/examples/data/README.md).
Install that reader and retain the complete annotation/raster set when importing.
