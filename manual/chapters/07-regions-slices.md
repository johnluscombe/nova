# Polygon regions and slices

Measure a selected area or plot a row or column through an image.

## Draw a polygon

Pixels whose centers lie inside or on the boundary contribute to the region. Transparent and nonfinite samples are excluded. Large source regions are sampled with a shared row/column stride; preview-only regions use bounded preview samples. Scaling changes recalculate a selected region.

1. Choose Analysis → Polygon on the active image's contextual tab.
2. Click inside the image to place at least three vertices.
3. Close the polygon by clicking its first vertex, double-clicking, or pressing Enter.
4. Read the regional values in Statistics. Use Analysis → Clear Region to return to whole-image statistics.

- Backspace or Delete removes the last draft vertex. Escape cancels the draft.
- Polygons must have 3–256 vertices, nonzero area, and no crossing edges.
- Each closed polygon is saved with a default name such as Polygon 1. Drawing another keeps earlier polygons in the image's library.
- Choose **Analysis → Polygons** to rename, select, or delete saved polygons. Edit a name and click its checkmark to save it. Names must be unique within the image and contain 1–80 characters.
- Selecting a polygon shows its outline and recalculates Statistics using the current scaling and band. Only the selected polygon contributes to Statistics.
- **Clear Region** returns to whole-image statistics without deleting saved polygons. Deleting the selected polygon also clears its selection.
- Each image window stores up to 256 named polygons in the scenario, including the current selection. Reopening restores their names and source-pixel vertices; statistics are recalculated. Closing the image window removes its library from the scenario.
- Unfinished drafts are temporary. Polygons belong to the source pixel grid; replacing pixels or switching to a band with different dimensions clears that window's saved polygons.

## Take a slice

Arrow keys move the selected row or column; hold Shift for larger steps. Source-capable readers use original samples. Other readers plot preview luminance, identified by the graph's value label.

A slice graph opens in its own widget and can be moved or closed independently. Supported scientific graphs can change scaling independently of the source image. Graph windows are temporary and are not restored with the scenario.

1. Choose Analysis → Slice.
2. Use the strip at the left to select a horizontal row, or the strip below the image to select a vertical column.
3. Adjust the selection using the strip controls and open its graph.
