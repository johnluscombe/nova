# NISAR products

The built-in NISAR plugin opens local NISAR `.h5` and `.hdf5`
products using Nova’s included Python runtime; no separate plugin installation
is required. Use **Add Image**, drag and drop, or import a ZIP containing the HDF5
file. Nova identifies NISAR from its mission metadata and science hierarchy;
arbitrary HDF5 arrays and other missions are not treated as NISAR imagery.
RIFG, RUNW, and GUNW interferometric products are supported in addition to the
complex imagery and covariance products below.

## Supported science layers

| Product | Layers                                                               | Source values                     |
| ------- | -------------------------------------------------------------------- | --------------------------------- |
| RSLC    | Complex polarization imagery in `swaths/frequencyA` and `frequencyB` | Stored complex DN                 |
| GSLC    | Complex polarization imagery in `grids/frequencyA` and `frequencyB`  | Stored complex DN                 |
| GCOV    | Real diagonal and complex upper-triangle covariance terms            | Stored power / complex covariance |

Both `/science/LSAR` and `/science/SSAR` hierarchies are supported. The selector
includes available H/V and compact-polarization channels. RSLC/GSLC support
native complex samples and compound `r`/`i` floating-point samples, including
NISAR's half-precision complex32 representation.

Open **Scientific Imagery → View → Metadata → NISAR layer** to choose an
instrument/frequency/polarization layer. Selection is one-based. Legacy layers remain ordered by instrument, frequency,
and polarization; complex GCOV cross-terms are appended after all legacy layers
to preserve existing scenario and graph selections. Each widget and existing slice graph
retains its own layer. Scenarios save the source path, selection, and display
scaling; ZIP imports use a durable application-data copy.

Changing layers resets the custom color scale and returns to the default display
mode. Regions recalculate when dimensions match and clear when the grid changes.

## Display and numerical meaning

RSLC/GSLC offer amplitude, real, imaginary, phase, power, log power, and relative
power. Nova does not apply calibration/noise LUTs or offer SICD calibration modes
for these products. Phase at zero amplitude is unavailable.

GCOV diagonal terms use the detected-value workflow. Pixel values, slices,
statistics, and color limits use stored power directly; Nova does not square
those samples or interpret them as complex amplitudes. No extra calibration,
normalization conversion, or dB conversion is applied to diagonal terms.

GCOV also exposes complex upper-triangle cross-terms: HHHV, HHVH, HHVV, HVVH,
HVVV, VHVV, LHLV, and RHRV when supplied. Diagonal terms include HHHH, HVHV,
VHVH, VVVV, LHLH, LVLV, RHRH, and RVRV. Missing covariance elements are not
synthesized or conjugated into additional layers. Ancillary science/quality
rasters remain outside the layer selector.

Off-diagonal values are stored complex covariance, not complex scattering DN
or normalized coherence. They offer real, imaginary, phase, magnitude (the
Amplitude option), power, log power, and relative power views. Power computes
`|Cij|²`, not the original channel backscatter power; log/relative power operate
on that squared magnitude. Phase is `arg(Cij)` in degrees. Nova does not apply
additional calibration, covariance normalization, or polarimetric decompositions.
Native complex and paired `r`/`i` floating-point encodings are decoded, including
half precision. Covariance layers within one frequency must share a grid.
Switching between diagonal and off-diagonal layers resets scaling and custom
colors to the selected layer's default; existing slice graphs keep their source
term and scaling.

Explicit dataset `_FillValue` attributes and nonfinite samples produce unavailable
pixel values, slice gaps, and exclusions from statistics. Other zero samples
remain valid. Quality flags, water/layover masks, and valid-sample LUTs are not
applied. Samples marked only by those ancillary layers may therefore remain in
Nova's readouts.

## Coordinates, metadata, and output

Uniform RSLC coordinate vectors supply slant range in meters and zero-Doppler
time in seconds. Metadata reports the time reference epoch. These are radar-grid
coordinates, not ground distances or map coordinates.

GSLC/GCOV use the selected frequency's center-coordinate vectors and EPSG code.
Supported projected grids show easting/northing in meters; geographic grids show
longitude/latitude in degrees. Nova validates the full vectors in bounded blocks.
Missing, irregular, or unsupported coordinates fall back to source pixels.
Geolocation LUTs are not substituted for independent affine axes.

