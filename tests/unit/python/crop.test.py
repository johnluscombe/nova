"""Source-pixel crop tests, including retained scientific coordinates."""

from __future__ import annotations
import sys
from pathlib import Path
from scientific_test_support import NGA_ROOT

sys.dont_write_bytecode = True
import importlib.util
import pathlib
import shutil
import tempfile
import unittest
import numpy as np
from PIL import Image
from PIL.TiffImagePlugin import ImageFileDirectory_v2

folder = pathlib.Path(__file__).parent
ROOT = pathlib.Path(__file__).resolve().parents[3]
plugin = (
    pathlib.Path(__file__).resolve().parents[3]
    / "src-electron/electron-assets/scientific/backend"
)
sys.path.insert(0, str(plugin))
modules = []

for name in ("reader", "crop"):
    spec = importlib.util.spec_from_file_location(
        "test_" + name,
        plugin / ("ribbon/edit/crop.py" if name == "crop" else "reader.py"),
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    modules.append(module)

reader, crop = modules


def selection(
    left: int,
    top: int,
    width: int,
    height: int,
    source_width: int,
    source_height: int,
) -> dict[str, int]:
    """Build a crop request in original source-pixel coordinates."""

    return dict(
        left=left,
        top=top,
        width=width,
        height=height,
        sourceWidth=source_width,
        sourceHeight=source_height,
    )


def execute(
    source: str | Path, root: str | Path, rectangle: dict[str, int]
) -> Path:
    """Invoke the crop worker helpers with the real source reader and TIFF decode guard."""

    return pathlib.Path(
        crop.crop_image(
            str(source),
            str(root),
            rectangle,
            reader.open_image_reader,
            reader.tiff_decode_guard,
        )["path"]
    )


class CropTests(unittest.TestCase):
    def test_sicd_preserves_complex_values_and_chip_coordinates(self) -> None:
        from sarpy.io.complex.sicd import SICDReader

        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            source = root / "source.sicd"
            shutil.copyfile(
                NGA_ROOT / "examples/data/sicd/point-target.sicd", source
            )
            output = execute(source, root, selection(4, 7, 16, 12, 128, 128))

            with (
                SICDReader(str(source)) as original,
                SICDReader(str(output)) as cropped,
            ):
                np.testing.assert_array_equal(
                    cropped.read(squeeze=False),
                    original.read(slice(7, 19), slice(4, 20), squeeze=False),
                )
                self.assertEqual(
                    cropped.sicd_meta.ImageData.FirstRow,
                    original.sicd_meta.ImageData.FirstRow + 7,
                )
                self.assertEqual(
                    cropped.sicd_meta.ImageData.FirstCol,
                    original.sicd_meta.ImageData.FirstCol + 4,
                )

            result = reader.render(str(output))
            self.assertEqual((result["width"], result["height"]), (16, 12))
            self.assertIn("scalingOptions", result)

    def test_sidd_preserves_pixels_plane_coordinates_and_time_polynomial(
        self,
    ) -> None:
        from sarpy.io.product.sidd import SIDDReader

        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            detected = root / "source.sidd"
            shutil.copyfile(
                NGA_ROOT / "examples/data/sidd/point-target.sidd", detected
            )

            with SIDDReader(str(detected)) as original:
                height, width = original.get_data_size_as_tuple()[0]
                # Detach expected pixels from the source memmap before closing
                # its reader, so Windows can remove the temporary source file.
                pixels = np.array(
                    original.read(slice(3, 13), slice(2, 14), squeeze=False),
                    copy=True,
                )
                plane = original.sidd_meta[0].Measurement.PlaneProjection
                point = plane.ReferencePoint.Point.get_array().copy()
                time = plane.TimeCOAPoly(3, 2)

            output = execute(
                detected, root, selection(2, 3, 12, 10, width, height)
            )

            with SIDDReader(str(output)) as cropped:
                np.testing.assert_array_equal(
                    cropped.read(squeeze=False), pixels
                )
                plane = cropped.sidd_meta[0].Measurement.PlaneProjection
                np.testing.assert_array_equal(
                    plane.ReferencePoint.Point.get_array(), point - [3, 2]
                )
                self.assertAlmostEqual(plane.TimeCOAPoly(0, 0), time)

            self.assertEqual(
                reader.render(str(output))["metadata"]["Format"], "SIDD / NITF"
            )

    def test_tiff_preserves_uint16_and_geotiff_tiepoints(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            source = root / "source.tiff"
            data = (np.arange(63).reshape(7, 9) * 1000).astype("uint16")
            tags = ImageFileDirectory_v2()
            tags[33550], tags[33922] = (
                (2.0, 3.0, 0.0),
                (0.0, 0.0, 0.0, 100.0, 200.0, 0.0),
            )
            Image.fromarray(data).save(source, tiffinfo=tags)
            output = execute(source, root, selection(3, 2, 4, 3, 9, 7))

            with Image.open(output) as image:
                np.testing.assert_array_equal(np.asarray(image), data[2:5, 3:7])
                # GDAL may normalize tiepoints; verify the shifted coordinates,
                # not one particular equivalent TIFF tag representation.
                tie, scale = image.tag_v2[33922], image.tag_v2[33550]
                self.assertEqual(tie[3] - tie[0] * scale[0], 106)
                self.assertEqual(tie[4] + tie[1] * scale[1], 194)

            with self.assertRaises(ValueError):
                execute(source, root, selection(8, 0, 4, 2, 9, 7))


if __name__ == "__main__":
    unittest.main()
