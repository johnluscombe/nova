"""Dispatch scientific image worker commands and keep stdout as a JSON-only protocol."""

import contextlib
import json
import sys
from image_operations import render, slice_image, pixel_image
from region_statistics import region_image
from readers import (
    open_image_reader,
    set_tiff_pixel_limit,
    set_tiff_band,
    tiff_decode_guard,
)


def main():
    """Dispatch the worker command and emit exactly one JSON result to stdout.

    Library output and readable failures go to stderr; a failure returns a nonzero
    exit status so the Electron host can reject the operation.
    """

    try:
        argv = sys.argv

        while len(argv) >= 3 and argv[-2] in ("--max-tiff-pixels", "--tiff-band"):
            value = int(argv[-1])
            if argv[-2] == "--tiff-band":
                set_tiff_band(value)
            else:
                if value < 0:
                    raise ValueError("maxTiffPixels must be a nonnegative integer")
                set_tiff_pixel_limit(value)
            argv = argv[:-2]

        # Keep library logging away from the stdout JSON protocol.
        with contextlib.redirect_stdout(sys.stderr):
            if len(argv) == 3 and argv[2] == "--probe-vendor":
                from readers.native_slc import probe_tiff

                result = probe_tiff(argv[1])
            elif len(argv) == 5 and argv[2] == "--display":
                result = render(argv[1], argv[3], json.loads(argv[4]))
            elif len(argv) in (5, 6) and argv[2] == "--export":
                import export_image

                result = export_image.export_image(
                    argv[1],
                    argv[3],
                    argv[4],
                    json.loads(argv[5]) if len(argv) == 6 else None,
                )
            elif len(argv) == 5 and argv[2] == "--crop":
                from crop import crop_image

                result = crop_image(
                    argv[1],
                    argv[3],
                    json.loads(argv[4]),
                    open_image_reader,
                    tiff_decode_guard,
                )
            elif len(argv) == 5 and argv[2] == "--create-sidd":
                from sidd_creation import create_sidd

                result = create_sidd(argv[1], argv[3], json.loads(argv[4]))
            elif len(argv) == 5 and argv[2] == "--form-sicd":
                from formation import form_sicd

                result = form_sicd(argv[1], argv[3], json.loads(argv[4]))
            elif len(argv) == 6 and argv[2] == "--region":
                result = region_image(
                    argv[1], json.loads(argv[3]), argv[4], float(argv[5])
                )
            elif len(argv) == 7 and argv[2] == "--pixel":
                result = pixel_image(
                    argv[1], int(argv[3]), int(argv[4]), argv[5], float(argv[6])
                )
            elif len(argv) in (5, 6) and argv[2] == "--slice":
                result = slice_image(
                    argv[1],
                    argv[3],
                    int(argv[4]),
                    argv[5] if len(argv) == 6 else "amplitude",
                )
            elif len(argv) == 4 and argv[2] == "--scaling":
                result = render(argv[1], argv[3])
            elif len(argv) == 2:
                result = render(argv[1])
            else:
                raise ValueError(
                    "Expected a file or a file with --slice orientation index"
                )

        print(json.dumps(result, allow_nan=False))

        return 0
    except ImportError as error:
        print(
            f"Missing image dependency: {error}. Install the plugin's requirements.txt into your configured Python environment.",
            file=sys.stderr,
        )
    except Exception as error:
        print(f"Scientific Imagery could not read the image: {error}", file=sys.stderr)

    return 1


if __name__ == "__main__":
    sys.exit(main())
