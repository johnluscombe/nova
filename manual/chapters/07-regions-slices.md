# Polygon regions and slices

Measure a selected area or plot a row or column through an image.

## Draw a polygon

Pixels whose centers lie inside or on the boundary contribute to the region. Transparent and nonfinite samples are excluded. Large source regions are sampled with a shared row/column stride; preview-only regions use bounded preview samples. Scaling changes recalculate a selected region.

1. Choose Analysis → Regions → Polygon.
2. Click inside the image to place at least three vertices.
3. Close the polygon by clicking its first vertex, double-clicking, or pressing Enter.
4. Read the regional values in Statistics. Use Analysis → Regions → Clear Region to return to whole-image statistics.

- Backspace or Delete removes the last draft vertex. Escape cancels the draft.
- Polygons must have 3–256 vertices, nonzero area, and no crossing edges.
- Each closed polygon is saved with a default name such as Polygon 1. Drawing another keeps earlier polygons in the image's library.
- Choose **Analysis → Regions → Polygons** to rename, select, or delete saved polygons. Edit a name and click its checkmark to save it. Names must be unique within the image and contain 1–80 characters.
- Selecting a polygon shows its outline and recalculates Statistics using the current scaling and band. Only the selected polygon contributes to Statistics.
- **Clear Region** returns to whole-image statistics without deleting saved polygons. Deleting the selected polygon also clears its selection.
- Each image window stores up to 256 named polygons in the workspace, including the current selection. Reopening restores their names and source-pixel vertices; statistics are recalculated. Closing the image window removes its library from the workspace.
- Unfinished drafts are temporary. Polygons belong to the source pixel grid; replacing pixels or switching to a band with different dimensions clears that window's saved polygons.

## Take a slice

Arrow keys move the selected row or column; hold Shift for larger steps. Source-capable readers use original samples. Other readers plot preview luminance, identified by the graph's value label.

A slice graph opens in its own widget and can be moved or closed independently. Supported scientific graphs can change scaling independently of the source image. Graph windows are temporary and are not restored with the workspace.

1. Choose Analysis → Explore → Slice.
2. Use the strip at the left to select a horizontal row, or the strip below the image to select a vertical column.
3. Adjust the selection using the strip controls and open its graph.

## Slices from linked images

Link two or more scientific image windows and enable **Analysis → Explore → Slice**.
Hover or focus a row/column selector to preview the slice on all linked analysis
images. Different image dimensions use the same relative pixel-center position;
this does not geographically register products. Moving away or pressing Escape
clears the preview. Ordinary images, videos, and graphs are excluded.

Opening a slice creates one graph with a colored trace and legend entry for each
ready linked image, including its name, row/column, value quantity, and sample
count. Source-capable readers use original values; preview-only readers retain
their explicit luminance labels. Matching source axes share their coordinates;
different axis quantities or units use relative horizontal positions marked as
percentages. Different value quantities are identified in the legend.

If every source supports a common scaling mode, the graph's Scaling control
updates all traces together. Graphs capture the linked group at creation;
unlinking or closing a source does not remove an existing trace. Slice graphs
remain temporary and are not saved with the workspace.

## Polygons on linked images

With scientific image windows linked, drawing a polygon in one window previews
its vertices and unfinished edge in the others. Backspace and Escape update or
cancel the shared preview. The Polygon toggle enables or disables drawing on
all ready linked scientific images. Any linked image can continue the shared
draft. Closing it or pressing Escape exits polygon mode across the group.

Closing the polygon saves a named copy in every ready linked analysis image,
mapping vertices relative to each image's width and height. Each image computes
statistics from its own samples and current scaling/band. Statistics panes also
show a **Linked region statistics** table with each image's percentiles,
quantity, sample count, and any reader error. Relative coordinates do not
geographically register products or make different quantities equivalent.

Selecting a saved polygon applies it to the current linked group. **Clear Region**
deselects matching linked copies without deleting them. Renaming or deleting a
saved polygon affects matching copies in the current linked group; unlinked
images keep their independent copies. Names, source-grid vertices, shared
identities, and active selections survive workspace reopening. Drafts remain
temporary. Ordinary images, videos, and diagnostic plots are excluded.
