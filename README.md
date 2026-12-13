<img src="public/icons/nova-128.png" alt="Nova Imagery icon" width="96" height="96" />

# Nova Imagery

[![Build and tests](https://github.com/johnluscombe/nova/actions/workflows/ci.yml/badge.svg)](https://github.com/johnluscombe/nova/actions/workflows/ci.yml)
[![Coverage](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Fjohnluscombe%2Fnova%2Fcoverage%2Fcoverage.json)](https://github.com/johnluscombe/nova/actions/workflows/ci.yml)

**Images, data, and context. One desktop workspace.**

Nova Imagery brings images, scientific arrays, and video into a flexible windowed
workspace. Inspect source values, compare linked views, and return to your work
with saved workspaces. Start with the built-in tools, then add specialized readers
and processing through plugins.

![Nova Imagery displaying a color-mapped terrain raster with coordinate axes, metadata, and percentile statistics](docs/images/nova-workspace.png)

_Explore the image and its underlying data together. Synthetic GeoTIFF shown with built-in Raster support._

## From a quick look to a closer analysis

- **Keep the context.** Arrange independent windows, snap related views side by
  side, and save file references, layouts, links, regions, and import settings in
  a SQLite-backed `.nova` file.
- **Inspect the source.** View readable raw metadata, pixel values, coordinate
  axes, percentile statistics, and histograms where the reader provides them.
- **Compare related products.** Link navigation, pixel inspection, slice previews,
  and polygon selections across images. Open a shared slice graph to compare
  profiles at corresponding relative image positions.
- **Focus on what matters.** Draw named polygon regions, measure features, adjust
  display scaling and color maps, and export numerical values as CSV or NPZ.
- **Edit everyday images.** Crop, resize, rotate, flip, draw, erase, and adjust
  appearance with previews and undo/redo. Use the eyedropper to inspect colors.
- **Work with motion too.** Open video in the same workspace with seeking, volume,
  playback speed, loop, and display tools.

Available tools follow the active product. Ordinary images get editor controls;
numerical and scientific products get data inspection and analysis tools.

## See related views together

![Two linked Nova Imagery image windows showing the same synthetic terrain in color and grayscale with synchronized slice previews](docs/images/nova-linked-analysis.png)

_Keep complementary views side by side. Linked slice previews follow relative source coordinates in both windows._

Zoom and pan stay within reach in the ribbon. Linked pixel inspection, polygons,
slices, and comparison tools help explore relationships between products without
repeatedly setting up each window.

## Bring your arrays into view

![Nova Imagery's Data Import dialog previewing a MATLAB elevation array with dimension controls and original sample values](docs/images/nova-data-import.png)

The shared **Data Import** dialog opens raw binary, NumPy, MATLAB, generic HDF5,
and CSV sources. Choose the dataset, map dimensions to rows and columns, select
slices, and define coordinates. Preview the result and original sample values
before opening it. Import settings are saved with the workspace.

[Explore Data Import](docs/data-import.md) · [Try the sample datasets](examples/data/README.md)

## Everyday image editing, in the same workspace

![Nova Imagery's image editor with drawing controls and a rectangular annotation over a synthetic terrain illustration](docs/images/nova-image-editor.png)

Use strokes and shapes with outline/fill colors, or adjust brightness, contrast,
transparency, recoloring, and artistic effects. Resize and upscale with a preview,
then apply the result to the current window. Save to a new destination and choose
an output format when you are ready.

[Image and raster formats](docs/raster-plugin.md) · [Video support](docs/video-plugin.md)

## Built in, with room to extend

| Included in Nova Imagery | Examples                                                                    |
| ------------------------ | --------------------------------------------------------------------------- |
| Standard images          | PNG, JPEG, WebP, GIF, BMP, AVIF, ICO, SVG                                   |
| Numerical rasters        | TIFF, BigTIFF, GeoTIFF, local COG, JPEG 2000, ENVI header/data pairs        |
| Data Import              | Raw binary, `.npy`, `.npz`, MATLAB `.mat`, HDF5, CSV                        |
| Video                    | MP4/M4V, WebM, Ogg video, MOV, MKV; playback depends on the available codec |

Separately installed plugins add product-specific readers and processing:

| Plugin                   | Capabilities                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| NGA Imagery Reader       | SICD, SIDD, CPHD, and CRSD imagery and signals                                                     |
| NASA Airborne SAR Reader | UAVSAR polarimetric products                                                                       |
| NISAR Reader             | SLC, covariance, interferometric, and offset products                                              |
| Capella Reader           | Native complex SLC and detected/geocoded products                                                  |
| SAR Processing           | CPHD-to-SICD formation, SICD-to-SIDD creation, and processing chains; used with NGA Imagery Reader |

Open **Home → Settings → Plugins → Open Plugins Folder** to find the current
profile's plugin directory. Build your own integration with the
[Nova Plugin SDK](https://github.com/johnluscombe/nova-plugin-sdk).

[Plugin development](docs/image-plugins.md) · [Working across plugin repos](docs/plugin-sdk-development.md) · [Plugin GUI testing](docs/plugin-testing.md)

## Pick up where you left off

Start adding files immediately through the ribbon, drag and drop, multi-file
selection, or ZIP import. Nova Imagery starts with an untitled workspace. Choose **Workspace → Save** (Ctrl/Cmd+S) when you want to give it a name and location; subsequent
changes autosave. Untitled work also has a private recovery copy for session
restoration. Before replacing or closing populated untitled work, Nova Imagery offers
Save Workspace, Discard, or Cancel. Original source files remain separate from the
workspace; keep them available when reopening it.

Numerical export preserves selected source quantities in CSV or NPZ. Image Export
exports a display image or preserves the native container where supported.
These are distinct workflows: choose the one that fits the next step in your
analysis. See the bundled manual for format-specific behavior and limitations.

Open **Home → Help** for the searchable offline manual. More details:

[Metadata and coordinates](docs/metadata.md) · [Polygon regions](docs/regions.md) · [Runtime setup](docs/python-runtime.md) · [Classification policy](docs/classification-policy.md)

## Run from source

Nova Imagery is under active development. Use Node.js 24 for the development workflow.

```sh
npm ci
npm run dev
```

Quasar installs Electron dependencies in `src-electron`. Packaged builds prepare
a private Python runtime; development interpreter setup is documented in
[Python runtime setup](docs/python-runtime.md).

```sh
npm run build                 # Package base Nova Imagery
npm run build:nga             # Package Nova Imagery + NGA Imagery Reader
npm run typecheck
npm run lint:check
npm test                      # Vitest unit tests
npm run test:e2e              # Playwright Electron tests
npm run test:coverage:all     # Combined unit and renderer coverage
npm run docs:screenshots      # Rebuild and capture the README screenshots
```

GitHub Actions uploads `Nova-macos.tar.gz` and `Nova-windows-x64.zip` as build
artifacts. The Windows ZIP contains the application and bundled Python runtime;
extract the full archive before running Nova Imagery.

The additional **Nova Imagery + NGA** CI target uploads `Nova-nga-macos.tar.gz` and
`Nova-nga-windows-x64.zip`. These include the NGA Imagery Reader and its Python
dependencies, ready to open SICD, SIDD, CPHD, and CRSD products. The reader comes
from the compiled package already checked into `vendor/`; these builds do not
clone or build another repository.

Built with Electron, Vue, Quasar, TypeScript, Python, and SQLite.

[Change notes](CHANGENOTES.md) · [Built-in reader internals](docs/formats/README.md) · [Testing and coverage](docs/testing.md) · [Code style](docs/code-style.md) · [Manual development](docs/manual-development.md) · [Screenshot capture](docs/images/README.md)

For numerical readers when running from source, install Python dependencies into
your configured development environment after `npm ci`:

```sh
python scripts/install-python-dependencies.py
```

Use `--base-only` to omit the optional reader test dependencies. Packaged Nova
Imagery includes its built-in Python reader packages and needs no manual setup.

Nova uses its blue application identity in both Light and Dark appearance.
Settings → Appearance also offers System, which follows operating-system changes.
