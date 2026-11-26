"""UAVSAR complex/power decoding, annotation pairing, coordinates, and malformed inputs."""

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
import numpy as np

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
from ribbon.edit.crop import crop_image
from readers import tiff_decode_guard

write = runpy.run_path(str(ROOT / "examples/data/uavsar/generate-uavsar.py"))[
    "write_uavsar"
]


class UavsarTests(unittest.TestCase):
    def tearDown(self):
        """Avoid retaining one source selector between worker-like test requests."""
        set_tiff_band(1)

    def test_all_layers_values_coordinates_statistics_and_exports(self):
        """Real covariance power is retained while complex I/Q uses the common seven modes."""
        with tempfile.TemporaryDirectory() as directory:
            source = write(directory, 8, 4)
            for selection in range(1, 17):
                with self.subTest(selection=selection):
                    set_tiff_band(selection)
                    real = selection in (5, 6, 7, 11, 12, 13)
                    result = render(
                        str(source), "amplitude" if real else "real"
                    )
                    self.assertFalse(result["supportsCrop"])
                    self.assertEqual(result["rasterBandCount"], 16)
                    self.assertEqual(
                        result["axes"]["column"]["unit"],
                        "degree" if selection >= 11 else "m",
                    )
                    if real:
                        factor = (
                            selection - 4 if selection < 11 else selection - 10
                        )
                        expected = factor * 6
                        self.assertNotIn("scalingOptions", result)
                    else:
                        factor = (
                            selection
                            if selection <= 4
                            else selection - 4
                            if selection < 11
                            else selection - 10
                        )
                        expected = factor * 4
                        self.assertEqual(len(result["scalingOptions"]), 7)
                    scaling = "amplitude" if real else "real"
                    self.assertEqual(
                        pixel_image(str(source), 2, 3, scaling, 1)["value"],
                        expected,
                    )
                    self.assertEqual(
                        slice_image(str(source), "horizontal", 2, scaling)[
                            "points"
                        ][3]["value"],
                        expected,
                    )
                    self.assertIsNone(
                        pixel_image(str(source), 0, 0, scaling, 1)["value"]
                    )
                    polygon = [
                        dict(row=0, column=0),
                        dict(row=0, column=4),
                        dict(row=3, column=4),
                        dict(row=3, column=0),
                    ]
                    region = region_image(str(source), polygon, scaling, 1)
                    self.assertGreater(region["sampleCount"], 0)
                    output = Path(directory) / f"layer-{selection}.png"
                    export_image(str(source), str(output), scaling)
                    self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
            with self.assertRaisesRegex(ValueError, "UAVSAR cropping"):
                crop_image(
                    str(source),
                    directory,
                    dict(left=0, top=0, width=2, height=2),
                    open_image_reader,
                    tiff_decode_guard,
                )

    def test_binary_pairing_partial_downloads_and_ambiguous_annotations(self):
        """Direct rasters retain their own channel; an annotation may describe absent downloads."""
        with tempfile.TemporaryDirectory() as directory:
            source = write(directory, 8, 4)
            binary = Path(directory) / "synthetic_VV.slc"
            result = render(str(binary), "imaginary")
            self.assertEqual(result["rasterBandCount"], 1)
            self.assertEqual(
                pixel_image(str(binary), 2, 3, "imaginary", 1)["value"], 16
            )
            (Path(directory) / "synthetic_HV.slc").unlink()
            self.assertEqual(render(str(source))["rasterBandCount"], 15)
            duplicate = source.with_name("duplicate.ann")
            duplicate.write_text(source.read_text())
            with self.assertRaisesRegex(ValueError, "exactly one"):
                open_image_reader(str(binary))

    def test_references_dimensions_byte_order_and_truncation_are_validated(
        self,
    ):
        """Reject escaped paths and malformed encodings before constructing a mapping."""
        with tempfile.TemporaryDirectory() as directory:
            for invalid in (
                "truncated",
                "escape",
                "endian",
                "fraction",
                "duplicate",
                "size",
            ):
                source = write(directory, 8, 4)
                text = source.read_text()
                if invalid == "truncated":
                    (Path(directory) / "synthetic_HH.slc").write_bytes(b"bad")
                elif invalid == "escape":
                    text = text.replace("synthetic_HH.slc", "../outside.slc")
                elif invalid == "endian":
                    text = text.replace("LITTLE ENDIAN", "BIG ENDIAN")
                elif invalid == "fraction":
                    text = text.replace(
                        "slc_mag.set_rows (pixels) = 4",
                        "slc_mag.set_rows (pixels) = 4.5",
                    )
                elif invalid == "duplicate":
                    text += "\nval_endi = LITTLE ENDIAN\n"
                else:
                    text = text.replace(
                        "slc_mag.val_size (bytes) = 8",
                        "slc_mag.val_size (bytes) = 4",
                    )
                source.write_text(text)
                with (
                    self.subTest(invalid=invalid),
                    self.assertRaises(ValueError),
                ):
                    render(str(source))

    def test_missing_inputs_unknown_axes_and_exact_strides(self):
        """Unavailable coordinate units use pixels; source strides never resample samples."""
        with tempfile.TemporaryDirectory() as directory:
            source = write(directory, 20, 4)
            source.write_text(
                source.read_text().replace(
                    "slc_mag.row_mult (m/pixel)", "slc_mag.row_mult (unknown)"
                )
            )
            self.assertNotIn("axes", render(str(source)))
            reader = open_image_reader(str(source))
            try:
                self.assertEqual(
                    reader.read(slice(2, 3), slice(1, 20, 7)).real.tolist(),
                    [[2, 9, 16]],
                )
            finally:
                reader.close()
            with self.assertRaisesRegex(ValueError, "selection"):
                set_tiff_band(99)
                render(str(source))
            set_tiff_band(1)
            source.unlink()
            with self.assertRaisesRegex(ValueError, "matching"):
                render(str(Path(directory) / "synthetic_HH.slc"))


if __name__ == "__main__":
    unittest.main()
