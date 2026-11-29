# Example imagery

All samples are synthetic and may be redistributed with Nova. They contain no real
acquisitions. Format aliases such as `.nitf`/`.ntf` and `.h5`/`.hdf5` do not need
duplicate files. Create or open a scenario, then use **Add Image** or drag a sample
into Nova. Keep paired files and annotation-owned directories intact.

| Folder      | Open                                                            | Demonstrates                                                                       |
| ----------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `uavsar/`   | `synthetic-polsar.ann`                                          | Four complex SLC channels and six MLC/GRD covariance terms each                    |
| `capella/`  | `synthetic-capella-{slc,gec,geo}.tif`                           | Native complex and detected/geocoded TIFFs with embedded metadata                  |
| `cphd/`     | `point-target.cphd`, `synthetic-{multichannel,compressed}.cphd` | Complex phase history, independent channel grids, and lossless gzip signals        |
| `sicd/`     | `point-target.sicd`                                             | Complex point-target samples, meter axes, and cropping                             |
| `sidd/`     | `point-target.sidd`                                             | Detected NITF product generated from the SICD                                      |
| `crsd/`     | `synthetic.crsd`                                                | Synthetic receive signals; complex values and vector/sample axes                   |
| `nisar/`    | Any `.h5`                                                       | RSLC/GSLC, GCOV, interferometric science layers, and ROFF/GOFF multi-layer offsets |
| `geotiff/`  | Either `.tif`                                                   | Multiband source values, coordinates, NoData; tiled TIFF and local COG             |
| `envi/`     | `envi/envi-demo.hdr`                                            | Paired multiband data with georeferencing                                          |
| `raster/`   | PNG, JPG, WebP, GIF, BMP, AVIF, ICO, or TIFF                    | Standard images, an animated GIF still-frame example, and 16-bit intensity         |
| `video/`    | `moving-chart.mp4` or `moving-chart.webm`                       | Synthetic moving color chart for video playback and seeking                        |
| `vector/`   | `pattern.svg`                                                   | Vector rendering                                                                   |
| `metadata/` | Attach `color-pattern.json` to a color-pattern image            | External JSON metadata                                                             |

Regenerate the variation and family examples from the repository root with the configured
Scientific Imagery Python environment and both plugins’ requirements installed:

```sh
python examples/data/generate.py
```

The generators run locally without downloads. CRSD reuses
the test fixture and its attributed SARkit XML template under `tests/fixtures/crsd/`.
Generators therefore require a complete repository checkout. NISAR examples are minimal reader demonstrations, not certified mission products.

To exercise ZIP import, ZIP a complete ENVI pair or UAVSAR annotation and its
referenced rasters. Scenario files are workspace databases,
not image formats: create one locally so its source paths match your checkout.

## Retained synthetic radar products

`cphd/point-target.cphd` contains a deterministic point target. Its derived
`sicd/point-target.sicd` is 128 × 128 at 0.5-meter spacing; the SIDD is a detected
projection of that image. These are retained binary reader fixtures, not calibrated
real-world RCS data. Their original processing generator has been removed; the
regeneration command above leaves these three files unchanged. The variation
fixtures below remain reproducible without image formation.

## Multi-channel and compressed CPHD

`cphd/synthetic-multichannel.cphd` contains two complex CF8 phase-history channels:

- `channel-1`: 96 vectors × 128 samples.
- `channel-2`: 64 vectors × 160 samples, with a different phase offset.

`cphd/synthetic-compressed.cphd` stores exactly the same source samples in
independent gzip streams (`SignalCompressionID=GZIP`). Comparing the two files
should give matching values, slices, and statistics for each selected channel.
Both contain synthetic fringes and bright returns, not formed SAR images or
physical collection geometry; use the existing point-target example for geometry.

Open either file, then use **Image → View → Metadata → CPHD channel** to change
channels. Try amplitude, real, imaginary, and phase scaling and inspect the change
in dimensions. The compressed file also displays **Signal compression: GZIP**.

Regenerate both using the Scientific Imagery Python environment:

```sh
python examples/data/cphd/generate-cphd.py
```

The top-level `generate.py` also discovers this generator. It reuses the tested
CPHD fixtures, so a full repository checkout is required.

## CPHD version examples

The same generator writes explicit file-header and XML versions:

| Example                      | Version | Channels                                                   |
| ---------------------------- | ------- | ---------------------------------------------------------- |
| `cphd/synthetic-v0.3.0.cphd` | 0.3.0   | One 96 × 128 channel, legacy float I/Q and vector metadata |
| `cphd/synthetic-v1.0.0.cphd` | 1.0.0   | Two channels, 96 × 128 and 64 × 160                        |
| `cphd/synthetic-v1.0.1.cphd` | 1.0.1   | The same two channels                                      |
| `cphd/synthetic-v1.1.0.cphd` | 1.1.0   | The same two channels                                      |

Dimensions above are vectors × samples. **Metadata** shows **CPHD version**;
the older 0.3 sample uses `RE32F_IM32F` where modern files use `CF8`.
These are minimal reader fixtures with synthetic vector metadata, not complete
schema-validated acquisition products. Passing these examples verifies the tested
reading paths, not every optional field or vendor encoding in each specification.

## CPHD domain and collection variations

