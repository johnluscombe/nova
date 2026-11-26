"""Standalone NISAR offsets, quality fields, exact grids and malformed products."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


from pathlib import Path
import runpy
import sys
import tempfile
import unittest

import h5py
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from readers import open_image_reader, set_tiff_band
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image

write = runpy.run_path(
    str(ROOT / "examples/data/nisar/generate-nisar-offsets.py")
)["write_offsets"]


class OffsetTests(unittest.TestCase):
    def tearDown(self):
        set_tiff_band(1)

    def test_products_instruments_and_all_measurements(self):
        """Signed offsets, variances, zero values and flags retain their source meaning."""
        for kind in ("ROFF", "GOFF"):
            for instrument in ("LSAR", "SSAR"):
                with (
                    self.subTest(kind=kind, instrument=instrument),
                    tempfile.TemporaryDirectory() as folder,
                ):
                    source = write(
                        Path(folder) / "offsets.h5", kind, instrument
                    )
                    first = render(str(source))
                    self.assertEqual(
                        first["metadata"]["Format"], f"NISAR {kind}"
                    )
                    self.assertEqual(first["rasterBandCount"], 62)
                    self.assertIn(
                        "layer1 / alongTrackOffset", first["rasterBandNames"][0]
                    )
                    self.assertNotIn("scalingOptions", first)
                    self.assertEqual(
                        pixel_image(str(source), 2, 3)["value"], -0.25
                    )
                    self.assertEqual(pixel_image(str(source), 1, 1)["value"], 0)
                    self.assertIsNone(pixel_image(str(source), 0, 0)["value"])
                    for selection in range(1, first["rasterBandCount"] + 1):
                        set_tiff_band(selection)
                        result = render(str(source))
                        self.assertFalse(result["supportsCrop"])
                        info = result["metadata"]
                        if info["Layer"].endswith("Variance"):
                            self.assertEqual(info["Stored units"], "meters^2")
                            self.assertIn("square meters", info["Values"])
                        if info["Layer"] == "validDataMask":
                            self.assertIn("Category interpretation", info)
                            self.assertEqual(
                                pixel_image(str(source), 0, 0)["value"], 3
                            )
                    set_tiff_band(1)
                    with self.assertRaises(ValueError):
                        render(str(source), "phase")

    def test_independent_grids_analysis_and_export(self):
        """Each GOFF layer owns its map grid; ROFF uses only the offset radar grid."""
        with tempfile.TemporaryDirectory() as folder:
            for kind in ("ROFF", "GOFF"):
                source = write(Path(folder) / (kind + ".h5"), kind)
                set_tiff_band(1)
                first = render(str(source))
                if kind == "ROFF":
                    self.assertEqual(first["axes"]["column"]["origin"], 800000)
                    self.assertEqual(first["axes"]["row"]["unit"], "s")
                else:
                    self.assertEqual(first["axes"]["column"]["spacing"], 20)
                selection = next(
                    i
                    for i, label in enumerate(first["rasterBandNames"], 1)
                    if "HH / pixelOffsets / layer2 / slantRangeOffset" in label
                )
                set_tiff_band(selection)
                result = render(str(source))
                self.assertEqual(pixel_image(str(source), 2, 3)["value"], 9.75)
                self.assertEqual(
                    slice_image(str(source), "horizontal", 2)["points"][3][
                        "value"
                    ],
                    9.75,
                )
                if kind == "GOFF":
                    self.assertEqual(
                        (result["height"], result["width"]), (6, 10)
                    )
                    self.assertEqual(result["axes"]["column"]["spacing"], 10)
                    self.assertEqual(result["axes"]["row"]["spacing"], -10)
                polygon = [
                    {"row": 0, "column": 0},
                    {"row": 0, "column": 8},
                    {"row": 4, "column": 8},
                    {"row": 4, "column": 0},
                ]
                self.assertEqual(
                    region_image(str(source), polygon)["sampleCount"], 31
                )
                output = Path(folder) / (kind + ".png")
                export_image(str(source), output, "amplitude")
                self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
                reader = open_image_reader(source)
                try:
                    np.testing.assert_equal(
                        reader.read(slice(1, 4, 2), slice(1, 8, 3)),
                        [[0, 9.5, 10.25], [9.75, 10.5, 11.25]],
                    )
                finally:
                    reader.close()

    def test_invalid_layers_units_links_and_grid_fallback(self):
        """Reject unsafe/incorrect arrays; never borrow another layer's coordinates."""
        mutations = (
            "units",
            "shape",
            "encoding",
            "soft",
            "virtual",
            "external",
        )
        for mutation in mutations:
            with (
                self.subTest(mutation=mutation),
                tempfile.TemporaryDirectory() as folder,
            ):
                source = write(Path(folder) / "offsets.h5")
                with h5py.File(source, "a") as file:
                    group = file[
                        "science/LSAR/GOFF/grids/frequencyA/pixelOffsets/HH/layer1"
                    ]
                    if mutation == "units":
                        group["alongTrackOffsetVariance"].attrs["units"] = (
                            "meters"
                        )
                    else:
                        del group["alongTrackOffset"]
                        if mutation == "soft":
                            group["alongTrackOffset"] = h5py.SoftLink(
                                group["slantRangeOffset"].name
                            )
                        elif mutation == "external":
                            group["alongTrackOffset"] = h5py.ExternalLink(
                                "other.h5", "/data"
                            )
                        elif mutation == "virtual":
                            layout = h5py.VirtualLayout(
                                shape=(4, 8), dtype="float32"
                            )
                            group.create_virtual_dataset(
                                "alongTrackOffset", layout
                            )
                        else:
                            group["alongTrackOffset"] = np.ones(
                                (2, 3) if mutation == "shape" else (4, 8),
                                dtype="float32"
                                if mutation == "shape"
                                else "complex64",
                            )
                with self.assertRaises(ValueError):
                    render(str(source))
        with tempfile.TemporaryDirectory() as folder:
            source = write(Path(folder) / "offsets.h5")
            with h5py.File(source, "a") as file:
                del file[
                    "science/LSAR/GOFF/grids/frequencyA/pixelOffsets/HH/layer1/xCoordinates"
                ]
            self.assertNotIn("axes", render(str(source)))
            set_tiff_band(999)
            with self.assertRaisesRegex(ValueError, "selection"):
                render(str(source))


if __name__ == "__main__":
    unittest.main()
