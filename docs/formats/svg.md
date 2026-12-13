# SVG: vector source in an image context

## Source structure and recognition

SVG is XML describing a vector scene: elements, paths/shapes, text, styles,
transforms, and potentially embedded or referenced resources. It is not a raster
matrix with one stored numerical measurement per displayed pixel.

The built-in [`nova.vector` plugin](../../src-electron/electron-assets/plugins/vector/index.ts)
reads the source into a Buffer, rejects buffers larger than 16 MiB, and decodes
UTF-8. The size check follows file reading; it is not a bounded streaming parser.
Opening removes a
leading BOM and checks for a case-sensitive `<svg` element with the existing
`/<svg(?:\s|>)/` rule. This is a lightweight recognition check, **not** a full XML
schema validator or a general SVG sanitization engine. Invalid rendering can still
fail after recognition.

## Rendering boundary

`open()` returns the complete source as a base64 `image/svg+xml` data URL. The
host renders it as an image, not inline SVG/HTML inserted into the application's
DOM. Chromium owns XML/vector layout and rendering; the plugin does not parse
path commands, resolve font metrics, or expose a scene graph for object editing.
Any future resource or script behavior must be evaluated against that image
context, not assumed from interactive inline SVG behavior.

There is no Python decode step. Intrinsic image dimensions and vector rendering
come from the browser/image path. Preview-based sampling measures rendered colors;
it does not recover original vector parameters or scientific source values.
`supportsPreviewStatistics` and `rasterizePreviewOnSave` describe that distinction;
standard-image UI may hide scientific analysis tools despite preview capability.

## Raw metadata and cropping

`readMetadata()` returns the original size-limited source as XML text. It does
not flatten individual shapes into metadata fields or enumerate external assets.
Filesystem size/timestamps remain separate host-added information.

`crop()` writes a new SVG with the crop rectangle as its `viewBox`. An `<image>`
embeds the entire original SVG as a data URL at the source viewport dimensions.
It preserves vector rendering through composition/clipping; it does not modify
every original path or remove off-crop elements from the embedded source.
Exclusive file creation prevents overwriting an existing destination.

Rasterized editing/export is a different operation: a PNG cannot preserve an
editable SVG scene graph, and the plugin does not implement object selection,
font substitution management, animation editing, or full SVG specification
coverage.

## Tests and source navigation

- [Plugin implementation](../../src-electron/electron-assets/plugins/vector/index.ts)
  and [manifest](../../src-electron/electron-assets/plugins/vector/plugin.json).
- [Vector plugin tests](../../tests/unit/plugins/vector-plugin.test.ts).
- [Vector examples](../../examples/data/vector/).

When extending recognition, change the tests and the actual parsing policy
together; a broader filename claim alone does not add XML or rendering support.
