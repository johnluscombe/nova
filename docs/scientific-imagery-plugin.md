# Scientific Imagery plugin

The bundled **Scientific Imagery** plugin opens SICD and SIDD NITF files with
`.sicd`, `.sidd`, `.nitf`, or `.ntf` extensions, CPHD phase-history files with
`.cphd`, CRSD receive signals with `.crsd`, and Sentinel-1 GRD/SLC products through
`manifest.safe`. See [Sentinel-1 SAFE support](sentinel1-plugin.md) for importing
products, selecting measurements, and current processing limits.
NISAR RSLC/GSLC, GCOV, interferometric and ROFF/GOFF offset layers open from `.h5`/`.hdf5` products;
see [NISAR support](nisar-plugin.md) for layer selection, dependencies, and limits.
TIFF files belong to the [Raster plugin](raster-plugin.md). The shared worker
identifies scientific products from their metadata, rather than their filename
extensions, using SarPy and SARkit in a separate Python process. All
formats use the same `parameters.python` interpreter setting. Ordinary NITF files
without SICD or SIDD metadata are not supported.

The plugin retains its internal ID `nova.sicd` so existing scenarios and installed
plugin overrides continue to work. Its bundled folder is `scientific-imagery`.

## Worker organization

The formats remain in one plugin with shared configuration and processing tools.
The plugin root contains `plugin.json` and the TypeScript `index.ts` entry point.
Python modules, readers, requirements, and the interpreter resolver live in
`backend/`. Vue panels live in `components/` (`components/SettingsPanel.vue`).
Raster uses the same backend layout; Vector currently needs neither directory.

The paths below are relative to `backend/`. Python workflows follow the ribbon's
group and button names:

| Ribbon group | Button       | Python module                 | Workflow class                   |
| ------------ | ------------ | ----------------------------- | -------------------------------- |
| Image        | Add Image    | `ribbon/image/add_image.py`   | Preview functions                |
| Image        | Save         | `ribbon/image/save.py`        | `ExportMapping`                  |
| View         | Pixel Values | `ribbon/view/pixel_values.py` | Source pixel functions           |
| View         | Statistics   | `ribbon/view/statistics.py`   | Percentile functions             |
| Edit         | Scaling      | `ribbon/edit/scaling.py`      | Numerical scaling functions      |
| Edit         | Color Scale  | `ribbon/edit/color_scale.py`  | Color mapping functions          |
| Edit         | Crop         | `ribbon/edit/crop.py`         | Source crop functions            |
| Data         | Form SICD    | `ribbon/data/form_sicd.py`    | `BackprojectionDiagnostics`      |
| Data         | Create SIDD  | `ribbon/data/create_sidd.py`  | `SiddSettings`                   |
| Analysis     | Polygon      | `ribbon/analysis/polygon.py`  | `RegionAnalysis`, `SamplingGrid` |
| Analysis     | Slice        | `ribbon/analysis/slice.py`    | Source slice functions           |

Classes live beside the workflow they support; stateless operations remain
functions. Button modules can share numerical helpers through explicit package
imports. Metadata and Axes use each reader's format-specific metadata and axis
methods. Attach Metadata and Clear Region are application-side operations and do
not require Python button modules.

Shared infrastructure remains outside the ribbon hierarchy:

| Module                                      | Responsibility                                             |
| ------------------------------------------- | ---------------------------------------------------------- |
| `reader.py`                                 | JSON command dispatch and worker error reporting           |
| `constants.py`, `enums.py`, `contracts.py`  | Shared values, domain choices, and typed contracts         |
| `reader_session.py`                         | Context-managed source ownership                           |
| `source_context.py`, `source_validation.py` | Borrowed source interpretation and header validation       |
| `imaging.py`                                | Shared PNG encoding                                        |
| `readers/`                                  | Format detection, source access, metadata, and coordinates |
| `../../raster/backend/readers/`             | Raster-owned TIFF, GeoTIFF, and ENVI readers               |

