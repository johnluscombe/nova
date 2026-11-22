# Example imagery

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
