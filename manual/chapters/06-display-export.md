# Scaling, colors, crops, and export

Adjust the display, create a cropped product, and export an image.

## Scaling and color scale

Edit → Scaling selects the scientific quantity used for the active image or supported slice graph. Depending on the source, choices can include amplitude, real, imaginary, phase, linear or logarithmic power, relative power, and calibrated radar quantities. Calibrated choices require suitable source metadata.

Edit → Color Scale sets clipping limits and a palette. Choose a preset or edit individual color stops. Colors run from maximum at the top to minimum at the bottom. Apply updates that image; Cancel keeps its previous scale, and Reset removes its custom color scale.

For preview luminance, limits use 0–255. For source-capable readers they use the selected quantity's units. Blank source limits use automatic percentile clipping. A color scale changes display mapping; changing scientific scaling changes the quantity used by inspection and statistics.

> **Keep in mind**
>
> Uncalibrated logarithmic power is not dBsm. Relative power uses a sampled peak reference. Read the quantity and units rather than treating every logarithmic value as calibrated radar cross section.

## Crop an image

A crop creates a separate file and keeps the original source intact. Source-capable readers crop original pixels; scientific crops retain the supported product metadata. Crop availability depends on the reader.

1. Activate a supported image and choose Transform → Crop for standard images, or Edit → Crop for scientific imagery.
2. Drag a rectangle over the image. Adjust the selection before confirming it.
3. Confirm the crop to create another image window, or cancel to leave the source as it was.

## Export an image

Available formats depend on the source and reader. Visual raster exports apply the selected display scaling and color mapping. Native scientific saves preserve scientific data rather than baking a display palette into source samples. Exporting an image does not replace saving the workspace.

1. Activate the image to export.
2. Choose Home → Image → Export.
3. Choose an offered output format and destination. Confirm any overwrite prompt.

## Ordinary image editing

PNG, JPEG, WebP, GIF, BMP, AVIF, ICO, and SVG images use editor controls in the **Image** tab. **Eyedropper**
shows a swatch, HEX, and RGBA (0–255) values. Click the image to pin a color, use
**Copy HEX** to copy it, and click again to resume sampling. Raster samples
come from the original pixels; SVG colors are sampled at the intrinsic rendered
size. Axes and Slice are reserved for scientific/numerical imagery.

**Transform → Rotate → Rotate Left/Right** turns an image 90 degrees; **Transform → Flip → Flip Horizontal/Vertical**
reflects it. Each edit updates the current window and leaves the original file intact.
Raster edits use full-resolution pixels and produce lossless PNGs; SVG edits
remain vector SVGs. Edited images persist with the workspace and can be exported
using **Home → Image → Export**. Crop is also available. Statistics, Color Scale, Attach Metadata, and polygon tools are reserved for scientific/numerical imagery.

The Metadata panel includes format, image type, MIME type, file size, and dimensions
for standard images. All image families also show readable file sizes (kB, MB, GB,
etc., using 1 kB = 1,000 bytes) and filesystem creation/modification timestamps
in UTC. For multi-file scientific products, these describe the opened file or
manifest, rather than the total product size.
Creation time is the local file’s creation date, not a photograph’s capture date;
it is unavailable when the filesystem does not provide it. After an edit, file
details describe the edited working file.

## Image adjustments

For standard raster images and SVGs, choose **Tools → Adjust**, **Tools → Erase**,
or **Transform → Resize** to open the corresponding editing controls:

- **Remove Background:** pick a color (or click the preview) and set tolerance.
  Matching colors anywhere in the image become transparent; this is color-based
  removal rather than automatic subject segmentation.
- **Erase:** drag a source-pixel-sized brush to erase to transparency. Undo Stroke
  removes the latest stroke; Clear Erasing removes the entire mask.
- **Brightness** and **Contrast:** adjust each from −100% to +100%.
- **Recoloring:** choose a tint and strength, retaining luminance detail.
- **Artistic Effects:** Grayscale, Sepia, Invert, or Posterize.
- **Transparency:** set opacity; existing transparent pixels stay transparent.
- **Resize:** set pixel dimensions with an optional aspect-ratio lock, use 0.5×,
  2×, or 4× presets, and choose smooth or nearest-neighbor resampling. Upscaling
  increases dimensions without reconstructing lost detail.

