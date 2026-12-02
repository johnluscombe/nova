"""Safe numeric array discovery and bounded materialization for import sources."""

from __future__ import annotations

import csv
import math
from pathlib import Path
import zipfile
from typing import Any

import numpy as np

MAX_MATERIALIZED_BYTES = 512 * 1024**2
MAX_CSV_CELLS = 4_000_000
MAX_DATASETS = 2000
NUMERIC_KINDS = "buifc"
MAT_TYPES = {
    "double": "float64",
    "single": "float32",
    "int8": "int8",
    "uint8": "uint8",
    "int16": "int16",
    "uint16": "uint16",
    "int32": "int32",
    "uint32": "uint32",
    "int64": "int64",
    "uint64": "uint64",
    "logical": "bool",
}
RAW_TYPES = {
    "uint8",
    "int8",
    "uint16",
    "int16",
    "uint32",
    "int32",
    "uint64",
    "int64",
    "float16",
    "float32",
    "float64",
    "complex64",
    "complex128",
}


def array_header(stream: Any) -> tuple:
    """Read a bounded NPY header without allocating its declared array.

    Args:
        stream: Binary NPY file or archive-member stream.
    """
    version = np.lib.format.read_magic(stream)
    if version == (1, 0):
        return np.lib.format.read_array_header_1_0(stream)
    if version in ((2, 0), (3, 0)):
        return np.lib.format.read_array_header_2_0(stream)
    raise ValueError("Unsupported NPY header version")


def numeric(dtype: np.dtype) -> bool:
    """Identify dense scalar numeric samples without Python objects.

    Args:
        dtype: Array sample description.
    """
    return (
        dtype.kind in NUMERIC_KINDS
        and not dtype.hasobject
        and dtype.itemsize <= (16 if dtype.kind == "c" else 8)
    )


def dataset_info(
    name: str,
    shape: tuple | list,
    dtype: np.dtype,
    supported: bool | None = None,
) -> dict:
    """Describe one source variable without reading its sample payload.

    Args:
        name: Variable or dataset identifier.
        shape: Logical array dimensions.
        dtype: Source sample description.
        supported: Optional explicit support decision.
    """
    return {
        "name": name,
        "shape": list(shape),
        "dtype": str(dtype),
        "supported": numeric(dtype) if supported is None else supported,
    }


def csv_options(file: Path, config: dict) -> tuple[str, int]:
    """Detect CSV separators and optional leading labels from a small text sample.

    Args:
        file: Selected UTF-8 text source.
        config: Explicit separator and header overrides.
    """
    with file.open(encoding="utf-8-sig") as source:
        sample = source.read(65536)
    delimiter = config.get("delimiter", "auto")
    if delimiter == "auto":
        try:
            delimiter = (
                csv.Sniffer().sniff(sample, delimiters=",;\t | ").delimiter
            )
        except csv.Error:
            delimiter = ","
    if not isinstance(delimiter, str) or len(delimiter) != 1:
        raise ValueError("Choose a single CSV separator")
    header = config.get("headerRows")
    if header is None:
        header = 0
        for index, row in enumerate(
            csv.reader(sample.splitlines(), delimiter=delimiter)
        ):
            if not row or row[0].lstrip().startswith("#"):
                header = index + 1
                continue
            try:
                [complex(value.strip()) for value in row if value.strip()]
                break
            except ValueError:
                header = index + 1
                break
    if type(header) is not int or not 0 <= header <= 10000:
        raise ValueError("CSV header row count must be between 0 and 10000")
    return delimiter, header


def csv_rows(
    file: Path, config: dict, convert: bool = True
) -> tuple[list[list[Any]], str, int]:
    """Parse a bounded, rectangular numeric CSV without guessing image layout.

    Args:
        file: Selected UTF-8 CSV source.
        config: Separator, header, and numeric type choices.
        convert: Validate numeric values; false scans layout and column captions.
    """
    if file.stat().st_size > 256 * 1024**2:
        raise ValueError(
            "CSV imports are limited to 256 MiB; use NPY or HDF5 for larger data"
        )
    delimiter, header = csv_options(file, config)
    result = []
    width = None
    complex_values = config.get("dtype") in ("complex64", "complex128")
    with file.open(encoding="utf-8-sig", newline="") as source:
        for row_number, row in enumerate(
            csv.reader(source, delimiter=delimiter)
        ):
            if (
                row_number < header
                or not row
                or all(not cell.strip() for cell in row)
                or row[0].lstrip().startswith("#")
            ):
                continue
            if width is None:
                width = len(row)
            if len(row) != width:
                raise ValueError(
                    f"CSV row {row_number + 1} has a different column count"
                )
            if (len(result) + 1) * width > MAX_CSV_CELLS:
                raise ValueError("CSV import exceeds 4 million values")
            if not convert:
                result.append(row)
                continue
            selected = None
            if config.get("csvLayout") == "columns":
                selected = {
                    config.get("valueColumn", 0),
                    config.get("xColumn", -1),
                }
            try:
                result.append(
                    [
                        (
                            (
                                complex(cell.strip())
                                if complex_values
                                else float(cell.strip())
                            )
                            if cell.strip()
                            else float("nan")
                        )
                        if selected is None or column in selected
                        else float("nan")
                        for column, cell in enumerate(row)
                    ]
                )
            except ValueError as cause:
                raise ValueError(
                    f"CSV row {row_number + 1} contains nonnumeric data; check header and separator settings"
                ) from cause
    if not result:
        raise ValueError("CSV contains no numeric rows")
    return result, delimiter, header


