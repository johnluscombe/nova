> Public plugin types are imported from `@nova/plugin-sdk`. See
> [SDK and external-plugin development](plugin-sdk-development.md) for local
> repositories, packaged SDK dependencies, and integration tests.

# Image plugins

Nova Imagery ships Raster (JPG/PNG/TIFF/ENVI), Vector (SVG), and Video
plugins. These load directly from application assets.
Add Image is disabled if no valid plugins load. The main process also rejects image opening without plugins.
No built-in fallback reads or decodes image files.

Additional user plugins live in their own folders under `<userData>/plugins/`:

- macOS: normally `~/Library/Application Support/Nova/plugins/`
- Windows: normally `%APPDATA%/Nova/plugins/`
- Linux: normally `~/.config/Nova/plugins/`

The UI displays the actual directory reported by Electron (development paths can
vary). Development mode defaults to a separate `Nova-development` profile;
on macOS its plugins directory is
`~/Library/Application Support/Nova-development/plugins/`. Setting
`NOVA_DEV_PROFILE` overrides that development profile directory.

Copy a plugin folder there or symlink its build directory, then restart Nova Imagery. Restart after updating or
removing plugins too; plugins are discovered at application startup. A faulty
plugin is reported separately and does not stop other plugins loading.

Plugins are trusted local TypeScript modules executing in the Electron main process with
Node.js access. Install only plugins you trust. They are not sandboxed; plugin
errors are caught, but a blocking or crashing decoder can affect the application.

## Structure and API v1

```text
plugins/
  my-decoder/
    plugin.json
    index.ts
```

```json
{
    "apiVersion": 1,
    "id": "example.decoder",
    "name": "My image decoder",
    "main": "index.ts",
    "extensions": ["myimage"]
}
```

Use lowercase extensions without a dot. The entry should be a `.ts` module inside
its plugin folder. TypeScript runs through Electron’s native type stripping; use
erasable syntax and `import type` for type dependencies. Existing external `.mjs`
entries remain supported. IDs must be unique. Dependencies may be bundled or installed
in the plugin's own `node_modules` directory.

```ts
export default {
    // Optional. Inspect file contents here when an extension is shared by formats.
    async canOpen(filePath, parameters) {
        return true;
    },
    async open(filePath, parameters) {
        // All format-specific reads, parsing, decoding, and conversions go here.
        return {
            width: 1024,
            height: 1024,
            previewDataUrl: "data:image/png;base64,..."
        };
    }
};
```

`open` must return an object. Width and height are optional positive safe integers.
The optional preview is a base64 PNG, JPEG, WebP, or SVG data URL under 32 MB.
The host adds the filename, path, and plugin identity and renders the preview.
SVG previews are displayed as images, never injected as inline SVG/HTML.
SVG previews must be self-contained: external linked resources are not loaded.
Plugins can generate reduced previews of large radar datasets. This initial API
returns a preview, not a tiled reader or persistent dataset handle.

User plugins are tried first in folder-name order, followed by bundled plugins.
A valid user plugin with the same ID replaces the bundled plugin; a broken user
plugin leaves the bundled version available. A plugin may decline through
`canOpen`; a failed decoder allows another matching plugin to try. If none can
read the file, Nova Imagery reports the error and keeps the previously opened image.
The file dialog and cancellation belong to the host; image file I/O belongs to
the plugin. Workspace SQLite I/O remains separate.

## Bundled plugins

The production plugins live in `src-electron/electron-assets/plugins/` and are
copied into the Electron application by Quasar. They load directly from the app
assets in development and packaged builds; no first-run copy is needed.

- `nova.raster`: JPG, JPEG, PNG, and TIFF. PNG/JPEG use Electron's native decoder;
  TIFF uses the shared Python worker for source data, statistics, and previews.
  See [Raster setup](raster-plugin.md).
- `nova.vector`: SVG. Reads the file and returns a vector data URL (up to 16 MB),
  preserving sharpness when the image window is resized.

The optional [NGA Imagery Reader](../../nova-nga-imagery-reader/README.md) supplies
SICD, SIDD, CPHD, and CRSD under `nova.nga-imagery-reader`.
[NASA Airborne SAR Reader](../../nova-nasa-airborne-sar-reader/README.md) supplies
UAVSAR under `nova.nasa-airborne-sar-reader`.
[NISAR Reader](../../nova-nisar-reader/README.md) supplies NISAR HDF5 products
under `nova.nisar-reader`.
[Capella Reader](../../nova-capella-reader/README.md) supplies native Capella
TIFF products under `nova.capella-reader`.

`examples/plugins/raster/` remains a reference for user plugins.

## Ribbon contributions

Plugins can declare `ribbon.tabs` in `plugin.json`. Each tab contains groups;
each group contains buttons. Contributions use native Quasar controls and text
labels, not plugin HTML or renderer scripts.

A plugin tab can set `contextual: true` to appear only when the active image
matches an action’s `sourcePlugins` / `sourceProductTypes` restrictions or an
action requiring processing history. All restrictions on that action must match.
General actions such as Check Runtime do not keep the tab visible. Temporary
busy state disables actions without hiding the tab. When a selected contextual
tab disappears, the ribbon returns to Home.

