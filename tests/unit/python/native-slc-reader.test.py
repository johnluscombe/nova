"""Capella SLC source samples, detection, bounded reads, masks, and malformed containers."""

from scientific_test_support import NGA_ROOT


from pathlib import Path
import runpy
import sys
import tempfile
import unittest
import json
import numpy as np
import rasterio

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from ribbon.image.save import export_image
from readers.native_slc import probe_tiff

capella = runpy.run_path(
    str(ROOT / "examples/data/capella/generate-capella.py")
)["write_capella"]


class NativeSlcTests(unittest.TestCase):
    def test_formats_preserve_complex_source_values_and_disable_native_crop(
        self,
    ):
        """All native containers expose the same seven uncalibrated source quantities."""
        with tempfile.TemporaryDirectory() as directory:
            for name, writer, vendor in (("capella.tif", capella, "Capella"),):
                with self.subTest(name=name):
                    source = Path(directory) / name
                    writer(source, width=8, height=4)
                    result = render(str(source), "real")
                    self.assertEqual(
                        result["metadata"]["Format"], f"{vendor} SLC"
                    )
                    self.assertEqual(
                        (result["width"], result["height"]), (8, 4)
                    )
                    self.assertFalse(result["supportsCrop"])
                    self.assertEqual(len(result["scalingOptions"]), 7)
                    self.assertEqual(
                        pixel_image(str(source), 2, 3, "real", 1)["value"], 4
                    )
                    self.assertEqual(
                        pixel_image(str(source), 2, 3, "imaginary", 1)["value"],
                        4,
                    )
                    self.assertAlmostEqual(
                        pixel_image(str(source), 2, 3, "power", 1)["value"], 32
                    )
                    self.assertEqual(
                        slice_image(str(source), "horizontal", 2, "real")[
                            "points"
                        ][3]["value"],
                        4,
                    )
                    polygon = [
                        dict(row=0, column=0),
                        dict(row=0, column=4),
                        dict(row=3, column=4),
                        dict(row=3, column=0),
                    ]
                    self.assertGreater(
                        region_image(str(source), polygon, "power", 1)[
                            "sampleCount"
                        ],
                        0,
                    )
                    output = Path(directory) / (name + ".png")
                    export_image(str(source), str(output), "real")
                    self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))

    def test_tiff_detection_masks_and_real_layout_rejection(self):
        """Never mistake ordinary rasters or amplitude products for complex SLCs."""
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.tif"
            capella(source, width=8, height=4)
            self.assertTrue(probe_tiff(source))
            with rasterio.open(source, "r+") as data:
                mask = np.full((4, 8), 255, dtype="uint8")
                mask[2, 3] = 0
                data.write_mask(mask)
            self.assertIsNone(
                pixel_image(str(source), 2, 3, "real", 1)["value"]
            )
            with rasterio.open(
                source,
                "w",
                driver="GTiff",
                width=8,
                height=4,
                count=1,
                dtype="float32",
            ) as data:
                data.write(np.ones((4, 8), dtype="float32"), 1)
            self.assertFalse(probe_tiff(source))
            with rasterio.open(source, "r+") as data:
                data.update_tags(
                    TIFFTAG_IMAGEDESCRIPTION=json.dumps(
                        {"product_type": "SLC", "collect": {"image": {}}}
                    )
                )
            self.assertTrue(probe_tiff(source))
            with self.assertRaisesRegex(ValueError, "complex measurement band"):
                render(str(source))


if __name__ == "__main__":
    unittest.main()