The generator also writes four CPHD 1.1.0 examples, each with two independently
selectable channels (96 × 128 and 64 × 160 vectors × samples):

| Example                              | Domain                  | Collection |
| ------------------------------------ | ----------------------- | ---------- |
| `cphd/synthetic-fx-monostatic.cphd`  | Frequency (`FX`)        | Monostatic |
| `cphd/synthetic-fx-bistatic.cphd`    | Frequency (`FX`)        | Bistatic   |
| `cphd/synthetic-toa-monostatic.cphd` | Time of arrival (`TOA`) | Monostatic |
| `cphd/synthetic-toa-bistatic.cphd`   | Time of arrival (`TOA`) | Bistatic   |

Open **Image → View → Metadata** to inspect **Domain**, **Collection type**, and
**CPHD channel**. Each file stores the same deterministic I/Q arrays so source
values can be compared directly. The PVP blocks use `SC0`/`SCSS` of 9.6 GHz/100 kHz
for FX and −2 µs/10 ns for TOA. Synthetic transmitter and receiver positions are
colocated in the monostatic fixtures and separated by 10 km in the bistatic ones.
These are illustrative metadata and source-reading fixtures, not physically
simulated acquisitions or schema-complete geometry products.

Nova displays the stored phase-history samples without automatically applying an
FFT, forming an image, or deriving spatial geometry from the collection type.
The vector axis defaults to elapsed transmit time; its label menu also offers
index, receive time, platform path distances, and named angles at the synthetic
scene reference point. The fixtures include reference positions for these choices.
Valid uniform sample coordinates appear as
Frequency (FX) or Relative arrival time (TOA). These four examples show GHz and µs
respectively, including matching horizontal slices and pixel inspection. The Python tests cover all four combinations
for 1.0.0, 1.0.1, and 1.1.0, including gzip compression, both channels, pixel and
slice reads, region statistics/histograms, and numerical export. These domain and
collection combinations have not been separately verified for legacy 0.3 files.

Regenerate with `python examples/data/cphd/generate-cphd.py`.

## Synthetic CRSD

`crsd/synthetic.crsd` contains 128 vectors × 256 complex samples with synthetic
chirps, pulses, and deterministic noise. Regenerate with
`python scripts/generate-crsd-sample.py`. It contains receive data, not a formed
image; SICD/SIDD creation is unavailable.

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

## SICD, SIDD, CPHD, and CRSD variation fixtures

Regenerate these small (32 × 24) products independently with:

```sh
python examples/data/generate-variations.py
```

| Folder  | Examples                                                | Variation exercised                                                                              |
| ------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `sicd/` | `synthetic-v{1.0.0,1.0.1,1.1.0,1.2.0,1.2.1,1.3.0}.sicd` | Embedded SICD XML namespace/version compatibility                                                |
| `sicd/` | `synthetic-int16.sicd`                                  | Signed integer real/imaginary samples                                                            |
| `sicd/` | `synthetic-amplitude-phase.sicd`                        | Nonlinear amplitude lookup table and nonzero phase codes                                         |
| `sicd/` | `synthetic-segmented.sicd`                              | Multiple NITF image segments forming one image                                                   |
| `sidd/` | `synthetic-v{1,2,3}-{mono8,mono16,rgb}.sidd`            | SIDD versions 1–3 with 8/16-bit monochrome and RGB samples                                       |
| `sidd/` | `synthetic-segmented.sidd`                              | Segmented 16-bit derived image                                                                   |
| `sidd/` | `synthetic-associated-sicd.nitf`                        | SIDD discovery with associated SICD XML in the same NITF                                         |
| `sidd/` | `synthetic-multiple-images.nitf`                        | Two different derived images plus associated SICD XML; Nova displays the **first** derived image |
| `cphd/` | `synthetic-scaled-{cf8,ci4,ci2}.cphd`                   | Uncompressed float/integer I/Q and per-vector amplitude factors                                  |
| `cphd/` | `synthetic-irregular.cphd`                              | Nonuniform collection times and vector-dependent frequency origins                               |
| `crsd/` | `synthetic-{sar,rcv}-{cf8,ci4,ci2}.crsd`                | CRSDsar/CRSDrcv, float/integer receive samples, amplitude factors, nonzero array offsets         |

At zero-based row 2, column 3, ordinary complex fixtures contain `17 + 4j`.
Scaled CPHD/CRSD fixtures contain `34 + 8j` after applying the row's amplitude
factor. SIDD monochrome samples are 67 (8-bit) or 20100 (16-bit). RGB source
inspection uses luminance weights 0.2126, 0.7152, and 0.0722. The amplitude/phase
SICD uses amplitude `index² / 16` and phase codes in increments of 32/256 turns.

Python regressions verify original-source pixels, slices, polygon statistics,
histograms, and numerical exports across these variations; Playwright opens every
example and checks a known decoded source value. The version tests inspect the
actual embedded XML, and segmentation tests inspect the NITF segment count.

These are minimal reader fixtures, not schema-certified acquisitions or evidence
of complete specification support. CRSD uses the attributed, schema-valid SARkit
fixture. Remaining gaps include real producer interoperability, legacy SICD 0.x,
SIDD indexed-color lookup tables, and compressed NITF imagery. Multi-image SIDD
selection, compressed CRSD, and transmit-only CRSD remain unsupported.
