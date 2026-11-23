# Native Capella and ICEYE SLC

The Scientific Imagery plugin reads these local source layouts without converting
them to SICD:

| Product                | Supported source layout                                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| Capella SLC            | Single complex TIFF band with embedded extended JSON metadata (`product_type: SLC`, `collect.image`)       |
| ICEYE legacy SLC       | HDF5 `.h5`/`.hdf5` with `satellite_name`, `product_name`, and matching real `s_i`/`s_q` datasets           |
| ICEYE complex TIFF/COG | Embedded ICEYE SLC identity and an explicit complex measurement band; band 2 is used for two-band products |

Use **Add Image**, drag a file into an open scenario, or import a ZIP. TIFFs are
probed for vendor SLC metadata before ordinary Raster decoding. Recognized SLCs
open on the **Scientific Imagery** tab; ordinary TIFFs continue to use **Image**.
Scenarios retain the source path and selected scaling. ZIP imports retain durable
copies through the existing importer.

## Source values and coordinates

Amplitude, real, imaginary, phase, linear power, log power, and relative power use
the original complex samples. Legacy ICEYE is decoded as `s_i + j*s_q`, casting
integer components before arithmetic. Pixel inspection, slices, polygon statistics,
and custom color scales use the same source values. TIFF masks/NoData and nonfinite
samples become unavailable values or graph gaps. Zero-amplitude phase is undefined.
Reads use bounded windows or sampled source rows rather than loading a complete
complex raster for a preview.

Vendor calibration factors are shown when available but **not applied**. The reader
does not offer RCS, sigma-zero, beta-zero, or gamma-zero conversion. A vendor may
have calibrated the underlying product; Nova's values remain its stored DN, with
no additional radiometric conversion.

The reader preserves file row/column order. Known separable source spacing supplies
relative azimuth/slant-range distances starting at zero at the first sample:
Capella slant-plane geometry, legacy ICEYE spacing, and ICEYE shadows-down metadata.
Missing or ambiguous geometry retains pixel axes. These are source distances,
not map coordinates, absolute slant range, or terrain-corrected ground distances.

## Output and limitations

**Save** with the original extension preserves the complete source file. Raster
exports use the selected scaling/palette and produce display images; they do not
retain complex scientific samples. Native cropping, CPHD formation, and SICD-to-SIDD
creation are unavailable for these vendor products.

Current ICEYE deliveries can also contain **real-valued amplitude and encoded-phase
bands**, including nonlinear amplitude mapping. Those layouts are rejected with an
explicit error: Nova does not assume a phase encoding or reconstruct potentially
incorrect complex values. This is initial native support, not blanket support for
every ICEYE product generation. Capella GEC/GEO/CSI products are not claimed as SLC.
Metadata supplied only in external JSON, generic complex GeoTIFFs without vendor
identity, remote URLs, geocoding, and orthorectification are outside this reader.

Install the updated Scientific Imagery requirements in its configured Python
environment (Rasterio, h5py, NumPy). No additional vendor SDK is required. The
Scientific Imagery worker also needs the sibling Raster reader modules.

## Examples and verification

- `examples/data/capella/synthetic-capella-slc.tif`
- `examples/data/iceye/synthetic-iceye-slc.h5`
- `examples/data/iceye/synthetic-iceye-complex-slc.tif`

These small fixtures demonstrate supported layouts and exact numerical values;
they are synthetic, not vendor-certified products or collected imagery. Real
acquisition validation remains outstanding. Regenerate with
`python examples/data/generate.py` and run
`python tests/unit/python/native-slc-reader.test.py` for reader checks. Electron
integration tests also cover scientific controls, save/restore, and display export.

Format references: [Capella's metadata reader](https://github.com/capellaspace/capella-reader),
[ICEYE products](https://sar.iceye.com/latest/productspecification/dataproducts/),
and [ICEYE metadata](https://sar.iceye.com/latest/productFormats/metadata/).