You can switch tools and combine adjustments in one session. The checkerboard
shows transparency. **Reset All** restores the current source; **Cancel** leaves
the image unchanged. **Apply** updates the same window and keeps its display name,
zoom, and link membership. The original file remains untouched. Applied changes
persist with the workspace and export through **Home → Image → Export**.

Adjustments produce a lossless PNG, including when the source is JPEG or SVG.
SVGs rasterize at their intrinsic rendered size (or the chosen resized dimensions);
rotation and flip alone still preserve SVG vectors. Transparent output is best
saved as PNG; JPEG does not support alpha transparency. The adjustment editor
supports sources and outputs up to 64 megapixels and 16,384 pixels per side.

WebP, GIF, BMP, AVIF, and ICO also use the standard editor without Python setup.
Animated inputs open as a still first frame; ICO uses its default selected image.
Editing freezes the result as PNG. Saving an unedited source with its original
extension preserves its source bytes, including animation. WebM videos are not
supported. New-format imports are limited to 128 MB, 64 megapixels, and 16,384 pixels per side.

## Drawing

Choose **Image → Tools → Draw** for **Freehand**, **Line**,
**Rectangle**, and **Ellipse** tools. Drag on the preview to draw. Set stroke width
in source pixels and choose an outline color. Rectangles and ellipses also have
independent **Shape outline** and **Shape fill** switches and a fill color. Settings
affect new marks; existing marks keep their colors and widths.

**Undo Drawing** removes the most recent painted stroke or shape. **Clear Drawing**
removes all drawing in the current session. Erasing removes earlier drawing as
well as source pixels; drawing after erasing paints over those transparent areas.
Undo and clear controls for erasing remain separate. Resize scales drawings with
the image, and Transparency applies to both the image and drawing.

**Cancel** discards the session and **Reset All** clears all unapplied edits.
**Apply** flattens drawing into the edited PNG in the same window, preserving the
original file and display name. Applied shapes are pixels, not independently
editable vector objects.

## Undo and redo

Standard-image windows have **Undo** and **Redo** buttons in **Image → History**.
They restore applied rotation/flip and adjustment edits (including drawing,
erasing, resizing, and background removal) in the same window, preserving its
zoom and link state. Each window has its own history.

Use **Ctrl+Z** on Windows/Linux or **Cmd+Z** on macOS to undo. Redo with
**Ctrl+Shift+Z**, **Cmd+Shift+Z**, or **Ctrl+Y**. In an open editing dialog, the
shortcuts and dialog Undo/Redo buttons affect only that session’s drawing and
adjustments; they do not change the underlying image until Apply. Continuous
slider changes are grouped into one edit, and each drag creates one drawing or
erasing action. Text inputs keep their normal native text undo/redo behavior.

A new edit after undo clears the redo branch. History retains up to 50 actions
per window or dialog and lasts for the current session; reopening a workspace
restores its final image state, without the undo stack. Scientific processing
and crops that open new product windows retain their existing behavior.

For standard images, the ribbon separates **History** (Undo/Redo), **Transform**
(Crop, Resize, Rotate, Flip), and **Tools** (Draw, Erase, Adjust). Rotate and Flip
open menus for their two directions. Resize and Erase open their editor controls
directly; Adjust contains brightness, contrast, recoloring, effects, transparency,
and background removal. Scientific imagery provides Edit controls on Image and a separate Analysis tab.

## Adjustment preview navigation

Image adjustment dialogs open with the entire image centered and fitted to the
available preview area, including tall or wide images. Small images stay at
their native size. The settings column scrolls independently of the canvas.

Use **Zoom In**, **Zoom Out**, or the mouse wheel to inspect details. **Fit**
returns to the complete image; **Actual Size** shows output pixels at native
CSS-pixel size. The percentage is relative to the fitted view. Enable **Pan** to
drag around a zoomed image, or drag with the middle mouse button. Turn Pan off
to resume drawing, erasing, or sampling background colors. Keyboard **+**/**−**
zooms, **Home**/**0** fits, and arrow keys pan a zoomed preview.

