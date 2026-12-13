# Video: container probe, opaque streaming, and browser decoding

## Containers are not codecs

MP4/M4V/MOV, WebM/MKV, and Ogg video carry encoded media tracks and timing/index
information. The container name does not identify a supported video/audio codec.
Nova Imagery delegates playback to Electron/Chromium, not a Python or FFmpeg decoder.

[`video-formats.ts`](../../src-electron/electron-assets/video-formats.ts) maps
extensions to container labels and MIME types. The built-in
[`nova.video` plugin](../../src-electron/electron-assets/plugins/video/index.ts)
checks a regular file of at least 16 bytes and reads only the first 64 bytes:

| Extension family | Lightweight recognition                                           |
| ---------------- | ----------------------------------------------------------------- |
| WebM / MKV       | EBML magic `1a45dfa3`                                             |
| OGV / OGG        | `OggS` signature                                                  |
| MP4 / M4V / MOV  | Recognized box type at bytes 4–7: ftyp, moov, mdat, wide, or free |

This does not parse all boxes, tracks, EBML elements, or Ogg pages. WebM and MKV
share a coarse header check; actual decoding remains the player's responsibility.
A recognizable file can still fail playback because its codec/profile or stream
is unsupported or damaged.

## Media descriptor and host streaming

The plugin returns `media: { kind: "video", mimeType }`, not `previewDataUrl`,
and disables scientific source-pixel/slice/region/color-scale and crop capabilities.
[`ImagePlugins`](../../src-electron/image-plugins.ts) validates the media result
and pairs it with a host-registered local file. Plugins cannot substitute an
arbitrary renderer media URL.

[`VideoFiles`](../../src-electron/video-stream.ts) registers an opaque
`nova-media://video/{token}` URL in a main-process map. `respond()` checks the
protocol/host/token, disallows query strings, serves GET/HEAD, and supports a
single byte range. `videoByteRange()` accepts bounded, open-ended, and suffix
ranges; invalid or multiple ranges return 416. Unknown resources return 404,
unsupported methods 405, successful ranges 206. File streams are bounded to the
requested bytes and receive the request's abort signal.

This design permits seeking without copying the whole movie into a data URL.
The URL is a process registration, not a portable source path; workspaces restore
file references and obtain fresh registrations. Do not assume closing a widget
revokes every registration: the current registry has no explicit unregister API.

## Player and metadata ownership

[`VideoView.vue`](../../src/components/video/VideoView.vue) and its related
composables own playback, decoded dimensions/duration, seeking, and display tools.
Opening returns container/MIME/playback information; filesystem metadata is added
by the host, while dimensions and duration require successful media loading.
The plugin has no raw-container `readMetadata()` implementation or ffprobe-style
track inventory.

Rotation, reflection, color adjustments, zoom, and eyedropper are viewing/frame
operations, not re-encoding. Capture Frame produces a PNG of the adjusted complete
frame without baking zoom/pan into it. Native Export copies original video bytes
in the same container; it does not transcode or convert containers. Playback
position/speed/loop are separate from saved viewing edits; consult the user guide
for the current persistence behavior.

## Tests and boundaries

- [Video unit tests](../../tests/unit/video/video.test.ts),
  [player tests](../../tests/unit/video/video-player.test.ts), and
  [view tests](../../tests/unit/video/video-view.test.ts).
- [Playback GUI tests](../../tests/e2e/video/video.spec.ts),
  [video-tool GUI tests](../../tests/e2e/video/video-tools.spec.ts), and
  [synthetic examples](../../examples/data/video/).
- [User-facing playback and codec limits](../video-plugin.md).

Header recognition is not codec conformance, an all-profile compatibility claim,
or timeline/video-editing support. Add real playback and range-handling tests
when expanding container recognition or streaming behavior.
