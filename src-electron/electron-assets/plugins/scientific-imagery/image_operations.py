"""Format-independent preview, slice, and pixel operations used by the JSON worker."""

import base64
import math
from pathlib import Path
from imaging import png_preview
from image_statistics import image_statistics
from readers import open_image_reader, complex_metadata, image_metadata, image_axes
from readers import TIFF_SIGNATURES, NISAR_EXTENSIONS
from readers.derived import render_derived, derived_slice, derived_pixel
from scaling import SCALING_LABELS, scale_samples, scaling_options


def render(file_path, scaling="amplitude", color_scale=None):
    """Read the first source image or channel into a bounded preview and sampled statistics.

    Complex previews retain original dimensions and expose supported scaling modes;
    SIDD and TIFF previews use detected intensity instead of complex interpretation.
    """

    import numpy as np

    with open(file_path, "rb") as source:
        header = source.read(9)

        if (
            Path(file_path).name.lower() != "manifest.safe"
            and Path(file_path).suffix.lower() not in NISAR_EXTENSIONS
            and Path(file_path).suffix.lower()
            not in (
                ".ann",
                ".slc",
                ".mlc",
                ".grd",
                ".hdr",
                ".dat",
                ".img",
                ".bin",
                ".raw",
                ".bil",
                ".bip",
                ".bsq",
                ".sli",
                ".envi",
            )
            and header != b"NITF02.10"
            and header[:4]
            not in (
                *TIFF_SIGNATURES,
                b"CPHD",
                b"CRSD",
            )
        ):
            raise ValueError("Expected a SICD/SIDD NITF 2.1, CPHD, CRSD, or TIFF file")

    reader = open_image_reader(file_path)

    try:
        if reader.reader_type in ("SIDD", "TIFF"):
            if scaling != "amplitude":
                raise ValueError("Derived image pixels do not support complex scaling")

            return render_derived(reader, color_scale)

        metadata = complex_metadata(reader)
        height, width = int(metadata.ImageData.NumRows), int(metadata.ImageData.NumCols)

        if width <= 0 or height <= 0:
            raise ValueError("Invalid signal dimensions")

        step = max(1, math.ceil(max(width, height) / 1600))
        # Read one sampled row at a time, keeping complex sample memory bounded.
        complex_samples = np.empty(
            (math.ceil(height / step), math.ceil(width / step)), dtype=np.complex64
        )

        for output_row, source_row in enumerate(range(0, height, step)):
            samples = reader.read(
                slice(source_row, source_row + 1),
                slice(0, width, step),
                index=0,
                squeeze=False,
            )
            complex_samples[output_row] = samples.reshape(-1)

        values = scale_samples(
            complex_samples,
            metadata,
            range(0, height, step),
            range(0, width, step),
            scaling,
        )
        finite = np.isfinite(values) & (values > 0 if scaling == "amplitude" else True)
        # Preserve the familiar log-amplitude preview. Other modes display their
        # selected numerical quantity with a percentile contrast stretch.
        display = np.log1p(values) if scaling == "amplitude" else values
        pixels = np.zeros(values.shape, dtype=np.uint8)

        if finite.any():
            low, high = np.percentile(display[finite], [1, 99])

            if high > low:
                stretched = np.where(finite, (display - low) / (high - low), 0)
                pixels = np.clip(stretched * 255, 0, 255).astype(np.uint8)
            else:
                pixels[finite] = 127

        if color_scale is not None:
            from color_scale import colorize

            pixels = colorize(values, color_scale, scaling == "amplitude")

        info = image_metadata(metadata)
        info["Scaling"] = SCALING_LABELS[scaling]
        info["Preview"] = (
            "Log amplitude" if scaling == "amplitude" else SCALING_LABELS[scaling]
        ) + ", 1st–99th percentile stretch"
        if color_scale is not None:
            info["Preview"] = (
                "Custom color scale, "
                + SCALING_LABELS[scaling]
                + (" (logarithmic display)" if scaling == "amplitude" else "")
            )

        power = np.abs(complex_samples.astype(np.complex128)) ** 2
        finite_power = power[np.isfinite(power)]
        axes = image_axes(metadata)

        return {
            **(reader.output_info() if hasattr(reader, "output_info") else {}),
            **({"axes": axes} if axes else {}),
            "peakPower": float(finite_power.max()) if finite_power.size else 0,
            "scalingOptions": scaling_options(metadata),
            "scaling": scaling,
            "statistics": image_statistics(values),
            "metadata": info,
            "width": width,
            "height": height,
            "previewDataUrl": "data:image/png;base64,"
            + base64.b64encode(png_preview(pixels)).decode("ascii"),
        }

    finally:
        reader.close()


