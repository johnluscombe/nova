"""Dispatch scientific image worker commands and keep stdout as a JSON-only protocol."""

from __future__ import annotations
import contextlib
import json
import sys
from typing import TYPE_CHECKING, Final
from readers import (
    open_image_reader,
    set_tiff_band,
    set_tiff_pixel_limit,
    tiff_decode_guard,
)
from request_models import ReaderSettings, parse_request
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


def worker_arguments(argv: list[str]) -> list[str]:
    """Apply trailing reader settings and return the remaining command arguments.

    Args:
        argv: Worker arguments, including executable script and source path.
    """

    settings: dict[str, int | str] = {}
    names = {
        ARG_BAND: "band",
        ARG_PIXEL_LIMIT: "max_pixels",
        "--provider-directory": "provider_directory",
    }

    while len(argv) >= 3 and argv[-2] in names:
        key = names[argv[-2]]
        if key in settings:
            raise ValueError(f"Duplicate reader setting: {argv[-2]}")

        settings[key] = (
            argv[-1] if key == "provider_directory" else int(argv[-1])
        )
        argv = argv[:-2]

    validated = ReaderSettings.model_validate(settings)
    if "band" in settings:
        set_tiff_band(validated.band)

    if "max_pixels" in settings:
        set_tiff_pixel_limit(validated.max_pixels)

    if validated.provider_directory is not None:
        from readers.registry import set_provider_directory

        set_provider_directory(validated.provider_directory)

    return argv


def dispatch(argv: list[str]) -> JsonValue:
    """Execute one validated worker command without writing protocol output.

    Args:
        argv: Worker arguments, including executable script and source path.
    """

    request = parse_request(argv)
    source = request.source

    if request.command == "metadata":
        from readers.registry import raw_metadata

        result = raw_metadata(source)
    elif request.command == "identify":
        from readers import identify_image

        result = identify_image(source)
    elif request.command == "render":
        colors = request.colors.model_dump() if request.colors else None
        result = render(source, request.scaling, colors)
    elif request.command == "numerical":
        from ribbon.data.export_numerical import export_numerical

        result = export_numerical(
            source,
            request.output,
            request.options.model_dump(exclude_none=True),
        )
    elif request.command == "export":
        from ribbon.image.save import export_image

        colors = request.colors.model_dump() if request.colors else None
        result = export_image(source, request.output, request.scaling, colors)
    elif request.command == "crop":
        from ribbon.edit.crop import crop_image

        result = crop_image(
            source,
            request.output,
            request.rectangle.model_dump(),
            open_image_reader,
            tiff_decode_guard,
        )
    elif request.command == "region":
        result = region_image(
            source,
            [point.model_dump() for point in request.polygon],
            request.scaling,
            request.peak,
        )
    elif request.command == "pixel":
        result = pixel_image(
            source, request.row, request.column, request.scaling, request.peak
        )
    else:
        result = slice_image(
            source, request.orientation, request.index, request.scaling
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
