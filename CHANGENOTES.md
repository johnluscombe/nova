# Change notes

This file records changes to base Nova Imagery. Specialized reader and processing plugins
maintain their own change notes. An unreleased entry describes the current
working version, not a published release.

## 0.1.0 — Unreleased

Public-facing product name: **Nova Imagery**. Internal identifiers and the `.nova`
workspace extension remain unchanged.

Initial desktop application for viewing images, scientific arrays, and video in
an extensible windowed workspace.

### Workspaces and windows

- SQLite-backed `.nova` workspace files that retain source references, window
  layouts, links, regions, and import configuration.
- Untitled workspaces for opening files immediately, with Save, autosave after
  naming, session recovery, and save/discard/cancel prompts for unsaved work.
- File opening through native dialogs, drag and drop, multiple selection, and
  ZIP import, with metadata attachment where supported.
- Independent image windows with activation, movement, resizing, arrangement,
  side snapping, top-edge maximization, and ribbon zoom controls.
- Linked image navigation, pixel inspection, slice previews, and polygon
  selections, plus comparison tools and multi-image slice graphs.
- Immediate loading windows with in-window animation and progress reporting
  where available, including products restored from saved workspaces.

### Viewing, analysis, and export

- Product-aware ribbon tabs and controls for standard images, scientific data,
  video, and plugin-provided actions.
- Metadata panels with readable raw metadata dialogs, copy controls, file sizes,
  and timestamps where available.
- Reader-dependent coordinate axes, source pixel values, display scaling, color
  maps and limits, configurable percentile statistics, and histograms.
- Horizontal/vertical slices, measurement tools, and persistent named polygon
  regions with region statistics where supported.
- Numerical CSV and compressed/uncompressed NPZ export, with cancellation and
  progress reporting for supported readers.
- Image Export for display images or supported native products, separate from
  saving the workspace.
- Processing provenance display and a processing-chain sidebar for products
  supplied by plugins. Selecting an intermediate product opens its own window.

### Built-in readers and editing

- Standard image support including PNG, JPEG, WebP, GIF, BMP, AVIF, ICO, and SVG.
- Raster support including TIFF, BigTIFF, GeoTIFF, local COG, JPEG 2000, and ENVI
  header/data pairs, subject to the documented reader and codec limitations.
- A shared Data Import dialog for raw binary, NumPy, MATLAB, HDF5, and CSV arrays,
  with source/dataset configuration and previews.
- Standard image editing tools including crop, resize, rotation, flips, drawing,
  erase, appearance adjustments, an eyedropper, and undo/redo.
- Video windows with seeking, volume, playback speed, loop, zoom, and display
  tools. Supported containers depend on available playback codecs.

### Plugins and host services

- External plugins built against the separately maintained Nova Plugin SDK.
  Product-specific reader and processing algorithms live in their plugins.
- Plugin discovery, persisted settings, an Open Plugins Folder action, contextual
  ribbon contributions, and active-product/channel selection.
- Native file dialogs, working-product storage, cancellable operation progress,
  and processing-chain presentation for plugin actions.
- Per-action option dialogs with previews, readiness checks, and optional
  compiled plugin-owned interfaces in isolated frames.
- Invocation-scoped, allowlisted UI commands and persistent plugin data
  directories for plugin-owned interactions and state.
- Packaged Python runtime preparation and isolated plugin dependency environments
  to reduce manual Python setup for installed applications.
- Separate NGA Imagery, NASA Airborne SAR, NISAR, Capella, and SAR Processing
  integrations. These specialized capabilities are not built-in base readers.

### Application and development

- Searchable offline manual, reader/developer guides, and example data.
- Config-file-driven application and per-product classification banners.
- Centered notifications with left-aligned content, readable traceback formatting,
  and dismissible floating error messages.
- Development-only access to Developer Tools through the ribbon.
- Vitest unit tests, Playwright Electron tests, Python tests, and combined
  Istanbul-format coverage reporting.
- GitHub Actions builds/tests, macOS and Windows application archives, and a
  plugin GUI test-host artifact.
- An additional Nova Imagery + NGA build that includes the separately maintained NGA
  Imagery Reader and its dependencies; base Nova Imagery remains available separately.

### Compatibility and release notes

- Nova Imagery is under active development; this entry does not claim specification-
  complete support for every format variant or production validation of plugins.
- Workspaces retain references to original sources. Keep those files available
  when reopening a workspace; saving a workspace does not copy all input data.
- Available tools depend on the active reader's capabilities and product type.
  See the manual and reader documentation for format-specific limitations.
- Use compatible Nova Imagery, SDK, and plugin builds. Installing SDK declarations does
  not add missing runtime services to an older application.

## Maintaining these notes

Add changes to the current unreleased entry. When publishing a GitHub release or
prerelease, replace its unreleased marker with the publication date and preserve
that version's notes. Start a new unreleased entry for subsequent development.
