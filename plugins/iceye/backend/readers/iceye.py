"""ICEYE native HDF5 I/Q source access and identity validation."""

from __future__ import annotations

import math
from typing import TYPE_CHECKING
import numpy as np
from .native_slc import (
    NativeSlc,
    ICEYE_REAL_DATASET,
    ICEYE_IMAGINARY_DATASET,
    ICEYE_SATELLITE_FIELD,
)

if TYPE_CHECKING:
    from contracts import PathInput, Samples


class IceyeHdf5(NativeSlc):
    """Read legacy ICEYE s_i + j*s_q in bounded source windows."""

    vendor = "ICEYE"
    container = "HDF5 I/Q"

    def __init__(self, file_path: PathInput, max_pixels: int) -> None:
        """Validate identity, local datasets, dimensions, and numerical encodings.

        Args:
            file_path: Local source product path; the input is never overwritten.
            max_pixels: Maximum width × height; zero disables the source-pixel limit.
        """

        import h5py

        from .hdf_sources import local, scalar

        self.file = h5py.File(file_path, "r")

        try:
            satellite = scalar(self.file, ICEYE_SATELLITE_FIELD, "")
            product = scalar(self.file, "product_name", "")
            if not satellite.upper().startswith("ICEYE") or not product:
                raise ValueError(
                    "Expected an ICEYE SLC product with satellite_name and product_name"
                )

            self.i, self.q = (
                local(self.file, ICEYE_REAL_DATASET),
                local(self.file, ICEYE_IMAGINARY_DATASET),
            )

            for data in (self.i, self.q):
                if (
                    not isinstance(data, h5py.Dataset)
                    or data.ndim != 2
                    or data.dtype.kind not in "fi"
                    or data.dtype.itemsize not in (2, 4, 8)
                ):
                    raise ValueError(
                        "ICEYE SLC requires two real numeric I/Q datasets"
                    )

            if self.i.shape != self.q.shape or min(self.i.shape) <= 0:
                raise ValueError(
                    "ICEYE I/Q dimensions must match and be nonempty"
                )

            self.shape = self.i.shape
            if max_pixels and math.prod(self.shape) > max_pixels:
                raise ValueError("ICEYE SLC exceeds maxTiffPixels")

            for name, expected in (
                ("number_of_azimuth_samples", self.shape[0]),
                ("number_of_range_samples", self.shape[1]),
            ):
                value = scalar(self.file, name, "")
                if value and float(value) != expected:
                    raise ValueError(
                        "ICEYE annotated dimensions do not match I/Q arrays"
                    )

            self.info = {
                name: scalar(self.file, name)
                for name in (
                    ICEYE_SATELLITE_FIELD,
                    "product_name",
                    "polarization",
                    "acquisition_start_utc",
                    "acquisition_end_utc",
                    "calibration_factor",
                    "azimuth_spacing",
                    "range_spacing",
                )
            }
        except Exception:
            self.close()
            raise

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read a bounded row at a time, casting integer components before arithmetic.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        row_start, row_stop, row_step = rows.indices(self.shape[0])
        column_start, column_stop, column_step = columns.indices(self.shape[1])
        if row_step <= 0 or column_step <= 0:
            raise ValueError("ICEYE reads require positive strides")

        row_indices = range(row_start, row_stop, row_step)
        column_indices = range(column_start, column_stop, column_step)
        output = np.empty(
            (len(row_indices), len(column_indices)), dtype=np.complex128
        )

        for output_row, row in enumerate(row_indices):
            real_values = self.i[
                row, column_start:column_stop:column_step
            ].astype("float64")
            imaginary_values = self.q[
                row, column_start:column_stop:column_step
            ].astype("float64")
            output[output_row] = real_values + 1j * imaginary_values

        return output

    def close(self) -> None:
        """Release the HDF5 source after each isolated worker request."""

        self.file.close()


def is_iceye_hdf5(file_path: PathInput) -> bool:
    """Distinguish legacy ICEYE metadata from NISAR and unrelated HDF5 arrays.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    import h5py

    from .hdf_sources import scalar

    with h5py.File(file_path, "r") as source:
        return (
            scalar(source, ICEYE_SATELLITE_FIELD, "")
            .upper()
            .startswith("ICEYE")
        )
