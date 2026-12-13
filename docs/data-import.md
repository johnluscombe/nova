# Data Import

For parser architecture, file structures, and implementation details, see the
[developer format guide](formats/numeric-import.md).

The built-in Raster plugin can open raw binary data, NumPy arrays, MATLAB numeric
variables, generic HDF5 datasets, and CSV tables. Use **Home → Add Image** or drag
files into an open workspace. Nova Imagery opens **Data Import** when interpretation is
required. Installed native product readers take precedence, and existing ENVI
header/data pairs continue opening through ENVI.

Choose the source array and layout, select **Preview**, check the leading source
values, and then select **Open Data**. Cancel stops the inspection or preview and
creates no image window. The header and buttons remain fixed while the dialog
body scrolls.

## Sources

| Source                                      | Interpretation                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `.bin`, `.raw`, `.dat` without ENVI headers | Rows, columns, bands, BSQ/BIL/BIP order, sample type, byte order, and header offset                          |
| `.npy`                                      | Shape and type from the array header; read-only memory mapping                                               |
| `.npz`                                      | Searchable array selection; numeric arrays only, with pickle/object loading disabled                         |
| `.mat`                                      | Dense numeric variables from classic MAT files, including v4 and compressed v5, and MATLAB v7.3 HDF5 storage |
| `.h5`, `.hdf5`, `.hdf`                      | Searchable local numeric HDF5 dataset paths, with windowed reads                                             |
| `.csv`                                      | Separator, header rows, real/complex parsing, numeric matrix or named value/coordinate columns               |

Raw layouts must account for the entire file, including the header offset. The
importer does not infer unknown binary formats from their extension. Numeric
CSV column imports may ignore unrelated text columns; matrix imports require
numeric cells. Empty numeric CSV cells become unavailable samples. Set header
and separator controls explicitly when auto-detection is unsuitable, then use
**Read CSV settings** to update the layout and column choices.

## Dimensions, slices, and coordinates

Choose distinct source dimensions for image rows and columns. Select an index
for each other dimension. A virtual dimension supplies one row or column for
vectors or scalar data. Dimensions are zero-based in the dialog. Raw layout
controls supply the initial row/column mapping, which can then be adjusted.

The first additional dimension with 2–4096 entries becomes a slice selector in
Metadata. Other dimensions remain at their configured indices. To change a fixed
index or a larger dimension, import the source again with different settings.

Each import displays one numerical plane. One-dimensional data opens as a
one-row image; the existing Slice tool opens its line graph. RGB composition is
not inferred from arbitrary array dimensions.

Axes default to pixel indices. Enter labels, units, origins, and nonzero spacings
for regular coordinates, or select matching coordinate vectors from the same
NPZ/MAT/HDF5 source. CSV column layout can use a separate numeric coordinate
column. Exact vectors may be nonuniform and are limited to 32,768 finite values.
No physical units or calibration are inferred from an arbitrary array.

Real arrays retain their signed values. Complex arrays initially show amplitude;
Scaling offers the existing real, imaginary, phase, and power representations.
The dialog preview uses a bounded sampled stretch, while its value table shows
original leading samples. Statistics and other analysis tools follow the
selected source plane and scaling.

## Persistence and saving

The original source is read-only. Its configuration is embedded in the workspace,
including the selected dataset, dimension mapping, fixed indices, and coordinate
choices. Small `.novaarray` descriptors are disposable files under the profile's
`imports/data` directory. Reopening a workspace recreates a missing descriptor
from the saved configuration and does not ask the import questions again.
Keep the original source files available: a workspace does not embed their data.
Changed source dimensions require a fresh import.

Export offers a visual raster export; it does not copy an internal descriptor as
though it were the original source. Numerical Export writes source quantities
as NPZ or CSV using the existing export controls. Raw Metadata includes the
stored interpretation, dataset descriptions, and selected HDF5 attributes where
applicable.

## Limits

NPY and HDF5 use mapped or windowed source access. NPZ selections and classic
MAT variables are materialized in memory, with a conservative 512 MiB allocation
limit per selected array. CSV imports are limited to 256 MiB and four million
cells. Dataset listings are bounded to 2000 entries.

Object/string arrays, MATLAB cells/structs/sparse variables, and generic HDF5
compound/reference datasets are not displayed as numeric images. MATLAB v7.3
real/imaginary compound storage is handled as complex data. HDF5 external/soft
links, virtual datasets, and externally stored datasets are rejected. Integer
samples outside ±2^53 are rejected when read rather than silently rounded in
JavaScript readouts.

The bundled Python runtime includes NumPy, SciPy, h5py, Pillow, and Rasterio.
Custom Raster interpreters must install the scientific backend requirements.
[Examples](../examples/data/numeric/README.md) cover each source family.

## Shared source reading

Scientific container discovery and numerical plane access live in the standalone
`scientific-io-arrays` package. Nova retains this dialog, saved interpretation
descriptors, preview PNG generation and source selection presentation. The
built-in Raster requirements download pinned GitHub release wheels during setup.
Packaged Nova includes the installed dependencies in its private Python runtime;
users do not need a separate scientific-io checkout.
