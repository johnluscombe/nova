"""Dispatch scientific image worker commands and keep stdout as a JSON-only protocol."""

from __future__ import annotations

import contextlib
import json
import sys
from typing import TYPE_CHECKING, Final

from enums import ScalingMode
from readers import (
    open_image_reader,
    set_tiff_band,
    set_tiff_pixel_limit,
    tiff_decode_guard,
)
from ribbon.analysis.polygon import region_image
from ribbon.analysis.slice import slice_image
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image

if TYPE_CHECKING:
    from contracts import JsonValue


ARG_BAND: Final = "--tiff-band"
ARG_PIXEL_LIMIT: Final = "--max-tiff-pixels"
ARG_DISPLAY: Final = "--display"
ARG_SCALING: Final = "--scaling"
ARG_SLICE: Final = "--slice"
ARG_PIXEL: Final = "--pixel"
ARG_REGION: Final = "--region"
ARG_CROP: Final = "--crop"
ARG_EXPORT: Final = "--export"
ARG_PROBE_VENDOR: Final = "--probe-vendor"
ARG_PROBE_RADARSAT: Final = "--probe-radarsat"
ARG_CREATE_SIDD: Final = "--create-sidd"
ARG_FORM_SICD: Final = "--form-sicd"


def worker_arguments(argv: list[str]) -> list[str]:
    """Apply trailing reader settings and return the remaining command arguments.

    Args:
        argv: Worker arguments, including executable script and source path.
    """

    while len(argv) >= 3 and argv[-2] in (
        ARG_PIXEL_LIMIT,
        ARG_BAND,
        "--provider-directory",
    ):
        if argv[-2] == "--provider-directory":
            from readers.registry import set_provider_directory

            set_provider_directory(argv[-1])
            argv = argv[:-2]
            continue
        value = int(argv[-1])
        if argv[-2] == ARG_BAND:
            set_tiff_band(value)
        else:
            if value < 0:
                raise ValueError("maxTiffPixels must be a nonnegative integer")

            set_tiff_pixel_limit(value)

        argv = argv[:-2]

    return argv


def dispatch(argv: list[str]) -> JsonValue:
    """Execute one validated worker command without writing protocol output.

    Args:
        argv: Worker arguments, including executable script and source path.
    """

    if len(argv) == 3 and argv[2] == "--identify":
        from readers import identify_image

        result = identify_image(argv[1])
    elif len(argv) == 3 and argv[2] == ARG_PROBE_RADARSAT:
        from readers.radarsat import probe_product

        result = probe_product(argv[1])
    elif len(argv) == 3 and argv[2] == ARG_PROBE_VENDOR:
        from readers.native_slc import probe_tiff

        result = probe_tiff(argv[1])
    elif len(argv) == 5 and argv[2] == ARG_DISPLAY:
        result = render(argv[1], argv[3], json.loads(argv[4]))
    elif len(argv) == 5 and argv[2] == "--export-numerical":
        from ribbon.data.export_numerical import export_numerical

        result = export_numerical(argv[1], argv[3], json.loads(argv[4]))
    elif len(argv) in (5, 6) and argv[2] == ARG_EXPORT:
        from ribbon.image.save import export_image

        result = export_image(
            argv[1],
            argv[3],
            argv[4],
            json.loads(argv[5]) if len(argv) == 6 else None,
        )
    elif len(argv) == 5 and argv[2] == ARG_CROP:
        from ribbon.edit.crop import crop_image

        result = crop_image(
            argv[1],
            argv[3],
            json.loads(argv[4]),
            open_image_reader,
            tiff_decode_guard,
        )
    elif len(argv) == 5 and argv[2] == ARG_CREATE_SIDD:
        from ribbon.data.create_sidd import create_sidd

        result = create_sidd(argv[1], argv[3], json.loads(argv[4]))
    elif len(argv) == 5 and argv[2] == ARG_FORM_SICD:
        from ribbon.data.form_sicd import form_sicd

        result = form_sicd(argv[1], argv[3], json.loads(argv[4]))
    elif len(argv) == 6 and argv[2] == ARG_REGION:
        result = region_image(
            argv[1], json.loads(argv[3]), argv[4], float(argv[5])
        )
    elif len(argv) == 7 and argv[2] == ARG_PIXEL:
        result = pixel_image(
            argv[1], int(argv[3]), int(argv[4]), argv[5], float(argv[6])
        )
    elif len(argv) in (5, 6) and argv[2] == ARG_SLICE:
        result = slice_image(
            argv[1],
            argv[3],
            int(argv[4]),
            argv[5] if len(argv) == 6 else ScalingMode.AMPLITUDE,
        )
    elif len(argv) == 4 and argv[2] == ARG_SCALING:
        result = render(argv[1], argv[3])
    elif len(argv) == 2:
        result = render(argv[1])
    else:
        raise ValueError(
            "Expected a file or a file with --slice orientation index"
        )

    return result


def main() -> int:
    """Dispatch the worker command and emit exactly one JSON result to stdout.

    Library output and readable failures go to stderr; a failure returns a nonzero
    exit status so the Electron host can reject the operation.
    """

    try:
        argv = worker_arguments(sys.argv)

        # Keep library logging away from the stdout JSON protocol.
        with contextlib.redirect_stdout(sys.stderr):
            result = dispatch(argv)

        print(json.dumps(result, allow_nan=False))

        return 0
    except ImportError as error:
        print(
            f"Missing image dependency: {error}. Install the plugin's backend/requirements.txt into your configured Python environment.",
            file=sys.stderr,
        )
    except Exception as error:
        print(
            f"Scientific Imagery could not read the image: {error}",
            file=sys.stderr,
        )

    return 1


if __name__ == "__main__":
    sys.exit(main())
