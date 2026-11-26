"""Capella GEC/GEO recognition, source values, map axes, masks and validation."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


import json
from pathlib import Path
import runpy
import sys
import tempfile
import unittest

import numpy as np
import rasterio
from rasterio.transform import Affine

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from readers import open_image_reader, set_tiff_pixel_limit
from readers.native_slc import probe_tiff
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from ribbon.view.pixel_values import pixel_image

write = runpy.run_path(str(ROOT / "examples/data/capella/generate-capella.py"))[
    "write_detected"
]


class CapellaDetectedTests(unittest.TestCase):
    def tearDown(self):
        set_tiff_pixel_limit(1_000_000_000)

    def test_products_preserve_stored_values_masks_units_and_coordinates(self):
        for kind in ("GEC", "GEO"):
            with (
                self.subTest(kind=kind),
                tempfile.TemporaryDirectory() as directory,
            ):
                source = write(Path(directory) / "product.tif", kind, 8, 4)
                self.assertTrue(probe_tiff(source))
                result = render(str(source))
                self.assertEqual(
                    result["metadata"]["Format"], "Capella " + kind
                )
                self.assertEqual(result["metadata"]["scale_factor"], "0.125")
                self.assertEqual(
                    result["metadata"]["radiometry"], "sigma_nought"
                )
                self.assertNotIn("scalingOptions", result)
                self.assertFalse(result["supportsCrop"])
                self.assertEqual(result["axes"]["column"]["origin"], 500001)
                self.assertEqual(result["axes"]["row"]["spacing"], -3)
                self.assertEqual(pixel_image(str(source), 2, 3)["value"], 204)
                self.assertEqual(pixel_image(str(source), 1, 1)["value"], 0)
                self.assertIsNone(pixel_image(str(source), 0, 0)["value"])
                self.assertEqual(
                    slice_image(str(source), "horizontal", 2)["points"][3][
                        "value"
                    ],
                    204,
                )
                polygon = [
                    {"row": 0, "column": 0},
                    {"row": 0, "column": 8},
                    {"row": 4, "column": 8},
                    {"row": 4, "column": 0},
                ]
                self.assertEqual(
                    region_image(str(source), polygon)["sampleCount"], 31
                )
                reader = open_image_reader(source)
                try:
                    np.testing.assert_array_equal(
                        reader.read(slice(1, 4, 2), slice(2, 8, 3)),
                        [[103, 106], [303, 306]],
                    )
                finally:
                    reader.close()
                output = Path(directory) / "export.png"
                export_image(str(source), output, "amplitude")
                self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
                with self.assertRaises(ValueError):
                    render(str(source), "phase")
                set_tiff_pixel_limit(31)
                with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                    render(str(source))
                set_tiff_pixel_limit(1_000_000_000)

    def test_malformed_dimensions_bands_complex_data_and_json(self):
        for mode in ("dimensions", "bands", "complex", "json"):
            with (
                self.subTest(mode=mode),
                tempfile.TemporaryDirectory() as directory,
            ):
                source = write(
                    Path(directory) / "product.tif", width=8, height=4
                )
                with rasterio.open(source) as data:
                    profile = data.profile.copy()
                    description = data.tags()["TIFFTAG_IMAGEDESCRIPTION"]
                metadata = json.loads(description)
                if mode == "dimensions":
                    metadata["collect"]["image"]["rows"] = 99
                if mode == "bands":
                    profile["count"] = 2
                if mode == "complex":
                    profile.update(dtype="complex64", nodata=None)
                with rasterio.open(source, "w", **profile) as data:
                    data.write(
                        np.ones(
                            (profile["count"], 4, 8), dtype=profile["dtype"]
                        )
                    )
                    data.update_tags(
                        TIFFTAG_IMAGEDESCRIPTION="{bad json"
                        if mode == "json"
                        else json.dumps(metadata)
                    )
                with self.assertRaises(ValueError):
                    render(str(source))

    def test_coordinates_fallback_and_sidecars_are_not_followed(self):
        with tempfile.TemporaryDirectory() as directory:
            source = write(Path(directory) / "product.tif", width=8, height=4)
            # Embedded metadata alone is authoritative; asset URLs are never fetched.
            source.with_name(source.stem + "_extended.json").write_text(
                "invalid"
            )
            source.with_suffix(".json").write_text(
                '{"assets":{"image":{"href":"https://example.invalid/remote.tif"}}}'
            )
            with rasterio.open(source, "r+") as data:
                data.transform = Affine(2, 0.5, 500000, 0, -3, 6000000)
            result = render(str(source))
            self.assertNotIn("axes", result)
            self.assertIn("Coordinate notice", result["metadata"])
            self.assertEqual(result["metadata"]["Format"], "Capella GEO")


if __name__ == "__main__":
    unittest.main()