Metadata identifies the product/version, instrument, frequency, polarization or
covariance term, HDF5 dataset path, sample type, acquisition times, orbit/track,
and coordinate interpretation when available.

**Save** with the original `.h5`/`.hdf5` extension copies the complete source
product. Save to PNG/JPEG/TIFF or another raster export format to export the
selected layer using its current display scaling and palette. Display exports
are visual rasters, not scientific NISAR products. Native cropping, SICD/SIDD
creation, terrain correction, geocoding, and InSAR processing are unavailable.
RSLC legacy sample files using a `SLC` group instead of `RSLC`, raw L0 products,
and Level-3 products are outside this reader's scope. Interferometric and
standalone offset products are described below.

Source data is read by windows or bounded sample grids rather than loading whole
rasters. HDF5 compression may still require decoding complete source chunks.
External/soft links, virtual datasets, and externally stored datasets in the
accessed science or metadata paths are rejected. Keep the HDF5 file accessible
when restoring a scenario.

## Setup and examples

Install the updated `scientific/backend/requirements.txt` into the plugin's
configured Python environment. NISAR uses **h5py** and NumPy for HDF5 reads and
Rasterio for CRS interpretation. ISCE3 is not required.

The example directory contains `nisar-demo-rslc.h5`, `nisar-demo-gslc.h5`,
`nisar-demo-gcov.h5`, and `nisar-demo-gcov-compact.h5`. The GCOV examples
include 20 L-SAR linear-polarization layers and six S-SAR compact-polarization
layers respectively. These small synthetic fixtures demonstrate frequency/band
selection, NoData, coordinates, and complex32 decoding. They are not validated
mission products or real acquisitions. Regenerate them with:

```sh
python examples/data/nisar/generate-nisar.py
```

Implementation checks use these synthetic fixtures; real acquisition validation
remains outstanding.

