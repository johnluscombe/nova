# Scientific imagery

Raster ships with Nova Imagery and supports TIFF, JPEG 2000, and ENVI. Capella requires the optional Capella Reader.
Install NGA Imagery Reader for SICD, SIDD, CPHD, and CRSD, NASA Airborne SAR Reader for UAVSAR, or NISAR Reader for NISAR HDF5 products.
The controls below appear according to the installed reader’s capabilities.

## Formats and runtime setup

Nova Imagery includes a private Python runtime for its bundled Raster reader. SICD, SIDD, CPHD, and CRSD require NGA Imagery Reader; UAVSAR requires NASA Airborne SAR Reader. NISAR requires NISAR Reader; native Capella products require Capella Reader. These are separately installed plugins. Their default `parameters.python: "auto"` uses the host Python service to prepare the reader’s additional dependencies; the first use may require a download. Administrators can instead configure an interpreter with those dependencies preinstalled. Ordinary NITF without SICD or SIDD metadata is not supported.

For development or an optional custom interpreter, create a persistent Python virtual environment and install the shared scientific and Raster requirements. On Windows, use python -m venv and the environment's Scripts/python.exe. On macOS or Linux, use python3 -m venv and bin/python.

| Reader                    | Supported inputs                                                               |
| ------------------------- | ------------------------------------------------------------------------------ |
| SICD / SIDD / CPHD / CRSD | Standard NITF and phase-history/receive-signal products.                       |
| Capella                   | Optional Capella Reader: native complex and detected TIFF products.            |
| NISAR                     | Optional NISAR Reader: imagery, covariance, interferometry, and offsets.       |
| UAVSAR                    | Optional NASA Airborne SAR Reader: PolSAR annotations and rasters.             |
| Raster                    | PNG and JPEG; TIFF and GeoTIFF source values through the shared Python worker. |
| Vector                    | SVG previews.                                                                  |

```
python -m venv /path/to/nova-python
/path/to/nova-python/Scripts/python.exe -m pip install -r /path/to/scientific/backend/requirements.txt
```

> **Keep in mind**
>
> The commands above are only for development or custom Python overrides. Installed Nova Imagery uses its included runtime automatically.

## Optional custom interpreter

For an installed app, copy the desired product-family plugin folder from
`electron-assets/plugins` to Nova Imagery's user plugins directory, then edit that copy's
`plugin.json`. Its ID replaces only the matching bundled family. The shared
toolkit is supplied by Nova Imagery and does not need copying. Set `parameters.python`
to the desired interpreter and restart Nova Imagery. All images share the Image tab; family-specific processing gets a separate
contextual tab when supported by the selected source.

The user plugins directory is normally %APPDATA%/Nova/plugins/ on Windows, ~/Library/Application Support/Nova/plugins/ on macOS, or ~/.config/Nova/plugins/ on Linux. Nova Imagery also shows the directory in its plugin notice when a reader is missing or fails discovery.

TIFF belongs to Raster. To configure its Python interpreter, copy and edit the raster plugin in the same way, setting its own parameters.python to the environment's interpreter. It can use the same environment as Scientific Imagery.

In a development checkout, each family’s configuration lives under
`src-electron/electron-assets/plugins/<family>/plugin.json`, for example
`src-electron/electron-assets/plugins/raster/plugin.json`. Optional readers
keep their configuration in their installed plugin directory. Copy the whole family
folder for an override. Paths containing spaces need no additional shell quotes
inside the JSON value.

```
"parameters": {
    "python": "C:/Users/your-name/nova-python/Scripts/python.exe"
}
```

## NISAR products

Requires the optional NISAR Reader plugin. The examples below live in that reader’s repository.

Add a local NISAR `.h5`/`.hdf5` file or a ZIP containing it. Nova Imagery supports RSLC
and GSLC complex imagery plus GCOV real diagonal and complex off-diagonal covariance layers for L-SAR and
S-SAR. Choose **View → Metadata → NISAR layer** to select the frequency and
polarization. The workspace retains each widget's selection and display scaling.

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
and data together when restoring a workspace. BSQ, BIL, and BIP layouts support
real-valued integer and floating-point bands.

