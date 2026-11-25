# Sentinel-1 SAFE products

The bundled Scientific Imagery plugin opens Sentinel-1 Level-1 **GRD** and
**SLC** products through `manifest.safe`. Choose that file with Add Image, drop
the containing `.SAFE` folder, or import a ZIP containing the product. ZIP
imports retain the manifest, measurement TIFFs, and XML annotations as a durable
application-data copy. They open one product window rather than separate,
unannotated TIFF windows. Keep an unzipped product's complete directory in place
when saving scenarios: the scenario stores its manifest path.

Opening an individual measurement TIFF still uses Raster. Open the manifest to
retain Sentinel-1 annotations and measurement choices.

## Measurement selection and values

In **Scientific Imagery → View → Metadata**, choose **Sentinel-1 measurement**.
Entries identify the swath and polarization (VV/VH/HH/HV), with a stable numeric
selection. Each widget and slice graph retains its own source measurement;
scenario restoration reopens the saved measurement and scaling.

Switching measurements starts with its default amplitude display and resets the
custom color scale. Regions recalculate when dimensions match. When the grid
dimensions change, the prior polygon is cleared instead of being applied to an
incompatible grid. Existing slice graphs retain their original measurement.

- **GRD:** raw detected amplitude/DN, with a bounded percentile-stretched preview.
  Source pixel values, slices, and polygon statistics use the stored samples.
- **SLC:** complex source samples with amplitude, real, imaginary, phase, power,
  log power, and relative power. Annotated TOPSAR first/last-valid-sample bounds
  exclude burst padding. Bursts remain in their original arrangement.

Calibration and thermal-noise LUTs are retained in ZIP imports but **not applied**.
Values are explicitly labeled uncalibrated. Sigma-zero, beta-zero, gamma-zero,
and RCS calibration modes are not offered for SAFE. Zero or invalid phase and
masked source samples appear as unavailable values or graph gaps.

## Metadata, coordinates, and export

Metadata includes mission, product type, selected measurement, swath,
polarization, acquisition times, orbit information, sample spacing, and the
annotation's geolocation-grid count and latitude/longitude ranges.

Axes remain source pixels. The geolocation grid is not an independent affine
row/column mapping; Nova does not pretend that it supplies a projected image.
There is no terrain correction, geocoding, reprojection, debursting, or swath
mosaicking in this reader.

**Save** exports the selected measurement as a visual raster with the current
scaling and color mapping. Native SAFE copying and cropping are disabled:
copying just `manifest.safe`, or cropping a TIFF without regenerating the product
annotations, would not create a valid SAFE product. Preserve original products
by copying their complete directories outside Nova.

## Runtime and implementation

Install the updated Scientific Imagery requirements into its configured Python
environment. SAFE uses Rasterio/NumPy for windowed TIFF access and lxml for XML.
User overrides need the complete Scientific Imagery and sibling Raster plugin
folders, including `backend/readers/sentinel1.py` and
`raster/backend/readers/geotiff.py`.

Manifest references are resolved within the product directory. Remote paths,
escaping references, DTD/entity declarations, oversized XML, invalid dimensions,
and inconsistent burst masks are rejected. Measurement choices are ordered by
source path so reopening an unchanged product preserves selection. Previews
retain the existing 1600-pixel maximum edge and bounded source sampling.

Level-0 RAW, Level-2 OCN, ETAD, other missions' SAFE products, and partial products
missing required annotations are not supported. A malformed or unsupported
product reports a reader error without opening detached measurements as if they
were complete scientific products.

Run `python examples/data/sentinel1/generate-sentinel1.py` to regenerate the small synthetic
GRD/SLC demonstrations. These are minimal SAFE-layout fixtures for Nova, not
ESA-certified products or real acquisitions.

Format references: [Copernicus Sentinel-1 products](https://sentiwiki.copernicus.eu/web/s1-products)
and [GDAL's SAFE format documentation](https://gdal.org/en/stable/drivers/raster/safe.html).
