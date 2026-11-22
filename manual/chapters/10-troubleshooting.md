# Troubleshooting

Resolve unavailable tools, missing files, reader errors, and unexpected measurements.

## A tool is disabled or a tab is missing

Activate an image window first. The Image or Scientific Imagery tab appears according to that window's reader. Some tools require a preview, source-reading support, or particular scientific metadata. Wait for any current operation to finish.

If Scientific Imagery settings are missing, check the plugin discovery notice. Fix the plugin installation or configuration and restart Nova.

## A source or metadata file will not reopen

Check that the original path is still accessible and that external drives or network locations are connected. Scenarios contain references to original files. A missing JSON sidecar affects its attachment rather than the image itself.

For ZIP imports, Nova reopens the extracted application-data copy. Removing that copy can break the scenario's reference even if you kept the original archive. Add the image again from an available location if necessary.

## Python or scientific reader errors

Confirm that parameters.python points to a working interpreter, that you installed the requirements into that same environment, and that the complete plugin folder is present. Restart Nova after editing plugin configuration.

Check that a NITF contains SICD or SIDD metadata and that the specific product is supported. Long scientific operations have a two-minute worker timeout. Try a smaller formation grid or aperture if a formation operation exceeds it. Standard PNG, JPEG, and SVG readers remain usable when scientific setup is unavailable.

## Values differ from what you expected

- Check the selected scaling quantity and units. Amplitude, power, logarithmic power, and calibrated radar quantities are different measurements.
- Check whether the readout is a source value or preview luminance.
- Check whether a polygon is active and whether the statistics are sampled.
- Check the selected coordinate source. Axes label positions; they do not resample the image.
- For a visual export, check its clipping limits and color palette. A rendered image is not the same as native scientific data.

## Reporting a problem

Open About to find the Nova version. Record your operating system, image format, the steps that caused the problem, and the exact error message. If possible, reproduce it with a small shareable sample. Avoid sharing sensitive imagery or metadata in a public report.
