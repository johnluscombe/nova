# Capella imagery

Capella ships with Nova and uses the shared scientific toolkit and private Python
runtime. No separate reader installation is required.

Open a native Capella TIFF directly or import a ZIP containing the image and its
associated JSON metadata. The reader recognizes embedded Capella metadata and
supports complex SLC plus detected/geocoded GEC and GEO products.

SLC exposes stored complex DN, complex scaling, pixel inspection, slices,
statistics, polygons, histograms, and numerical export. Calibration factors are
reported but are not automatically applied. Physical source-distance axes require
supported slant-plane geometry and valid sample spacing; otherwise indices remain.
Native cropping is unavailable because the reader cannot regenerate vendor metadata.

GEC/GEO expose detected source quantities and supported map coordinates without
inventing complex phase. A visual Save exports the selected display raster; it
does not create a new native Capella acquisition package.

Examples under `examples/data/capella/` are synthetic, redistributable reader
fixtures, not certified vendor products. Regenerate them with:

```sh
python examples/data/capella/generate-capella.py
```
