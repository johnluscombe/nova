# ENVI: header-described binary rasters

## Header and storage

ENVI pairs a text `.hdr` with a binary sample file. The header supplies samples
(columns), lines (rows), bands, data type, byte order, header offset, interleave,
and optional map/spectral metadata. The binary extension alone is insufficient
because `.dat`, `.img`, `.bin`, and `.raw` are also used by unrelated formats.

For dimensions R rows, C columns, B bands, component size S, and header offset H,
the conceptual byte address of zero-based `(r, c, b)` is:

```text
BSQ: H + ((b * R + r) * C + c) * S
BIL: H + ((r * B + b) * C + c) * S
BIP: H + ((r * C + c) * B + b) * S
```

These formulas explain storage order. The actual implementation delegates header
and interleave decoding to GDAL's ENVI driver instead of manually seeking samples.

## Pair resolution and opening

[`EnviReader`](../../src-electron/electron-assets/plugins/raster/backend/readers/envi.py)
extends `GeoTiffReader`, restricting the driver to ENVI. `data_path()` accepts an
explicit binary path or resolves a `.hdr` to exactly one local candidate. Header
inspection is bounded to 5 MiB and requires the ENVI signature. It considers the
extensionless sibling and matching supported binary basenames, removes duplicates,
and rejects ambiguity. It does not follow an arbitrary data path from header text.

An explicit binary lets GDAL locate its matching header; naming can use replaced
or appended `.hdr`. Supported entry extensions are `.hdr`, `.dat`, `.img`, `.bin`,
`.raw`, `.bil`, `.bip`, `.bsq`, `.sli`, and `.envi`. Headerless raw imports use the
[configured importer](numeric-import.md), not an invented ENVI interpretation.

Inherited validation checks dimensions, configured pixel limit, one-based band
selection, and band count. Complex bands and 64-bit integer bands are rejected
in this numerical-raster path, even though GDAL itself understands more types.
Either byte order and BSQ/BIL/BIP are decoded by the driver.

## Interpretation and output

Reads retain original stored scalar values, honoring GDAL masks/NoData. Gains,
offsets, reflectance factors, and bad-band flags are not instructions to alter or
hide source measurements. Summary metadata adds interleave, byte order, offset,
band descriptions, wavelength units, selected wavelength/FWHM, and good-band flag
when supplied. Raw metadata returns the resolved original header text.

Axes reuse supported CRS/affine pixel-center interpretation. Spectral wavelength
metadata is not substituted for the image's spatial column axis. `output_info()`
provides named one-based ENVI band selection; it is distinct from choosing a
frame or a configured array dimension.

A native ENVI pair copy is unavailable. Cropping produces a self-contained
lossless GeoTIFF with all source bands and appropriate metadata, not a rewritten
ENVI header/binary pair. GCP/RPC crop georeferencing is rejected.

## Tests and references

- [ENVI tests](../../tests/unit/python/envi-reader.test.py) and
  [crop tests](../../tests/unit/python/crop.test.py).
- [Examples](../../examples/data/envi/) and [user scope](../raster-plugin.md).
- [GDAL ENVI driver](https://gdal.org/en/stable/drivers/raster/envi.html).
