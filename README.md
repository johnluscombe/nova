<img src="public/icons/nova-128.png" alt="Nova icon" width="96" height="96" />

# Nova

[![Build and tests](https://github.com/johnluscombe/nova/actions/workflows/ci.yml/badge.svg)](https://github.com/johnluscombe/nova/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohnluscombe%2Fnova%2Fcoverage%2Fcoverage.json)](https://github.com/johnluscombe/nova/actions/workflows/ci.yml)

An Electron workspace for radar imagery, built with Vue, Quasar, and SQLite.

**Included:** SICD, SIDD, CPHD, CRSD, Capella, UAVSAR, Raster, SVG, and Video.
**Optional:** NISAR, Sentinel-1, ICEYE, PALSAR, TerraSAR-X, RADARSAT-2, RCM and
COSMO-SkyMed/CSG. Optional families live in [`plugins/`](plugins/README.md), outside
application assets. Copy a family folder into Nova's user plugins directory and
restart to enable it. CI provides the optional collection as a separate artifact.

NISAR RSLC/GSLC imagery and GCOV diagonal backscatter layers are supported through
Scientific Imagery, with saved frequency/polarization selection. See
[NISAR support](docs/nisar-plugin.md) for setup, examples, and processing limits.

ALOS PALSAR and PALSAR-2 CEOS Level 1.1/1.5 products open from their native
leader, volume, or measurement files, with saved polarization selection. See
[CEOS support and limits](docs/scientific-imagery-plugin.md#alos-palsar--palsar-2-ceos).

TerraSAR-X SSC products open from their native XML or standalone COSAR measurements,
with complex scaling and validity-aware statistics. See
[SSC support and limits](docs/scientific-imagery-plugin.md#terrasar-x-ssc--cosar).

RADARSAT-2/RCM SLC and COSMO-SkyMed/CSG SCS products support native import,
measurement selection, complex analysis, and visual raster export. See
[native mission support](docs/scientific-imagery-plugin.md#radarsat-2-and-rcm-slc).

![Nova workspace displaying a synthetic radar image with metadata and percentile statistics](docs/images/nova-workspace.png)

_Nova displaying synthetic SICD radar data with the Metadata and Statistics panels open._

ENVI header/data pairs also open through Raster, with named band selection,
source values, and available spectral/geographic metadata. See
[Raster format support](docs/raster-plugin.md#envi-headerdata-pairs) and the
[synthetic ENVI example](examples/data/README.md#synthetic-envi-cube).

Built-in video playback opens MP4/M4V, WebM, Ogg video, MOV, and MKV containers
with seeking, volume, fullscreen, speed, and loop controls. Codec support depends
on the bundled decoder; see [Video support](docs/video-plugin.md).

## Development

```sh
npm install
npm run dev
```

Use Node.js 24 or newer. Electron dependencies are installed in `src-electron`
by Quasar when running or building the app.

```sh
npm run build       # Package Electron with its private scientific Python runtime
npm run typecheck
npm run lint:check
npm test            # Vitest unit tests
npm run test:e2e    # Build and test Electron with Playwright
npm run test:coverage:all
```

Combined coverage is available at `coverage/combined/index.html`.
See [testing and coverage](docs/testing.md) for setup and reporting details, and
[code documentation and readability](docs/code-style.md) for method documentation
and formatting conventions.

## User manual

Choose **Help → Help** in the ribbon to open the bundled, offline user manual in
its own window. The guide includes searchable chapters for scenarios, image
inspection and analysis, scientific processing, settings, and troubleshooting.

The manual is a separate Vue/Vite app in `manual/`. Nova builds it automatically
before development startup and Electron builds, then packages it with the app.
Use `npm run manual:dev` for live editing in a browser, or `npm run manual:build`
to generate the offline files. Edit the Markdown files in `manual/chapters/`;
the filename's numeric prefix controls chapter order, its remaining name supplies
the stable chapter link, the first `#` heading is the title, and the first
paragraph is the summary. New chapter files are discovered automatically.
Markdown supports headings, lists, tables, code blocks, blockquotes, and relative
local images. A link such as `[Scientific imagery](08-scientific-imagery.md)`
opens that chapter. Markdown is compiled during the Vite build, so the packaged
manual needs neither a Markdown parser nor a web server at runtime.

Generated files under `src-electron/electron-assets/help/` are ignored by Git.

## Scenarios and images

Sentinel-1 Level-1 GRD/SLC products open through **manifest.safe**, dropped
`.SAFE` folders, or ZIP imports. Select a swath/polarization in **View → Metadata**;
SLC supports complex scaling. See [Sentinel-1 SAFE support](docs/sentinel1-plugin.md)
for setup and the distinction between uncalibrated source values and processed
radar products.

GeoTIFF and local Cloud Optimized GeoTIFF files open through Raster. Choose a
band in **View → Metadata → GeoTIFF band**; source inspection, statistics, and
visual exports follow that band. Supported grids provide projected or geographic
axes, and NoData/masked samples are excluded from measurements. Band selections
persist in scenarios; crops retain raw bands and affine georeferencing.
Packaged Nova includes Python and the scientific reader dependencies; no Python
setup is needed after installation. Development/custom environments still require
the reader packages. See [runtime packaging](docs/python-runtime.md) and
[Raster and GeoTIFF support](docs/raster-plugin.md).

Create or open a `.scenario` SQLite file from the Scenario ribbon group. Image widgets
autosave their file references, positions, sizes, and window states. Nova restores
the last scenario on startup; explicitly closing it clears that preference.
Source images remain separate from the scenario file. **Home → Window** offers
Tile, Side by Side, Cascade, minimize/restore, and left/right half snapping.
Dragging a window against a workspace side previews a half-window snap; reaching
the top maximizes it. Snapping uses actual window-edge contact, so the cursor can stay inside the workspace. Dragging away restores its free-window size.
Side by Side prefers a linked partner; snapped regions resize with the workspace
and persist in scenarios.

Use **Home → Image → Save** to save the active image. Save opens a destination
dialog every time, letting you choose the filename and output format.
The destination extension selects the output encoding: PNG, JPEG, TIFF, BMP,
or WebP. Scientific images export the first image/channel at source resolution
as an 8-bit display raster using the selected scaling and preview contrast
mapping. SVGs rasterize at their intrinsic dimensions. Scientific raster export,
and BMP/TIFF/WebP conversions, require a configured Python environment. TIFF and
ordinary raster conversions use Raster's settings; radar sources use Scientific
Imagery's settings. Exported rasters do not retain complex/calibrated sample
values or scientific metadata; keep the native source for further analysis.

Saving in the original format preserves the file's data and embedded metadata.
Axes, polygons, and attached JSON sidecars are not baked into exported images.
SIDD/SICD files already stored in NITF 2.1 can also be saved with a `.nitf` or
`.ntf` extension; Nova checks the container header before copying. This does not
convert non-NITF sources into NITF.
Graphs and intermediate diagnostic previews cannot be saved with these controls.

Drag a `.scenario` file into Nova to open it, or drop images into an open scenario
to create image widgets. Multiple images can be dropped together. When dropping
a scenario and images together, Nova opens the scenario first.

Bundled plugins support JPEG, PNG, WebP, GIF, BMP, AVIF, ICO, SVG, TIFF (`.tif`/`.tiff`), and SICD/SIDD-in-NITF radar imagery, CPHD phase history, and CRSD 1.0 receive signals.
See [image plugins](docs/image-plugins.md), [Raster/TIFF setup](docs/raster-plugin.md),
and [Scientific Imagery setup](docs/scientific-imagery-plugin.md).
The Settings dialog configures the percentiles displayed in Statistics.

Use the image tab's **Edit → Color Scale** to set clipping limits and colors for
the active image. Choose Grayscale, Viridis, Inferno, Rainbow, or Blue–white–red, or edit
2–8 color stops. The dialog lists colors from maximum at the top to minimum at
the bottom, with labeled endpoints and a matching vertical preview. Blank limits
use the 1st–99th percentiles for scientific data and 0–255 luminance for ordinary
images. Scientific limits use the selected
scaling's units; amplitude retains its logarithmic display mapping. Values
outside the range clip to the endpoint colors. Reset restores the original
preview. Color settings are saved per image with the scenario, leave analysis
values unchanged, and are included in raster exports. Choose a different output
filename when exporting a color-mapped raster to preserve the source.

Application and test sources use TypeScript. Plugins use Electron's native type
stripping and must use erasable TypeScript syntax. Scenario schema definitions
live in `src-electron/scenario-schema.ts`.

Enable Slice in the contextual image tab’s Analysis group to reveal selection strips on the left and
bottom of the image. Hover over the left strip to preview a horizontal slice, or
the bottom strip for a vertical slice; click to open its graph. SICD plots the selected source quantity; SIDD plots derived intensity or RGB luminance. Other formats plot preview luminance.
Graphs open as independent temporary widgets and are not saved to scenarios.

Use **Image → Edit → Scaling** on SICD images or their slice graphs to select amplitude,
complex components, phase, power, or calibrated radar quantities when available.
Image scaling is saved with the scenario. See [SICD scaling](docs/scientific-imagery-plugin.md#scaling).

For standard raster images and SVGs, **Image → View → Eyedropper** shows HEX/RGBA
colors and lets you pin and copy samples. **History** contains Undo/Redo;
**Transform** contains Crop, Resize, and Rotate/Flip menus; **Tools** contains
Draw, Erase, and Adjust. Draw supports freehand strokes, lines, rectangles, and
ellipses with outline/fill colors. Adjust provides background removal, brightness,
contrast, recoloring, artistic effects, and transparency. Editing dialogs offer
preview and Apply/Cancel controls. Undo/Redo supports Ctrl/Cmd+Z and
Ctrl/Cmd+Shift+Z (Ctrl+Y also redoes). Edits update the current window; raster
transforms produce full-resolution PNGs and SVG rotation/flip retain vectors.

For scientific imagery, enable **View → Pixel Values** to see pixel coordinates and values while hovering
over an image. SICD reads exact source values in the selected scaling mode;
SIDD and TIFF read source intensity or RGB luminance. Other formats report preview luminance.

Enable **View → Axes** to display image coordinates. SICD range grids show
cross-range and down-range in meters relative to the scene center; ordinary
images use pixel coordinates.

Add Image supports multi-file selection and ZIP imports. JSON metadata can be
associated during import or added later using the image tab’s **Data → Attach Metadata**.
Recognized JSON axes can supply physical coordinates or explicitly override
embedded axes. See [metadata and axis sources](docs/metadata.md).

Every active image uses the shared **Image** tab for **View** (Metadata, Axes,
Pixel Values, Statistics), **Edit** (Scaling, Crop), **Data** (Attach Metadata),
and **Analysis** (Polygon, Clear Region, Slice). Family-specific operations have
an additional tab: **CPHD → Processing → Form SICD** and
**SICD → Processing → Create SIDD**. These tabs appear only for supported active
sources. Image tools remain available for slice graphs where applicable.

Use **Analysis → Polygon** to select an image region. Closing it updates Statistics
with regional percentiles; **Clear Region** restores whole-image statistics.
Selections follow scaling changes and are saved in scenarios. See
[polygon regions](docs/regions.md).

Standard display formats use editor tools rather than scientific axes, slicing,
statistics, or metadata attachment. Animated GIF/WebP/AVIF imports use the first
frame; edited output is a still PNG. See [Raster formats](docs/raster-plugin.md).

CRSD support initially covers the first receive channel of uncompressed CRSD 1.0
SAR/receive products: complex scaling, source inspection, statistics, slicing,
and color/export controls. It requires SARkit in the Scientific Imagery Python
environment. See [CRSD support and limitations](docs/scientific-imagery-plugin.md#crsd-receive-signals).