References: [ASF's NISAR product overview](https://nisar-docs.asf.alaska.edu/products-overview/),
[GCOV layer definitions](https://nisar-docs.asf.alaska.edu/gcov/), and
[ISCE3's RSLC reader](https://github.com/isce-framework/isce3/blob/develop/python/packages/nisar/products/readers/SLC/RSLC.py).

## Interferometric products: RIFG, RUNW, and GUNW

Use the same NISAR layer selector to choose instrument, frequency, polarization,
science section, and quantity. Only recognized science datasets are exposed;
arbitrary HDF5 arrays and 3D correction lookup tables are not treated as images.

| Product | Recognized science sections                                                               | Main quantities                                                                                 |
| ------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| RIFG    | `swaths/frequencyA` or B: `interferogram`, `pixelOffsets`                                 | Complex wrapped interferogram, coherence, offsets and masks                                     |
| RUNW    | `swaths/frequencyA` or B: `interferogram`, `pixelOffsets`                                 | Real unwrapped phase, coherence, connected components, ionospheric estimates, offsets and masks |
| GUNW    | `grids/frequencyA` or B: `unwrappedInterferogram`, `wrappedInterferogram`, `pixelOffsets` | Geocoded wrapped/unwrapped quantities on their own grids                                        |

Within these sections, recognized polarization datasets are `wrappedInterferogram`,
`unwrappedPhase`, `coherenceMagnitude`, `connectedComponents`,
`ionospherePhaseScreen`, `ionospherePhaseScreenUncertainty`, `validDataMask`,
`alongTrackOffset`, `slantRangeOffset`, and `correlationSurfacePeak`. Shared
section-level `mask` rasters are also viewable. Available layers vary by product;
missing layers are not synthesized.

Wrapped interferograms retain complex samples and default to **Phase (degrees)**.
Other complex representations remain available; magnitude and squared magnitude
are properties of the complex interferogram, not calibrated backscatter or
surface displacement. Unwrapped phase and ionospheric estimates use their stored
**radians**, without wrapping or squaring. Coherence stays unitless, offsets stay
in meters, and categories/bit masks retain their integer codes. Incompatible
explicit physical units are rejected rather than silently relabeled.

Masks are separately viewable and **not automatically applied** to other layers.
Only each dataset's explicit `_FillValue` and nonfinite samples are excluded from
readouts/statistics. Zero angles, zero coherence, and zero category codes remain
stored valid values unless explicitly declared fill. Numeric percentiles of
category IDs/flags are not continuous physical measurements.

RIFG/RUNW use the selected section's slant-range/time coordinates and time epoch.
GUNW uses the selected polarization's own center-coordinate vectors and projection.
Its wrapped, unwrapped, and offset sections can have different dimensions and
spacing; Nova never substitutes one section's grid for another. Unsupported or
missing coordinate vectors fall back to source pixels. Existing polygon handling
clears regions when the selected grid dimensions change.

Scenarios, slices, source inspection, ROI statistics, and color limits retain the
selected layer/quantity. **Save** with the original HDF5 extension copies the
complete source file; display exports use the selected quantity and palette.
Cropping, phase-to-displacement conversion, interferogram formation, unwrapping,
coherence estimation, and applying atmospheric/ionospheric/tidal corrections are
not performed. The viewer reads already formed products as supplied.

Examples: `examples/data/nisar/nisar-demo-rifg.h5`, `nisar-demo-runw.h5`, and
`nisar-demo-gunw.h5`. Regenerate with
`python examples/data/nisar/generate-nisar-interferometry.py`. These are minimal
synthetic fixtures, not validated mission acquisitions. Real-acquisition
validation remains outstanding.

References: [NISAR RIFG](https://nisar-docs.asf.alaska.edu/rifg/),
[NISAR RUNW](https://nisar-docs.asf.alaska.edu/runw/),
[NISAR GUNW](https://nisar-docs.asf.alaska.edu/gunw/), and
[ISCE3 product writers](https://github.com/isce-framework/isce3/tree/develop/python/packages/nisar/products/insar).

## Standalone pixel-offset products: ROFF and GOFF

Open `ROFF` (radar-grid offsets) or `GOFF` (geocoded offsets) HDF5 files with
**Add Image**, drag and drop, or ZIP import. Both LSAR/SSAR and frequencies A/B
are supported. No ISCE3 installation is required.

The NISAR layer selector exposes each polarization and numbered estimation layer
(`layer1`, `layer2`, etc., in numeric order). Available measurements are:

| Dataset                                                | Interpretation                                               |
| ------------------------------------------------------ | ------------------------------------------------------------ |
| `alongTrackOffset`, `slantRangeOffset`                 | Signed stored offsets in meters                              |
| `alongTrackOffsetVariance`, `slantRangeOffsetVariance` | Variances in square meters                                   |
| `crossOffsetVariance`                                  | Off-diagonal covariance in square meters, potentially signed |
| `correlationSurfacePeak`                               | Unitless normalized correlation peak                         |
| `snr`                                                  | Stored unitless signal-to-noise ratio                        |
| `validDataMask`, shared `mask`                         | Raw categorical flags/codes, separately viewable             |

Pixel values, slices, region statistics, color scales and display-raster export
operate on the stored real values. Complex scaling, SICD/SIDD formation and native
product cropping are unavailable. Explicit fill values and nonfinite samples are
excluded; quality masks are **not automatically applied**. Mask percentiles are
numeric summaries of codes, not physical measurements. Nova does not convert
offsets to velocity, line-of-sight motion or three-dimensional displacement.

ROFF uses the `pixelOffsets` section's slant-range/zero-Doppler-time vectors.
GOFF uses each estimation layer's own map-coordinate vectors and projection;
polarization masks and shared masks use their respective grids. Missing or
unsupported coordinates fall back to pixels without borrowing another layer's
grid. Variance units are validated independently from offset units.

Generate the two synthetic examples with:

```sh
python examples/data/nisar/generate-nisar-offsets.py
```

These examples exercise multiple frequencies, polarizations, estimation layers,
quality fields and distinct GOFF grids. Real acquisition validation remains
outstanding. Layouts follow the official ISCE3
[ROFF writer](https://github.com/isce-framework/isce3/blob/develop/python/packages/nisar/products/insar/ROFF_writer.py)
and [GOFF writer](https://github.com/isce-framework/isce3/blob/develop/python/packages/nisar/products/insar/GOFF_writer.py).