Preview navigation is independent of image resizing and edit history. Drawings
and erase strokes remain anchored to source pixels at every zoom level, and
Apply exports the configured output dimensions rather than the visible viewport.

## Numerical export

For scientific images, use **Image → Data → Export Data** and choose **Whole
image…** or **Selected polygon…**. The save dialog offers **compressed NPZ**, **uncompressed NPZ**, and **CSV**.
Uncompressed NPZ uses the filename suffix `.uncompressed.npz` and writes faster
at the cost of larger files. Both NPZ options contain the same values and
metadata. Keep that suffix when choosing uncompressed NPZ. CSV is always uncompressed.
The export uses the current scalar scaling and selected band/measurement, at
original resolution. It does not apply preview sampling, display stretching,
clipping, color scales, zoom, or the linked image's settings. Export applies to
the active source image; standard images, videos, graphs, and diagnostic previews
do not provide this action.

- **NPZ** contains a two-dimensional `values` array of float64 scalars and a
  `metadata` string containing JSON. It can be loaded with `allow_pickle=False`.
- **CSV** starts with two comment lines, including the JSON metadata, then
  `row,column,value`. Records use zero-based original source indices and 17
  significant digits for values. It is a long-form table, not a rendered image.

A selected polygon exports its source-grid bounding box. Pixels outside the
polygon, NoData, transparent samples, and nonfinite values become NaN. Metadata
records source dimensions, row/column offsets, output shape, selected scaling and
band, source metadata/classification when available, and embedded source axes.
Relative power retains the same sampled whole-image peak reference used by the
viewer; the exported pixels themselves are not sampled.

These are scalar quantities matching Pixel Values. To export real or imaginary
components, choose that Scaling mode first. Export does not produce an original
complex-valued array, a new SICD/SIDD, all bands, attached JSON sidecars, or baked
application classification banners. Source axes are retained; attached metadata
axis overrides are not applied to the numerical file.

```python
import json
import numpy as np

with np.load("image-values.npz", allow_pickle=False) as archive:
    values = archive["values"]
    metadata = json.loads(archive["metadata"].item())
    source_row = metadata["row_offset"]  # index represented by values[0, 0]
    source_column = metadata["column_offset"]
```

While an export is running, a floating status control offers **Cancel Export**,
including from other ribbon tabs. Cancellation stops the built-in Python worker,
waits for it to exit, and removes staging data before the status closes. Existing
destinations are preserved when cancellation happens before the final atomic
replacement. Cancel cannot undo an export that has already finished. Closing Nova Imagery
also requests cancellation before its normal save/close guard finishes.

Writes use bounded source tiles and disk staging for large arrays. CSV can be
substantially larger than NPZ. Canceling does not create an export; failures leave
existing destinations unchanged. The input product and its aliases cannot be
selected as an output. The action reports the completed file path or a closeable
error in Nova Imagery. Readers without numerical-export support leave the button disabled.

## Measurements

On a scientific image, choose **Analysis → Explore → Measure**:

- **Distance:** click two endpoints.
- **Angle:** click an endpoint, the vertex, then the other endpoint. The result is the interior angle from 0° to 180°.
- **Area:** click polygon vertices, then press Enter, double-click, or click the first vertex to close. Self-intersecting polygons are rejected.

The overlay shows the result and the selected points. Backspace undoes the last
point; **Clear measurement** starts over, and Escape or **Close measurement**
exits. After completing a measurement, click to begin another one. Measurements
are temporary and clear when you switch image windows or tools.

When both image axes are in meters, measurements use their individual sample
spacing and display meters or square meters. These are measurements in the
image coordinate grid, not terrain-corrected ground distances. Angles also
account for different row and column spacing. Images with missing axes,
geographic degrees, or mixed units use source pixels and square pixels; the
readout explicitly identifies that fallback. Zoom does not change the result.
