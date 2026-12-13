# Standard still images: display decoding and frozen previews

## What the formats contain

| Format | Relevant structure                                           | Nova Imagery's working representation |
| ------ | ------------------------------------------------------------ | ------------------------------------- |
| PNG    | Chunked raster, color/alpha and optional metadata            | Decoded display pixels                |
| JPEG   | Compressed image plus marker metadata, such as EXIF          | Decoded display pixels                |
| WebP   | Image/container data, potentially alpha and animation        | First still frame                     |
| GIF    | Palette-based frames and animation metadata                  | First still frame                     |
| BMP    | Bitmap headers and encoded pixel storage                     | Decoded display pixels                |
| AVIF   | AV1-based image container, potentially higher-depth/animated | Display-decoded still frame           |
| ICO    | Container of icon images at potentially different sizes      | Decoder-selected default image        |

These formats can contain more than the pixels Nova Imagery edits. The reader does not
expose animation timelines, all icon entries, arbitrary color/HDR workflows, or
an editable metadata object model. Low-level codec parsing is delegated, not
implemented as custom PNG chunk/JPEG marker readers.

## Decode path

[`raster/index.ts`](../../src-electron/electron-assets/plugins/raster/index.ts)
classifies numerical extensions separately; standard images call
[`decodeStandardImage()`](../../src-electron/electron-assets/standard-image.ts).

PNG/JPEG bytes go to Electron `nativeImage.createFromBuffer()`. Empty decoding
results fail. Other supported standard formats use a hidden sandboxed BrowserWindow
with context isolation and no Node integration. Its generated document has a
restrictive content-security policy; source bytes become a Blob passed to
`createImageBitmap()`, then a canvas PNG. Source markup/URLs are not inserted as
image-controlled HTML. The bitmap and decoder window are released in cleanup,
including timeouts and failed decoding.

That hidden-window branch enforces 128 MiB source bytes, 64 million decoded
pixels, 16,384 pixels per side, and a 30-second decode deadline. The source-size check follows reading the file into a Buffer; it is not a
streaming input limit. These checks
belong to that branch: do not claim they are applied identically to the separate
PNG/JPEG nativeImage path.

Raster returns original width/height and a PNG preview resized to at most 1600
pixels wide. It advertises preview statistics but no exact scientific source
pixel/slice/region or numerical-export capabilities. Standard-image controls use
the ordinary editor/eyedropper workflow rather than implying scientific axes.
The editor can decode full source pixels again; it need not edit the reduced
preview. Standard opening/editing does not require Python.

## Metadata, cropping, and exporting

The manifest's raw metadata callback is a separate path through the scientific
worker. [`provider.raw_metadata()`](../../src-electron/electron-assets/plugins/raster/backend/provider.py)
uses Pillow to report format, mode, dimensions, image info, and readable EXIF/IFD
fields. Thus opening a standard image and extracting its raw metadata have
different decoder dependencies. Host-added file size/timestamps are filesystem
context, not embedded EXIF fields.

The standard crop callback decodes the source, calls `NativeImage.crop()`, and
writes a new lossless PNG without overwriting an existing destination. Image
editing/export code owns further transforms and encoding. Native unchanged source
copying can preserve original animation bytes; a frozen preview or edited PNG
cannot represent an edited animation. Do not promise EXIF, ICC, HDR precision, or
all ancillary metadata survives a display edit merely because the source had it.

## Source and tests

- [Raster plugin tests](../../tests/unit/plugins/raster-plugin.test.ts).
- [Raw metadata tests](../../tests/unit/python/raw-metadata.test.py).
- [Raster examples](../../examples/data/raster/) and
  [editor overview](../raster-plugin.md).
- [Electron nativeImage API](https://www.electronjs.org/docs/latest/api/native-image).

HEIC/HEIF and camera RAW are not implemented here. WebM is a video container,
not a WebP image variant; it belongs to the Video plugin.
