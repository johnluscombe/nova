# Built-in readers: developer format guide

These guides explain what the built-in formats contain, which library decodes
them, and how Nova Imagery maps them into images, numerical planes, or video windows.
They describe the current implementation, not complete specification conformance.

| Reader path       | Guide                                                      |
| ----------------- | ---------------------------------------------------------- |
| Standard Raster   | [PNG, JPEG, WebP, GIF, BMP, AVIF, ICO](standard-images.md) |
| Numerical Raster  | [TIFF, GeoTIFF, BigTIFF, local COG](tiff.md)               |
| Numerical Raster  | [JPEG 2000 containers and codestreams](jpeg2000.md)        |
| Numerical Raster  | [ENVI header/binary pairs](envi.md)                        |
| Configured Raster | [Raw binary, NumPy, MATLAB, HDF5, CSV](numeric-import.md)  |
| Vector            | [SVG](svg.md)                                              |
| Video             | [MP4/M4V, WebM/MKV, Ogg, MOV](video.md)                    |

## From a source file to a window

```mermaid
flowchart TD
    Host["ImagePlugins: discovery and source validation"] --> Raster["nova.raster"]
    Host --> Vector["nova.vector"]
    Host --> Video["nova.video"]
    Raster --> Still["Electron / Chromium still decoder"]
    Raster --> Numeric["Scientific worker + Raster Python provider"]
    Host --> Import["DataImporter: configured numeric source"]
    Import --> Descriptor[".novaarray descriptor"]
    Descriptor --> Numeric
    Vector --> SVG["SVG image data URL"]
    Video --> Stream["Opaque local media URL + Chromium playback"]
```

[`ImagePlugins`](../../src-electron/image-plugins.ts) loads manifests and validates
plugin results. The built-ins live under
[`electron-assets/plugins`](../../src-electron/electron-assets/plugins).
Recognition, decoding, and rendering are distinct stages: a declared extension
routes a candidate, a decoder validates it, and the renderer displays the result.
Container recognition alone does not establish complete decoding support.

Raster's numerical path uses the injected scientific worker/factory and the
plugin-owned [`provider.py`](../../src-electron/electron-assets/plugins/raster/backend/provider.py).
The shared [provider registry](../../src-electron/electron-assets/scientific/backend/readers/registry.py)
and [SourceAdapter](../../src-electron/electron-assets/scientific/backend/source_adapter.py)
provide a format-neutral contract. Original dimensions are `(rows, columns)`;
source slices are zero-based; public band/view choices are one-based and may
represent more than a physical storage band. Complex and detected quantities
must choose the correct numerical pipeline.

Standard still images and SVGs return `previewDataUrl`; videos return a `media`
descriptor and are streamed separately. A display preview is not automatically
an exact numerical source. Preserve the distinction when adding metadata,
statistics, cropping, or export capabilities.

External NGA, Capella, NASA Airborne SAR, and NISAR providers own their product
interpretation. Base Raster is not a substitute scientific-family decoder merely
because one of those products happens to use TIFF or HDF5.

## Working on a reader

Start with the linked source files and tests in each chapter. Add fixtures with
known sample values, dimensions, coordinate conventions, and invalid cases.
Keep source reads bounded, release decoders/file handles after failures, and
advertise only the capabilities that preserve the source's actual meaning.
For native crops, verify metadata and every retained band, not only the preview.

See [plugin development](../image-plugins.md), [testing](../testing.md),
[Python runtime ownership](../python-runtime.md), and
[the user-facing raster overview](../raster-plugin.md) for setup and workflows.
