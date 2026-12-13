# Troubleshooting

Resolve unavailable tools, missing files, reader errors, and unexpected measurements.

## A tool is disabled or a tab is missing

Activate an image window first. The shared Image tab appears. Sources with specialized processing also get a family tab. Some tools require a preview, source-reading support, or particular scientific metadata. Wait for any current operation to finish.

If Scientific Imagery settings are missing, check the plugin discovery notice. Fix the plugin installation or configuration and restart Nova Imagery.

## A source or metadata file will not reopen

Check that the original path is still accessible and that external drives or network locations are connected. Workspaces contain references to original files. A missing JSON sidecar affects its attachment rather than the image itself.

For ZIP imports, Nova Imagery reopens the extracted application-data copy. Removing that copy can break the workspace's reference even if you kept the original archive. Add the image again from an available location if necessary.

## Python or scientific reader errors

With parameters.python set to auto, installed Nova Imagery uses its private runtime. If it is missing or damaged, reinstall Nova Imagery. For an explicit custom interpreter, confirm that it works and has both plugins’ requirements installed. Existing user plugin overrides may still point to a custom environment. Restart Nova Imagery after editing plugin configuration.

Check that a NITF contains SICD or SIDD metadata and that the specific product is supported. Long scientific operations have a two-minute worker timeout. Try a smaller formation grid or aperture if a formation operation exceeds it. Standard PNG, JPEG, and SVG readers remain usable when scientific setup is unavailable.

## Values differ from what you expected

- Check the selected scaling quantity and units. Amplitude, power, logarithmic power, and calibrated radar quantities are different measurements.
- Check whether the readout is a source value or preview luminance.
- Check whether a polygon is active and whether the statistics are sampled.
- Check the selected coordinate source. Axes label positions; they do not resample the image.
- For a visual export, check its clipping limits and color palette. A rendered image is not the same as native scientific data.

## Reporting a problem

Open About to find the Nova Imagery version. Record your operating system, image format, the steps that caused the problem, and the exact error message. If possible, reproduce it with a small shareable sample. Avoid sharing sensitive imagery or metadata in a public report.
