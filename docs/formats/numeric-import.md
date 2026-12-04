# Configured numeric sources: raw, NumPy, MATLAB, HDF5, CSV

## Why these sources require interpretation

An array is not automatically an image. It can have arbitrary dimensions, contain
multiple variables, use an unknown binary layout, or lack coordinate units.
The importer asks for an explicit numerical plane rather than inferring RGB,
radar geometry, or physical calibration from a filename.

```mermaid
flowchart LR
    Source["Original read-only source"] --> Inspect["inspect_source: dataset inventory"]
    Inspect --> Dialog["Data Import: layout / plane / coordinates"]
    Dialog --> Preview["preview_source: validate selected interpretation"]
    Preview --> Descriptor[".novaarray JSON descriptor"]
    Descriptor --> Reader["ArrayReader"]
    Reader --> Plane["Selected numerical plane + optional slice selector"]
```

[`DataImporter`](../../src-electron/data-import.ts) owns active request IDs,
inspection/preview cancellation, validation, and descriptor creation. Headerless
`.bin/.raw/.dat` are candidates for the dialog; matching ENVI headers keep them
on the ENVI path. Specialized family readers retain priority for recognized
products rather than treating every mission HDF5 file as arbitrary data.

The plugin-owned [`data_import_worker.py`](../../src-electron/electron-assets/plugins/raster/backend/data_import_worker.py)
serves inspection/preview requests. The source parsers are in
[`sources.py`](../../src-electron/electron-assets/plugins/raster/backend/data_import/sources.py);
configuration, plane extraction, and coordinates are in
[`reader.py`](../../src-electron/electron-assets/plugins/raster/backend/data_import/reader.py).
The renderer is [`DataImportDialog.vue`](../../src/components/data-import/DataImportDialog.vue),
with serializable contracts in [`data-import.ts`](../../src/types/data-import.ts).

## Storage and parser responsibilities

| Source       | On-disk contents                                                       | Actual reading path                                                                                |
| ------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Raw binary   | Untyped byte sequence; shape/type/order are external knowledge         | Validate configured dtype, byte order, shape and header offset; read-only NumPy memmap             |
| NPY          | Array header with dtype, shape, and storage order, followed by samples | `np.load(..., mmap_mode="r", allow_pickle=False)`                                                  |
| NPZ          | ZIP entries containing named NPY arrays                                | Inspect NPY headers without fully loading arrays, then materialize only the selected numeric array |
| Classic MAT  | MATLAB variables and type/shape records, potentially compressed        | SciPy `whosmat()` inventory and selected-variable `loadmat()`                                      |
| MATLAB v7.3  | HDF5 variables, potentially paired real/imaginary storage              | h5py, MATLAB dimension-order handling, explicit complex decoding                                   |
| Generic HDF5 | Groups/datasets/attributes, chunks and optional compression            | Safe local dataset lookup, selected window reads through h5py                                      |
| CSV          | Text records with separators, headers, and numeric cells/columns       | Explicit/auto CSV settings, bounded parse into a numeric matrix or selected columns                |

For raw data, layout must account for the entire source:

```text
file_bytes = header_offset + product(configured_shape) * dtype.itemsize
```

BSQ/BIL/BIP controls establish initial dimension order. The original source is
not rewritten or auto-detected as an undocumented vendor format.

`numeric()` permits dense boolean/integer/unsigned/float/complex arrays, excluding
object, string, and arbitrary structured arrays. NPY/NPZ never enable pickle.
NPZ inspection bounds entry count, rejects duplicate names, and checks both entry
size and implied array allocation before loading the selected entry. Classic MAT
supports dense numeric variables, not structs, cells, or sparse matrices. MATLAB
v7.3's explicit real/imaginary compound is a handled exception to the generic
structured-array rejection; its stored dimension order is reversed into the
logical MATLAB shape.

HDF5 path resolution rejects soft/external links, virtual datasets, and external
storage in accessed datasets. Generic HDF5 compound/reference layouts are not
silently cast to numbers. These source checks are distinct from a mission-specific
reader's metadata rules.

## Plane selection and exact source values

`validate_configuration()` validates source identity, layout, dimension mapping,
indices, and coordinate settings. `ArrayReader` reopens the selected source and
rejects changed dimensions instead of silently accepting an old descriptor.

Row and column axes must be distinct; other source dimensions use fixed indices.
A virtual axis supplies a length-one image dimension for vector/scalar data. The
first remaining source dimension with 2–4096 entries becomes the one-based
Metadata slice selector; other dimensions remain fixed. Read operations map the
requested image rows/columns back to the configured source axes, including MATLAB
storage reversal, rather than transposing merely for presentation.

Real data uses the detected/scalar pipeline; complex arrays expose complex scaling.
Original signed values are retained. Integer-typed samples outside ±2^53 are rejected
when read because the renderer cannot represent them exactly. This is not an
arbitrary-precision guarantee for CSV numeric text parsed as floating point. NoData/nonfinite
and empty numeric CSV cells become unavailable samples according to the source
path. CSV matrix mode requires numeric cells; selected-column mode can ignore
unrelated text columns. Complex CSV parsing must be explicitly configured.

Regular axes use supplied labels, units, origins, and nonzero spacing. Coordinate
vectors can come from supported NPZ/MAT/HDF5 variables or a CSV coordinate column.
Exact finite coordinate tables are limited to 32,768 values and can be nonuniform.
Neither an HDF5 attribute nor a numeric column silently establishes SAR geometry.

## Descriptor persistence and resource limits

A `.novaarray` is a small JSON interpretation descriptor, **not** another copy of
the numerical array. It is stored below the profile's `imports/data` directory.
Workspaces embed the interpretation so a missing descriptor can be recreated;
the original source file must remain accessible. The provider opens descriptors
through `open_descriptor()`, and raw metadata reports interpretation/source
information instead of dumping every sample. A changed source shape requires
re-importing.

NPY/raw and HDF5 support mapped/windowed access. NPZ and classic MAT materialize
the selected array, with a conservative 512 MiB allocation limit. CSV is limited
to 256 MiB and four million cells; inventories are limited to 2000 datasets.
Preview sampling is bounded but is not a guarantee that every source type can
be decoded without a large allocation. Source owners/file handles close after
use, including failed initialization.

A display export bakes the chosen plane/scaling into a raster. Numerical Export
writes NPZ/CSV quantities; neither operation should copy the internal descriptor
as though it were the original acquisition.

## Tests and references

- [Python importer tests](../../tests/unit/python/data-import.test.py),
  [host tests](../../tests/unit/plugins/data-import-host.test.ts),
  [configuration tests](../../tests/unit/image/data-import.test.ts), and
  [GUI tests](../../tests/e2e/plugins/data-import.spec.ts).
- [Synthetic examples](../../examples/data/numeric/README.md) and
  [user workflow](../data-import.md).
- [NumPy format description](https://numpy.org/doc/stable/reference/generated/numpy.lib.format.html).

These are dense numerical-data importers, not general MATLAB execution, an HDF5
editor, or a schema-complete scientific-product decoder.
