"""Export full-resolution display rasters without inventing scientific metadata."""

from __future__ import annotations

import math
import tempfile
from pathlib import Path
from typing import TYPE_CHECKING, Final

import numpy as np
from constants import (
    CPHD_SIGNATURE,
    CRSD_SIGNATURE,
    DISPLAY_STRETCH_PERCENTILES,
    ENVI_EXTENSIONS,
    FLAT_PREVIEW_LEVEL,
    NITF_SIGNATURE,
    POWER_DECIBEL_FACTOR,
    PREVIEW_MAX_SIDE,
    REC709_LUMINANCE_WEIGHTS,
    SAFE_MANIFEST_NAME,
    UAVSAR_EXTENSIONS,
    UINT8_MAX,
)
from enums import RasterEncoder, ScalingMode
from PIL import Image
from readers import (
    NISAR_EXTENSIONS,
    TIFF_SIGNATURES,
    reader_session,
)
from readers.derived import derived_values
from readers.palsar import is_palsar_path
from readers.radarsat import is_radarsat_path
from readers.terrasar import is_terrasar_path
from source_context import SourceContext

from ribbon.edit.color_scale import apply_colors
from ribbon.edit.scaling import scale_samples

if TYPE_CHECKING:
    from collections.abc import Sequence

    from contracts import (
        ColorScale,
        FloatArray,
        IndexArray,
        JsonObject,
        PathInput,
        PixelArray,
        Reader,
        Samples,
    )


OPAQUE_EXPORT_BACKGROUND: Final = "white"
RASTER_EXPORT_FORMATS: Final[dict[str, RasterEncoder]] = {
    ".png": RasterEncoder.PNG,
    ".jpg": RasterEncoder.JPEG,
    ".jpeg": RasterEncoder.JPEG,
    ".tif": RasterEncoder.TIFF,
    ".tiff": RasterEncoder.TIFF,
    ".bmp": RasterEncoder.BMP,
    ".webp": RasterEncoder.WEBP,
}
JPEG_EXPORT_QUALITY: Final = 95


# Compatibility for callers that enumerated the exporter's supported containers.
FORMATS = RASTER_EXPORT_FORMATS


def write_raster(image: Image.Image, output: PathInput) -> None:
    """Encode the requested container, compositing transparency onto white for JPEG.

    Args:
        image: Decoded display image to encode.
        output: Destination path for the generated file.
    """

    kind = RASTER_EXPORT_FORMATS.get(Path(output).suffix.lower())
    if kind is None:
        raise ValueError("Unsupported raster export format")

    if kind in (RasterEncoder.JPEG, RasterEncoder.BMP) and image.mode not in (
        "RGB",
        "L",
    ):
        rgba = image.convert("RGBA")
        background = Image.new("RGB", image.size, OPAQUE_EXPORT_BACKGROUND)
        background.paste(rgba, mask=rgba.getchannel("A"))
        image = background

    options = {}
    if kind == RasterEncoder.JPEG:
        options = {"quality": JPEG_EXPORT_QUALITY}
    elif kind == RasterEncoder.WEBP:
        options = {"lossless": True}

    image.save(output, format=kind.value, **options)


def is_scientific_source(source: PathInput) -> bool:
    """Recognize worker-backed containers without decoding their pixels.

    Args:
        source: Local source product or annotation path.
    """

    with open(source, "rb") as stream:
        header = stream.read(len(NITF_SIGNATURE))

    scientific = (
        is_radarsat_path(source)
        or is_terrasar_path(source)
        or is_palsar_path(source)
        or Path(source).name.lower() == SAFE_MANIFEST_NAME
        or Path(source).suffix.lower() in NISAR_EXTENSIONS
        or Path(source).suffix.lower() in (*UAVSAR_EXTENSIONS, *ENVI_EXTENSIONS)
        or header == NITF_SIGNATURE
        or header[: len(CPHD_SIGNATURE)] in (CPHD_SIGNATURE, CRSD_SIGNATURE)
        or header[: len(CPHD_SIGNATURE)] in TIFF_SIGNATURES
    )

    return scientific


