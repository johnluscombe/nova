# Example imagery

SICD, SIDD, CPHD, and CRSD examples now live in the adjacent
[NGA Imagery Reader repository](../../../nova-nga-imagery-reader/examples/data/README.md).
Install that reader separately to open them.

All samples are synthetic and may be redistributed with Nova. They contain no real
acquisitions. Format aliases such as `.nitf`/`.ntf` and `.h5`/`.hdf5` do not need
duplicate files. Create or open a scenario, then use **Add Image** or drag a sample
into Nova. Keep paired files and annotation-owned directories intact.

| Folder      | Open                                                 | Demonstrates                                                                       |
| ----------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `uavsar/`   | `synthetic-polsar.ann`                               | Four complex SLC channels and six MLC/GRD covariance terms each                    |
| `capella/`  | `synthetic-capella-{slc,gec,geo}.tif`                | Native complex and detected/geocoded TIFFs with embedded metadata                  |
| `nisar/`    | Any `.h5`                                            | RSLC/GSLC, GCOV, interferometric science layers, and ROFF/GOFF multi-layer offsets |
| `geotiff/`  | Either `.tif`                                        | Multiband source values, coordinates, NoData; tiled TIFF and local COG             |
| `envi/`     | `envi/envi-demo.hdr`                                 | Paired multiband data with georeferencing                                          |
| `raster/`   | PNG, JPG, WebP, GIF, BMP, AVIF, ICO, or TIFF         | Standard images, an animated GIF still-frame example, and 16-bit intensity         |
| `video/`    | `moving-chart.mp4` or `moving-chart.webm`            | Synthetic moving color chart for video playback and seeking                        |
| `vector/`   | `pattern.svg`                                        | Vector rendering                                                                   |
| `metadata/` | Attach `color-pattern.json` to a color-pattern image | External JSON metadata                                                             |

Regenerate the variation and family examples from the repository root with the configured
Scientific Imagery Python environment and both plugins’ requirements installed:

```sh
python examples/data/generate.py
```

The generators run locally without downloads. NISAR examples are minimal reader demonstrations, not certified mission products.

To exercise ZIP import, ZIP a complete ENVI pair or UAVSAR annotation and its
referenced rasters. Scenario files are workspace databases,
not image formats: create one locally so its source paths match your checkout.

## Raster and vector patterns

`raster/color-pattern.png` and `.jpg` show matching RGB patterns;
`raster/intensity-16bit.tif` contains a Gaussian intensity peak from 0–65535
without georeferencing. Regenerate with `python examples/data/raster/generate-raster.py`.
`vector/pattern.svg` and `metadata/color-pattern.json` are hand-authored examples.

## Synthetic NISAR layouts

`nisar/nisar-demo-rslc.h5`, `nisar/nisar-demo-gslc.h5`, and `nisar/nisar-demo-gcov.h5` demonstrate
complex imagery and real/complex covariance. RSLC and GSLC have three layers
across frequencies A/B. Full linear-polarization GCOV has 20 layers: eight
diagonal powers followed by 12 complex cross-terms across A/B.
`nisar/nisar-demo-gcov-compact.h5` adds six S-SAR RH/RV covariance layers. The RSLC example uses half-precision complex storage. GSLC/GCOV
include illustrative EPSG:32630 center coordinates; the upper-left sample is
NoData. These are synthetic NISAR-layout fixtures, not validated mission products.

Open a file and choose **Scientific Imagery → View → Metadata → NISAR layer**.
GCOV diagonals show stored power directly; off-diagonal terms offer complex
scaling, with power defined as squared covariance magnitude. RSLC/GSLC also offer
complex scaling modes. Legacy layer numbers are retained when cross-terms are
added to an otherwise unchanged source product.

Regenerate using the Scientific Imagery Python environment:

```sh
python examples/data/nisar/generate-nisar.py
```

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

Create a scenario in Nova and add the TIFF. Open **View → Metadata** to select a
band and inspect its CRS and description. Turn on **Axes**, **Statistics**, and
**Pixel Values** to explore source coordinates and values. The upper-left black
rectangle should report unavailable values and be excluded from statistics.

Regenerate the file using Python with the Raster requirements installed:

```sh
python examples/data/geotiff/generate-geotiff.py
```

## Native Capella SLC

`capella/synthetic-capella-slc.tif` contains deterministic complex samples: at row
2, column 3, the value is `4 + 4j`. Its metadata includes calibration factors that
are deliberately left unapplied. This is a minimal synthetic fixture, not a
vendor-certified product. See [Capella support](../../docs/capella-plugin.md).

## UAVSAR PolSAR layouts

Open `uavsar/synthetic-polsar.ann` to explore all 16 SLC/MLC/GRD layers.
At row 2, column 3, SLC HH is `4 + 4j`; MLC HHHH is stored power `6`.
The first sample in each layer is nonfinite to demonstrate unavailable values.
SCX layers have illustrative meter axes and GRD layers have degree axes.
These are synthetic fixtures, not real acquisitions. See
[UAVSAR support](../../docs/uavsar-plugin.md).

## NISAR interferometric layouts

`nisar/nisar-demo-rifg.h5`, `nisar/nisar-demo-runw.h5`, and
`nisar/nisar-demo-gunw.h5` demonstrate wrapped interferograms, unwrapped phase,
coherence, masks, ionospheric estimates, and offset layers. Open a file and use
**Metadata → NISAR layer**. Wrapped interferograms default to phase in degrees;
unwrapped phase remains a real-valued raster in radians.

At source row 2, column 3, unwrapped phase is `-0.25` radians. The complex wrapped
sample has phase `0.8` radians (about `45.84` degrees). GUNW's wrapped, unwrapped,
and offset sections have deliberately different grids to exercise layer switching.
The first sample is explicit fill; zeros elsewhere remain valid. These are
synthetic fixtures, not real interferometric acquisitions.

Regenerate with `python examples/data/nisar/generate-nisar-interferometry.py` or
the top-level `generate.py`. See [supported quantities and limitations](../../docs/nisar-plugin.md#interferometric-products-rifg-runw-and-gunw).
