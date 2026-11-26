"""NISAR interferometric quantities, independent source grids, and malformed data."""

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
from PIL import Image

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from readers import set_tiff_band, open_image_reader
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from ribbon.image.save import export_image

write = runpy.run_path(
    str(ROOT / "examples/data/nisar/generate-nisar-interferometry.py")
)["write_insar"]


class InsarTests(unittest.TestCase):
    def tearDown(self):
        """Restore the request-local layer selector."""
        set_tiff_band(1)

    def test_quantities_units_and_all_available_layers(self):
        """Real angles/coherence remain real, flags remain codes, and wrapped data retains I/Q."""
        with tempfile.TemporaryDirectory() as folder:
            for kind in ("RIFG", "RUNW", "GUNW"):
                file = write(
                    Path(folder) / (kind + ".h5"), kind, width=8, height=4
                )
                set_tiff_band(1)
                first = render(str(file))
                self.assertEqual(first["metadata"]["Format"], "NISAR " + kind)
                if kind == "RIFG":
                    self.assertEqual(first["scaling"], "phase")
                    self.assertAlmostEqual(
                        pixel_image(str(file), 2, 3, "phase")["value"],
                        np.degrees(0.8),
                        places=5,
                    )
                else:
                    self.assertNotIn("scalingOptions", first)
                    self.assertEqual(
                        pixel_image(str(file), 2, 3)["value"], -0.25
                    )
                    self.assertEqual(pixel_image(str(file), 1, 1)["value"], 0)
                    self.assertIn("radians", first["metadata"]["Values"])
                for selection, label in enumerate(first["rasterBandNames"], 1):
                    set_tiff_band(selection)
                    result = render(str(file))
                    self.assertFalse(result["supportsCrop"])
                    self.assertIn(
                        "no displacement conversion",
                        result["metadata"]["Values"],
                    )
                    self.assertIsNone(pixel_image(str(file), 0, 0)["value"])
                    if "coherenceMagnitude" in label:
                        # The dimension belongs to the currently selected grid, not a name substring.
                        expected = 0.2 + 3 / (result["width"] + 1) * 0.6
                        self.assertAlmostEqual(
                            pixel_image(str(file), 2, 3)["value"],
                            expected,
                            places=5,
                        )
                    if result["metadata"]["Layer"] in (
                        "connectedComponents",
                        "validDataMask",
                        "mask",
                    ):
                        self.assertIn(
                            "Category interpretation", result["metadata"]
                        )

    def test_gunw_grids_and_layer_source_exports(self):
        """Wrapped/unwrapped/offset families keep their independent dimensions and spacing."""
        with tempfile.TemporaryDirectory() as folder:
            file = write(Path(folder) / "gunw.h5", width=8, height=4)
            first = render(str(file))
            for target, dimensions, step in (
                ("HH / unwrappedInterferogram / unwrappedPhase", (8, 4), 20),
                (
                    "HH / wrappedInterferogram / wrappedInterferogram",
                    (16, 8),
                    10,
                ),
                ("HH / pixelOffsets / slantRangeOffset", (4, 2), 40),
            ):
                index = next(
                    i
                    for i, name in enumerate(first["rasterBandNames"], 1)
                    if target in name
                )
                set_tiff_band(index)
                result = render(str(file))
                self.assertEqual(
                    (result["width"], result["height"]), dimensions
                )
                self.assertEqual(result["axes"]["column"]["spacing"], step)
                self.assertEqual(result["axes"]["row"]["spacing"], -step)
                self.assertEqual(result["axes"]["column"]["origin"], 500000)
                output = Path(folder) / f"layer-{index}.png"
                export_image(
                    str(file),
                    str(output),
                    "phase" if "scalingOptions" in result else "amplitude",
                )
                with Image.open(output) as image:
                    self.assertEqual(image.size, dimensions)

    def test_radar_coordinates_regions_and_acquisition_pair(self):
        """RUNW source values are radians on slant range/time coordinates, not displacement."""
        with tempfile.TemporaryDirectory() as folder:
            file = write(
                Path(folder) / "runw.h5",
                "RUNW",
                width=8,
                height=4,
                instrument="SSAR",
            )
            result = render(str(file))
            self.assertEqual(result["axes"]["column"]["origin"], 800000)
            self.assertEqual(result["axes"]["row"]["unit"], "s")
            self.assertIn("2026-01-01", result["metadata"]["Time reference"])
            self.assertIn(
                "2026-01-13",
                result["metadata"]["Secondary acquisition start (UTC)"],
            )
            self.assertEqual(
                slice_image(str(file), "horizontal", 2)["points"][3]["value"],
                -0.25,
            )
            polygon = [
                dict(row=0, column=0),
                dict(row=0, column=8),
                dict(row=4, column=8),
                dict(row=4, column=0),
            ]
            self.assertEqual(
                region_image(str(file), polygon)["sampleCount"], 31
            )

    def test_encodings_units_grid_shapes_and_external_links(self):
        """Invalid science layouts fail explicitly before reading samples."""
        with tempfile.TemporaryDirectory() as folder:
            for invalid in ("shape", "type", "units", "external", "soft"):
                file = write(
                    Path(folder) / "invalid.h5", "RUNW", width=8, height=4
                )
                with h5py.File(file, "a") as product:
                    group = product[
                        "science/LSAR/RUNW/swaths/frequencyA/interferogram/HH"
                    ]
                    if invalid == "units":
                        group["unwrappedPhase"].attrs["units"] = "degrees"
                    else:
                        del group["unwrappedPhase"]
                        if invalid == "shape":
                            group["unwrappedPhase"] = np.ones(
                                (4, 7), dtype="float32"
                            )
                        elif invalid == "type":
                            group["unwrappedPhase"] = np.ones(
                                (4, 8), dtype="complex64"
                            )
                        elif invalid == "external":
                            group["unwrappedPhase"] = h5py.ExternalLink(
                                "outside.h5", "/phase"
                            )
                        else:
                            group["unwrappedPhase"] = h5py.SoftLink(
                                "coherenceMagnitude"
                            )
                with (
                    self.subTest(invalid=invalid),
                    self.assertRaises(ValueError),
                ):
                    render(str(file))


if __name__ == "__main__":
    unittest.main()