def slice_image(file_path, orientation, index, scaling="amplitude"):
    """Read bounded source samples along a zero-based row or column in the requested scaling."""

    import numpy as np

    if orientation not in ("horizontal", "vertical"):
        raise ValueError("Invalid slice orientation")

    reader = open_image_reader(file_path)

    try:
        if reader.reader_type in ("SIDD", "TIFF"):
            return derived_slice(reader, orientation, index, scaling)

        metadata = complex_metadata(reader)
        height, width = int(metadata.ImageData.NumRows), int(metadata.ImageData.NumCols)
        limit, length = (
            (height, width) if orientation == "horizontal" else (width, height)
        )

        if index < 0 or index >= limit:
            raise ValueError("Slice index is outside the image")

        step = max(1, math.ceil(length / 4096))
        rows, columns = (
            (slice(index, index + 1), slice(0, width, step))
            if orientation == "horizontal"
            else (slice(0, height, step), slice(index, index + 1))
        )
        samples = reader.read(rows, columns, index=0, squeeze=False)
        values = scale_samples(
            samples,
            metadata,
            range(*rows.indices(height)),
            range(*columns.indices(width)),
            scaling,
        ).reshape(-1)

        return {
            "points": [
                {
                    "position": int(position),
                    "value": float(value) if np.isfinite(value) else None,
                }
                for position, value in zip(range(0, length, step), values)
            ],
            "positionLabel": (
                ("Sample (pixel)" if orientation == "horizontal" else "Vector (pixel)")
                if reader.reader_type in ("CPHD", "CRSD")
                else (
                    "Column (pixel)" if orientation == "horizontal" else "Row (pixel)"
                )
            ),
            "valueLabel": SCALING_LABELS[scaling],
        }
    finally:
        reader.close()


def pixel_image(file_path, row, column, scaling="amplitude", peak_power=None):
    """Read one original complex or detected pixel.

    For relative power, peak_power is the image preview reference rather than the
    selected pixel's own power. Nonfinite numerical results are returned as null.
    """

    import numpy as np

    reader = open_image_reader(file_path)

    try:
        if reader.reader_type in ("SIDD", "TIFF"):
            return derived_pixel(reader, row, column, scaling)

        metadata = complex_metadata(reader)

        if not (
            0 <= row < metadata.ImageData.NumRows
            and 0 <= column < metadata.ImageData.NumCols
        ):
            raise ValueError("Pixel is outside the image")

        samples = reader.read(
            slice(row, row + 1), slice(column, column + 1), index=0, squeeze=False
        )

        if scaling == "relative-power":
            power = float(np.abs(samples.astype(np.complex128)[0, 0]) ** 2)
            value = (
                10 * math.log10(power / peak_power)
                if peak_power is not None and peak_power > 0 and power > 0
                else float("nan")
            )
        else:
            value = float(
                scale_samples(samples, metadata, [row], [column], scaling)[0, 0]
            )

        return {
            "value": value if math.isfinite(value) else None,
            "valueLabel": SCALING_LABELS[scaling],
        }
    finally:
        reader.close()
