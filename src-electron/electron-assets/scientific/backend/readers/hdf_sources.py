"""Bounded, local HDF5 metadata access shared by scientific families."""

from __future__ import annotations

import h5py
import numpy as np

UNAVAILABLE = "Unavailable"
NISAR_MAX_SCALAR_BYTES = 10_000
NISAR_MAX_METADATA_CHARACTERS = 10_000


def local(root: h5py.Group, path: str) -> h5py.Group | h5py.Dataset | None:
    """Resolve only hard links and self-contained datasets within this HDF5 file.

    Args:
        root: Owning product directory or HDF5 container.
        path: Dataset or file path relative to its owning container.
    """

    value = root

    for part in path.strip("/").split("/"):
        if not isinstance(value, h5py.Group) or part not in value:
            return None

        if not isinstance(value.get(part, getlink=True), h5py.HardLink):
            raise ValueError(
                "NISAR external and soft HDF5 links are not supported"
            )

        value = value[part]

    if isinstance(value, h5py.Dataset) and (value.is_virtual or value.external):
        raise ValueError(
            "NISAR datasets must be stored inside the product file"
        )

    return value


def scalar(group: h5py.Group, name: str, default: str = UNAVAILABLE) -> str:
    """Read a bounded scalar metadata field without loading raster arrays.

    Args:
        group: Owning HDF5 group.
        name: Metadata or dataset field name.
        default: Fallback when the requested optional field is absent.
    """

    data = local(group, name)
    if (
        not isinstance(data, h5py.Dataset)
        or data.size != 1
        or data.dtype.itemsize > NISAR_MAX_SCALAR_BYTES
    ):
        return default

    value = np.asarray(data[()]).reshape(-1)[0]
    if isinstance(value, bytes):
        value = value.decode("utf8", errors="replace")

    return str(value)[:NISAR_MAX_METADATA_CHARACTERS]