```json
{
    "apiVersion": 1,
    "id": "example.tools",
    "name": "Example tools",
    "main": "index.ts",
    "extensions": [],
    "ribbon": {
        "tabs": [
            {
                "id": "home",
                "label": "Home",
                "groups": [
                    {
                        "id": "utilities",
                        "label": "Utilities",
                        "buttons": [
                            {
                                "id": "inspect",
                                "label": "Inspect workspace",
                                "icon": "info",
                                "requiresWorkspace": true
                            }
                        ]
                    }
                ]
            }
        ]
    }
}
```

- `home` contributes to the built-in Home tab. On Home, group IDs `file` and
  `image` add buttons to the existing groups. Other IDs create additional groups.
- Other tab IDs create plugin-specific tabs. They are namespaced by plugin ID,
  so different plugins can use the same local IDs without colliding.
- Tab IDs must be unique within a plugin, group IDs within a tab, and button IDs
  across the entire plugin. IDs use lowercase letters, numbers, and hyphens and
  start with a letter. Labels are plain text, up to 100 characters.
- `icon` is an optional Material icon name, such as `info` or `folder_open`.
  The default is `extension`; image URLs and HTML are not accepted.
- `requiresWorkspace` defaults to false. When true, the button is disabled without
  a workspace and Electron also rejects the action without one.
- Empty `extensions` enables ribbon-only plugins, which need no `open` handler
  and do not enable Add Image. Existing image plugins need no ribbon changes.

The module's default export handles declared button IDs:

```ts
export default {
    async executeRibbonAction(actionId, context, parameters) {
        if (actionId === "inspect") {
            return { message: `Workspace: ${context.workspacePath}` };
        }
        throw new Error("Unknown action");
    }
};
```

The host supplies `context.workspacePath` (a string or null). Handlers execute in
Electron's main process, serialized with workspace operations; do not block the
main thread with heavy processing. Return nothing, `{}`, or `{ message: "..." }`
to display feedback. Unknown actions, handler errors, and invalid results are
reported in the workspace. These actions do not expose arbitrary IPC channels or
renderer execution. Image plugin handlers can coexist with ribbon handlers.

Desktop actions also receive optional `context.files.open()`
and `context.files.save()` services. Each accepts `{ title, extensions,
defaultPath? }` and resolves to one absolute path or `null` on cancellation.
Suffixes have no leading dot. Handle missing services to report an older host
clearly. Native save selection does not authorize overwriting source products;
the plugin remains responsible for safe output publication.

Return `{ outputFiles: [absolutePath], message: "Created product" }` after all
output files are complete. Nova Imagery validates the result and opens those files
through its existing import workflow. Actions returning files should require
a workspace. No format-specific processing code belongs in the host renderer.

Copy `examples/plugins/ribbon/` to the user plugins directory and restart Nova Imagery
for a runnable example that adds a Home group, an Image button, and a new tab.

## Plugin parameters

Plugins can accept configuration through an optional `parameters` object in
`plugin.json`, for example:

```json
"parameters": {
    "python": "/absolute/path/to/venv/bin/python",
    "previewSize": 1600,
    "enabled": true
}
```

Values may be strings, finite numbers, booleans, or null. Arrays and nested
objects are rejected during discovery. The host passes the frozen object to
`canOpen(filePath, parameters)`, `open(filePath, parameters)`, and
`executeRibbonAction(actionId, context, parameters)`. Plugins without parameters
receive an empty object; existing handlers can ignore the extra argument.
Plugins validate their own parameter names and values. Restart Nova Imagery after edits.
For bundled plugins in an installed app, configure a user copy with the same ID.

## Image metadata

Image results may include a `metadata` object mapping display labels to strings,
finite numbers, booleans, or null. For example:

```ts
return {
    width: 1024,
    height: 512,
    metadata: { Collector: "Example", "Row spacing (m)": 0.5 }
};
```

The contextual image tab's View group's Metadata button toggles a panel to the right of the
active widget's image. File details and dimensions are always available; plugin
fields appear when decoding finishes, including when restoring saved widgets.
Metadata is displayed as text. Results allow up to 200 fields, labels up to 200
characters, and string values up to 10,000 characters. Nested objects are rejected.

## Image statistics

The Analysis tab's Statistics group's Statistics button toggles a panel below the active
widget's image, independently of Metadata. Plugins may return a `statistics`
object using the same scalar values and size limits as `metadata`, for example
`{ statistics: { "50th percentile": 2.5 } }`.
Plugins without statistics display an unavailable message.

SICD provides whole-number percentiles from 0 to 100 of finite source amplitudes
before the display stretch, including zeros. The Statistics panel defaults to
the 1st, 5th, 25th, 50th, 75th, 95th, and 99th percentiles. Use Settings in the
ribbon to choose which percentiles are shown; preferences persist across launches
and apply immediately to open images.
Large images use the preview's sampled data, so these are sampled percentiles.
Nonfinite values are excluded. Percentiles are unavailable if no finite samples
exist. Statistics are returned during decoding and workspace restoration without
an additional file read.

## Image slices

The Analysis tab's Explore group's Slice toggle reveals selection strips at the left and
bottom of the active image widget. Hover on the left strip to preview a horizontal
line; hover on the bottom strip for a vertical line. Click to open a graph of that
line. Letterboxed margins are excluded, so the line tracks the actual image even
when the widget is resized or its side panels are open. Keyboard users can focus
a strip, use arrow keys (Shift for larger steps), and press Enter or Space.
The result appears in a separate movable, resizable, minimizable widget. Graphs
are temporary analysis windows and are not saved in the workspace layout.

Plugins may implement:

