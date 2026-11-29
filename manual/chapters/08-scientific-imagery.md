# Scientific imagery

SICD, SIDD, CPHD, CRSD, Capella and UAVSAR ship with Nova. NISAR, Sentinel-1,
ICEYE, PALSAR, TerraSAR-X, RADARSAT-2, RCM and COSMO-SkyMed/CSG are optional.
Install a desired family folder from the separate optional plugin collection into
Nova's user plugins directory and restart. They use the included Python runtime;
no additional interpreter setup is needed.

Work with SICD, SIDD, CPHD, CRSD, TIFF, and Sentinel-1 SAFE.

## Sentinel-1 SAFE products

Open **manifest.safe** with Add Image, drop a complete **.SAFE** folder onto Nova,
or add a ZIP containing the product. Nova opens one annotated product window.
ZIP imports keep an extracted copy so the scenario can reopen the product even
after the original archive is removed.

In **Image → View → Metadata**, use **Sentinel-1 measurement** to
choose a swath and polarization. The choice is saved with the scenario. GRD
shows raw detected amplitude/DN; SLC supports amplitude, real, imaginary, phase,
and power scaling. Pixel Values, slices, and polygon statistics use original
source samples. Annotated SLC burst-padding samples are excluded.

Switching measurements resets scaling and custom colors. Polygons recalculate
when the new grid has the same dimensions; a differently sized grid clears the
old selection. Existing slice graphs keep their original measurement.

Measurements are **uncalibrated**: radiometric calibration and thermal-noise
corrections are not applied. Metadata includes acquisition details and
geolocation-grid information, while axes remain source pixels. Nova does not
perform geocoding, terrain correction, debursting, or swath mosaicking.

Save exports a display raster of the selected measurement. Native SAFE copying
and cropping are unavailable because a SAFE product consists of multiple linked
files. Keep the complete original folder in place for scenarios that reference
it. Open the manifest rather than an individual TIFF to retain its annotations.

Level-1 GRD and SLC are supported; Level-0 RAW, Level-2 OCN, ETAD, and other
missions' SAFE products are not. The updated Scientific Imagery Python
requirements include the Rasterio and lxml dependencies needed by this reader.

## Formats and runtime setup

Nova includes a private Python runtime and its scientific reader dependencies. Installed applications need no Python setup or downloads. Both bundled plugins use parameters.python set to auto. Ordinary NITF without SICD or SIDD metadata is not supported.

For development or an optional custom interpreter, create a persistent Python virtual environment and install both plugins’ requirements.txt packages. On Windows, use python -m venv and the environment's Scripts/python.exe. On macOS or Linux, use python3 -m venv and bin/python.

| Reader             | Supported inputs                                                                |
| ------------------ | ------------------------------------------------------------------------------- |
| Scientific Imagery | SICD and SIDD NITF (.sicd, .sidd, .nitf, .ntf), CPHD (.cphd), and CRSD (.crsd). |
| Raster             | PNG and JPEG; TIFF and GeoTIFF source values through the shared Python worker.  |
| Vector             | SVG previews.                                                                   |

```
python -m venv /path/to/nova-python
/path/to/nova-python/Scripts/python.exe -m pip install -r /path/to/scientific/backend/requirements.txt
```

> **Keep in mind**
>
> The commands above are only for development or custom Python overrides. Installed Nova uses its included runtime automatically.

## Optional custom interpreter

For an installed app, copy the desired product-family plugin folder from
`electron-assets/plugins` to Nova's user plugins directory, then edit that copy's
`plugin.json`. Its ID replaces only the matching bundled family. The shared
toolkit is supplied by Nova and does not need copying. Set `parameters.python`
to the desired interpreter and restart Nova. All images share the Image tab; family-specific processing gets a separate
contextual tab when supported by the selected source.

The user plugins directory is normally %APPDATA%/Nova/plugins/ on Windows, ~/Library/Application Support/Nova/plugins/ on macOS, or ~/.config/Nova/plugins/ on Linux. Nova also shows the directory in its plugin notice when a reader is missing or fails discovery.

TIFF belongs to Raster. To configure its Python interpreter, copy and edit the raster plugin in the same way, setting its own parameters.python to the environment's interpreter. It can use the same environment as Scientific Imagery.

