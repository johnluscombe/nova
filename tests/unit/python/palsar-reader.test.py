"""Native CEOS records, paired products, numerical operations and invalid inputs."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


from itertools import product
from pathlib import Path
import runpy
import sys
import tempfile
import unittest

import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from readers import open_image_reader, set_tiff_band
from readers.palsar import PalsarReader
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image

write_product = runpy.run_path(
    str(ROOT / "examples/data/palsar/generate-palsar.py")
)["write_product"]


class PalsarTests(unittest.TestCase):
    def tearDown(self):
        set_tiff_band(1)

    def assert_native_source_entries(self, entry: Path, level: str) -> None:
        """Check each supported entry point against the same stored samples."""

        for prefix in ("LED-", "VOL-", "IMG-HH-", "IMG-HV-"):
            source = entry.with_name(prefix + entry.name[4:])
            reader = open_image_reader(source)
            try:
                samples = reader.read(slice(1, 4, 2), slice(1, 8, 3))
                expected = np.array(
                    [[102, 105, 108], [302, 305, 308]], dtype=np.float64
                )
                if level == "1.1":
                    expected = expected + 1j * np.array([[3, 6, 9], [3, 6, 9]])
                np.testing.assert_array_equal(samples, expected)
                self.assertEqual(
                    reader.output_info()["rasterBandNames"],
                    ["HH", "HV"],
                )
            finally:
                reader.close()

    def test_native_entries_and_all_supported_layouts(self):
        with tempfile.TemporaryDirectory() as directory:
            for mission, level in product(("ALOS", "ALOS2"), ("1.1", "1.5")):
                with self.subTest(mission=mission, level=level):
                    entry = write_product(
                        Path(directory), mission, level, width=8, height=4
                    )
                    self.assert_native_source_entries(entry, level)

                    source_path = str(entry)
                    result = render(source_path)
                    self.assertEqual(
                        (result["width"], result["height"]), (8, 4)
                    )
                    self.assertFalse(result["supportsCrop"])
                    self.assertEqual(result["rasterBandCount"], 2)
                    self.assertNotIn("axes", result)
                    self.assertNotIn("supportsSiddCreation", result)
                    self.assertEqual(result["metadata"]["Product level"], level)
                    if level == "1.1":
                        self.assertEqual(len(result["scalingOptions"]), 7)
                        self.assertEqual(
                            pixel_image(str(entry), 2, 3, "real", 1)["value"],
                            204,
                        )
                        self.assertEqual(
                            pixel_image(str(entry), 2, 3, "imaginary", 1)[
                                "value"
                            ],
                            5,
                        )
                        self.assertAlmostEqual(
                            pixel_image(str(entry), 2, 3, "power", 1)["value"],
                            204**2 + 25,
                        )
                    else:
                        self.assertNotIn("scalingOptions", result)
                        self.assertEqual(
                            pixel_image(str(entry), 2, 3, "amplitude", 1)[
                                "value"
                            ],
                            204,
                        )
                    scaling = "real" if level == "1.1" else "amplitude"
                    horizontal_slice = slice_image(
                        source_path, "horizontal", 2, scaling
                    )
                    self.assertEqual(
                        horizontal_slice["points"][3]["value"], 204
                    )

                    polygon = [
                        {"column": 0, "row": 0},
                        {"column": 7, "row": 0},
                        {"column": 7, "row": 3},
                        {"column": 0, "row": 3},
                    ]
                    region = region_image(source_path, polygon, scaling, 1)
                    self.assertGreater(region["sampleCount"], 0)

                    output = Path(directory) / "export.png"
                    export_image(str(entry), output, scaling)
                    self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))

                    set_tiff_band(2)
                    self.assertEqual(
                        render(str(entry), scaling)["metadata"]["Polarization"],
                        "HV",
                    )
                    self.assertEqual(
                        pixel_image(str(entry), 2, 3, scaling, 1)["value"],
                        10204,
                    )
                    set_tiff_band(1)

    def test_long_rows_keep_exact_strides_across_chunk_boundaries(self):
        with tempfile.TemporaryDirectory() as directory:
            entry = write_product(Path(directory), width=70000, height=2)
            reader = PalsarReader(entry, 2, 0)
            try:
                values = reader.read(slice(1, 2), slice(7, 69999, 217))
                columns = np.arange(7, 69999, 217)
                expected = 10101 + columns + 1j * (columns + 2)
                np.testing.assert_array_equal(values[0], expected)
                self.assertEqual(
                    reader.read(slice(0, 0), slice(0, 3)).shape, (0, 3)
                )
            finally:
                reader.close()

    def test_level_zero_is_rejected_before_interpreting_raw_signals(self):
        with tempfile.TemporaryDirectory() as directory:
            entry = write_product(Path(directory))
            for file in list(Path(directory).iterdir()):
                file.rename(file.with_name(file.name.replace("L1.1", "L1.0")))
            with self.assertRaisesRegex(
                ValueError, "Level 1.1 complex and Level 1.5"
            ):
                PalsarReader(
                    entry.with_name(entry.name.replace("L1.1", "L1.0")), 1, 0
                )

    def test_missing_companions_mission_limits_and_selection(self):
        with tempfile.TemporaryDirectory() as directory:
            entry = write_product(Path(directory), width=8, height=4)
            with self.assertRaisesRegex(ValueError, "polarization"):
                PalsarReader(entry, 3, 0)
            with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                PalsarReader(entry, 1, 31)
            data = entry.read_bytes()
            entry.write_bytes(data.replace(b"ALOS2", b"ERS2 "))
            with self.assertRaisesRegex(ValueError, "mission"):
                PalsarReader(entry, 1, 0)
            entry.write_bytes(data)
            entry.unlink()
            source = next(Path(directory).glob("IMG-HH-*"))
            with self.assertRaisesRegex(ValueError, "matching LED-"):
                PalsarReader(source, 1, 0)

    def test_corrupt_descriptor_truncation_and_line_headers(self):
        with tempfile.TemporaryDirectory() as directory:
            entry = write_product(Path(directory), width=8, height=4)
            source = next(Path(directory).glob("IMG-HH-*"))
            original = source.read_bytes()
            for offset, value in (
                (216, b"0008"),
                (232, b"0002"),
                (248, b"      99"),
                (276, b"9999"),
                (0, b"BAD!"),
            ):
                damaged = bytearray(original)
                damaged[offset : offset + len(value)] = value
                source.write_bytes(damaged)
                with self.subTest(offset=offset), self.assertRaises(ValueError):
                    PalsarReader(entry, 1, 0)
            source.write_bytes(original[:-1])
            with self.assertRaisesRegex(ValueError, "Truncated"):
                PalsarReader(entry, 1, 0)
            damaged = bytearray(original)
            damaged[720:724] = b"BAD!"
            source.write_bytes(damaged)
            reader = PalsarReader(entry, 1, 0)
            try:
                with self.assertRaisesRegex(ValueError, "line record"):
                    reader.read(slice(0, 1), slice(0, 2))
                with self.assertRaisesRegex(ValueError, "positive strides"):
                    reader.read(slice(None, None, -1), slice(None))
            finally:
                reader.close()


if __name__ == "__main__":
    unittest.main()
