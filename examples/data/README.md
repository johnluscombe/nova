# Example imagery

## Synthetic NISAR layouts

`nisar-demo-rslc.h5`, `nisar-demo-gslc.h5`, and `nisar-demo-gcov.h5` demonstrate
complex imagery and diagonal covariance power. Each has three layers across
frequencies A/B. The RSLC example uses half-precision complex storage. GSLC/GCOV
include illustrative EPSG:32630 center coordinates; the upper-left sample is
NoData. These are synthetic NISAR-layout fixtures, not validated mission products.

Open a file and choose **Scientific Imagery → View → Metadata → NISAR layer**.
GCOV shows stored power directly. RSLC/GSLC offer complex scaling modes.

Regenerate using the Scientific Imagery Python environment:

```sh
python examples/data/generate-nisar.py
```

## Synthetic ENVI cube

Open `envi-demo.hdr` with `envi-demo.dat` beside it. This is a 128 × 96,
three-band float32 BIP cube containing synthetic Red, Near infrared, and Shortwave
infrared bands at 650, 850, and 1650 nm. Coordinates use EPSG:32630 with 10-meter
spacing. The upper-left 8 × 8 pixels contain NoData (`-9999`). These are synthetic
values, not measured reflectance.

Use **Image → View → Metadata → ENVI band** to switch bands. Source inspection,
slices, and statistics use the selected band's stored samples.

Regenerate with the Raster Python requirements installed:

```sh
python examples/data/generate-envi.py
```

## Synthetic Sentinel-1 SAFE layouts

`S1A_DEMO_GRD.SAFE/manifest.safe` and `S1A_DEMO_SLC.SAFE/manifest.safe` are small
demonstration products with two measurements each. Open a manifest or drop its
folder into Nova, then choose **View → Metadata → Sentinel-1 measurement**.
The SLC example also supports complex scaling and has annotated burst-padding
regions. Source values, acquisition details, and geolocation-grid values are
synthetic. These minimal fixtures are not ESA-certified products or real radar
acquisitions.

Regenerate both using the Scientific Imagery Python environment:

```sh
python examples/data/generate-sentinel1.py
```

## Synthetic GeoTIFF

`synthetic-geotiff.tif` is a 256 × 192, two-band floating-point GeoTIFF:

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
python examples/data/generate-geotiff.py
```