In a development checkout, the bundled configuration is src-electron/electron-assets/scientific/plugin.json. Copy the entire folder for an override, including backend and components. Paths containing spaces need no additional shell quotes inside the JSON value.

```
"parameters": {
    "python": "C:/Users/your-name/nova-python/Scripts/python.exe"
}
```

## NISAR products

Add a local NISAR `.h5`/`.hdf5` file or a ZIP containing it. Nova supports RSLC
and GSLC complex imagery plus GCOV real diagonal and complex off-diagonal covariance layers for L-SAR and
S-SAR. Choose **View → Metadata → NISAR layer** to select the frequency and
polarization. The scenario retains each widget's selection and display scaling.

RSLC/GSLC offer complex scaling, with calibration/noise LUTs left unapplied.
GCOV uses stored linear power directly. Explicit fill values and nonfinite samples
are excluded from readouts and statistics; ancillary quality flags are not applied.
Supported source coordinate vectors provide radar range/time or map axes.

Save with the original HDF5 extension to copy the complete product; choose a
raster format to export the displayed layer. Native cropping and additional
processing are unavailable. Raw products, standalone offset products, and Level-3 products
are not supported. GCOV cross-terms expose stored complex covariance; Amplitude
means covariance magnitude, and Power means its squared magnitude, not channel
backscatter. Cross-terms are appended after legacy layers to retain saved
selection numbers. Ancillary quality rasters and polarimetric decompositions
remain outside the current viewer. The plugin's Python environment
needs the updated requirements, including h5py.

Try the synthetic `examples/data/nisar/nisar-demo-rslc.h5`, `nisar-demo-gslc.h5`, and
`nisar-demo-gcov.h5` files. These demonstrate the supported layout and are not real
mission acquisitions.

## ENVI rasters

ENVI opens on the **Image** tab through the Raster plugin. Add the `.hdr` header
or its matching binary data file, or import a ZIP containing both. Keep the header
and data together when restoring a scenario. BSQ, BIL, and BIP layouts support
real-valued integer and floating-point bands.

Open **View → Metadata → ENVI band** to select a band by name. Metadata shows
available wavelength, spectral units, storage layout, and coordinate information.
NoData samples are excluded from statistics. Values retain their stored units;
gain, offset, and reflectance factors are not automatically applied. Band selection
is saved with the scenario.

**Save** exports the displayed band as a visual image. **Crop** writes all source
bands to a lossless GeoTIFF. Complex ENVI bands and 64-bit integer samples are
currently unsupported. Try the synthetic `examples/data/envi/envi-demo.hdr` pair.

## Derived-product creation

Form SICD and Create SIDD controls are currently unavailable in the application.
The CPHD, SICD and SIDD readers remain available for opening and inspecting
existing products. The creation-only Scientific Imagery settings tab has also
been removed; general image statistics settings remain under Home → Settings.

> **Keep in mind**
>
> Scientific previews are quick-look displays, bounded to 1600 pixels on their longest edge. They are not a full-resolution tiled viewer or georectified map. Source inspection can still read original samples.

## UAVSAR polarimetric layers

Open a PolSAR `.ann` file with its `.slc`, `.mlc`, and `.grd` files beside it, or
import the complete set as a ZIP. In Metadata, use **UAVSAR layer** to select a
polarization or covariance term. Opening an individual raster selects that
channel using its matching annotation.

SLC and complex cross-products provide complex scaling; diagonal MLC/GRD terms
retain their stored linear power. SCX grids use annotation-relative meter axes;
EQA GRD grids use latitude/longitude. Save exports a display raster, and native
cropping/formation are unavailable. Compressed Stokes, segmented, and InSAR
products are not supported. Try `examples/data/uavsar/synthetic-polsar.ann`.

## NISAR interferometric imagery

Open RIFG, RUNW, or GUNW HDF5 products through Add Image, drag and drop, or ZIP.
In Metadata, use **NISAR layer** to choose the interferogram, polarization, and
quantity. Wrapped interferograms default to phase in degrees; unwrapped phase
and ionospheric estimates retain their stored radians. Coherence is unitless,
offsets are in meters, and masks show raw category/bit codes.

The selected layer supplies its own coordinate grid. GUNW wrapped/unwrapped and
offset grids may have different dimensions, so switching between them can clear a
polygon. Masks are separately viewable but are not automatically applied. Fill
values and nonfinite samples appear as unavailable values.