Open **View → Metadata → ENVI band** to select a band by name. Metadata shows
available wavelength, spectral units, storage layout, and coordinate information.
NoData samples are excluded from statistics. Values retain their stored units;
gain, offset, and reflectance factors are not automatically applied. Band selection
is saved with the workspace.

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

Requires the optional NASA Airborne SAR Reader plugin.

Open a PolSAR `.ann` file with its `.slc`, `.mlc`, and `.grd` files beside it, or
import the complete set as a ZIP. In Metadata, use **UAVSAR layer** to select a
polarization or covariance term. Opening an individual raster selects that
channel using its matching annotation.

SLC and complex cross-products provide complex scaling; diagonal MLC/GRD terms
retain their stored linear power. SCX grids use annotation-relative meter axes;
EQA GRD grids use latitude/longitude. Save exports a display raster, and native
cropping/formation are unavailable. Compressed Stokes, segmented, and InSAR
products are not supported. Try `examples/data/uavsar/synthetic-polsar.ann` in the NASA Airborne SAR Reader repository.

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

Nova Imagery reads existing products; it does not unwrap phase, estimate coherence,
apply phase corrections, or convert phase to displacement. Save can preserve the
complete HDF5 source or export the current display as a raster. Try the synthetic
`examples/data/nisar/nisar-demo-gunw.h5` example.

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
use stored source values. These are image-matching offsets; Nova Imagery does not convert
them into velocity or three-dimensional motion. Complex scaling and native
product cropping are unavailable. Layer selections persist in workspaces.

## Capella detected/geocoded imagery

Requires the optional Capella Reader plugin. Examples live in that reader’s repository.

Open native GEC or GEO TIFF/COG products with **Add Image**, drag and drop, or ZIP
import. Embedded extended metadata identifies the product without requiring
sidecar JSON. GEC is ellipsoid corrected; GEO is terrain corrected by its producer.

Metadata includes source radiometry, scale factor and acquisition details.
Readouts and statistics use stored DN; Nova Imagery does not apply the vendor scale factor
or convert these samples to calibrated backscatter. Map axes use supported source
GeoTIFF coordinates and otherwise fall back to pixels. Pixel values, slices,
polygon statistics and color scales are available. Save exports a visualization;
complex scaling and native product cropping are unavailable.

## CPHD channel selection

Open a CPHD file, then choose **Image → View → Metadata → CPHD channel**.
The selector lists the channel identifiers supplied by the product. The first
channel is selected initially; each image window retains its own selection,
which is saved in the workspace.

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

These identifiers describe Nova Imagery's supported payload conventions; CPHD permits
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
workspace, including when switching channels.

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

## JPEG 2000

Raster opens `.jp2` images and raw `.j2k`, `.j2c`, or `.jpc` codestreams using
Nova Imagery's bundled Python runtime. No optional reader plugin is needed. Byte RGB/RGBA
inputs show their colors and transparency; use **Metadata → JPEG 2000 view** to
switch to a numerical source band. Higher-bit-depth images retain original
values for inspection and analysis. Georeferenced products offer map axes when
their affine coordinates are supported.

Save preserves standalone native files unchanged or exports the selected display
view to an existing raster format. Crops produce lossless GeoTIFFs. Creating new
JPEG 2000 encodings, JPX compositions, and motion JPEG 2000 are not supported.
Try the fixtures under `examples/data/jpeg2000/`.

## Import numerical data

Add raw `.bin`/`.raw`/`.dat` files without ENVI headers, NumPy `.npy`/`.npz`,
MATLAB `.mat`, generic HDF5, or CSV through Add Image or drag and drop. In Data
Import, choose an array or dataset, assign rows and columns, and choose indices
for remaining dimensions. Raw files additionally require sample type, byte
order, layout, and header offset. CSV offers separator/header controls and named
value/coordinate columns.

Select Preview to verify values before choosing Open Data. Set axis labels,
units, and regular coordinate mapping or select coordinate arrays. Complex
arrays initially display amplitude; use Scaling to choose another quantity.
Vectors open as one-row images and can be sliced into line graphs.

Workspace files retain the import interpretation and restore it without asking
again. Keep the original source available. Save exports a visual raster; use
Numerical Export for NPZ/CSV quantities. No optional product reader is required.
Dense numeric MATLAB variables are supported, including classic and v7.3
storage; cells, structs, and sparse variables are excluded. Try the examples
under `examples/data/numeric/`.
