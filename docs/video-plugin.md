# Built-in video plugin

For parser architecture, file structures, and implementation details, see the
[developer format guide](formats/video.md).

The bundled `nova.video` plugin opens local MP4 (`.mp4`), M4V (`.m4v`), WebM
(`.webm`), Ogg video (`.ogv`/`.ogg`), QuickTime MOV (`.mov`), and Matroska MKV
(`.mkv`) containers. Use **Home → Image → Add Image**, drag files into a workspace,
or import a ZIP containing videos. Videos open in their own movable/resizable
windows and are restored when the workspace reopens.

## Playback

The player provides play/pause, seeking, volume/mute, and fullscreen
controls, plus playback speed (0.25×–2×) and Loop in each window. The Playback speed button opens a slider with a
Normal (1×) reset. Playback starts paused.
Minimizing or closing a video pauses it; closing releases its file stream.
Reopened workspaces start their videos paused at the beginning. Playback position,
speed, and loop preferences are not currently saved.

Container recognition does not guarantee codec compatibility. Playback uses the
media codecs included in Electron/Chromium; H.264 MP4 and VP8/VP9 WebM are useful
interchange choices. MOV/MKV files using codecs such as ProRes, and some Ogg or
other codec combinations, may not play. The window reports a decoding error and
allows Retry. No automatic transcoding or external codec install
is included. Python and FFmpeg are not needed to open supported media.

See [Chromium's codec/container documentation](https://www.chromium.org/audio-video/)
for the distinction between container and codec support.

## Metadata and export

The contextual **Video → View → Metadata** panel shows container, MIME type, file
size, filesystem timestamps, decoded width/height, and duration when available.
The Video ribbon offers Eyedropper, Zoom, History, Transform, and Tools for
non-destructive viewing changes.
Videos cannot join linked image navigation groups.

**Home → Image → Export** copies the original video bytes to a new destination in
the same container, without re-encoding. Changing container, exporting frames,
and re-encoding video are not supported by Export. **Capture Frame** exports the
current adjusted frame to an editable PNG window.

## Plugin and streaming contract

The video plugin validates the file header by reading only its first 64 bytes.
It returns `media: { kind: "video", mimeType: "video/mp4" }` (with the appropriate
registered MIME type) instead of `previewDataUrl`. The host validates the
container/MIME pairing, adds file metadata, and issues an opaque `nova-media:`
URL for that opened file. Plugins cannot supply arbitrary renderer media URLs.

The local protocol serves GET/HEAD requests, supports byte ranges and suffix
ranges, and rejects unknown tokens and invalid/multiple ranges. Playback streams
from disk rather than reading an entire video into renderer memory. URLs are
recreated from file references when a workspace reloads.

## Synthetic examples

`examples/data/video/moving-chart.mp4` and `moving-chart.webm` contain a generated
moving color chart with no audio. Regenerate them with the bundled Chromium
encoders through the end-to-end test:

```sh
NOVA_GENERATE_VIDEO_EXAMPLES=1 npm run test:e2e -- tests/e2e/video/video.spec.ts
```

The regeneration command needs Electron's H.264 and VP8 MediaRecorder encoders;
normal playback does not require recording support. All examples are synthetic
and may be redistributed with Nova Imagery.

## Inspection and display edits

**View → Eyedropper** samples HEX/RGBA from the displayed frame, accounting for
rotation, reflection, zoom, and color adjustments. Click the frame to pin a color;
click again to resume sampling. **Copy HEX** copies the selected RGB color.

**Zoom** provides Zoom In, Zoom Out, and Fit. Wheel zoom anchors to the pointer;
drag to pan while the eyedropper is off. The bottom-right percentage behaves like
image windows: fit is 100%, and that readout fades after a zoom change.

**Transform → Rotate/Flip** changes the displayed picture while keeping controls
upright. **Tools → Adjust** previews brightness, contrast, saturation, opacity,
and grayscale/sepia/invert effects. These edits do not alter the encoded movie.
**History → Undo/Redo** and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, or Ctrl+Y restore viewing
edits independently per video. Histories last for the session; display settings
and navigation are saved in workspaces. Playback position remains separate.

**Tools → Capture Frame** pauses playback and opens a PNG of the complete current
frame with display rotation, reflections, and filters applied. Zoom and pan are
not baked into the capture. The PNG has the source timestamp in its title and
provides ordinary image editing tools, including drawing, erasing, cropping, and
resizing. Video display tools do not provide timeline editing or transcoding.