```ts
async readSlice(filePath, orientation, index, parameters) {
    return {
        points: [{ position: 0, value: 5 }, { position: 1, value: null }],
        positionLabel: "Column (pixel)",
        valueLabel: "Source amplitude"
    };
}
```

`orientation` is `horizontal` or `vertical`. Samples use increasing, zero-based
positions along the other axis; `null` values create gaps. The host permits slices
only for images previously opened through that plugin, validates indices against
source dimensions, and accepts at most 4,096 finite-or-null samples. Plugins that
provide source slices must return source width and height from `open`.

SICD uses SarPy to read the chosen source row/column and graphs its complex-sample
magnitude before display stretching. Long lines are uniformly sampled to at most
4,096 points; the x-axis retains the original pixel positions. Other plugins use
preview luminance (Rec. 709 RGB weights, 0–255), clearly labeled on the graph.
Preview sampling is limited to 1,600 pixels per dimension, so it represents the
displayed preview rather than full-resolution source intensities. Transparent
preview pixels and nonfinite SICD amplitudes produce gaps.

## Image scaling

Plugins can advertise per-image `scalingOptions` and a current `scaling` in their
`open` result. Supported mode IDs are `amplitude`, `real`, `imaginary`, `phase`,
`power`, `log-power`, `relative-power`, `rcs`, `rcs-db`, `sigma-zero`,
`sigma-zero-db`, `beta-zero`, `beta-zero-db`, `gamma-zero`, and `gamma-zero-db`.
Only advertise modes supported by that file's data and metadata.

The optional third argument of `open(filePath, parameters, scaling?)` requests a
mode. Return the requested `scaling`, updated preview/statistics, and the available
`scalingOptions`. The optional fifth argument of
`readSlice(filePath, orientation, index, parameters, scaling?)` selects the slice
quantity; set `valueLabel` to its name and units. Omitted scaling preserves the
plugin's default behavior. Existing plugins need no changes; Scaling stays disabled
unless capabilities are advertised. The host accepts scaling requests only for
previously opened images and their advertised modes.