The namespaced `ribbon/view/statistics.py` module does not shadow Python's standard
`statistics` module. Copy the entire plugin directory, including `backend/` and
`components/`, when installing a user override. Package initializers keep imports
lazy so optional processing dependencies load only for their requested operation.

## Runtime setup

Packaged Nova includes a private Python runtime and all bundled scientific/Raster
reader dependencies. Users do not need Python, pip, a virtual environment, or a
network connection to open imagery. Both bundled plugins use `"python": "auto"`.
This chooses Nova's private runtime in an installed application.

For development, `auto` uses `~/.nova/bin/python3` (Windows:
`~/.nova/Scripts/python.exe`) if present, otherwise `python3`/`python` on PATH.
Developers using this fallback install both plugins' requirements into that
environment. Packaging automatically prepares its own standalone runtime;
see [runtime packaging](python-runtime.md).

An explicit `parameters.python` path or command remains an advanced override.
For an installed app, copy the complete bundled `scientific-imagery` folder into
Nova's user plugins folder and edit that copy's `plugin.json`; do the same for
Raster if overriding its interpreter. Include the complete `backend/` and `components/` directories. Restart after configuration changes.

```json
"parameters": {
    "python": "/absolute/path/to/custom-environment/bin/python"
}
```

Use `Scripts/python.exe` on Windows. Home-relative paths such as
`~/.nova/bin/python3` are supported. Paths with spaces need no extra shell quotes.
Custom environments must supply the plugins' requirements themselves. A missing
private runtime reports an installation error instead of silently using system
Python. Existing user plugin overrides retain their explicit interpreter settings.

## Preview behavior

The plugin reads complex samples with SarPy. The default amplitude preview uses
logarithmic contrast with 1st/99th-percentile clipping. The preview's longest edge
is at most 1600 pixels, sampled with a shared row/column stride to preserve aspect
ratio. Data is read one sampled row at a time, with only the bounded preview held
in memory. Source dimensions are retained for slicing.

## Scaling

**Scientific Imagery → Edit → Scaling** changes the active image or slice graph. Images update their
preview and percentile statistics; new slices inherit the image's mode. Each
existing graph can also be scaled independently. Image modes are saved in the
scenario; graph windows remain temporary.

| Mode             | Quantity                                                  |
| ---------------- | --------------------------------------------------------- |
| Amplitude        | `abs(I + jQ)`                                             |
| Real / Imaginary | `I` / `Q`                                                 |
| Phase            | `atan2(Q, I)` in degrees                                  |
| Linear power     | `I² + Q²`                                                 |
| Log power        | `10 log10(power)`, reference = one source power unit      |
| Relative power   | `10 log10(power / sampled peak power)`                    |
| RCS              | Pixel power × `Radiometric.RCSSFPoly`, in m² or dBsm      |
| Sigma-zero       | Pixel power × `Radiometric.SigmaZeroSFPoly`, linear or dB |
| Beta-zero        | Pixel power × `Radiometric.BetaZeroSFPoly`, linear or dB  |
| Gamma-zero       | Pixel power × `Radiometric.GammaZeroSFPoly`, linear or dB |

Calibrated modes require their corresponding polynomial, grid spacing, and scene
center pixel coordinates. The polynomial is evaluated in image-plane meters
relative to the scene center, including chip row/column offsets. Unavailable
modes are disabled. Uncalibrated log power is not dBsm.

Relative power uses the peak of the sampled preview or sampled slice, respectively.
Zero power is a gap in logarithmic graphs; phase at zero amplitude is also a gap.
Invalid calibration factors produce gaps rather than misleading values. Previews
map invalid values to black. A percentile contrast stretch maps the selected
quantity to grayscale; graph values and statistics retain the quantity's units.

This remains a quick-look preview, not georectification or a full-resolution tiled
viewer. Samples can alias during subsampling. The worker is terminated after two
minutes and limits captured output to 16 MB. Original image bytes are never modified.

