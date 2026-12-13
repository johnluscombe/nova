# Numeric data examples

All files are small, synthetic, and redistributable. They contain no real
acquisitions. Open them through the built-in **Data Import** dialog.

| File               | Settings or purpose                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `matrix.npy`       | 4 × 6 integer matrix; use detected dimensions                                             |
| `complex-cube.npy` | 2 × 4 × 6 complex samples; dimensions 1/2 form an image and dimension 0 selects the plane |
| `arrays.npz`       | Select `values`; optional `x` vector supplies column coordinates                          |
| `classic.mat`      | Compressed classic MATLAB numeric variables                                               |
| `v4.mat`           | MATLAB v4 numeric matrix                                                                  |
| `v73.mat`          | Synthetic MATLAB v7.3-style HDF5 real/complex storage with reversed storage dimensions    |
| `datasets.h5`      | Select `/science/cube`; optional `/coordinates/x` and `/coordinates/y` vectors            |
| `matrix.csv`       | Numeric matrix, comma separator, zero header rows                                         |
| `columns.csv`      | One header row; column layout with value `value` and coordinate `time`                    |
| `complex.csv`      | Numeric matrix parsed as `complex128`                                                     |
| `big-endian.bin`   | 4 rows, 6 columns, 1 band, int16, big endian, 16-byte header                              |
| `bip.raw`          | 4 rows, 6 columns, 2 bands, float32, little endian, BIP, no header                        |

The base matrix contains 0 through 23; row 2, column 3 is 15. Cube plane 1 adds
100, and complex samples have imaginary component 2. The v7.3 fixture demonstrates
reader layout handling rather than representing a complete MATLAB application
workspace.

Regenerate in the configured Raster environment:

```sh
python examples/data/numeric/generate-numeric.py
```

The generator uses NumPy, SciPy, and h5py and runs without downloads.
See [Data Import](../../../docs/data-import.md) for supported controls and limits.
