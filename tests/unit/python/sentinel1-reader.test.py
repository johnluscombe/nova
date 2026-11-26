"""Manifest, source-value, burst-mask, and XML-boundary tests for Sentinel-1 SAFE."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


import pathlib
import runpy
import sys
import tempfile
import unittest
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
root = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(root / "src-electron/electron-assets/scientific/backend"),
)
write_safe = runpy.run_path(
    str(root / "examples/data/sentinel1/generate-sentinel1.py")
)["write_safe"]
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from readers import set_tiff_band, open_image_reader
from readers.sentinel1 import referenced_file
from ribbon.image.save import export_image


class SentinelTests(unittest.TestCase):
    def tearDown(self):
        """Reset request-local selection between in-process tests."""
        set_tiff_band(1)

    def test_grd_metadata_measurements_and_exact_dn_values(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_safe(
                pathlib.Path(folder) / "product.SAFE", "GRD", 8, 4
            )
            first = render(str(file))
            self.assertEqual(first["metadata"]["Format"], "Sentinel-1 GRD")
            self.assertEqual(first["metadata"]["Polarization"], "VH")
            self.assertIn("Uncalibrated", first["metadata"]["Calibration"])
            self.assertEqual(first["rasterBandCount"], 2)
            self.assertEqual(
                first["rasterBandNames"], ["IW / VH (1)", "IW / VV (2)"]
            )
            self.assertFalse(first["supportsCrop"])
            self.assertNotIn("axes", first)
            self.assertEqual(pixel_image(str(file), 2, 3)["value"], 20)
            set_tiff_band(2)
            second = render(str(file))
            self.assertEqual(second["metadata"]["Polarization"], "VV")
            self.assertEqual(pixel_image(str(file), 2, 3)["value"], 40)
            self.assertEqual(
                slice_image(str(file), "horizontal", 2)["points"][3]["value"],
                40,
            )
            polygon = [
                dict(row=0, column=0),
                dict(row=0, column=8),
                dict(row=4, column=8),
                dict(row=4, column=0),
            ]
            result = region_image(str(file), polygon)
            self.assertEqual(result["sampleCount"], 32)
            self.assertEqual(result["statistics"]["100th percentile"], 64)
            self.assertIn("uncalibrated", result["valueLabel"])

    def test_slc_complex_scaling_and_distinct_burst_masks(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_safe(
                pathlib.Path(folder) / "product.SAFE", "SLC", 8, 4
            )
            image = render(str(file))
            self.assertEqual(image["metadata"]["Format"], "Sentinel-1 SLC")
            self.assertIn("phase", image["scalingOptions"])
            self.assertNotIn("sigma-zero", image["scalingOptions"])
            self.assertEqual(pixel_image(str(file), 1, 3, "real")["value"], 12)
            self.assertEqual(
                pixel_image(str(file), 1, 3, "imaginary")["value"], 24
            )
            self.assertAlmostEqual(
                pixel_image(str(file), 1, 3, "phase")["value"],
                np.degrees(np.arctan2(24, 12)),
            )
            self.assertIsNone(
                pixel_image(str(file), 0, 3, "amplitude")["value"]
            )
            self.assertIsNone(
                pixel_image(str(file), 3, 1, "amplitude")["value"]
            )
            self.assertIsNotNone(
                pixel_image(str(file), 1, 1, "amplitude")["value"]
            )
            self.assertIsNotNone(
                pixel_image(str(file), 3, 2, "amplitude")["value"]
            )
            with self.assertRaisesRegex(ValueError, "Scaling"):
                render(str(file), "sigma-zero")

    def test_missing_annotation_bad_dimensions_and_unsupported_product_fail_clearly(
        self,
    ):
        with tempfile.TemporaryDirectory() as folder:
            file = write_safe(
                pathlib.Path(folder) / "product.SAFE", "GRD", 8, 4
            )
            annotation = sorted((file.parent / "annotation").glob("*.xml"))[0]
            original = annotation.read_text()
            annotation.write_text(
                original.replace("<numberOfLines>4", "<numberOfLines>5")
            )
            with self.assertRaisesRegex(ValueError, "dimensions"):
                render(str(file))
            annotation.write_text(
                original.replace("<productType>GRD", "<productType>OCN")
            )
            with self.assertRaisesRegex(ValueError, "Level-1 GRD and SLC"):
                render(str(file))
            annotation.unlink()
            with self.assertRaisesRegex(ValueError, "Missing"):
                render(str(file))

    def test_xml_and_references_cannot_escape_product_or_expand_entities(self):
        with tempfile.TemporaryDirectory() as folder:
            root = pathlib.Path(folder).resolve()
            for href in (
                "../outside.tif",
                "https://example.com/measurement.tif",
                "C:/outside.tif",
                "/outside.tif",
                "%2e%2e/outside.tif",
            ):
                with self.subTest(href=href), self.assertRaises(ValueError):
                    referenced_file(root, href)
            file = write_safe(root / "product.SAFE", "GRD", 8, 4)
            content = file.read_text()
            file.write_text(content.replace("SENTINEL-1", "SENTINEL-2"))
            with self.assertRaisesRegex(ValueError, "Sentinel-1"):
                render(str(file))
            file.write_text(
                content.replace(
                    "?>",
                    '?><!DOCTYPE XFDU [<!ENTITY x SYSTEM "file:///secret">]>',
                    1,
                )
            )
            with self.assertRaisesRegex(ValueError, "document type"):
                render(str(file))

    def test_export_renders_selected_measurement_and_crop_is_disabled(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_safe(
                pathlib.Path(folder) / "product.SAFE", "GRD", 8, 4
            )
            set_tiff_band(2)
            output = pathlib.Path(folder) / "display.png"
            export_image(
                str(file),
                str(output),
                "amplitude",
                dict(minimum=0, maximum=64, colors=["#000000", "#ffffff"]),
            )
            with Image.open(output) as image:
                self.assertGreater(image.getpixel((3, 2))[0], 100)
            reader = open_image_reader(str(file))
            try:
                with self.assertRaisesRegex(ValueError, "Native SAFE cropping"):
                    reader.crop(output, 0, 0, 2, 2)
            finally:
                reader.close()


if __name__ == "__main__":
    unittest.main()