def export_native_raster(
    source: PathInput, output: PathInput, color_scale: ColorScale | None
) -> JsonObject:
    """Export an ordinary display image, optionally applying luminance colors.

    Args:
        source: Local source product or annotation path.
        output: Destination path for the generated file.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    with Image.open(source) as image:
        image.load()
        if color_scale is not None:
            from ribbon.edit.color_scale import apply_colors, validate_scale

            validate_scale(color_scale)
            low = (
                color_scale["minimum"]
                if color_scale["minimum"] is not None
                else 0
            )
            high = (
                color_scale["maximum"]
                if color_scale["maximum"] is not None
                else UINT8_MAX
            )
            if low >= high:
                raise ValueError("Color scale minimum must be below maximum")

            rgba = np.array(image.convert("RGBA"))
            luminance = rgba[..., :3] @ np.array(REC709_LUMINANCE_WEIGHTS)
            rgba[..., :3] = apply_colors(luminance, color_scale, (low, high))
            image = Image.fromarray(rgba)

        write_raster(image, output)

    return {}


def export_preview(
    reader: Reader, height: int, width: int
) -> tuple[Samples, int]:
    """Read a bounded sample grid used for fixed whole-image display limits.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
        height: Source or output row count.
        width: Source or output column count.
    """

    step = max(1, math.ceil(max(height, width) / PREVIEW_MAX_SIDE))
    sampled = []

    for row in range(0, height, step):
        samples = reader.read(
            slice(row, row + 1), slice(0, width, step), index=0, squeeze=False
        )
        sampled.append(samples[0])

    preview = np.stack(sampled)

    return preview, step


def preview_peak(preview: Samples, derived: bool) -> float | None:
    """Retain a single sampled whole-image peak for relative-power exports.

    Args:
        preview: Bounded source sample grid used to establish whole-image display
            limits.
        derived: Whether samples are detected intensities rather than complex signals.
    """

    peak = None
    if not derived:
        peak_values = np.abs(preview.astype(np.complex128)) ** 2
        finite_power = peak_values[np.isfinite(peak_values) & (peak_values > 0)]
        peak = float(finite_power.max()) if finite_power.size else None

    return peak


class ExportMapping:
    """Fixed display interpretation shared by every row of a visual export."""

    def __init__(
        self, reader: Reader, scaling: str, color_scale: ColorScale | None
    ) -> None:
        """Initialize one source interpretation and its fixed preview-derived limits.

        Args:
            reader: Opened source reader; ownership remains with the caller unless
                stated otherwise.
            scaling: Worker scaling identifier selecting the numerical quantity.
            color_scale: Optional source-unit clipping limits and ordered RGB palette.
        """

        self.source = SourceContext.from_reader(reader)
        self.scaling, self.color_scale = scaling, color_scale
        height, width = self.source.height, self.source.width
        preview, step = export_preview(reader, height, width)
        self.preview_shape = preview.shape
        self.preserve = self.source.derived and preview.dtype == np.uint8
        self.peak = preview_peak(preview, self.source.derived)
        reference = self._values(
            preview, range(0, height, step), range(0, width, step)
        )
        finite = np.isfinite(reference) & (
            reference > 0
            if not self.source.derived and scaling == ScalingMode.AMPLITUDE
            else True
        )
        self.low, self.high = (
            np.percentile(reference[finite], DISPLAY_STRETCH_PERCENTILES)
            if finite.any()
            else (0, 0)
        )
        self.color_limits = None
        if self.color_scale is not None:
            from ribbon.edit.color_scale import color_bounds

            self.color_limits = color_bounds(
                reference,
                self.color_scale,
                not self.source.derived and scaling == ScalingMode.AMPLITUDE,
            )

    def channels(self) -> tuple[int, ...]:
        """Return the output channel shape without retaining the preview samples."""

        if self.color_scale is not None:
            channels = (3,)
        elif self.preserve:
            channels = self.preview_shape[2:]
        else:
            channels = ()

        if channels == (1,):
            channels = ()

        return channels

    def row(self, samples: Samples, row: int, width: int) -> PixelArray:
        """Map one full-resolution row into its final display pixels.

        Args:
            samples: Source samples; complex and detected arrays retain their stored
                numerical meaning.
            row: Zero-based source row index.
            width: Source or output column count.
        """

        if self.color_scale is not None:
            data = self._values(samples, [row], range(width))[0]
            return apply_colors(
                data,
                self.color_scale,
                self.color_limits,
                not self.source.derived
                and self.scaling == ScalingMode.AMPLITUDE,
            )

        if self.preserve:
            data = samples[0]
            return (
                data[..., 0] if data.ndim == 2 and data.shape[-1] == 1 else data
            )

        data = self._values(samples, [row], range(width))[0]
        valid = np.isfinite(data) & (
            data > 0
            if not self.source.derived and self.scaling == ScalingMode.AMPLITUDE
            else True
        )
        if self.high > self.low:
            mapped = np.where(
                valid, (data - self.low) / (self.high - self.low), 0
            )
            return (np.clip(mapped, 0, 1) * UINT8_MAX).astype(np.uint8)

        return np.where(valid, FLAT_PREVIEW_LEVEL, 0).astype(np.uint8)

    def _values(
        self,
        samples: Samples,
        rows: Sequence[int] | IndexArray,
        columns: Sequence[int] | IndexArray,
    ) -> FloatArray:
        """Map one source block using the fixed whole-image power reference.

        Args:
            samples: Source samples; complex and detected arrays retain their stored
                numerical meaning.
            rows: Zero-based source row positions.
            columns: Zero-based source column positions.
        """

        if self.source.derived:
            return derived_values(samples, self.source.reader.reader_type)[0]

        if self.scaling == ScalingMode.RELATIVE_POWER:
            power = np.abs(samples.astype(np.complex128)) ** 2

            with np.errstate(divide="ignore", invalid="ignore"):
                if not self.peak:
                    return np.full(power.shape, np.nan)

                valid_power = (power > 0) & np.isfinite(power)

                return np.where(
                    valid_power,
                    POWER_DECIBEL_FACTOR * np.log10(power / self.peak),
                    np.nan,
                )

        result = scale_samples(
            samples, self.source.metadata, rows, columns, self.scaling
        )
        uses_log_amplitude = (
            self.scaling == ScalingMode.AMPLITUDE and self.color_scale is None
        )

        return np.log1p(result) if uses_log_amplitude else result


def write_mapped_raster(output: PathInput, mapping: ExportMapping) -> None:
    """Encode mapped source rows through a disk-backed buffer with bounded memory.

    Args:
        output: Destination path for the generated file.
        mapping: Fixed display interpretation and limits shared by every exported row.
    """

    reader = mapping.source.reader
    height, width = mapping.source.height, mapping.source.width

    with tempfile.TemporaryFile() as buffer:
        pixels = np.memmap(
            buffer,
            dtype=np.uint8,
            mode="w+",
            shape=(height, width) + mapping.channels(),
        )

        for row in range(height):
            samples = reader.read(
                slice(row, row + 1), slice(0, width), index=0, squeeze=False
            )
            pixels[row] = mapping.row(samples, row, width)

        image = Image.fromarray(pixels)

        try:
            write_raster(image, output)
        finally:
            image.close()
            del pixels


def export_image(
    source: PathInput,
    output: PathInput,
    scaling: str,
    color_scale: ColorScale | None = None,
) -> JsonObject:
    """Export a visual raster without replacing the scientific source product.

    Args:
        source: Local source product or annotation path.
        output: Destination path for the generated file.
        scaling: Worker scaling identifier selecting the numerical quantity.
        color_scale: Optional source-unit clipping limits and ordered RGB palette.
    """

    if not is_scientific_source(source):
        return export_native_raster(source, output, color_scale)

    with reader_session(str(source)) as reader:
        mapping = ExportMapping(reader, scaling, color_scale)
        write_mapped_raster(output, mapping)

        return {}
