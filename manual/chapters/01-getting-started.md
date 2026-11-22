# Getting started

Open your first scenario, add imagery, and find your way around Nova.

![Nova workspace with a radar image, metadata, and statistics panels](../../docs/images/nova-workspace.png)

_An image workspace with Metadata and Statistics open._

## Your first workspace

Nova is a desktop workspace for viewing images, inspecting source values, and analyzing radar imagery. A scenario keeps track of the images you are working with and how their windows are arranged.

1. On the Home tab, choose Scenario → New. Choose a name and location for the .scenario file.
2. Choose Image → Add Image and select one or more files. PNG, JPEG, and SVG are useful starting points; scientific products need the runtime described in [Scientific imagery](08-scientific-imagery.md).
3. Click an image window to make it active. A contextual Image or Scientific Imagery tab appears in the ribbon.
4. Open that tab and choose View → Metadata or Statistics to inspect the active image.
5. Move and resize the image windows. Nova saves their layout automatically.

## Find the right tool

| Location                              | What you can do                                                  |
| ------------------------------------- | ---------------------------------------------------------------- |
| Home → Scenario                       | Create, open, and close scenarios.                               |
| Home → Image                          | Add images or save the active image to another file.             |
| Image / Scientific Imagery → View     | Show metadata, axes, pixel values, and statistics.               |
| Image / Scientific Imagery → Edit     | Change scaling or color scale, or crop an image.                 |
| Image / Scientific Imagery → Data     | Attach JSON metadata; create scientific products when supported. |
| Image / Scientific Imagery → Analysis | Draw a polygon, clear a region, or take a slice.                 |
| Settings / Help groups                | Set preferences, open this manual, or check Nova's version.      |

> **Keep in mind**
>
> Tools depend on the active image and its reader. A disabled control usually means that the current image does not support that operation, or that processing is still running.

## Using this manual

Choose a chapter in the contents or search for a tool, format, or task. The manual is bundled with Nova and works without an internet connection. You can keep it open alongside the workspace. Opening Help again brings the same manual window to the front.
