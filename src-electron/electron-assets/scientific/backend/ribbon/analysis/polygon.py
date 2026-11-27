"""Source-polygon validation, scanline masks, and bounded region statistics."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final, cast

from constants import (
    DERIVED_INTENSITY_LABEL,
    POWER_DECIBEL_FACTOR,
    RGB_LUMINANCE_LABEL,
    SOURCE_INTENSITY_LABEL,
)
from enums import ReaderType, ScalingMode
from readers import reader_session
from readers.derived import derived_values
from source_context import SourceContext

from ribbon.edit.scaling import SCALING_LABELS, scale_samples
from ribbon.view.statistics import image_statistics
from ribbon.view.histogram import image_histogram

if TYPE_CHECKING:
    from collections.abc import Sequence

    from contracts import (
        BoolArray,
        FloatArray,
        IndexArray,
        JsonObject,
        PathInput,
        Samples,
        Vertex,
    )


GEOMETRY_TOLERANCE: Final = 1e-8
MIN_POLYGON_VERTICES: Final = 3
MAX_POLYGON_VERTICES: Final = 256
REGION_BLOCK_ROWS: Final = 64
DEFAULT_MAX_REGION_SAMPLES: Final = 2_560_000


MAX_REGION_SAMPLES = DEFAULT_MAX_REGION_SAMPLES


def cross(a: Vertex, b: Vertex, c: Vertex) -> float:
    """Compute the signed 2D cross product for three source-pixel vertices.

    Args:
        a: First directed-edge endpoint.
        b: Second directed-edge endpoint.
        c: Point used to determine edge orientation.
    """

    edge_column_offset = b["column"] - a["column"]
    edge_row_offset = b["row"] - a["row"]

    point_column_offset = c["column"] - a["column"]
    point_row_offset = c["row"] - a["row"]

    return (
        edge_column_offset * point_row_offset
        - edge_row_offset * point_column_offset
    )


def on_segment(a: Vertex, b: Vertex, p: Vertex) -> bool:
    """Test collinear boundary membership using the polygon coordinate tolerance.

    Args:
        a: First directed-edge endpoint.
        b: Second directed-edge endpoint.
        p: Point tested for boundary membership.
    """

    is_collinear = abs(cross(a, b, p)) < GEOMETRY_TOLERANCE
    if not is_collinear:
        return False

    first_row, last_row = sorted((a["row"], b["row"]))
    first_column, last_column = sorted((a["column"], b["column"]))

    within_rows = first_row <= p["row"] <= last_row
    within_columns = first_column <= p["column"] <= last_column

    return within_rows and within_columns


def edges_intersect(a: Vertex, b: Vertex, c: Vertex, d: Vertex) -> bool:
    """Test whether two nonadjacent polygon edges cross or touch.

    Args:
        a: First endpoint of the first edge.
        b: Second endpoint of the first edge.
        c: First endpoint of the second edge.
        d: Second endpoint of the second edge.
    """

    straddles_first_edge = (cross(a, b, c) > 0) != (cross(a, b, d) > 0)
    straddles_second_edge = (cross(c, d, a) > 0) != (cross(c, d, b) > 0)
    if straddles_first_edge and straddles_second_edge:
        return True

    touches_first_edge = on_segment(a, b, c) or on_segment(a, b, d)
    touches_second_edge = on_segment(c, d, a) or on_segment(c, d, b)

    return touches_first_edge or touches_second_edge


def validated_vertices(
    polygon: object, width: int, height: int
) -> list[Vertex]:
    """Validate untrusted vertex fields before relying on source-pixel geometry.

    Args:
        polygon: Untrusted JSON list of source-pixel edge vertices.
        width: Source column count, including the right boundary edge.
        height: Source row count, including the bottom boundary edge.

    Returns:
        The original vertex list after schema and image-bound checks.
    """

    if (
        not isinstance(polygon, list)
        or not MIN_POLYGON_VERTICES <= len(polygon) <= MAX_POLYGON_VERTICES
    ):
        raise ValueError("A polygon needs 3–256 vertices")

    for point in polygon:
        if not isinstance(point, dict):
            raise ValueError("Invalid polygon vertex")

        for key, limit in (("row", height), ("column", width)):
            value = point.get(key)

            if (
                isinstance(value, bool)
                or not isinstance(value, (int, float))
                or not math.isfinite(value)
                or not 0 <= value <= limit
            ):
                raise ValueError("Polygon vertices must be inside the image")

    return cast("list[Vertex]", polygon)


def validate_polygon(polygon: object, width: int, height: int) -> None:
    """Require 3–256 finite, in-bounds vertices forming a simple nonzero-area polygon.

    Args:
        polygon: Polygon vertices in source-pixel edge coordinates.
        width: Source or output column count.
        height: Source or output row count.
    """

    polygon = validated_vertices(polygon, width, height)

    area = 0

    for edge_index, edge_start in enumerate(polygon):
        edge_end = polygon[(edge_index + 1) % len(polygon)]

        if edge_start == edge_end:
            raise ValueError("Polygon vertices must be distinct")

        area += (
            edge_start["column"] * edge_end["row"]
            - edge_end["column"] * edge_start["row"]
        )

        for other_index in range(edge_index + 1, len(polygon)):
            if other_index == edge_index + 1 or (
                edge_index == 0 and other_index == len(polygon) - 1
            ):
                continue

            other_start, other_end = (
                polygon[other_index],
                polygon[(other_index + 1) % len(polygon)],
            )

            if edges_intersect(edge_start, edge_end, other_start, other_end):
                raise ValueError("Polygon edges must not cross")

    if abs(area) < GEOMETRY_TOLERANCE:
        raise ValueError("Polygon must enclose an area")


def polygon_row_mask(
    row: int, columns: IndexArray, polygon: list[Vertex]
) -> BoolArray:
    """Select source pixel centers inside or on the boundary of a polygon scanline.

    Args:
        row: Zero-based source row index.
        columns: Zero-based source column positions.
        polygon: Polygon vertices in source-pixel edge coordinates.
    """

    import numpy as np

    column_centers = columns + 0.5
    row_center = row + 0.5
    inside = np.zeros(column_centers.shape, dtype=bool)
    boundary = np.zeros(column_centers.shape, dtype=bool)

    for edge_index, edge_start in enumerate(polygon):
        edge_end = polygon[(edge_index + 1) % len(polygon)]
        start_column, start_row, end_column, end_row = (
            edge_start["column"],
            edge_start["row"],
            edge_end["column"],
            edge_end["row"],
        )
        cross_product = (end_column - start_column) * (
            row_center - start_row
        ) - (end_row - start_row) * (column_centers - start_column)
        boundary |= (
            (np.abs(cross_product) < GEOMETRY_TOLERANCE)
            & (column_centers >= min(start_column, end_column))
            & (column_centers <= max(start_column, end_column))
            & (row_center >= min(start_row, end_row))
            & (row_center <= max(start_row, end_row))
        )

        if (start_row > row_center) != (end_row > row_center):
            inside ^= (
                column_centers
                < (end_column - start_column)
                * (row_center - start_row)
                / (end_row - start_row)
                + start_column
            )

    return inside | boundary


@dataclass(frozen=True)
class SamplingGrid:
    """Source-pixel bounds (exclusive stops) and uniform sampling stride."""

    top: int
    bottom: int
    left: int
    right: int
    step: int


def region_grid(polygon: list[Vertex], width: int, height: int) -> SamplingGrid:
    """Bound the polygon and choose a stride within the region sample budget.

    Args:
        polygon: Polygon vertices in source-pixel edge coordinates.
        width: Source or output column count.
        height: Source or output row count.
    """

    top = max(0, math.floor(min(vertex["row"] for vertex in polygon)))
    bottom = min(height, math.ceil(max(vertex["row"] for vertex in polygon)))
    left = max(0, math.floor(min(vertex["column"] for vertex in polygon)))
    right = min(width, math.ceil(max(vertex["column"] for vertex in polygon)))
    row_span, column_span = bottom - top, right - left

    step = max(
        1, math.ceil(math.sqrt(row_span * column_span / MAX_REGION_SAMPLES))
    )

    while (
        math.ceil(row_span / step) * math.ceil(column_span / step)
        > MAX_REGION_SAMPLES
    ):
        sample_count = math.ceil(row_span / step) * math.ceil(
            column_span / step
        )
        step = max(
            step + 1,
            math.ceil(step * math.sqrt(sample_count / MAX_REGION_SAMPLES)),
        )

    return SamplingGrid(top, bottom, left, right, step)


@dataclass(frozen=True, eq=False)
class RegionAnalysis:
    """One polygon request with a borrowed source and fixed scaling reference.

    Polygon geometry remains in pure functions. This object groups the shared
    source, sampling grid, and relative-power reference used by every block.
    """

    source: SourceContext
    polygon: list[Vertex]
    grid: SamplingGrid
    scaling: str
    peak_power: float

    def statistics(self) -> JsonObject:
        """Summarize finite polygon samples without taking ownership of the reader."""

        import numpy as np

        reader = self.source.reader
        top, bottom = self.grid.top, self.grid.bottom
        left, right = self.grid.left, self.grid.right
        step = self.grid.step
        columns = np.arange(left, right, step)
        selected_blocks = []
        label = self._value_label()
        block_rows = REGION_BLOCK_ROWS if step == 1 else 1

        for row in range(top, bottom, step * block_rows):
            stop = min(bottom, row + step * block_rows)
            rows = np.arange(row, stop, step)
            inside_polygon = np.stack(
                [
                    polygon_row_mask(int(source_row), columns, self.polygon)
                    for source_row in rows
                ]
            )

            if not inside_polygon.any():
                continue

            # SarPy's segmented readers can turn a strided intersection into
            # an empty slice when a segment contains no sampled pixel. Keep
            # source reads contiguous; apply the identical stride in NumPy.
            read_stop = row + 1 if step > 1 else stop
            samples = reader.read(
                slice(row, read_stop),
                slice(left, right),
                index=0,
                squeeze=False,
            )[:, ::step]

            values, label = self._block_values(samples, rows, columns)

            values = values[inside_polygon]
            selected_blocks.append(values[np.isfinite(values)])

        values = (
            np.concatenate(selected_blocks)
            if selected_blocks
            else np.array([], dtype=np.float64)
        )

        return {
            "statistics": image_statistics(values),
            "histogram": image_histogram(values),
            "valueLabel": getattr(reader, "value_label", label)
            if self.source.derived
            else label,
            "sampleCount": int(values.size),
            "sampled": step > 1,
        }

    def _value_label(self) -> str:
        """Describe the quantity, including the empty-region fallback."""

        if self.source.derived:
            is_tiff = self.source.reader.reader_type == ReaderType.TIFF
            if is_tiff:
                image = getattr(self.source.reader, "image", None)
                mode = getattr(image, "mode", "F")
            else:
                mode = self.source.reader.get_sidds_as_tuple()[
                    0
                ].Display.PixelType

            uses_rgb_luminance = (
                mode in ("RGB", "RGBA", "P", "CMYK", "YCbCr", "RGBX", "LA")
                or "RGB" in mode
            )
            if uses_rgb_luminance:
                label = RGB_LUMINANCE_LABEL
            elif is_tiff:
                label = SOURCE_INTENSITY_LABEL
            else:
                label = DERIVED_INTENSITY_LABEL
        else:
            label = SCALING_LABELS[self.scaling]

        label = (
            getattr(self.source.reader, "value_label", label)
            if self.source.derived
            else label
        )

        return label

    def _block_values(
        self,
        samples: Samples,
        rows: Sequence[int] | IndexArray,
        columns: Sequence[int] | IndexArray,
    ) -> tuple[FloatArray, str]:
        """Convert one source block using this request's whole-image reference.

        Args:
            samples: Detected or complex samples from a contiguous source read.
            rows: Original source row indices represented by the block.
            columns: Original source column indices represented by the block.
        """

        import numpy as np

        label = SCALING_LABELS[self.scaling]
        if self.source.derived:
            values, label = derived_values(
                samples, self.source.reader.reader_type
            )
        elif self.scaling == ScalingMode.RELATIVE_POWER:
            power = scale_samples(
                samples, self.source.metadata, rows, columns, ScalingMode.POWER
            )

            with np.errstate(divide="ignore", invalid="ignore"):
                has_peak_reference = self.peak_power > 0
                if has_peak_reference:
                    values = np.where(
                        power > 0,
                        POWER_DECIBEL_FACTOR
                        * np.log10(power / self.peak_power),
                        np.nan,
                    )
                else:
                    values = np.full(power.shape, np.nan)
        else:
            values = scale_samples(
                samples, self.source.metadata, rows, columns, self.scaling
            )

        return values, label


def region_image(
    file_path: PathInput,
    polygon: object,
    scaling: str = ScalingMode.AMPLITUDE,
    peak_power: float = 0,
) -> JsonObject:
    """Compute source-polygon percentiles with bounded sampling and contiguous reader blocks.

    Polygon vertices use pixel-edge coordinates. Relative power retains the whole-image
    peak reference, and the result identifies whether the source region was sampled.

    Args:
        file_path: Local source product path; the input is never overwritten.
        polygon: Polygon vertices in source-pixel edge coordinates.
        scaling: Worker scaling identifier selecting the numerical quantity.
        peak_power: Sampled whole-image peak reference for relative-power scaling.
    """

    with reader_session(file_path) as reader:
        source = SourceContext.from_reader(reader)
        validate_polygon(polygon, source.width, source.height)
        vertices = cast("list[Vertex]", polygon)
        source.validate_scaling(scaling)
        grid = region_grid(vertices, source.width, source.height)
        analysis = RegionAnalysis(source, vertices, grid, scaling, peak_power)

        return analysis.statistics()