Nova reads existing products; it does not unwrap phase, estimate coherence,
apply phase corrections, or convert phase to displacement. Save can preserve the
complete HDF5 source or export the current display as a raster. Try the synthetic
`examples/data/nisar/nisar-demo-gunw.h5` example.

## TerraSAR-X SSC

Add the main **TSX1_SAR__SSC…xml** file with its original `IMAGEDATA` directory
beside it, or import a ZIP containing the complete product. Individual TanDEM-X
**TDX1_SAR__SSC…xml** products also work. Choose **Metadata → TerraSAR-X
measurement** to select a polarization/beam layer. Nova saves the selection and
complex scaling in the scenario.

SSC measurements use the COSAR binary format. Nova supports single-burst version
1 integer I/Q and version 2 half-float I/Q, with complex scaling, statistics,
polygon analysis, slices, pixel values, and color scales. Invalid samples marked
by COSAR's range or azimuth annotations are excluded from readouts and statistics.
Standalone `.cos`/`.cosar` measurements open with their binary metadata; use the
main XML for mission and acquisition context.

Values remain uncalibrated source DN, and axes remain source pixel indices. XML
sample spacing is shown with its original units; azimuth time is not converted
to a distance. **Save** exports a visual raster. Native SSC cropping, SICD/SIDD
creation, radiometric calibration, ScanSAR burst assembly, and bistatic CoSSC
processing are unavailable. Bundled examples are synthetic; real acquisitions
still need validation.

## RADARSAT-2, RCM, and COSMO-SkyMed

Add RADARSAT-2 or single-beam RCM SLC products through their **product.xml** file,
or import a ZIP containing the full product. Preserve all relative paths,
including RCM's sibling `metadata/` and `imagery/` directories. In Metadata, use
**RADARSAT measurement** to select a polarization.

COSMO-SkyMed and CSG complex SCS products open from their native HDF5 files.
Use **COSMO-SkyMed measurement** to select a swath/polarization. Native int16 and
float32 paired I/Q layouts are supported. Selection and scaling persist in the
scenario for all three families.

Complex scaling, color scales, statistics, polygon regions, slices, pixel values,
and visual raster exports work on the selected measurement. Values remain stored
source DN; calibration/rescaling is not applied and axes remain source pixel
indices. Native cropping, SICD/SIDD generation, detected product variants, and
multi-beam assembly are unavailable. Bundled examples are synthetic; real
acquisition products still need validation.

### NISAR standalone offsets

Open ROFF or GOFF HDF5 products with **Add Image**, drag and drop, or ZIP import.
Use the **NISAR layer** selector to choose frequency, polarization, estimation
layer and quantity. ROFF uses slant-range/zero-Doppler-time axes; GOFF uses each
layer's own map grid when coordinates and projection are available.

Along-track and slant-range offsets are signed meters. Their variances and
cross-offset covariance are square meters; correlation peak and SNR are
unitless. Masks remain separately viewable integer codes and are not automatically
applied. Fill values and nonfinite samples are excluded from analysis.

Pixel values, slices, polygon statistics, color scales and visual raster export
use stored source values. These are image-matching offsets; Nova does not convert
them into velocity or three-dimensional motion. Complex scaling and native
product cropping are unavailable. Layer selections persist in scenarios.

### Capella detected/geocoded imagery

Open native GEC or GEO TIFF/COG products with **Add Image**, drag and drop, or ZIP
import. Embedded extended metadata identifies the product without requiring
sidecar JSON. GEC is ellipsoid corrected; GEO is terrain corrected by its producer.

Metadata includes source radiometry, scale factor and acquisition details.
Readouts and statistics use stored DN; Nova does not apply the vendor scale factor
or convert these samples to calibrated backscatter. Map axes use supported source
GeoTIFF coordinates and otherwise fall back to pixels. Pixel values, slices,
polygon statistics and color scales are available. Save exports a visualization;
complex scaling and native product cropping are unavailable.

## CPHD channel selection

Open a CPHD file, then choose **Image → View → Metadata → CPHD channel**.
The selector lists the channel identifiers supplied by the product. The first
channel is selected initially; each image window retains its own selection,
which is saved in the scenario.

Selecting another channel updates the phase-history preview, dimensions,
metadata, statistics, pixel values, slices, histograms, and numerical export
source. Each channel can have a different number of vectors and samples. Like
other source-layer changes, switching channels resets scaling to amplitude and
clears custom colors. A changed grid size also clears incompatible polygon
selections. Existing slice windows retain the channel from which they were
created.

