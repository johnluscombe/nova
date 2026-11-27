# Inspecting images

Read metadata, coordinates, pixel values, and percentile statistics.

## Metadata and coordinates

Activate an image and open its contextual Image or product-family tab. View → Metadata shows format details, dimensions, reader information, and attached JSON files. View → Axes adds coordinate ticks around the fitted image.

Ordinary images use pixel coordinates. Supported scientific images can provide physical coordinates from embedded metadata. Recognized JSON axis definitions can supply coordinates or explicitly override embedded axes. Choose the coordinate source in Metadata; attaching a file alone does not force an override.

Changing axes changes coordinate labels, not image samples or polygon geometry. SICD distances are offsets in the image plane, not a map projection or absolute ground ranges.

## GeoTIFF coordinates and bands

GeoTIFF images open through Raster. In **View → Metadata**, use **GeoTIFF band**
to choose a band. Each image window keeps its own selection, which is saved in
the scenario. Band changes reset the image's color scale and recalculate any
selected polygon. Existing slice graphs keep the band they were created from.

Metadata shows the CRS, affine transform, bounds, NoData value, and selected band.
View → Axes shows Easting/Northing in meters for supported unrotated projected
grids, or Longitude/Latitude in degrees for geographic grids. Coordinates are at
pixel centers. Rotated grids use pixel axes; their transform remains in Metadata.
Nova does not reproject the image or display a geographic map.

NoData and masked samples are excluded from statistics and appear as unavailable
values or gaps in source readouts. Band scale and offset are reported in Metadata;
measurements use stored source samples. Local Cloud Optimized GeoTIFFs are
supported. The initial GeoTIFF display uses one real-valued band at a time, rather
than an RGB composite; complex and 64-bit integer bands are not supported.

Packaged Nova includes the Rasterio dependencies needed for GeoTIFF. Crops
retain all bands and georeferencing; visual exports render the selected band.

## Pixel Values

Choose View → Pixel Values, then hover over the image. The readout shows zero-based row and column and the value under the pointer. Source-capable readers return original source quantities; preview-only readers report preview luminance.

For linked scientific images, Pixel Values enables or disables inspection for
the whole ready linked group. Hovering one image shows each image's own value
at the corresponding relative pixel-center position. Row/column indices can
differ when image dimensions differ. Each readout uses its image's selected
band, scaling, and quantity; positions are not geographically registered.
Leaving the image clears the linked readouts. Unlinked images remain independent;
ordinary-image and video eyedroppers retain their existing behavior.

Scientific values follow the selected scaling mode. Undefined phase, logarithms of zero, and invalid samples are unavailable. A fitted preview can be smaller than the source; Nova maps pointer positions back to the source grid.

## Statistics

Choose View → Statistics to show the available percentile values. The label identifies the quantity being measured. With a closed polygon, the panel shows that region; Clear Region restores whole-image statistics.

Large images and regions may be sampled. Read the sample count and sampled indicator before comparing results. Settings → General → Image statistics controls which percentiles are displayed, from 0 through 100.
