"""Family-owned provider routing and third-party reader reuse of shared operations."""

from scientific_test_support import NGA_ROOT, NASA_ROOT


from pathlib import Path
import json
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
from readers import identify_image
from readers.registry import set_provider_directory
import readers.registry as registry
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.edit.crop import crop_image
from readers import open_image_reader, tiff_decode_guard


class FamilyRegistryTests(unittest.TestCase):
    def tearDown(self):
        registry._provider_directory = None

    def test_supported_families_have_unique_owners(self):
        samples = {
            "sicd": "sicd/point-target.sicd",
            "sidd": "sidd/point-target.sidd",
            "cphd": "cphd/point-target.cphd",
            "crsd": "crsd/synthetic.crsd",
            "capella": "capella/synthetic-capella-geo.tif",
            "nisar": "nisar/nisar-demo-goff.h5",
            "uavsar": "uavsar/synthetic-polsar.ann",
        }
        for family, sample in samples.items():
            with self.subTest(family=family):
                self.assertEqual(
                    identify_image(
                        (
                            NGA_ROOT
                            if family in ("sicd", "sidd", "cphd", "crsd")
                            else NASA_ROOT
                            if family == "uavsar"
                            else ROOT
                        )
                        / "examples/data"
                        / sample
                    ),
                    family,
                )

    def test_default_worker_crops_geotiff_and_opens_built_in_nisar(self):
        """Generic image operations must not import an uninstalled family."""

        import os
        import subprocess
        import rasterio

        with rasterio.open(
            ROOT / "examples/data/geotiff/synthetic-geotiff.tif"
        ) as source:
            source_width, source_height = source.width, source.height
        worker = (
            ROOT / "src-electron/electron-assets/scientific/backend/reader.py"
        )
        env = os.environ.copy()
        with tempfile.TemporaryDirectory() as directory:
            result = subprocess.run(
                [
                    sys.executable,
                    "-B",
                    str(worker),
                    str(ROOT / "examples/data/geotiff/synthetic-geotiff.tif"),
                    "--crop",
                    directory,
                    json.dumps(
                        {
                            "left": 0,
                            "top": 0,
                            "width": 2,
                            "height": 2,
                            "sourceWidth": source_width,
                            "sourceHeight": source_height,
                        }
                    ),
                ],
                env=env,
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertTrue(Path(json.loads(result.stdout)["path"]).is_file())
        result = subprocess.run(
            [
                sys.executable,
                "-B",
                str(worker),
                str(ROOT / "examples/data/nisar/nisar-demo-roff.h5"),
                "--identify",
            ],
            env=env,
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), "nisar")

    def test_external_family_uses_shared_preview_and_pixel_pipeline(self):
        """A provider outside the app needs no edits to central dispatch or format enums."""
        with tempfile.TemporaryDirectory() as folder:
            plugin = Path(folder)
            (plugin / "backend").mkdir()
            (plugin / "plugin.json").write_text(
                json.dumps({"id": "example.custom", "extensions": ["custom"]})
            )
            (plugin / "backend/provider.py").write_text("""import numpy as np
from pathlib import Path
from source_adapter import SourceAdapter
class Calibration:
    def options(self): return ["rcs"]
    def apply(self, power, rows, columns, scaling): return power * 7
class Reader:
    reader_type = "CUSTOM_COMPLEX"
    def get_data_size_as_tuple(self): return ((2, 3),)
    def read(self, rows, columns, index=0, squeeze=False): return np.full((2,3), 3+4j)[rows, columns]
    def metadata(self): return {"Format": "Custom scientific product"}
    def close(self): pass

def matches(file_path): return True
def open_reader(file_path, band, max_pixels):
    detected = Path(file_path).read_text() == "detected"
    reader = Reader()
    if detected:
        reader.read = lambda rows, columns, **kwargs: np.full((2, 3), 17)[rows, columns]
    def crop(output, left, top, width, height):
        Path(output).write_text(f"custom crop {left},{top},{width},{height}")
    return SourceAdapter(reader, sample_kind="detected" if detected else "complex", calibration=None if detected else Calibration(), value_label="Custom quantity", axes=lambda: {"row": {"label": "Custom row", "unit": "m", "origin": 0, "spacing": 2}, "column": {"label": "Custom column", "unit": "m", "origin": 1, "spacing": 3}}, crop_extension=".custom", crop=crop)
""")
            source = plugin / "source.custom"
            source.write_text("custom")
            set_provider_directory(str(plugin))
            self.assertEqual(identify_image(source), "example.custom")
            result = render(str(source))
            self.assertEqual(
                result["metadata"]["Format"], "Custom scientific product"
            )
            self.assertEqual(pixel_image(str(source), 1, 2)["value"], 5)
            self.assertIn("power", result["scalingOptions"])
            self.assertEqual(result["axes"]["row"]["spacing"], 2)
            self.assertEqual(
                pixel_image(str(source), 1, 2, "rcs")["value"], 175
            )
            output = crop_image(
                str(source),
                plugin,
                dict(
                    left=1,
                    top=0,
                    width=1,
                    height=2,
                    sourceWidth=3,
                    sourceHeight=2,
                ),
                open_image_reader,
                tiff_decode_guard,
            )
            self.assertEqual(
                Path(output["path"]).read_text(), "custom crop 1,0,1,2"
            )
            self.assertEqual(source.read_text(), "custom")

            source.write_text("detected")
            result = render(str(source))
            self.assertNotIn("scalingOptions", result)
            self.assertEqual(
                result["metadata"]["Statistics quantity"], "Custom quantity"
            )
            self.assertEqual(pixel_image(str(source), 1, 2)["value"], 17)


if __name__ == "__main__":
    unittest.main()