def inspect_source(source: str, config: dict | None = None) -> dict:
    """Discover numeric datasets while avoiding full NPY and HDF5 sample reads.

    Args:
        source: Original source path.
        config: Optional raw or CSV parsing overrides.
    """
    file = Path(source)
    config = config or {}
    suffix = file.suffix.lower()
    result = {"format": "raw", "datasets": [], "defaults": {}, "notes": []}
    if suffix == ".npy":
        array = np.load(file, mmap_mode="r", allow_pickle=False)
        result.update(
            format="npy",
            datasets=[dataset_info("array", array.shape, array.dtype)],
        )
    elif suffix == ".npz":
        datasets = []
        with zipfile.ZipFile(file) as archive:
            if len(archive.infolist()) > MAX_DATASETS:
                raise ValueError("NPZ contains more than 2000 entries")
            seen = set()
            for entry in archive.infolist():
                if not entry.filename.endswith(".npy"):
                    continue
                name = entry.filename[:-4]
                if name in seen:
                    raise ValueError("NPZ contains duplicate array names")
                seen.add(name)
                with archive.open(entry) as data:
                    shape, _, dtype = array_header(data)
                datasets.append(
                    dataset_info(
                        name,
                        shape,
                        dtype,
                        numeric(dtype)
                        and entry.file_size <= MAX_MATERIALIZED_BYTES
                        and math.prod(shape) * dtype.itemsize
                        <= MAX_MATERIALIZED_BYTES,
                    )
                )
        result.update(format="npz", datasets=datasets)
        result["notes"].append(
            "NPZ selections are materialized in memory and limited to 512 MiB per array. Object arrays are not supported."
        )
    elif suffix in (".h5", ".hdf5", ".hdf", ".mat"):
        import h5py

        if h5py.is_hdf5(file):
            datasets = []
            matlab = suffix == ".mat"
            with h5py.File(file, "r") as handle:

                def visit(name: str, data: Any) -> None:
                    """Collect bounded dataset descriptions without following references.

                    Args:
                        name: Absolute dataset hierarchy name.
                        data: HDF5 object visited by h5py.
                    """
                    if len(datasets) >= MAX_DATASETS:
                        raise ValueError(
                            "HDF5 contains more than 2000 datasets; split the file before importing"
                        )
                    if isinstance(data, h5py.Dataset) and not name.startswith(
                        "#refs#"
                    ):
                        shape = (
                            tuple(reversed(data.shape))
                            if matlab
                            else data.shape
                        )
                        compound = matlab and set(data.dtype.names or ()) == {
                            "real",
                            "imag",
                        }
                        supported = (
                            (numeric(data.dtype) or compound)
                            and not data.is_virtual
                            and not data.external
                        )
                        datasets.append(
                            dataset_info(
                                "/" + name, shape, data.dtype, supported
                            )
                        )

                handle.visititems(visit)
            result.update(format="mat" if matlab else "hdf5", datasets=datasets)
        elif suffix == ".mat":
            from scipy.io import whosmat

            datasets = []
            variables = whosmat(file)
            if len(variables) > MAX_DATASETS:
                raise ValueError(
                    "MATLAB file contains more than 2000 variables"
                )
            for name, shape, kind in variables:
                dtype = np.dtype(MAT_TYPES.get(kind, "object"))
                supported = (
                    kind in MAT_TYPES
                    and math.prod(shape) * max(dtype.itemsize, 16)
                    <= MAX_MATERIALIZED_BYTES
                )
                datasets.append(dataset_info(name, shape, dtype, supported))
            result.update(format="mat", datasets=datasets)
            result["notes"].append(
                "Dense numeric MATLAB variables are supported. Classic MAT selections are loaded into memory, limited to 512 MiB; cells, structs, and sparse variables are excluded."
            )
        else:
            raise ValueError("Expected a local HDF5 file")
    elif suffix == ".csv":
        rows, delimiter, header = csv_rows(file, config, convert=False)
        shape = (
            (len(rows),)
            if config.get("csvLayout") == "columns"
            else (len(rows), len(rows[0]))
        )
        result.update(
            format="csv",
            datasets=[
                dataset_info(
                    "table",
                    shape,
                    np.dtype(
                        "complex128"
                        if config.get("dtype") in ("complex64", "complex128")
                        else "float64"
                    ),
                )
            ],
            columns=[f"Column {index}" for index in range(len(rows[0]))],
        )
        if header:
            with file.open(encoding="utf-8-sig", newline="") as source_file:
                labels = []
                for index, row in enumerate(
                    csv.reader(source_file, delimiter=delimiter)
                ):
                    if index >= header:
                        break
                    labels = row
                if len(labels) == len(rows[0]):
                    result["columns"] = [
                        label.strip()[:256] or f"Column {index}"
                        for index, label in enumerate(labels)
                    ]
        result["defaults"].update(
            delimiter=delimiter,
            headerRows=header,
            dtype="complex128"
            if config.get("dtype") in ("complex64", "complex128")
            else "float64",
        )
        result["notes"].append(
            "CSV is read as a numeric matrix or a selected value column. Empty cells become unavailable samples."
        )
    else:
        result["notes"].append(
            f"Raw source: {file.stat().st_size:,} bytes. Supply dimensions, sample type, byte order, and header offset."
        )
    for item in result["datasets"]:
        if not item["shape"]:
            item["supported"] = item["supported"] and True
        elif len(item["shape"]) > 16 or any(
            size <= 0 for size in item["shape"]
        ):
            item["supported"] = False
    if result["format"] == "raw":
        result["defaults"].update(shape=[1, file.stat().st_size], dtype="uint8")
    return result


