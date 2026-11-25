# NISAR products

The bundled Scientific Imagery plugin opens local NISAR `.h5` and `.hdf5`
products. Use **Add Image**, drag and drop, or import a ZIP containing the HDF5
file. Nova identifies NISAR from its mission metadata and science hierarchy;
arbitrary HDF5 arrays and other missions are not treated as NISAR imagery.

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
interferometric/offset products, and Level-3 products are outside this reader's
scope.

Source data is read by windows or bounded sample grids rather than loading whole
rasters. HDF5 compression may still require decoding complete source chunks.
External/soft links, virtual datasets, and externally stored datasets in the
accessed science or metadata paths are rejected. Keep the HDF5 file accessible
when restoring a scenario.

## Setup and examples

Install the updated `scientific-imagery/backend/requirements.txt` into the plugin's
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
