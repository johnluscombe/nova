"""Full-resolution scalar NPZ/CSV exports with bounded reads and source-coordinate metadata."""

from __future__ import annotations

import json
import math
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import TYPE_CHECKING

import numpy as np
from enums import ReaderType, ScalingMode
from readers import image_axes, image_metadata, reader_session
from readers.derived import derived_values
from source_context import SourceContext
from ribbon.analysis.polygon import (
    polygon_row_mask,
    validated_vertices,
    validate_polygon,
)
from ribbon.edit.scaling import SCALING_LABELS, scale_samples

if TYPE_CHECKING:
    from collections.abc import Iterator

    from contracts import JsonObject, PathInput


def report_progress(percent: int) -> None:
    """Send progress separately from the worker's JSON result on stdout.

    Args:
        percent: Completed export work as an integer percentage from 0 to 100.
    """
    print(f"NOVA_EXPORT_PROGRESS:{percent}", file=sys.stderr, flush=True)


@contextmanager
def mapped_values(path: Path, shape: tuple[int, int]) -> Iterator[np.memmap]:
    """Release the staging memory map before removing temporary files on every platform.

    Args:
        path: Temporary NPY staging file.
        shape: Exported bounding-box rows and columns.
    """
    values = np.lib.format.open_memmap(
        path, mode="w+", dtype=np.float64, shape=shape
    )
    try:
        yield values
    finally:
        values._mmap.close()


def export_numerical(
    source: PathInput, output: PathInput, options: JsonObject
) -> JsonObject:
    """Export current source quantities without display stretching, sampling, or color mapping.

    Args:
        source: Open scientific product or reader entry point.
        output: Host-assigned temporary NPZ or CSV file; the input is never overwritten.
        options: Selected scaling, source polygon, and whole-image peak-power reference.
    """
    report_progress(0)
    last_progress = -1
    target = Path(output)
    if target.suffix.lower() not in (".npz", ".csv"):
        raise ValueError("Numerical exports require .npz or .csv")
    if Path(source).resolve() == target.resolve() or (
        target.exists() and target.samefile(source)
    ):
        raise ValueError(
            "Numerical exports must not replace the source product"
        )
    scaling = str(options.get("scaling", ScalingMode.AMPLITUDE))
    peak = float(options.get("peakPower", 0))
    if not math.isfinite(peak) or peak < 0:
        raise ValueError("Invalid whole-image power reference")

    with reader_session(source) as reader:
        context = SourceContext.from_reader(reader)
        context.validate_scaling(scaling)
        polygon = options.get("polygon")
        if polygon is not None:
            validate_polygon(polygon, context.width, context.height)
            vertices = validated_vertices(
                polygon, context.width, context.height
            )
            top = max(0, math.floor(min(point["row"] for point in vertices)))
            left = max(
                0, math.floor(min(point["column"] for point in vertices))
            )
            bottom = min(
                context.height,
                math.ceil(max(point["row"] for point in vertices)),
            )
            right = min(
                context.width,
                math.ceil(max(point["column"] for point in vertices)),
            )
        else:
            vertices = None
            top, left, bottom, right = 0, 0, context.height, context.width

        if context.derived:
            if reader.reader_type == ReaderType.SIDD:
                from readers.sidd import sidd_axes, sidd_metadata

                metadata = reader.get_sidds_as_tuple()[0]
                info, axes = sidd_metadata(metadata), sidd_axes(metadata)
            else:
                info = reader.metadata()
                axes = reader.axes() if hasattr(reader, "axes") else None
        else:
            info, axes = (
                image_metadata(context.metadata),
                image_axes(context.metadata),
            )
        metadata = {
            "version": 1,
            "source": str(Path(source)),
            "source_width": context.width,
            "source_height": context.height,
            "row_offset": top,
            "column_offset": left,
            "shape": [bottom - top, right - left],
            "dtype": "float64",
            "scaling": scaling,
            "quantity": str(SCALING_LABELS[scaling]),
            "peak_power_reference": peak
            if scaling == ScalingMode.RELATIVE_POWER
            else None,
            "selected_band": options.get("band"),
            "polygon": polygon,
            "axes": axes,
            "source_metadata": info,
            "invalid_values": "NaN: nonfinite, NoData, transparent, or outside polygon",
            "sampled": False,
        }
        with tempfile.TemporaryDirectory(
            prefix="samples-", dir=target.parent
        ) as directory:
            with mapped_values(
                Path(directory) / "values.npy", (bottom - top, right - left)
            ) as values:
                total = (bottom - top) * (right - left)
                completed = 0
                for row in range(top, bottom, 64):
                    rows = np.arange(row, min(bottom, row + 64))
                    for column in range(left, right, 4096):
                        columns = np.arange(column, min(right, column + 4096))
                        samples = reader.read(
                            slice(row, int(rows[-1]) + 1),
                            slice(column, int(columns[-1]) + 1),
                            index=0,
                            squeeze=False,
                        )
                        if context.derived:
                            block, label = derived_values(
                                samples, reader.reader_type
                            )
                            metadata["quantity"] = getattr(
                                reader, "value_label", label
                            )
                        elif scaling == ScalingMode.RELATIVE_POWER:
                            power = scale_samples(
                                samples,
                                context.metadata,
                                rows,
                                columns,
                                ScalingMode.POWER,
                            )
                            with np.errstate(divide="ignore", invalid="ignore"):
                                block = np.where(
                                    (power > 0) & (peak > 0),
                                    10 * np.log10(power / peak),
                                    np.nan,
                                )
                        else:
                            block = scale_samples(
                                samples,
                                context.metadata,
                                rows,
                                columns,
                                scaling,
                            )
                        block = np.asarray(block, dtype=np.float64).reshape(
                            len(rows), len(columns)
                        )
                        block = np.where(np.isfinite(block), block, np.nan)
                        if vertices is not None:
                            mask = np.stack(
                                [
                                    polygon_row_mask(
                                        int(index), columns, vertices
                                    )
                                    for index in rows
                                ]
                            )
                            block = np.where(mask, block, np.nan)
                        values[
                            row - top : row - top + len(rows),
                            column - left : column - left + len(columns),
                        ] = block
                        completed += len(rows) * len(columns)
                        percent = int(80 * completed / total)
                        if percent != last_progress:
                            report_progress(percent)
                            last_progress = percent
                values.flush()
                encoded = json.dumps(metadata, allow_nan=False)
                if target.suffix.lower() == ".npz":
                    save = (
                        np.savez_compressed
                        if options.get("compressed", True) is not False
                        else np.savez
                    )
                    save(target, values=values, metadata=np.asarray(encoded))
                else:
                    with target.open(
                        "x", encoding="utf-8", newline=""
                    ) as stream:
                        stream.write(
                            "# Nova numerical export\n# "
                            + encoded
                            + "\nrow,column,value\n"
                        )
                        for row in range(bottom - top):
                            for column in range(0, right - left, 65536):
                                block = values[row, column : column + 65536]
                                table = np.column_stack(
                                    (
                                        np.full(block.size, top + row),
                                        np.arange(
                                            left + column,
                                            left + column + block.size,
                                        ),
                                        block,
                                    )
                                )
                                np.savetxt(
                                    stream,
                                    table,
                                    delimiter=",",
                                    fmt=["%d", "%d", "%.17g"],
                                )
                            percent = 80 + int(19 * (row + 1) / (bottom - top))
                            if percent != last_progress:
                                report_progress(percent)
                                last_progress = percent
    report_progress(99)
    return {}
