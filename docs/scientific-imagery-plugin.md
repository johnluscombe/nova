# Scientific product-family plugins and shared toolkit

Nova Imagery bundles Raster, SVG, and Video. Scientific product-family readers are
installed separately.
SICD, SIDD, CPHD, and CRSD are provided by the separately installed
[NGA Imagery Reader](../../nova-nga-imagery-reader/README.md), ID
`nova.nga-imagery-reader`. The format-specific behavior described below requires
that reader. Its code, requirements, examples, and reader tests live in its own repo.
Capella is provided by [Capella Reader](../../nova-capella-reader/README.md).
NISAR is provided by [NISAR Reader](../../nova-nisar-reader/README.md).
UAVSAR is provided by the separate [NASA Airborne SAR Reader](../../nova-nasa-airborne-sar-reader/README.md).

Each installed plugin has a unique ID and an `imageTab` label. Selecting any image displays the shared Image tab, with View, Edit, Data
and Analysis groups. Capabilities follow the actual opened image or selected
layer: detected products do not advertise complex scaling, coordinate axes require
valid source geometry, and unsafe native crops remain unavailable.

The shared toolkit lives in `src-electron/electron-assets/scientific/`, outside
plugin discovery. It owns the Python worker protocol, common source contracts,
previews, statistics, scaling, color scales, pixel/region/slice operations, export,
and shared processing algorithms. Raster also uses this toolkit. There is no
monolithic Scientific Imagery decoder or legacy workspace routing.

The shared toolkit dispatches through provider capabilities, not format names.
SICD owns radiometric-polynomial interpretation and native crop writing; SIDD owns
its metadata, axes, and planar crop updates. Raster owns TIFF/ENVI recognition and
encoding; Capella owns its native TIFF interpretation. Shared code handles generic
complex/detected samples, callback-driven calibration/cropping, and source lifetime.
SICD/SIDD JSON sidecar parsers also live with their owning plugins. See the
[provider contract](image-plugins.md#scientific-family-extensions).

## Family organization

```text
nova/src-electron/electron-assets/
  scientific/
    family.ts                    # Shared family adapter
    index.ts                     # Python worker client
    backend/
      reader.py                  # Worker command dispatch
      readers/registry.py        # Installed provider discovery
      contracts.py               # Shared source/data contracts
  plugins/raster/                # Bundled general raster provider

nova-capella-reader/
  plugin.json                    # nova.capella-reader
  src/index.ts                   # External entry using injected services
  backend/
    provider.py                  # Nova adaptation of scientific-io readers
  requirements.txt               # Pinned scientific-io GitHub release URLs
```

A provider recognizes its product contents and opens one selected measurement.
The shared registry discovers providers from their own folders; adding a reader
family does not require another branch in central format dispatch. Python reader
modules load through the common `readers` package to reuse bounded XML/HDF5
helpers and metadata adapters. Related vendor families can share implementation
helpers without sharing plugin identity.

NGA Imagery Reader reads existing products. Optional SAR Processing owns product creation.

Metadata, axes, scaling options and source-operation availability come from the
selected source. A plugin's processing method alone is insufficient to enable a
conversion: its image result must also advertise the corresponding capability.

For extending a family or installing a new one, see
[scientific family extensions](image-plugins.md#scientific-family-extensions).

## Runtime setup

Packaged Nova Imagery includes a private Python runtime and all bundled scientific/Raster
reader dependencies. Users do not need Python, pip, a virtual environment, or a
network connection to open imagery. Both bundled plugins use `"python": "auto"`.
This chooses Nova Imagery's private runtime in an installed application.

For development, `auto` uses `~/.nova/bin/python3` (Windows:
`~/.nova/Scripts/python.exe`) if present, otherwise `python3`/`python` on PATH.
Developers using this fallback install both plugins' requirements into that
environment. Packaging automatically prepares its own standalone runtime;
see [runtime packaging](python-runtime.md).

An explicit `parameters.python` path or command remains an advanced override.
For an installed app, copy the desired product-family plugin folder into Nova Imagery's
user plugins directory and edit that family's `plugin.json`. Keep its ID to replace
the bundled family, or choose a unique ID for an additional format. The host
supplies the shared toolkit location; do not copy the toolkit or edit application
assets. Restart after changes. An explicit interpreter override applies to that
family, including its previews and analysis operations.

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

**Image → Edit → Scaling** changes the active image or slice graph. Images update their
preview and percentile statistics; new slices inherit the image's mode. Each
existing graph can also be scaled independently. Image modes are saved in the
workspace; graph windows remain temporary.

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
Column distance**. Nova Imagery does not rotate or project the source to relabel these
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
phase, power, and SICD radiometric scaling options remain disabled; Nova Imagery does not
infer physical calibration from display values. Image opening, drag and drop,
loading widgets, and workspace restoration work the same way as other images.

Run the reader tests with the configured Python environment:

```sh
python node_modules/@nova/nga-imagery-reader/scripts/test-python.py
python tests/unit/python/sidd-reader.test.py
```

## TIFF images

TIFF ownership has moved to the [Raster plugin](raster-plugin.md). Existing
workspace references to `nova.sicd` for `.tif` and `.tiff` files resolve through
`nova.raster` and are saved with the new decoder ID on subsequent workspace saves.
The TIFF decoder lives in `scientific_io_raster.tiff`; Nova's
`raster/backend/readers/tiff.py` adapts it to the shared worker. The decoder loads
only when a TIFF operation is requested.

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

## Cropping images

Select an image window, then choose **Active image tab → Edit →
Crop**. Drag a rectangle over the image and click **Create Crop** or press Enter.
The overlay shows the selected dimensions in source pixels. Cancel or Escape
leaves the source unchanged. A new loading widget opens for the cropped image;
the completed file is stored in Nova Imagery's application-data `cropped-images`
directory and reopens with the workspace.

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

Nova Imagery displays the **first receive channel** as a vector-by-sample matrix. Samples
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
persist with the workspace; native Save preserves the original file bytes.

Tests generate both SAR and receive-only CRSD containers with SARkit's writer,
using schema-validated example XML and synthetic numerical samples. They verify
encodings, amplitude scaling, numerical reads, exports, and clear rejection of
unsupported inputs. These tests do not replace validation against real sensor
collections. Run them with:

```sh
python tests/unit/python/crsd-reader.test.py
```

In the NGA Imagery Reader repository, the metadata fixture in
`tests/fixtures/crsd/` comes from
[SARkit's CRSD example](https://github.com/ValkyrieSystems/sarkit/blob/main/data/example-crsd-1.0.xml),
with its MIT license retained alongside the file. It contains no collected signal
data; the test writer generates those arrays locally.

For manual testing, drag the reader repository’s `examples/data/crsd/synthetic.crsd` into an open Nova Imagery
workspace. It is a complete binary file containing a 128-vector × 256-sample
synthetic signal matrix, rather than a collected scene. Regenerate it using the
configured Scientific Imagery Python environment:

```sh
# From nova-nga-imagery-reader
<venv>/bin/python scripts/generate-crsd-sample.py
```

An optional output path can be supplied as the script's first argument. The XML
fixture alone cannot be opened as an image because it contains no signal arrays.

## Capella imagery

Capella complex SLC and detected/geocoded GEC/GEO TIFF products use the optional
Capella Reader plugin. See [supported layouts and limitations](capella-plugin.md).

## UAVSAR PolSAR

With NASA Airborne SAR Reader installed, UAVSAR SLC, MLC, and GRD products can be opened through their annotation or a
referenced raster. See [UAVSAR supported products and numerical meanings](uavsar-plugin.md).
