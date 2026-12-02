"""Windowed GeoTIFF source reads with CRS, affine coordinates, and validity masks."""

from __future__ import annotations

import math
import re
from typing import TYPE_CHECKING, Final

import numpy as np
import rasterio
from rasterio.windows import Window

from ..constants import (
    COPY_BLOCK_BYTES,
    FORMAT_ENVI,
    FORMAT_TIFF,
    RASTER_BLOCK_COLUMNS,
)

if TYPE_CHECKING:
    from contracts import JsonObject, ImageAxes, Metadata, PathInput, Samples


FORMAT_GEOTIFF: Final = "GeoTIFF"
UNAVAILABLE: Final = "Unavailable"
MAX_RASTER_BANDS: Final = 4096


class GeoTiffReader:
    """Adapt a selected one-based GeoTIFF band to Nova's source reader contract."""

    sample_kind = "detected"

    format_name = FORMAT_GEOTIFF

    reader_type = FORMAT_TIFF

    def __init__(
        self,
        file_path: PathInput,
        max_pixels: int,
        band: int = 1,
        allow_complex: bool = False,
        driver: str | None = None,
    ) -> None:
        """Open a local raster and validate dimensions, selected band, and sample type.

        Args:
            file_path: Local source product path; the input is never overwritten.
            max_pixels: Maximum width × height; zero disables the source-pixel limit.
            band: One-based source band index.
            allow_complex: Whether this adapter explicitly supports complex source
                samples.
            driver: Optional GDAL driver restriction.
        """

        self.dataset = rasterio.open(
            file_path, **({"driver": driver} if driver else {})
        )
        format_name = FORMAT_ENVI if driver == FORMAT_ENVI else self.format_name

        try:
            if (
                max_pixels
                and self.dataset.width * self.dataset.height > max_pixels
            ):
                raise ValueError(
                    f"{format_name} exceeds maxTiffPixels; raise Raster's configured limit"
                )

            if type(band) is not int or not 1 <= band <= self.dataset.count:
                raise ValueError(
                    f"{format_name} band is outside the available band range"
                )

            if self.dataset.count > MAX_RASTER_BANDS:
                raise ValueError(
                    f"{format_name} band count exceeds the supported limit of 4096"
                )

            dtype = self.dataset.dtypes[band - 1]
            if dtype.startswith("complex") and not allow_complex:
                raise ValueError(
                    f"Complex {format_name} bands are not yet supported"
                )

            if dtype in ("uint64", "int64"):
                raise ValueError(
                    f"64-bit integer {format_name} bands cannot be represented exactly by Nova's numeric readouts"
                )

            self.band = band
            self.sample_dtype = (
                np.complex128 if dtype.startswith("complex") else np.float64
            )
        except Exception:
            self.dataset.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return original source dimensions, independently of preview sampling."""

        return ((self.dataset.height, self.dataset.width),)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read bounded source windows; masked/NoData samples become NaN.

        Strides retain exact source indices rather than resampling pixel centers.
        Row callers and bounded region blocks control the amount of decoded data.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        row_start, row_stop, row_step = rows.indices(self.dataset.height)
        column_start, column_stop, column_step = columns.indices(
            self.dataset.width
        )
        if row_step < 1 or column_step < 1:
            raise ValueError(
                f"{self.format_name} source reads require positive strides"
            )

        row_indices = range(row_start, row_stop, row_step)
        column_indices = range(column_start, column_stop, column_step)
        output = np.empty(
            (len(row_indices), len(column_indices)), dtype=self.sample_dtype
        )

        for output_row, row in enumerate(row_indices):
            for left in range(column_start, column_stop, RASTER_BLOCK_COLUMNS):
                right = min(column_stop, left + RASTER_BLOCK_COLUMNS)
                first_sample = (
                    column_start
                    + math.ceil((left - column_start) / column_step)
                    * column_step
                )
                if first_sample >= right:
                    continue

                data = self.dataset.read(
                    self.band,
                    window=Window(left, row, right - left, 1),
                    masked=True,
                )
                values = data.astype(self.sample_dtype).filled(np.nan)[
                    0, first_sample - left :: column_step
                ]
                output_start = (first_sample - column_start) // column_step
                output[
                    output_row, output_start : output_start + len(values)
                ] = values

        return output

    def axes(self) -> ImageAxes | None:
        """Return separable pixel-center axes only for unrotated, known-CRS grids."""

        crs, transform = self.dataset.crs, self.dataset.transform
        if (
            not crs
            or transform.b != 0
            or transform.d != 0
            or self.dataset.gcps[0]
            or self.dataset.tags(ns="RPC")
        ):
            return None

        if crs.is_geographic:
            unit, factor, column_label, row_label = (
                "degree",
                1,
                "Longitude",
                "Latitude",
            )
        elif crs.is_projected:
            unit, factor, column_label, row_label = (
                "m",
                crs.linear_units_factor[1],
                "Easting",
                "Northing",
            )
        else:
            return None

        if (
            not all(math.isfinite(value) for value in transform)
            or transform.a == 0
            or transform.e == 0
        ):
            return None

        column_origin, row_origin = (
            transform.c + 0.5 * transform.a,
            transform.f + 0.5 * transform.e,
        )

        return {
            "column": {
                "label": column_label,
                "unit": unit,
                "origin": column_origin * factor,
                "spacing": transform.a * factor,
            },
            "row": {
                "label": row_label,
                "unit": unit,
                "origin": row_origin * factor,
                "spacing": transform.e * factor,
            },
        }

    def metadata(self) -> Metadata:
        """Describe the selected band's CRS, transform, bounds, units, and missing values."""

        data, band = self.dataset, self.band
        wkt = data.crs.to_wkt() if data.crs else None
        crs_name_match = (
            re.match(r'^\s*\w+\s*\[\s*"((?:[^"]|"")*)"', wkt) if wkt else None
        )
        overviews = data.overviews(band)
        coordinate_system = UNAVAILABLE
        coordinate_units = UNAVAILABLE
        if data.crs:
            if data.crs.is_geographic:
                coordinate_system, coordinate_units = "Geographic", "Degrees"
            elif data.crs.is_projected:
                coordinate_system = "Projected"
                coordinate_units = data.crs.linear_units

        overview_description = "None stored (full-resolution data only)"
        if overviews:
            overview_description = "\n".join(
                f"{factor}× downsampled — {math.ceil(data.width / factor)} × {math.ceil(data.height / factor)} pixels"
                for factor in overviews
            )

        crs_definition = (
            crs_name_match.group(1).replace('""', '"')
            if crs_name_match
            else UNAVAILABLE
        )

        info = {
            "Format": self.format_name,
            "Pixel type": data.dtypes[band - 1],
            "Band": band,
            "Band count": data.count,
            "Band description": data.descriptions[band - 1] or f"Band {band}",
            "CRS": data.crs.to_string() if data.crs else UNAVAILABLE,
            "CRS definition": crs_definition,
            "Coordinate system": coordinate_system,
            "Coordinate units": coordinate_units,
            "GeoTransform": ", ".join(
                str(value) for value in data.transform.to_gdal()
            ),
            "Bounds": ", ".join(str(value) for value in data.bounds),
            "NoData": str(data.nodatavals[band - 1]),
            "Band unit": data.units[band - 1] or "Unspecified",
            "Band scale": data.scales[band - 1],
            "Band offset": data.offsets[band - 1],
            "Values": "Stored source samples (scale/offset not applied)",
            "Tiled": data.profile.get("tiled", False),
            "Storage layout": data.tags(ns="IMAGE_STRUCTURE").get(
                "LAYOUT", self.format_name
            ),
            "Overviews": overview_description,
        }
        if wkt:
            info["CRS WKT"] = wkt

        if not self.axes():
            info["Coordinate notice"] = (
                "Pixel axes: rotated/sheared or unsupported CRS. The affine transform is retained in Metadata."
            )

        return info

    def crop(
        self, output: PathInput, left: int, top: int, width: int, height: int
    ) -> None:
        """Preserve all raw bands, CRS, masks, and the shifted transform in a GeoTIFF chip.

        Args:
            output: Destination path for the generated file.
            left: Inclusive left source-pixel edge.
            top: Inclusive top source-pixel edge.
            width: Source or output column count.
            height: Source or output row count.
        """

        data = self.dataset
        if data.gcps[0] or data.tags(ns="RPC"):
            raise ValueError(
                "GeoTIFF cropping requires affine georeferencing, not GCP/RPC coordinates"
            )

        window = Window(left, top, width, height)
        profile = data.profile.copy()
        profile.update(
            driver="GTiff",
            width=width,
            height=height,
            transform=data.window_transform(window),
        )
        # Source tile dimensions can exceed a tiny crop; use bounded strips instead.
        profile.update(compress="deflate", BIGTIFF="IF_SAFER")

        for key in ("blockxsize", "blockysize", "tiled"):
            profile.pop(key, None)

        with (
            rasterio.Env(GDAL_TIFF_INTERNAL_MASK=True),
            rasterio.open(output, "w", **profile) as target,
        ):
            target.update_tags(**data.tags())
            target.scales, target.offsets, target.units = (
                data.scales,
                data.offsets,
                data.units,
            )

            for band in data.indexes:
                if data.descriptions[band - 1]:
                    target.set_band_description(
                        band, data.descriptions[band - 1]
                    )

                target.update_tags(band, **data.tags(band))
                if (
                    data.colorinterp[band - 1]
                    == rasterio.enums.ColorInterp.palette
                ):
                    target.write_colormap(band, data.colormap(band))

            target.colorinterp = data.colorinterp
            shared_mask = all(
                rasterio.enums.MaskFlags.per_dataset in flags
                for flags in data.mask_flag_enums
            )
            bytes_per_row = (
                width * data.count * np.dtype(data.dtypes[0]).itemsize
            )
            block_rows = max(1, COPY_BLOCK_BYTES // bytes_per_row)

            for row in range(0, height, block_rows):
                size = min(block_rows, height - row)
                source = Window(left, top + row, width, size)
                destination = Window(0, row, width, size)
                target.write(data.read(window=source), window=destination)
                if shared_mask:
                    target.write_mask(
                        data.dataset_mask(window=source), window=destination
                    )

    def output_info(self) -> JsonObject:
        """Describe the source-band selector independently from the renderer."""
        return {"sourceSelectorLabel": "GeoTIFF band"}

    def close(self) -> None:
        """Release the GDAL dataset and its file handles."""

        self.dataset.close()


def open_geotiff(
    file_path: PathInput, max_pixels: int, band: int = 1
) -> GeoTiffReader | None:
    """Recognize georeferenced TIFFs without changing ordinary TIFF display behavior.

    Args:
        file_path: Local source product path; the input is never overwritten.
        max_pixels: Maximum width × height; zero disables the source-pixel limit.
        band: One-based source band index.
    """

    import warnings

    from rasterio.errors import NotGeoreferencedWarning, RasterioIOError

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)

        try:
            with rasterio.open(file_path) as data:
                geographic = (
                    data.crs is not None
                    or data.transform != rasterio.Affine.identity()
                    or bool(data.gcps[0])
                    or bool(data.tags(ns="RPC"))
                )
        except RasterioIOError:
            return None

    return GeoTiffReader(file_path, max_pixels, band) if geographic else None