def local_dataset(handle: Any, name: str) -> Any:
    """Resolve a self-contained HDF5 dataset without external or soft links.

    Args:
        handle: Owned HDF5 file handle.
        name: Dataset hierarchy path.
    """
    import h5py

    value = handle
    for part in name.strip("/").split("/"):
        if (
            not part
            or not isinstance(value, h5py.Group)
            or not isinstance(value.get(part, getlink=True), h5py.HardLink)
        ):
            raise ValueError(
                "Select a local numeric HDF5 dataset; external and soft links are unsupported"
            )
        value = value[part]
    if (
        not isinstance(value, h5py.Dataset)
        or value.is_virtual
        or value.external
    ):
        raise ValueError("HDF5 data must be stored inside the selected file")
    return value


def open_array(config: dict, name: str | None = None) -> tuple[Any, Any, bool]:
    """Open one dense numeric source and return its owner and storage-axis direction.

    Args:
        config: Validated source configuration.
        name: Optional coordinate variable instead of the selected measurement.
    """
    source = Path(config["source"])
    kind = config["format"]
    dataset = name if name is not None else config["dataset"]
    if kind == "raw":
        if config["dtype"] not in RAW_TYPES:
            raise ValueError("Unsupported raw numeric sample type")
        dtype = np.dtype(config["dtype"]).newbyteorder(
            "<" if config["byteOrder"] == "little" else ">"
        )
        shape = tuple(config["shape"])
        expected = int(config["offset"]) + math.prod(shape) * dtype.itemsize
        if expected != source.stat().st_size:
            raise ValueError(
                f"Raw layout requires {expected:,} bytes, but the file has {source.stat().st_size:,}; check dimensions, type, and offset"
            )
        return (
            np.memmap(
                source,
                dtype=dtype,
                mode="r",
                offset=config["offset"],
                shape=shape,
            ),
            None,
            False,
        )
    if kind == "npy":
        return np.load(source, mmap_mode="r", allow_pickle=False), None, False
    if kind == "npz":
        with zipfile.ZipFile(source) as archive:
            entry = archive.getinfo(dataset + ".npy")
            with archive.open(entry) as stream:
                shape, _, dtype = array_header(stream)
            if (
                not numeric(dtype)
                or entry.file_size > MAX_MATERIALIZED_BYTES
                or math.prod(shape) * dtype.itemsize > MAX_MATERIALIZED_BYTES
            ):
                raise ValueError(
                    "Select a numeric NPZ array within the 512 MiB memory limit"
                )
        with np.load(source, allow_pickle=False) as archive:
            return archive[dataset], None, False
    if kind in ("hdf5", "mat"):
        import h5py

        if h5py.is_hdf5(source):
            handle = h5py.File(source, "r")
            try:
                return local_dataset(handle, dataset), handle, kind == "mat"
            except Exception:
                handle.close()
                raise
        from scipy.io import loadmat, whosmat

        info = next(
            (item for item in whosmat(source) if item[0] == dataset), None
        )
        if (
            info is None
            or info[2] not in MAT_TYPES
            or math.prod(info[1]) * 16 > MAX_MATERIALIZED_BYTES
        ):
            raise ValueError(
                "Select a dense numeric MATLAB variable no larger than 512 MiB"
            )
        return (
            loadmat(source, variable_names=[dataset], mat_dtype=False)[dataset],
            None,
            False,
        )
    if kind == "csv":
        rows, _, _ = csv_rows(source, config)
        array = np.asarray(rows)
        if name == "__csv_x__":
            column = config["xColumn"]
        elif config["csvLayout"] == "columns":
            column = config["valueColumn"]
        else:
            return array, None, False
        if not 0 <= column < array.shape[1]:
            raise ValueError("CSV column is outside the available range")
        return array[:, column], None, False
    raise ValueError("Unsupported data import format")
