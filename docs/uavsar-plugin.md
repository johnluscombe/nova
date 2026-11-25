# UAVSAR polarimetric products

Scientific Imagery opens local UAVSAR PolSAR `.ann` annotation files and their
paired `.slc`, `.mlc`, and `.grd` binary rasters. Use **Add Image**, drag and drop,
or import a ZIP containing the annotation and downloaded rasters. ZIP imports
retain a durable copy and open one product widget, rather than a widget for each
referenced binary file.

Open the `.ann` file to choose an available **UAVSAR layer** in
**Scientific Imagery → View → Metadata**. Layers are ordered SLC, MLC, then GRD,
with deterministic polarization/term ordering. Missing downloads are omitted;
keep a product's available files unchanged when reopening a saved selection.
Open an individual raster to inspect only that channel: Nova requires exactly
one local annotation referencing it. It does not guess an annotation from a
similar filename.

## Samples and quantities

- SLC: HH, HV, VH, and VV complex scattering channels, little-endian complex64
  (interleaved float32 real/imaginary components).
- MLC/GRD: real float32 HHHH, HVHV, and VVVV diagonal covariance power terms;
  complex64 HHHV, HHVV, and HVVV cross-products.

Real power terms use their stored values directly in pixel readouts, slices,
statistics, and color limits. Nova does not square them again or call them
complex amplitudes. Complex layers offer amplitude, real, imaginary, phase,
power, log power, and relative power. For a complex cross-product, power scaling
means its squared magnitude, not the original channel's backscatter power.

Values retain the supplied product's calibration state. Nova applies no extra
radiometric factors, display gain/offset, thermal-noise correction, or
normalization. It reports relevant supplied calibration fields but does not
expose SICD-specific RCS/sigma-zero conversions. Nonfinite samples are excluded
from statistics and appear as unavailable values or slice gaps. Zero samples
remain valid; zero-amplitude phase is undefined.

Source reads use memory maps and bounded sample windows. Preview dimensions do
not change the dimensions or numerical values of the source product.

## Coordinates and output

SCX annotation grids expose Along-track/Cross-track coordinates in meters when
explicit origins, increments, and compatible units are present. These are the
annotation's flightline-relative source coordinates, not a projected ground map.
EQA GRD grids expose latitude/longitude in degrees using the annotation's origin
and signed increments. No additional half-pixel shift is applied. Missing or
unsupported coordinate units/projections retain pixel axes.

Scenarios retain the annotation or raster path, selected layer, scaling, display
settings, and regions through the existing source-selection workflow. Slice
graphs keep their original layer. Changing to a differently sized grid clears an
incompatible polygon rather than applying it to unrelated pixel coordinates.

**Save** exports the selected layer as a display raster with its current scaling
and palette. It does not copy a detached annotation/binary file or create a new
scientific UAVSAR product. Native cropping, CPHD formation, and SIDD creation
are disabled. Copy complete original product files outside Nova when preserving
native data.

## Limits and examples

Supported annotations use documented `slcHH`, `mlcHHHH`, `grdHHVV`-style filename
keys and `slc_mag` (or `slc_amp`), `mlc_pwr`/`mlc_mag`, and
`grd_pwr`/`grd_mag` dimension/display sections. Files must have zero header/trailer
bytes and exactly the expected sample count. Unsupported sample encodings,
byte order, unsafe references, truncated rasters, duplicate annotation keys,
and ambiguous annotation associations fail explicitly.

Compressed Stokes `.dat`, segmented products, InSAR products, `.hgt`, `.inc`,
`.slope`, polarimetric decompositions, and RGB composites are outside this reader.
The `.dat` extension remains owned by Raster's ENVI reader; it does not make
compressed UAVSAR Stokes data an ENVI cube.

`examples/data/uavsar/synthetic-polsar.ann` provides all 16 supported layer types
with known values. These are minimal synthetic layout fixtures, not NASA-certified
products or real acquisitions; real acquisition validation remains outstanding.
Regenerate with `python examples/data/uavsar/generate-uavsar.py`. Run
`python tests/unit/python/uavsar-reader.test.py` for numerical/validation checks.
No new Python dependencies are required beyond bundled NumPy.

Format references: [NASA/JPL PolSAR format](https://uavsar.jpl.nasa.gov/science/documents/polsar-format.html)
and [annotation structure](https://uavsar.jpl.nasa.gov/science/documents/example_polsar.ann.txt).
