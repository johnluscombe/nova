"""JPEG 2000 containers, source precision, RGB previews, coordinates, and exports."""

import base64
import io
import json
import runpy
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
import numpy as np
import rasterio
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
import readers.registry as registry
from readers import (
    open_image_reader,
    set_tiff_band,
    set_tiff_pixel_limit,
    tiff_decode_guard,
)
from readers.registry import raw_metadata, set_provider_directory
from ribbon.analysis.slice import slice_image
from ribbon.data.export_numerical import export_numerical
from ribbon.edit.crop import crop_image
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image

write_examples = runpy.run_path(
    str(ROOT / "examples/data/jpeg2000/generate-jpeg2000.py")
)["write_examples"]


class Jpeg2000Tests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.root = write_examples(self.temporary.name)
        set_provider_directory(
            str(ROOT / "src-electron/electron-assets/plugins/raster")
        )

    def tearDown(self) -> None:
        set_tiff_band(1)
        set_tiff_pixel_limit(None)
        self.temporary.cleanup()
        registry._provider_directory = None

    def test_rgb_colors_band_selection_and_visual_export(self) -> None:
        source = str(self.root / "rgb.jp2")
        image = render(source)
        self.assertEqual(image["metadata"]["Format"], "JPEG 2000")
        self.assertEqual(image["rasterBandCount"], 4)
        self.assertEqual(image["rasterBandNames"][0], "RGB composite")
        with Image.open(
            io.BytesIO(base64.b64decode(image["previewDataUrl"].split(",")[1]))
        ) as preview:
            self.assertEqual(preview.getpixel((3, 2)), (21, 18, 20))
        output = self.root / "export.png"
        export_image(source, output, "amplitude")
        with Image.open(output) as exported:
            self.assertEqual(exported.getpixel((3, 2)), (21, 18, 20))
        set_tiff_band(3)
        self.assertEqual(pixel_image(source, 2, 3)["value"], 18)
        metadata = json.loads(raw_metadata(source)["content"])
        self.assertEqual(metadata["driver"], "JP2OpenJPEG")
        self.assertEqual(len(metadata["bands"]), 3)

    def test_rgba_preview_retains_transparency(self) -> None:
        pixels = np.full((8, 8, 4), (32, 64, 128, 128), dtype=np.uint8)
        source = self.root / "transparent.jp2"
        from rasterio.enums import ColorInterp

        with rasterio.open(
            source,
            "w",
            driver="JP2OpenJPEG",
            width=8,
            height=8,
            count=4,
            dtype="uint8",
            REVERSIBLE="YES",
            QUALITY=100,
            RESOLUTIONS=2,
            **{"1BIT_ALPHA": "NO"},
        ) as output:
            output.write(pixels.transpose(2, 0, 1))
            output.colorinterp = (
                ColorInterp.red,
                ColorInterp.green,
                ColorInterp.blue,
                ColorInterp.alpha,
            )
        image = render(str(source))
        with Image.open(
            io.BytesIO(base64.b64decode(image["previewDataUrl"].split(",")[1]))
        ) as preview:
            self.assertEqual(preview.getpixel((2, 2)), (32, 64, 128, 128))

    def test_source_precision_georeferencing_and_lossless_geotiff_crop(
        self,
    ) -> None:
        source = str(self.root / "georeferenced-uint16.jp2")
        image = render(source)
        self.assertEqual(pixel_image(source, 2, 3)["value"], 1203)
        self.assertEqual(image["axes"]["column"]["origin"], 500005)
        self.assertEqual(
            slice_image(source, "horizontal", 2)["points"][3]["value"], 1203
        )
        numerical = self.root / "values.npz"
        export_numerical(source, numerical, {})
        with np.load(numerical, allow_pickle=False) as exported:
            self.assertEqual(exported["values"][2, 3], 1203)
        output = crop_image(
            source,
            self.root,
            {
                "left": 2,
                "top": 1,
                "width": 8,
                "height": 4,
                "sourceWidth": 32,
                "sourceHeight": 24,
            },
            open_image_reader,
            tiff_decode_guard,
        )
        with rasterio.open(output["path"]) as cropped:
            self.assertEqual(cropped.driver, "GTiff")
            self.assertEqual(cropped.dtypes, ("uint16",))
            self.assertEqual(int(cropped.read(1)[1, 1]), 1203)
            self.assertEqual(cropped.transform.c, 500020)
            self.assertEqual(cropped.transform.f, 4499980)

    def test_raw_codestream_aliases_lossy_images_and_rejection(self) -> None:
        for extension in ("j2k", "j2c", "jpc"):
            source = self.root / f"alias.{extension}"
            shutil.copyfile(self.root / "raw.j2k", source)
            self.assertEqual(pixel_image(source, 2, 3)["value"], 1203)
        self.assertEqual(render(str(self.root / "lossy.jp2"))["width"], 32)
        source = str(self.root / "rgb.jp2")
        set_tiff_pixel_limit(10)
        with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
            render(source)
        set_tiff_pixel_limit(None)
        set_tiff_band(99)
        with self.assertRaisesRegex(ValueError, "band range"):
            render(source)
        set_tiff_band(1)
        invalid = self.root / "broken.jp2"
        invalid.write_bytes(b"Not JPEG 2000")
        with self.assertRaisesRegex(ValueError, "recognizes"):
            open_image_reader(invalid)


if __name__ == "__main__":
    unittest.main()
