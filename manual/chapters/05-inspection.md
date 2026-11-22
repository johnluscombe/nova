# Inspecting images

Read metadata, coordinates, pixel values, and percentile statistics.

## Metadata and coordinates

Activate an image and open its contextual Image or Scientific Imagery tab. View → Metadata shows format details, dimensions, reader information, and attached JSON files. View → Axes adds coordinate ticks around the fitted image.

Ordinary images use pixel coordinates. Supported scientific images can provide physical coordinates from embedded metadata. Recognized JSON axis definitions can supply coordinates or explicitly override embedded axes. Choose the coordinate source in Metadata; attaching a file alone does not force an override.

Changing axes changes coordinate labels, not image samples or polygon geometry. SICD distances are offsets in the image plane, not a map projection or absolute ground ranges.

## Pixel Values

Choose View → Pixel Values, then hover over the image. The readout shows zero-based row and column and the value under the pointer. Source-capable readers return original source quantities; preview-only readers report preview luminance.

Scientific values follow the selected scaling mode. Undefined phase, logarithms of zero, and invalid samples are unavailable. A fitted preview can be smaller than the source; Nova maps pointer positions back to the source grid.

## Statistics

Choose View → Statistics to show the available percentile values. The label identifies the quantity being measured. With a closed polygon, the panel shows that region; Clear Region restores whole-image statistics.

Large images and regions may be sampled. Read the sample count and sampled indicator before comparing results. Settings → General → Image statistics controls which percentiles are displayed, from 0 through 100.
