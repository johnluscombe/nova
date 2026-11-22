# Scaling, colors, crops, and export

Adjust the display, create a cropped product, and save an image.

## Scaling and color scale

Edit → Scaling selects the scientific quantity used for the active image or supported slice graph. Depending on the source, choices can include amplitude, real, imaginary, phase, linear or logarithmic power, relative power, and calibrated radar quantities. Calibrated choices require suitable source metadata.

Edit → Color Scale sets clipping limits and a palette. Choose a preset or edit individual color stops. Colors run from maximum at the top to minimum at the bottom. Apply updates that image; Cancel keeps its previous scale, and Reset removes its custom color scale.

For preview luminance, limits use 0–255. For source-capable readers they use the selected quantity's units. Blank source limits use automatic percentile clipping. A color scale changes display mapping; changing scientific scaling changes the quantity used by inspection and statistics.

> **Keep in mind**
>
> Uncalibrated logarithmic power is not dBsm. Relative power uses a sampled peak reference. Read the quantity and units rather than treating every logarithmic value as calibrated radar cross section.

## Crop an image

A crop creates a separate file and keeps the original source intact. Source-capable readers crop original pixels; scientific crops retain the supported product metadata. Crop availability depends on the reader.

1. Activate a supported image and choose Edit → Crop.
2. Drag a rectangle over the image. Adjust the selection before confirming it.
3. Confirm the crop to create another image window, or cancel to leave the source as it was.

## Save an image

Available formats depend on the source and reader. Visual raster exports apply the selected display scaling and color mapping. Native scientific saves preserve scientific data rather than baking a display palette into source samples. Saving an image does not replace scenario autosaving.

1. Activate the image to export.
2. Choose Home → Image → Save.
3. Choose an offered output format and destination. Confirm any overwrite prompt.