See [SarPy's SICD reader documentation](https://sarpy.readthedocs.io/en/latest/io/complex/sicd.html).

Enable **View → Pixel Values** to inspect exact source samples by hovering over
the image. Values use the selected scaling mode and are accompanied by zero-based
row/column coordinates. Relative power uses the sampled image preview's peak as
its reference. Undefined phase, zero logarithmic power, and invalid samples are
shown as unavailable.

## Image axes

**View → Axes** adds a horizontal X axis (columns) and vertical Y axis (rows).
Values are in image-plane meters relative to the scene center pixel (SCP):
`(local index + FirstRow/FirstCol - SCPPixel.Row/Col) × Grid.Row/Col.SS`.
Cropped images retain their original coordinate origin. Ticks identify pixel
centers and stay aligned with the fitted image when resizing or opening panels.

For `XRGYCR` grids, Y is **Down-range** and X is **Cross-range**. `RGAZIM` and
`RGZERO` use **Down-range** and **Cross-range (azimuth)**. `XCTYAT` keeps
**Cross-track / Along-track** labels; arbitrary grids keep **Row distance /
Column distance**. Nova does not rotate or project the source to relabel these
directions. These are image-plane offsets, not absolute radar ranges or projected
ground distances. See [SICD grid definitions](https://sarpy.readthedocs.io/en/stable/io/complex/sicd_elements/grid.html).

Missing or invalid spacing/scene-center metadata falls back to pixel coordinates.
When Axes and Pixel Values are both enabled, the hover readout also includes the
physical coordinates. Axes can be toggled independently for each image window.

Slice selection strips, selection previews, and graph titles use the same physical
labels. Horizontal slice graphs plot cross-range; vertical slice graphs plot
down-range on range grids. The graph's coordinate axis uses scene-center meters,
with original row/column indices retained in the window title. Without physical
axis metadata, slicing continues to use pixel coordinates.

## SIDD derived imagery

SIDD 1.0, 2.0, and 3.0 products are decoded by SarPy's `SIDDReader`. The plugin
opens the first derived image in a multi-image product and identifies this in
Metadata. Embedded source SICD metadata does not cause the derived pixels to be
interpreted as complex I/Q samples.

- 8-bit monochrome and RGB previews preserve the product's display values.
- 16-bit monochrome previews use a 1st–99th percentile contrast stretch.
- Previews are sampled to at most 1600 pixels per dimension with a shared stride.
- Metadata includes product name, class, classification, pixel type, projection,
  sensor, and collection time when available.
- Statistics and source slices use the original derived intensity, or weighted
  RGB luminance for color products. Slices remain bounded to 4096 samples.
- Pixel Values reads the exact source pixel, independent of preview stretching.
- Plane-projection spacing and reference pixels provide meter axes labeled
  Row distance / Column distance. Other projections fall back to pixel axes.

SIDD pixels are already derived display/intensity data. Complex real/imaginary,
phase, power, and SICD radiometric scaling options remain disabled; Nova does not
infer physical calibration from display values. Image opening, drag and drop,
loading widgets, and scenario restoration work the same way as other images.

Run the reader tests with the configured Python environment:

```sh
python tests/unit/python/sicd-reader.test.py
python tests/unit/python/sidd-reader.test.py
```

## TIFF images

TIFF ownership has moved to the [Raster plugin](raster-plugin.md). Existing
scenario references to `nova.sicd` for `.tif` and `.tiff` files resolve through
`nova.raster` and are saved with the new decoder ID on subsequent workspace saves.
The TIFF reader lives in `../raster/backend/readers/tiff.py`; the shared worker loads it only
when a TIFF operation is requested.

## CPHD phase history

Open `.cphd` files through Add Image, drag and drop, or ZIP import. The first channel
is displayed as a complex phase-history matrix: rows are vectors and columns are
samples. This is not a formed SAR image. Axes show zero-based Vector and Sample
indices, not down-range or cross-range distances. The metadata panel identifies
the channel, signal format, and domain when available.

Amplitude, real, imaginary, phase, linear power, log power, and relative power are
available, together with source pixel values, slices, and polygon percentiles.
RCS and other image radiometric calibrations are unavailable for CPHD. SarPy's
formatted complex samples include its supported per-vector amplitude scaling.
Previews and statistics use the same bounded sampling as SICD previews. CPHD uses
the existing Python interpreter and SarPy installation; no extra dependency is needed.

## Forming a SICD from CPHD

Open a CPHD, select its image window, then choose **Scientific Imagery → Data →
Form SICD**. A new widget opens immediately while CPU backprojection runs. The
source phase history stays open. Completed products are stored under Nova's
application-data `formed-images` directory and reopen with the saved scenario.
The source and existing products are never overwritten.

Configure **Home → Settings → Scientific Imagery → CPHD image formation** before starting:

- **Algorithm:** CPU backprojection, the initially supported algorithm.
- **Output size:** 64, 128, 256, or 512 pixels per side.
- **Pixel spacing:** meters, or zero to choose spacing from the selected aperture's
  sampled spatial bandwidth. Coarse spacing that would alias that bandwidth is rejected.
- **Maximum aperture vectors:** 8–4096 contiguous vectors centered on the first
  channel. A longer aperture can improve cross-range resolution but increases runtime.
- **Window:** Hann reduces sidelobes; uniform preserves the unapodized response.

The first implementation supports uncompressed, monostatic **FX-domain CPHD 1.x**
with finite sample coordinates, frequency support, antenna positions, scene
reference positions, and increasing pulse times. It forms a square image on the
local WGS-84 tangent plane at the IARP. It uses each vector's frequency grid and
reference point, respects frequency support and phase sign, and reads one signal
vector at a time. Output must fit the unambiguous delay interval. Formation has a
ten-minute timeout; reduce aperture length or image size if needed.

The result retains complex values in `RE32F_IM32F` SICD/NITF with physical grid
spacing, scene corners, a fitted monostatic trajectory, source classification,
and processing provenance. Metadata is checked against the SICD XML schema before
writing. Backprojection is represented as `ImageFormAlgo=OTHER`; some tools,
including SarPy's detailed consistency checker, flag all OTHER algorithms because
they cannot validate their image-formation model.

This is an experimental image former with synthetic point-target validation.
Output is **uncalibrated** and does not perform autofocus or terrain correction.
SIDD creation is a separate action on the resulting SICD. Source amplitude scaling is applied by SarPy, but no RCS or
sigma-zero calibration is inferred. Validate results against a trusted image
former before quantitative use. TOA-domain and bistatic collections are rejected.

Image formation additionally requires `lxml`; reinstall this plugin's
`backend/requirements.txt` in the configured Python environment if it is missing.

### Formation product slides

Selecting a newly formed SICD opens a slide navigator on the left of the workspace.
It remains available when other windows are active and includes:

1. Input phase history from the selected aperture.
2. Windowed phase history with frequency support and aperture weights applied.
3. Range-compressed profiles on a shared relative-delay grid.
4. Partial coherent images after 25%, 50%, and 75% of the aperture.
5. The final uncalibrated SICD.

Click a thumbnail, or use arrow keys and Home/End, to open a product in its own
window. Selecting an already open product brings that window forward; the final
SICD remains unchanged. Activating another formation set updates the navigator. Close the
navigator with its × control; the current image stays open. Use the Formation
products tab on the left edge to reopen it with the same selected slide. Diagnostic
windows display their product image without captions. They are bounded,
display-only log-amplitude previews with independent contrast stretching; they
are not calibrated data products. Image analysis controls apply to the final SICD
and are disabled while an intermediate slide is displayed.

Previews are stored in `<image>.sicd.formation.json` alongside the generated SICD.
Keep that file with the image when moving it. Open product windows are saved in the
scenario. Existing SICDs without a preview file continue to open normally;
regenerate a product to obtain its intermediate slides. A missing or corrupt
preview file does not prevent the final image from opening.

## Creating a SIDD from a SICD

Select a SICD image window and choose **Scientific Imagery → Data → Create SIDD**.
A loading widget opens immediately, then displays the detected product. The source
SICD stays open. Generated files are saved under Nova's application-data
`derived-images` directory and persist with the scenario. The action is disabled
for CPHD, SIDD, and intermediate diagnostic previews.

Configure **Home → Settings → Scientific Imagery → SICD to SIDD** before creating a product:

- **SIDD version:** 2 or 3 (default 3).
- **Bit depth:** 8 or 16, producing MONO8I or MONO16I grayscale data.
- **Contrast:** SAR density, linear amplitude, or logarithmic amplitude. Global
  display parameters are estimated from a bounded sampling of source magnitudes
  and held constant across all processing blocks.
- **Interpolation:** nearest neighbor or bilinear, applied to detected amplitude.
- **Pixel spacing:** ground-plane spacing in meters; zero starts from source resolution and
  automatically increases spacing as needed to fit the full scene. Explicit
  spacing is preserved; oversized output reports a suggested coarser spacing. Output is limited to
  16 megapixels and 16,384 pixels per side.

Creation uses SarPy's planar detected-image pipeline, embeds the source SICD
metadata, and checks the resulting metadata against the requested SIDD XML schema.
Complete products are published without overwriting existing files. Source image
projection, trajectory, and scene geometry must be available. Processing has a
ten-minute timeout.

These are display-mapped detected intensities, not complex samples or calibrated
backscatter values. Creating a SIDD does not calibrate an uncalibrated SICD and
does not apply a terrain model. The SICD's current preview scaling selection does
not affect conversion: the operation always reads the original complex samples.

## Cropping images

Select an image window, then choose **Image / Scientific Imagery → Edit →
Crop**. Drag a rectangle over the image and click **Create Crop** or press Enter.
The overlay shows the selected dimensions in source pixels. Cancel or Escape
leaves the source unchanged. A new loading widget opens for the cropped image;
the completed file is stored in Nova's application-data `cropped-images`
directory and reopens with the scenario.

Cropping reads original pixels, not the contrast-stretched preview:

- SICD produces a SICD chip, preserving complex samples, calibration metadata,
  and source-grid offsets used by axes and pixel analysis.
- Plane-projected SIDD produces a SIDD with adjusted reference pixels, time
  polynomial, valid-data region, and geographic footprint.
- TIFF preserves source pixel depth and updates supported GeoTIFF tiepoints or
  transformations.
- PNG and JPEG produce lossless PNG crops of their decoded source pixels.
- SVG produces a clipped SVG containing the source vector image.

CPHD phase history and display-only intermediate products do not expose Crop.
Original images are never overwritten. Source JSON metadata attachments are not
copied to the new product; attach metadata to the crop separately if needed.

## CRSD receive signals

Open `.crsd` files through Add Image, drag and drop, or ZIP import. Initial support
uses SARkit for current **CRSD 1.0** `CRSDsar` and `CRSDrcv` products with
uncompressed `CF8`, `CI4`, or `CI2` signal arrays. Install the updated Scientific
Imagery requirements into the configured Python environment to include SARkit.
Older draft `CRSD/…` headers, other versions, compressed signals, and transmit-only
`CRSDtx` products are explicitly unsupported.

Nova displays the **first receive channel** as a vector-by-sample matrix. Samples
are converted to complex values and multiplied by their per-vector `AmpSF`.
Metadata identifies the version, product type, channel, sensor, sample rate, and
signal encoding. Large arrays are memory-mapped; preview, slice, and region reads
use the same bounded sampling as the other scientific formats.

Amplitude, real, imaginary, phase, linear power, log power, and relative power
are available. Source pixels, slices, polygon statistics, color scales, and
source-resolution visual raster export are supported. Axes remain **Vector** and
**Sample** indices: no frequency, distance, or formed-image geometry is inferred.
RCS-related quantities, cropping, image formation, and SIDD creation are disabled.
CRSD source references, selected scaling, color settings, and polygon selections
persist with the scenario; native Save preserves the original file bytes.

Tests generate both SAR and receive-only CRSD containers with SARkit's writer,
using schema-validated example XML and synthetic numerical samples. They verify
encodings, amplitude scaling, numerical reads, exports, and clear rejection of
unsupported inputs. These tests do not replace validation against real sensor
collections. Run them with:

```sh
python tests/unit/python/crsd-reader.test.py
```

The metadata fixture in `tests/fixtures/crsd/` comes from
[SARkit's CRSD example](https://github.com/ValkyrieSystems/sarkit/blob/main/data/example-crsd-1.0.xml),
with its MIT license retained alongside the file. It contains no collected signal
data; the test writer generates those arrays locally.

For manual testing, drag `examples/data/crsd/synthetic.crsd` into an open Nova
scenario. It is a complete binary file containing a 128-vector × 256-sample
synthetic signal matrix, rather than a collected scene. Regenerate it using the
configured Scientific Imagery Python environment:

```sh
<venv>/bin/python scripts/generate-crsd-sample.py
```

An optional output path can be supplied as the script's first argument. The XML
fixture alone cannot be opened as an image because it contains no signal arrays.

## Native vendor imagery

Capella complex TIFF and ICEYE legacy HDF5/explicit-complex TIFF inputs now use
Scientific Imagery. Capella GEC/GEO detected GeoTIFF products are also recognized.
See [supported layouts and limitations](native-slc.md).

## UAVSAR PolSAR

UAVSAR SLC, MLC, and GRD products can be opened through their annotation or a
referenced raster. See [UAVSAR supported products and numerical meanings](uavsar-plugin.md).

## ALOS PALSAR / PALSAR-2 CEOS

Open a native **LED-**, **VOL-**, or **IMG-HH/HV/VH/VV-** file with **Add Image**,
or drop it into Nova. Keep the matching leader and image files beside one another,
with their original names. A ZIP containing the complete product also works:
Nova retains the companion files and opens one widget per product. Native CEOS
names have unconventional suffixes, so the initial image picker allows all files;
the installed decoders still validate the selected input.

Supported JAXA layouts:

| Product                   | Stored samples                | Available interpretation                                     |
| ------------------------- | ----------------------------- | ------------------------------------------------------------ |
| ALOS PALSAR Level 1.1     | Big-endian float32 I/Q        | Amplitude, real, imaginary, phase, linear/log/relative power |
| ALOS-2 PALSAR-2 Level 1.1 | Big-endian float32 I/Q        | The same complex scaling options                             |
| Either mission, Level 1.5 | Big-endian uint16 detected DN | Original source intensity                                    |

Use **Metadata → PALSAR polarization** to select HH, HV, VH, or VV when present.
The first available polarization is selected initially, including when opening an
individual IMG file. Selection, scaling, and color scale are saved in the scenario.
Pixel Values, Slice, Statistics, polygon statistics, and raster exports use the
selected polarization's original samples. Source reads are chunked and preserve
exact row/column strides; they do not read the whole measurement into memory.

Metadata includes the product level, mission, sensor, acquisition time, orbit,
and supplied pixel/line spacing. Axes remain source pixel indices: Nova does not
infer map coordinates or absolute range from spacing alone. Radiometric calibration
is not applied, and calibrated backscatter/RCS scaling is not offered.

**Save** exports the current visualization as PNG, JPEG, TIFF, BMP, or WebP. It does
not copy an isolated leader or image and claim to preserve the CEOS product.
Native cropping, SICD/SIDD creation, Level 1.0/2.1/3.1, ERSDAC/Vexcel variants,
compressed covariance products, multi-record lines, and ScanSAR split-beam
assembly are outside this reader's supported scope. Unsupported layouts are
rejected rather than interpreted as ordinary raster data.

The reader follows JAXA's [PALSAR-2 CEOS format description](https://www.eorc.jaxa.jp/ALOS-2/en/doc/fdata/PALSAR-2_xx_Format_CEOS_E_r.pdf)
and its standard fixed-record structure. Tiny synthetic binary examples for both
missions and supported levels are in `examples/data/palsar/`. These validate byte
order, record offsets, companion resolution, and numerical behavior; validation
against real acquisition products is still needed.

## TerraSAR-X SSC / COSAR

Open the main **TSX1_SAR__SSC…xml** product file with **Add Image**, or drop it
into Nova. Keep its `IMAGEDATA` directory and original relative paths intact. ZIP
import retains the XML and COSAR files and opens one widget per product. Use
**Metadata → TerraSAR-X measurement** to select a polarization/beam layer;
selection, scaling, and color scale persist in a scenario. Individual TanDEM-X
`TDX1_SAR__SSC…xml` SSC products use the same reader.

Standalone `.cos` and `.cosar` files also open. Their binary headers provide the
sample encoding, dimensions, and validity annotations, but do not supply the
mission, polarization, acquisition time, or geometry from the product XML.

The reader supports single-burst COSAR version 1 (big-endian signed int16 I/Q)
and version 2 (big-endian IEEE float16 I/Q). It preserves stored azimuth rows and
slant-range columns, without transposing, reversing, geocoding, or deskewing.
Both per-line range validity and per-column azimuth validity are honored. Invalid
samples are excluded from pixel readouts, slices, and statistics; valid zero
samples remain valid. Reads use bounded chunks and retain exact source strides.

Amplitude, real, imaginary, phase, linear/log/relative power, color scales,
percentile statistics, polygon statistics, slices, pixel values, and visual raster
exports work on the selected measurement. The source values are uncalibrated DN:
XML radiometric factors and the COSAR inverse SPECAN scaling rate are not applied.
Native-product cropping, calibrated backscatter/RCS, SICD/SIDD creation,
ScanSAR multi-burst assembly, and bistatic CoSSC processing are not implemented.

Metadata retains the mission, orbit, acquisition mode/time, look direction, and
XML sample spacing with its supplied units. SSC spacing is normally annotated in
seconds; Nova keeps pixel axes rather than relabeling azimuth time as meters.
**Save** exports the selected visualization as PNG, JPEG, TIFF, BMP, or WebP;
it does not produce a replacement SSC package or copy an isolated XML file.

The implementation follows DLR's [Level 1b Product Format Specification](https://sss.terrasar-x.dlr.de/docs/TX-GS-DD-3307.pdf)
and the [GDAL COSAR implementation](https://github.com/OSGeo/gdal/blob/master/frmts/cosar/cosar_dataset.cpp).
Examples under `examples/data/terrasar/` are explicitly synthetic. Tests compare
valid source samples against GDAL and exercise both validity dimensions, XML
namespace handling, missing/unsafe companions, truncation, scenario restoration,
and exports. Real acquisition products still need validation.

## RADARSAT-2 and RCM SLC

Open the native **product.xml** entry point or import a ZIP containing the complete
product. Keep the original measurement and calibration directories intact. RCM's
`metadata/product.xml` may reference sibling `imagery/` files; those references
remain within the product boundary. ZIP and multi-file imports group a product's
TIFF/NITF measurements into one widget. Unrelated XML files are not image inputs.

Initial support targets **RADARSAT-2 SLC** and **single-beam RCM SLC** products.
Metadata identifies the mission, acquisition annotations, stored sampling context,
and selected polarization. Use **Metadata → RADARSAT measurement** to select a
polarization. Selection, complex scaling, and color scale persist in scenarios.
RADARSAT-2 packed 32-bit I/Q TIFFs and two-band I/Q TIFFs are decoded through the
native GDAL product driver. Already-complex companion rasters are read directly
to preserve I/Q values without reinterpretation. Both RS2 and RCM drivers must be
present in the configured rasterio/GDAL build; the bundled runtime checks both.

Values are stored complex DN. Calibration/noise LUTs are not applied, and
calibrated backscatter/RCS scaling is not offered. Source pixel axes are retained;
geolocation tiepoints do not imply separable map coordinates. Detected products,
RCM multi-beam assembly, native cropping, and SICD/SIDD generation are outside
this reader's current scope. **Save** exports the selected visualization to a
raster format; it does not write a new native RADARSAT package.

The readers build on GDAL's [RS2](https://gdal.org/en/stable/drivers/raster/rs2.html)
and [RCM](https://gdal.org/en/stable/drivers/raster/rcm.html) support. Synthetic
examples are in `examples/data/radarsat/`; real acquisition files still need
validation, including additional provider-specific container variants.

## COSMO-SkyMed and CSG SCS

Open a native `.h5`, `.hdf5`, or `.hdf` file, or a ZIP containing it. Nova identifies
COSMO-SkyMed/CSG through the HDF5 `Mission ID` and requires a complex `SCS` product.
It recognizes native `S*/SBI` measurements for CSK and `S*/IMG` measurements for
CSG, stored as **row × column × 2** int16 or float32 I/Q arrays. External/soft links,
virtual/external datasets, detected products, and other encodings are rejected.

Use **Metadata → COSMO-SkyMed measurement** to select a swath/polarization.
Metadata retains mission, product, acquisition annotations, swath, and
polarization. Reads are bounded, preserve original source order and strides, and
promote components before complex arithmetic. Nonfinite samples are excluded;
explicit scalar `_FillValue` pairs are honored. Default HDF5 allocation fill does
not make valid zero samples invalid.

Shared complex scaling, color scales, percentile and polygon statistics, pixel
values, slices, scenario restoration, and display exports use the selected
measurement. Saving with the original HDF5 extension copies the complete source
product; raster exports use the selected measurement. Calibration/rescaling
attributes are not applied; source pixel axes
remain in place. Native SCS cropping, geometric reorientation, geocoding,
calibrated backscatter/RCS, and SICD/SIDD generation are unavailable.

The native layout follows the mission handling in
[SarPy's CSK/CSG reader](https://github.com/ngageoint/sarpy/blob/master/sarpy/io/complex/csk.py).
Examples in `examples/data/cosmo-skymed/` exercise both missions and numerical
encodings. They are synthetic reader fixtures, not certified mission products;
real acquisition files still need validation.

## TerraSAR-X detected products: MGD, GEC and EEC

Open the main `TSX1_SAR__MGD…xml`, `…GEC…xml`, or `…EEC…xml` with
**Add Image**, drag and drop, or import the complete package ZIP. Equivalent
`TDX1` product entry names are accepted. Keep the referenced `IMAGEDATA` files
with the XML. ZIP import opens the product once rather than each companion TIFF.

Each polarization/beam is selectable. The reader validates mission identity,
product type, detected GeoTIFF encoding, local companion references and selected
measurement dimensions. Reads are windowed and respect the configured pixel
limit, NoData and validity masks.

Values are **stored detected amplitude DN**, not complex samples or calibrated
backscatter. GeoTIFF scale/offset and radiometric calibration factors are not
applied. Pixel values, slices, polygon statistics, percentiles, color scales and
visual raster export use those stored values. Complex scaling and native product
cropping are unavailable.

MGD retains source pixel axes. GEC/EEC expose pixel-center Easting/Northing (or
longitude/latitude) when the companion GeoTIFF provides an unrotated affine CRS;
other geometry falls back to pixel indices with metadata retained. Nova does not
perform geocoding or terrain correction: GEC is ellipsoid corrected, while EEC
is delivered with terrain-model correction. See the [DLR product overview](https://www.dlr.de/en/research-and-transfer/projects-and-missions/terrasar-x/data-access-and-products).

`examples/data/terrasar/{mgd,gec,eec}` contains small synthetic two-polarization
packages, reproducible with `generate-terrasar.py`. They verify numerical values
and packaging; real acquisition validation remains necessary.