The vector axis defaults to elapsed transmit time when valid per-vector times are available,
otherwise another supported coordinate or an index. When every vector shares valid `SC0`/`SCSS`
coordinates, the sample axis shows Frequency for FX or Relative arrival time for
TOA, using readable frequency/time units. Otherwise it stays Sample. Pixel Values
and horizontal slices use the selected vector’s coordinates when available, even
if they vary across the image. Missing or invalid mappings retain indices. These
coordinates are not formed-image range/azimuth coordinates or inferred distances.
Legacy 0.3 coordinate fields currently retain sample indices.
Supported lossless compressed signal streams are described below. Channel
selection does not add image formation controls to Community.

### Lossless compressed CPHD signals

The CPHD plugin decodes a single lossless stream per channel when
`Data.SignalCompressionID` names one of these codecs (case insensitive):

| Identifier               | Payload                       |
| ------------------------ | ----------------------------- |
| `GZIP`, `GZ`             | gzip-wrapped DEFLATE          |
| `ZLIB`                   | zlib-wrapped DEFLATE          |
| `DEFLATE`, `RAW-DEFLATE` | Raw DEFLATE without a wrapper |
| `BZIP2`, `BZ2`           | bzip2 stream                  |
| `XZ`, `LZMA`             | XZ or legacy LZMA stream      |

These identifiers describe Nova's supported payload conventions; CPHD permits
product-defined compression identifiers and does not prescribe one universal
compression scheme. Payloads must expand to the declared `NumVectors × NumSamples`
array of big-endian interleaved I/Q components in `CF8`, `CI4`, or `CI2` format.
Per-vector `AmpSF` is applied just as for uncompressed channels. The metadata pane
shows the original **Signal compression** value.

Previews, scaling, pixel inspection, slices, statistics, polygons, histograms, and
numerical export operate on decoded source samples. Only the selected channel is
decoded, using bounded memory buffers and an OS temporary file that is removed
when the reader closes or decoding fails. Temporary disk space must accommodate
the channel's uncompressed I/Q byte count. Each worker request decodes its channel
again; no persistent decompression cache is created. Source CPHD bytes are unchanged.

Unknown identifiers, proprietary quantizers, multi-stream framing, and
payloads with truncated, trailing, or incorrect expanded byte counts are rejected.
Supporting a vendor-specific encoding requires its compression specification and a
matching plugin decoder; the plugin does not guess codecs from payload signatures.

### Choosing axis coordinates

Enable **Image → View → Axes**, then click a label with a chevron to open its
coordinate menu. **Vector index** and **Sample index** are zero-based; physical
choices appear only when supported by valid metadata. Changes affect labels,
pixel inspection, and existing/new slice graphs without resampling or reordering
image pixels. Selections are independent per image window and are saved with the
scenario, including when switching channels.

The vector-axis choices include:

- **Elapsed transmit/receive time (s):** seconds since that channel's first
  transmit/receive event, respectively. These are separate relative references.
- **Transmitter/receiver path distance (m):** cumulative distance along the sampled
  ECEF platform positions, starting at zero at the first vector.
- **Transmitter/receiver elevation at SRP (degree):** elevation of the platform
  above the local WGS84 horizontal at each scene reference point (SRP).
- **Transmitter/receiver azimuth at SRP (unwrapped) (degree):** clockwise from
  local north toward east, unwrapped along the original vector order. This is a
  continuous angle and may extend outside 0–360°.
- **Bistatic angle at SRP (degree):** the angle between the directions from the
  scene reference point to the transmitter and receiver; offered for bistatic
  products with valid positions.

These precisely defined angles are not a generic platform depression angle or an
incidence-angle correction. Irregular coordinate tables retain exact values at
source indices; the image grid stays unchanged. Exact nonuniform time, path, and
angle choices currently support up to **32,768 vectors** per channel. Larger
channels retain index and verified regular elapsed-time choices; Metadata explains
this limit. Missing positions or times are never replaced with invented geometry.

The sample-axis menu offers **Sample index** and **Frequency** (FX) or **Relative
arrival time** (TOA) when the sample mapping is uniform across vectors. This
switches coordinates only; it does not convert between signal domains.
