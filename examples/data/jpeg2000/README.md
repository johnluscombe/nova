# JPEG 2000 examples

These small, synthetic images contain no real acquisitions and may be
redistributed with Nova. The built-in Raster plugin opens them without any
optional reader plugin.

| File                       | Purpose                                                               |
| -------------------------- | --------------------------------------------------------------------- |
| `rgb.jp2`                  | Lossless 8-bit RGB, with a color composite and individual band views  |
| `lossy.jp2`                | Lossy RGB decoding                                                    |
| `georeferenced-uint16.jp2` | Lossless 16-bit samples and embedded EPSG:32630 map coordinates       |
| `raw.j2k`                  | Lossless raw codestream; `.j2c` and `.jpc` aliases are also supported |

In the lossless RGB image, pixel row 2, column 3 is RGB `(21, 18, 20)`.
The corresponding grayscale source value in the uint16 files is `1203`.

Regenerate using the configured Raster Python environment:

```sh
python examples/data/jpeg2000/generate-jpeg2000.py
```

The generator requires NumPy and Rasterio with the JP2OpenJPEG driver. It runs
locally without downloads.
