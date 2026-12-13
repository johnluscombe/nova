# Getting started

Open your first workspace, add imagery, and find your way around Nova Imagery.

![Nova Imagery workspace with a terrain raster, metadata, and statistics panels](../../docs/images/nova-workspace.png)

_An image workspace with Metadata and Statistics open._

## Your first workspace

Nova Imagery is a desktop workspace for viewing images, inspecting source values, and analyzing radar imagery. A workspace keeps track of the images you are working with and how their windows are arranged.

1. Launch Nova Imagery. An untitled workspace is ready immediately; there is no need to create a file first.
2. Choose Image → Add Image and select one or more files. PNG, JPEG, and SVG are useful starting points; scientific products need the runtime described in [Scientific imagery](08-scientific-imagery.md).
3. Click an image window to make it active. A shared Image tab appears in the ribbon.
4. Choose Image → View → Metadata to inspect the active image. Scientific imagery also has an Analysis tab, with Statistics, Histogram, regions, slices, and measurements.
5. Move and resize the image windows. Choose Home → Workspace → Save (Ctrl/Cmd+S) to select a name and location for the .nova file. Subsequent layout changes autosave.

## Find the right tool

| Location                | What you can do                                                     |
| ----------------------- | ------------------------------------------------------------------- |
| Home → Workspace        | Start, open, and save workspaces.                                   |
| Home → Image            | Add images or export the active image to another file.              |
| Active image tab → View | Show metadata, axes, and pixel values.                              |
| Active image tab → Edit | Change scaling or color scale, or crop an image.                    |
| Active image tab → Data | Attach JSON metadata or export numerical data.                      |
| Analysis → Statistics   | Show statistics or histograms.                                      |
| Analysis → Regions      | Draw, manage, or clear polygons.                                    |
| Analysis → Explore      | Take slices or measure distance, angle, and area.                   |
| Image / Analysis → Zoom | Zoom in, zoom out, or fit the image.                                |
| Settings / Help groups  | Set preferences, open this manual, or check Nova Imagery's version. |

> **Keep in mind**
>
> Tools depend on the active image and its reader. A disabled control usually means that the current image does not support that operation, or that processing is still running.

## Using this manual

Choose a chapter in the contents or search for a tool, format, or task. The manual is bundled with Nova Imagery and works without an internet connection. You can keep it open alongside the workspace. Opening Help again brings the same manual window to the front.