See [SICD scaling](scientific-imagery-plugin.md#scaling) for the built-in implementation.

## Pixel inspection

**View → Pixel Values** toggles hover inspection for the active image widget.
The readout shows zero-based source row/column coordinates and the current
scaling quantity. Letterboxed margins are excluded. Graph widgets do not support
pixel inspection. The toggle is temporary and independent for each image window.

Plugins may implement
`readPixel(filePath, row, column, parameters, scaling?, peakPower?)`, returning
`{ value: number | null, valueLabel: string }`. Provide source `width` and `height`
from `open`; the host validates coordinates and restricts requests to previously
opened images and supported scaling modes. `null` indicates an invalid or
undefined value. Use `valueLabel` to name the quantity and its units.

The SICD reader fetches one exact source sample, before preview stretching.
Its `open` result includes `peakPower`, the finite maximum uncalibrated power of
the sampled preview. The host retains this reference and passes it to pixel reads
so relative power uses the same reference as the image, rather than normalizing
each individual pixel to zero dB. Slices retain their own sampled peak reference.

Without a `readPixel` handler, Nova Imagery samples the displayed preview and explicitly
labels the value as preview luminance (Rec. 709 weights, 0–255). Fully transparent
pixels have no value. Source coordinates may map to a reduced-resolution preview
pixel. Requests are debounced and serialized per widget, and late results are
ignored after the pointer moves, leaves, or the image changes.

## Image axes

Plugins may return `axes: { row, column }` from `open`. Each direction specifies
`{ label: string, unit: "m" | "pixel", origin: number, spacing: number }`.
`origin` is the coordinate at the center of local source pixel zero; `spacing`
is the signed increment per source pixel. Both values must be finite and spacing
must be nonzero. Provide source width and height. The host validates axes before
passing them to the renderer.

**View → Axes** draws columns horizontally and rows vertically, aligned with the
contained image preview. Without axis metadata, Nova Imagery displays zero-based pixel
coordinates. The toggle is independent per window and temporary, like Slice and
Pixel Values. See [SICD axes](scientific-imagery-plugin.md#image-axes) for physical conventions.

Slice selectors and graph titles also use the image's axis names and coordinates,
while retaining the source row/column index. A horizontal slice varies along the
column axis (cross-range on range grids); a vertical slice varies along the row
axis (down-range). Graph positions use the same scene-center origin and meters as
the image axes, even when the image Axes toggle is off. Plugins continue returning
source pixel indices from `readSlice`; Nova Imagery converts those positions for display
using the `axes` returned by `open`. Do not preconvert them in the plugin. Graph
scaling changes preserve the physical coordinate labels and positions.

The SICD and SIDD plugins support their respective products in NITF containers, including
`.sidd` files. Both formats share its configured Python interpreter. SIDD provides
source intensity/luminance slices, source pixel inspection, metadata, statistics,
and plane-grid meter axes when available. Complex scaling is reserved for SICD.
See [SIDD support](scientific-imagery-plugin.md#sidd-derived-imagery).

TIFF (`.tif` / `.tiff`) belongs to the Raster plugin and uses Pillow with Raster's
configured Python interpreter. It supports higher-depth source values,
RGB/RGBA previews, source inspection/slicing, and first-page selection. See
[TIFF support](raster-plugin.md#tiff-source-data).

## Attached metadata and coordinate sources

JSON sidecars are managed by Nova Imagery rather than individual image plugins. Image
results retain their embedded axes; the workspace resolves any validated sidecar
axes for display. Plugin slice handlers continue to return source pixel indices,
so selected coordinate sources also apply consistently to slice graphs. See
[metadata association and supported axis schemas](metadata.md).

## Built-in image ribbon

Every active image uses the shared **Image** tab for View, Edit, Data and Zoom
controls. Scientific imagery also exposes an **Analysis** tab: Statistics holds
Statistics and Histogram; Regions holds Polygon, Polygons and Clear Region;
Explore holds Slice and Measure. Zoom is available on both tabs. Controls are
enabled according to the active source's capabilities. Standard images and
videos retain their existing editor and video controls without an Analysis tab.

Image-formation and derived-product creation controls and settings are not included. Readers still expose existing products through Image and
Analysis. Decoder `imageTab` labels alone do not create tabs. Plugin-contributed
tabs appear only when they contain at least one button; empty groups are omitted.
Product-creation handlers and their backend are not included.

Plugins can implement `readRegion` to compute polygon percentiles from source
samples. Otherwise Nova Imagery uses preview luminance. See the
[region statistics API](regions.md#plugin-api).

The built-in PNG/JPG and SVG readers get whole-image preview-luminance percentiles
automatically in the workspace, without drawing a polygon. Calculations are
bounded to 1600 preview pixels per dimension, exclude fully transparent pixels,
and are repeated on workspace restoration. Statistics can be opened while this
initial calculation is pending; its pane shows a loading indicator. A closed
polygon replaces these with regional percentiles, and clearing it restores the
cached whole-preview values. Reader-provided source statistics remain preferred.

### Cropping

Plugins may implement `crop(filePath, directory, selection, parameters):
Promise<string>`. `ImageCrop` in `src/types/crop.ts` specifies integer source-pixel
left/top, width/height, and source dimensions. The host validates the selection
against known dimensions and requires the returned file to be directly inside
the assigned output directory. The same plugin opens the result. Plugins choose
the output format and must preserve source pixels and appropriate spatial
metadata. ImageInfo exposes `supportsCrop` for capable decoders.

## Raster export

The shared scientific toolkit implements
`exportImage(filePath, outputPath, parameters, scaling): Promise<void>` for
PNG, JPEG, TIFF, BMP, and WebP encoding. The host supplies a temporary output
path with the requested extension and moves it to the chosen destination only
after encoding succeeds. Native saves copy source bytes instead.

Scientific exports use the first image/channel at full source resolution with
the current scaling and the preview's sampled contrast mapping. The resulting
8-bit display pixels do not preserve complex values or radiometric metadata.
The configured Python environment and `export_image.py` worker module are needed.
Standard PNG/JPEG conversion uses Electron directly; other standard raster
conversions also use the Python exporter. SVGs are rasterized in the renderer
at their intrinsic size before encoding.

Decoder results can set `supportsSourcePixels`, `supportsSourceSlices`, or
`supportsSourceRegions` to `false` to opt individual images out of implemented
source-read methods. Omitted flags retain the method-based default.
`supportsSourceColorScale: true` declares that the optional color-scale argument
to `open` is applied using original quantities instead of preview luminance.

## Shared Python services

A plugin may export an optional `initialize(context)` hook. Nova Imagery supplies
`context.pluginId`, `context.directory`, and `context.python`. Existing plugins
and their handler arguments remain compatible. Save the service during
initialization and perform expensive work in the image/action handler:

```ts
let python;

export default {
    initialize(context) {
        python = context.python;
    },
    async open(filePath) {
        const { stdout } = await python.run("reader.py", [filePath]);
        return JSON.parse(stdout);
    }
};
```

Without requirements, this uses the same interpreter resolver as the bundled
plugins: installed Nova Imagery's private Python for `parameters.python: "auto"`, or an
explicit custom interpreter. Shared Python includes Nova Imagery's own reader dependencies.
Plugins should not install packages into that application-owned environment.

For additional or conflicting packages, request an isolated environment:

```ts
const { stdout } = await python.run("reader.py", [filePath], {
    requirements: "requirements.txt",
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024
});
```

The first call creates a plugin-private virtual environment and installs the
requirements with pip using wheels only, so users do not need a compiler.
Dependencies must provide wheels compatible with the selected Python/OS/architecture.
This can require internet access and take longer than
subsequent reads; setup has a separate ten-minute install deadline. Nova Imagery's normal
image-loading indicator remains available while `open` awaits the service.
Installation failures propagate as readable plugin errors. Discovery does not
install dependencies unless the plugin explicitly calls the service in its
initialize hook; prefer calling it on first use instead.

Environments live in `python-environments/<plugin-id>/<fingerprint>` beside Nova Imagery's
user `plugins` directory, outside the application. They do **not** inherit shared
site-packages: declare every non-standard-library dependency your script needs.
The interpreter identity, plugin directory, requirements contents, and optional
`environmentVersion` determine reuse. Pin versions for predictable installations;
bump `environmentVersion` to refresh unchanged version ranges or local wheels.
Nested `-r`/`-c` requirement files are currently unsupported. Repeated/concurrent
requests in one host share preparation; failed installations are removed and can
be retried. Existing environments are reused after restarting Nova Imagery.

`python.resolve(options?)` returns `{ executable, env }` for plugins that need to
manage their own child process. Pass both to `execFile` with an argument array;
`python.run` already does this without a shell. Script and requirements paths are
relative to the plugin and must stay inside its directory. Python environment
variables that could redirect imports are cleared, and private environments get
their own executable directory on PATH.

See `examples/plugins/python/` for a complete Pillow-backed `.pyimg` plugin.
Copy the entire folder to Nova Imagery's user plugins directory, restart, and open its
`example.pyimg` file in a workspace. Its first open installs Pillow into its own
cache; users do not need to install or configure Python themselves.

### Native filenames without conventional extensions

A manifest may declare `filenamePrefixes`, an optional list of literal,
case-insensitive basename prefixes, alongside `extensions`. For example:

```json
"filenamePrefixes": ["LED-ALOS2", "IMG-HH-ALOS2"]
```

Prefixes contain 2–64 ASCII letters, digits, underscores, or hyphens; at most 32
are allowed. They are not regular expressions or paths. A prefix-only image
plugin still needs an `open` handler. Matching inputs are routed to that plugin
and retained during ZIP extraction. A native file picker uses an all-files filter
for these plugins because Electron cannot filter by basename prefix. This does
not make unsupported files eligible for import or skip decoder validation.

### Exact native filenames

A manifest may also declare `filenames`, for example `"filenames": ["product.xml"]`.
These match complete basenames case-insensitively and are independent of extension
matching. They do not claim every XML file. A decoder can use `canOpen` to inspect
product identity before accepting a shared filename.

Up to 32 literal names are allowed, each 2–128 characters long, beginning with an
ASCII letter or digit and containing letters, digits, underscores, hyphens, or
dots. Paths and consecutive dots are rejected. Exact-name image plugins require
an `open` handler and participate in picker filters, ZIP extraction, and import.

## Scientific family extensions

A scientific family plugin declares an optional `imageTab` label in its manifest.
The host uses that label for family-specific processing, while common tools
remain under Image. It does not create empty processing tabs for every installed
family. Regular `ribbon.tabs`
contributions remain available for additional custom actions.

The shared toolkit is importable through `context.scientific.module` during
`initialize(context)`. This URL is supplied by Nova Imagery, so user plugins do not need
to know the installation path. The bundled family entry modules are examples:
create an adapter with `createScientificPlugin(family)`, initialize it with the
host context, and delegate image operations to it. Use the manifest ID without
its `nova.` prefix as the family argument (third-party IDs retain their full ID).
Only expose conversion handlers the family implements.

Place a `backend/provider.py` alongside the plugin entry, exporting:

```python
def matches(file_path: str) -> bool:
    # Check product identity without reading the full raster.
    ...


def open_reader(file_path: str, band: int, max_pixels: int):
    # Return the selected, resource-owning source reader.
    ...
```

Family modules can live under `backend/readers/`; the toolkit adds this directory
to the reader namespace for that worker request. The provider must validate sample
encodings, companion references, dimensions and resource limits. Its returned
reader implements `get_data_size_as_tuple()`, bounded `read(rows, columns,
index=0, squeeze=False)`, and `close()`. Supply `metadata()`, optional `axes()` and
`output_info()` for numerical meaning, coordinates and source capabilities.

Set `sample_kind = "detected"` for real-valued intensity or color samples;
complex samples are the default. `reader_type` is a descriptive identifier, not
an instruction to select another family's pipeline. `signal_matrix = True`
selects vector/sample terminology for slices.

Providers can return `source_adapter.SourceAdapter` around an underlying reader.
Its optional callbacks supply `metadata`, `axes`, `output_info`, a scalar
`value_label`, and native cropping (`crop_extension` and `crop`). Crop callbacks
receive an assigned temporary output path and validated source bounds. The shared
workflow publishes completed outputs without overwriting the source.

For calibrated complex quantities, provide a `calibration` object implementing
`options()` and `apply(power, rows, columns, scaling)`. The plugin interprets its
own calibration metadata; the shared pipeline handles basic complex quantities
and conversion to dB. Alternatively, advanced providers can implement
`scientific_metadata()` with dimensions, a `nova_reader` reference, and optional
calibration. Never imply calibration or physical coordinates that the source
cannot supply. Legacy `reader_type = "TIFF"` alone no longer selects detected
processing; providers must declare `sample_kind` explicitly.

SICD/SIDD sidecar interpretation lives in their plugins' `metadata-axes.ts` files.
The shared factory accepts optional generic crop defaults; it has no family-name
branches or format-specific sidecar parsing.

The shared factory retains per-image flags for source colors, pixels, slices,
regions and safe cropping. Basic display/analysis tools
continue to follow the source's returned axes, statistics and scaling options.

Bundled dependencies are available through `parameters.python: "auto"`. A reader
needing additional dependencies should use an explicitly configured environment
or the [shared Python services](#shared-python-services) to prepare a private one;
do not modify the application's private runtime. Reader code is trusted Python,
not sandboxed code.

User copies with the same plugin ID override that family only. Restart after
installing or changing a plugin. Existing development workspaces referring to the
old all-formats `nova.sicd` decoder should be recreated.

## Video sources

The bundled `nova.video` plugin returns a validated media descriptor instead of
an image preview. The host issues a local streaming URL, and the renderer opens
a video player with its own controls and contextual Video tab. See
[Video plugin and streaming contract](video-plugin.md) for supported containers,
codec limits, source metadata, and examples.

## Optional region histograms

A `readRegion` result can include `histogram: { edges: number[], counts: number[] }`.
Return at most 256 equal-width bins, with one more strictly increasing finite edge
than integer nonnegative counts. Counts must sum to `sampleCount`. Include the
rightmost endpoint in the final bin. Empty finite input uses empty edges/counts.
The histogram describes the same source quantity, scaling, band, polygon, and
sample grid as the returned region statistics.

Built-in scientific workers provide this field automatically. The Histogram tool
uses a full-image rectangle when no polygon is selected. Older plugins remain
compatible: Nova Imagery samples their source slices when available or labels its preview
luminance fallback explicitly. The tool does not estimate bins from percentiles.

## Numerical export operation

Plugins may implement:

```ts
exportNumerical(filePath, outputPath, options, parameters): Promise<void>
```

`outputPath` is a host-assigned staging filename ending in `.npz` or `.csv`.
`options.compressed` defaults to true; false requests an uncompressed NPZ archive.
This option does not affect CSV exports.
`options` contains the current `scaling`, optional `polygon`, one-based
`rasterBand`, whole-image `peakPower` reference, and an optional main-process
`signal: AbortSignal`. Exporters must honor the signal, stop their worker, and
settle only after output handles have closed. The host does not commit an aborted
export. JavaScript plugins run in-process, so Nova Imagery cannot forcibly interrupt
custom code that ignores cancellation. Built-in scientific exporters terminate
the Python process and await exit before cleanup. Do not serialize the signal into
worker JSON. Source numerical values must
retain original resolution and avoid display transformations. Write only to the
assigned path and reject unsupported representations. The host validates opened
source identity, band, scaling, and polygon, then atomically installs the result
at the user's chosen destination. Reader errors remove staging data.

An implementation advertises `supportsNumericalExport` automatically; return
`supportsNumericalExport: false` to opt out for a particular opened product.
Standard Raster images opt out; numerical Raster and scientific family adapters
use the shared worker. Existing plugins without this optional operation continue
to load with numerical export disabled.

Built-in NPZ files contain `values` (float64) and `metadata` (JSON in a Unicode
array). CSV uses two comment lines and `row,column,value` records. A polygon uses
its bounding box with NaN outside; metadata retains original-coordinate offsets,
quantity, source axes, and available source metadata, including classification.

### Image loading progress

Decoder `open(filePath, parameters, scaling, colorScale, onProgress)` receives an
optional callback for integer percentages from 0 to 100. Report completed work
when it can be measured; omit updates when progress is unknown. Nova Imagery displays
these updates inside loading widgets during imports and workspace restores.
The built-in scientific readers report sampled preview rows, then finish
statistics and preview encoding; the percentage is not an elapsed-time estimate.

### CPHD channels

The CPHD provider uses the shared one-based source selector (`rasterBand`,
`rasterBandCount`, and `rasterBandNames`) to expose channel identifiers. The
worker maps image-zero reads onto the selected raw CPHD channel so previews,
pixels, slices, regions, histograms and numerical exports share the same source
selection. Selected dimensions and metadata are channel-specific; underlying
CPHD metadata is not modified. The selector is retained in workspace window
state and is independent between widgets and worker requests.

## Plugin-owned presentation and metadata interpretation

Readers may return `sourceSelectorLabel` alongside `rasterBand`, `rasterBandCount`,
and `rasterBandNames`. The metadata panel renders this label directly (for example,
“CPHD channel”); it does not infer product families from metadata strings. Labels
must be nonempty strings of at most 100 characters.

An optional `interpretMetadataAxes(value, image)` hook interprets a plugin's JSON
sidecar conventions. `image` supplies the source name, dimensions, and scalar
metadata. Return `undefined` for unrecognized schemas, or
`{ axes, schema, automatic }` for a recognized coordinate mapping. The host validates
the axes and records the source dimensions before passing the interpretation to
the renderer. Errors are retained on the attachment for display. Hooks run in
plugin discovery order until one recognizes the schema or reports an error.

Readers can also opt into `supportsPreviewStatistics` for display-preview
statistics and `rasterizePreviewOnSave` for vector preview rasterization on save.
The workspace uses these flags instead of checking built-in plugin IDs.

The renderer retains the generic explicit `{ width, height, axes }` schema and
coordinate-source selection policy. Native SICD and SIDD parsing lives in the
scientific toolkit and is exposed by the respective plugins. Attachments are
interpreted on import, attachment, and workspace restoration.

Product-specific creation settings, types, and renderer workflows live under
`electron-assets/scientific/types` and `electron-assets/scientific/composables`.
The community workspace does not import or expose these retained creation tools.
Shared `src` code consumes generic capabilities, labels, and coordinate mappings.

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

### CPHD version coverage

Version-specific fixtures exercise CPHD 0.3.0, 1.0.0, 1.0.1, and 1.1.0, including
previews, metadata, pixels, slices, polygon statistics/histograms, and numerical
export. The 0.3 adapter reads legacy `CollectionInfo` and `Data.SampleType` fields;
all versions display their actual header version as **CPHD version**. Legacy
integer I/Q formats also have source-value tests. Gzip-compressed multi-channel
arrays are tested for all three 1.x versions, with the broader codec/sample-format
matrix exercised at 1.1.0. See the versioned examples in `examples/data/cphd/`.
These minimal synthetic fixtures verify reader behavior; they do not establish
full specification completeness or compatibility with every producer's products.

### CPHD domains and collection types

The CPHD reader displays `Global.DomainType` and `CollectionID.CollectType` as
**Domain** and **Collection type**, plus the illuminator name when provided.
FX and TOA arrays share the complex-sample reading path; neither the domain nor
monostatic/bistatic collection type implicitly transforms the stored signal or
implies formed-image spatial axes. Valid uniform sample mappings are displayed as frequency or relative arrival time; otherwise the sample axis retains indices.

The synthetic test matrix crosses FX/TOA and MONOSTATIC/BISTATIC for CPHD 1.0.0,
1.0.1, and 1.1.0, with uncompressed and gzip-compressed signals and unequal channel
grids. It checks distinct `SC0`/`SCSS` coordinates, colocated/separated platform
positions, source values, previews, slices, regions/histograms, and exported
values and interpretation metadata. Four CPHD 1.1.0 examples are available under
`examples/data/cphd/`. These checks cover reading and inspection, not image
formation, physical geometry validation, or every optional domain-specific field.

### Per-line and per-pixel coordinates

A `readSlice` result may include `positionAxis: { label, unit, origin, spacing }`
when one line has a mapping more specific than the image-wide axis. Points still
contain source indices; the renderer applies the line mapping once, in preference
to the image mapping. A `readPixel` result may include up to sixteen
`coordinates: [{ label, unit, value }]` entries for display in the pixel tooltip.
The host validates labels, units, and finite coordinates at the plugin boundary.
Supported affine-axis units now include Hz/kHz/MHz/GHz and s/ms/µs/ns alongside
meters, degrees, and pixels. These are generic viewer contracts; CPHD-specific
interpretation remains in the CPHD plugin.

For CPHD 1.x, the plugin reads each selected channel's per-vector `SC0` and `SCSS`.
A common finite, nonzero mapping across every vector enables a Frequency (FX) or
Relative arrival time (TOA) image axis. All PVPs are checked in bounded blocks;
missing fields, differing mappings, or invalid coordinates keep the image's
Sample axis. Each horizontal slice and pixel uses its own vector's valid mapping,
even when the image-wide axis remains Sample. Vertical slices use the selected
vector coordinate, falling back to Vector indices. Unit prefixes are selected for readability, with no conversion to distance.
Legacy CPHD 0.3 currently retains sample indices because its different coordinate
fields are not adapted to this mapping.

### Coordinate choices and nonuniform axes

Readers may return `axisOptions: { row?: AxisOption[], column?: AxisOption[] }`.
Each option has a stable `id` and an `axis` mapping; up to 16 choices per dimension
are accepted. The axis-label menu appears when that dimension has multiple
choices. A mapping can include `values`, a finite table with one value per source
index, instead of relying on `origin + index * spacing`. Exact tables are bounded
to 65,536 entries at the shared boundary, must match the source dimension, and
remain in original index order. Tick placement stays on that source grid;
nonuniform or nonmonotonic values never warp or reorder pixels.

The viewer stores only `axisSelection: { row?: id, column?: id }` in workspaces.
It recreates coordinates from the decoder, reapplies available choices, and updates
existing slice graphs from raw sample indices. An explicit choice overrides a
slice's default `positionAxis`, allowing users to return to index coordinates.
Choosing an attached metadata coordinate source clears these display overrides.
Pixel coordinates may carry matching `axisId` and `dimension` fields; the tooltip
shows the selected coordinates alongside the permanent zero-based indices.

The CPHD provider supplies index, elapsed transmit/receive time, cumulative
transmitter/receiver path distance, local WGS84 azimuth/elevation at the scene
reference point, and bistatic-angle choices when their input PVPs are valid.
Azimuth is unwrapped clockwise from local north toward east; elevation is measured
at the reference point, not at the platform. Bistatic angle is the angle between
its transmit/receive direction vectors. Time references are separate first events;
path distances are cumulative ECEF segment lengths. Defaults favor valid elapsed
transmit time. The provider uses exact nonuniform tables up to 32,768 vectors;
larger channels offer index and verified regular time axes to bound worker output.
This limit is reported in image metadata. See the manual for definitions and UI use.

### Raw embedded metadata

The Metadata panel's **Raw source metadata** button opens a large dialog and loads source metadata on
demand, separately from the scalar summary. JSON and XML are indented for display; XML strings inside JSON appear as separate documents. Source content remains unchanged. The header and footer stay fixed while the dialog body scrolls. Plugins can implement
`readMetadata(filePath, parameters)` returning `{ format: "xml" | "json" | "text",
content: string }`. The host requires an already opened source and caps displayed
content at 16 MB. Unsupported readers show an explicit unavailable message.

Scientific providers implement `raw_metadata(file_path)` in `backend/provider.py`.
The shared worker dispatches this operation without rendering a preview. CPHD and
CRSD expose their embedded XML; SICD/SIDD expose NITF file/image headers and all
data extensions (including associated XML); UAVSAR exposes its annotation.
Raster exposes Pillow tags/EXIF or the original ENVI header; Capella exposes TIFF
metadata namespaces. SVG exposes source XML. Video container metadata extraction
is not currently implemented.

NISAR exposes the HDF5 object hierarchy, attributes, dataset types/shapes, and
small scalar/one-dimensional metadata values. Image arrays and arrays over 10,000
elements are explicitly marked as not loaded. This view does not load CPHD/CRSD
binary PVP values or signal samples. Binary metadata is represented as base64
rather than silently discarded. These are source structures, not additional
interpreted summary fields.

### Actions on the active product

The prerelease SDK supplies `context.activeImage` to ribbon handlers: `{ path, pluginId,
band? }`, where `band` is the one-based selected source channel/image. This
context is null for graphs, loading/failed windows, or no active image. Declare
`sourcePlugins: ["your.decoder.id"]` on a ribbon button to require an active
image from one of those decoders. Nova Imagery applies that requirement in both the
ribbon and main-process host, validating the source against opened products.
Keep format-specific identifiers and algorithm decisions in plugin manifests
and handlers, rather than renderer components.

### Working products before Save

The prerelease SDK provides `context.products.allocate(filename)`. It allocates a unique
absolute destination under Nova Imagery's application-data `generated-products` cache
without showing a dialog. Write the product, then return its path in
`outputFiles`; omit `message` to open the window without a completion popup.
The normal Image Export command can later export a copy to a chosen location.
Failed and unused allocations are removed after the action. Successful working
products persist across launches because saved workspaces can reference them,
including after the original window closes.

### Long-running ribbon actions

Declare `progress: true` to show the generic processing dialog. Report overall
work through `context.operation.report({percent, message})`, and propagate
`context.operation.signal` into `context.python.run()` or other cancellable
work. Python `run()` accepts `onStderr(chunk)` for plugin-specific progress
messages. Cancellation IPC bypasses the document queue so it can interrupt the
active job. Workers exit before failed working-product directories are removed.
Nova Imagery reserves the final 5% for opening generated products.

Processing chains returned by actions are associated with each listed product
in a profile-local registry. Opened products receive their recorded history
from the host. The SAR Processing plugin's Processing Chain command restores the active
product's history, including after reopening a workspace. Save copies preserve
the association; modified files invalidate stale entries. Registry data and
working intermediate products must be retained together. No format-specific
reader changes are needed to support this navigation.

### Companion-file products

Readers may implement `referencedFiles(filePath, parameters)` to list absolute
local companion paths owned by a manifest or annotation. ZIP and multi-file
imports retain those files but open only the owning product. Nova Imagery suppresses
only companion paths present in the same import batch, and never the owner
itself. The reader owns format parsing and path-association rules.

Set `supportsNativeSave: false` in the opened image result when copying one file
would detach the product from its companions. Nova Imagery offers visual raster export
instead of native-copy formats and enforces that capability during Save.

### Configured source descriptors

An image result can provide `sourcePath` for the original file represented by a
small descriptor. The host uses that original for names and filesystem metadata,
while operations continue targeting the opened descriptor path. A bounded JSON
`sourceConfiguration` can persist the interpretation with a workspace. It must
contain settings, never sample arrays. The built-in data importer uses these
fields to restore configured numeric sources without another dialog.

## Plugin Settings tabs

Plugins may contribute `settings.tabs` in `plugin.json`. Nova Imagery renders the form;
plugins do not ship Vue components or renderer code for these tabs. A settings-only
plugin may use an empty `extensions` array and export an empty implementation.

```json
{
    "settings": {
        "tabs": [
            {
                "id": "processing",
                "label": "Example Processing",
                "groups": [
                    {
                        "id": "output",
                        "label": "Output",
                        "fields": [
                            {
                                "key": "outputSize",
                                "label": "Output size (pixels)",
                                "type": "number",
                                "default": 128,
                                "min": 64,
                                "max": 512,
                                "integer": true
                            }
                        ]
                    }
                ]
            }
        ]
    }
}
```

Supported controls are `number`, `boolean`, `select`, `text`, `file`, and
`directory`. Select fields provide labeled scalar `options`; number fields support
`min`, `max`, `integer`, and a positive input `step`. Text/path fields can be
`required`. Optional field/group descriptions explain units and choices. Empty
paths are allowed unless required. Path browsing uses Nova Imagery's native file dialog.

Field keys are unique across all tabs in a plugin. Keys for host runtime services
(`python`, `managedDependencies`, and `rasterBand`) are reserved. Put user-facing
defaults in the field's `default`, rather than duplicating them in `parameters`:
schema defaults take precedence over matching manifest parameters. Saved user
preferences then override those defaults in the read-only parameters argument
passed to plugin operations. `initialize()` is not called again on Save; plugins
should read these parameters per operation, rather than caching user preferences
at initialization. Existing operations retain the parameter snapshot they started
with; completed outputs and open previews are not regenerated on Save.

Tabs appear in Settings whether or not a product is active. Save validates every
plugin draft in the renderer and main process, writes `plugin-settings.json`
atomically in the current Nova Imagery profile, then updates operation parameters. Cancel
discards the draft. Restore defaults resets the visible tab's draft only. The
installed manifest remains unchanged, including in a symlinked developer checkout.
Removed preferences are ignored on reload; invalid saved values fall back to the
field default and are reported in plugin discovery errors. A malformed schema
rejects that plugin during discovery. UI contributions require a matching host
and SDK prerelease snapshot.

For plugin-owned Vue action interfaces, see the [plugin UI guide](plugin-ui.md).

### Plugin-owned persistent state and dialog commands

The plugin initialization context includes an optional `dataDirectory` under
`<userData>/plugin-data/<plugin ID>`. Nova Imagery supplies the location; plugins create
and manage their own files there. It is separate from installed plugin files,
private Python dependencies and host-managed generated products.

A custom action dialog can declare named `commands` and supply an optional third
callback to `dialogs.configure()`. The compiled plugin UI uses `api.command()`
with the current draft and command-specific JSON. Nova Imagery validates field values,
allowlists names per invocation, bounds JSON messages to 64 KiB and serializes
commands with previews. Responses from closed invocations cannot update a later
form. Keep domain behavior in the plugin; Nova Imagery provides the generic transport.
