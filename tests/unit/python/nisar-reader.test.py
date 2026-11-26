"""NISAR source selection, complex32, covariance values, coordinates, and HDF5 bounds."""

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
import json
import subprocess
import h5py
import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
root = pathlib.Path(__file__).resolve().parents[3]
plugin = root / "src-electron/electron-assets/scientific/backend"
sys.path.insert(0, str(plugin))
write_nisar = runpy.run_path(
    str(root / "examples/data/nisar/generate-nisar.py")
)["write_nisar"]
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from readers import set_tiff_band, open_image_reader
from ribbon.image.save import export_image
from ribbon.edit.crop import crop_image
from readers import tiff_decode_guard
from readers.nisar import coordinate


class NisarTests(unittest.TestCase):
    def tearDown(self):
        """Reset request-local source selection after each test."""
        set_tiff_band(1)

    def test_rslc_complex32_and_native_complex_scaling(self):
        for half in (False, True):
            with (
                self.subTest(half=half),
                tempfile.TemporaryDirectory() as folder,
            ):
                file = write_nisar(
                    pathlib.Path(folder) / "rslc.h5",
                    half=half,
                    width=8,
                    height=4,
                )
                image = render(str(file))
                self.assertEqual(image["metadata"]["Format"], "NISAR RSLC")
                self.assertFalse(image["supportsCrop"])
                self.assertEqual(
                    image["rasterBandNames"],
                    [
                        "LSAR / A / HH (1)",
                        "LSAR / A / HV (2)",
                        "LSAR / B / HH (3)",
                    ],
                )
                self.assertIn("phase", image["scalingOptions"])
                self.assertNotIn("sigma-zero", image["scalingOptions"])
                self.assertEqual(
                    image["axes"]["column"],
                    dict(
                        label="Slant range", unit="m", origin=800000, spacing=5
                    ),
                )
                self.assertEqual(image["axes"]["row"]["spacing"], 0.01)
                self.assertIsNone(pixel_image(str(file), 0, 0)["value"])
                self.assertEqual(
                    pixel_image(str(file), 2, 3, "real")["value"], 20
                )
                self.assertEqual(
                    pixel_image(str(file), 2, 3, "imaginary")["value"], 40
                )
                self.assertAlmostEqual(
                    pixel_image(str(file), 2, 3, "phase")["value"],
                    np.degrees(np.arctan2(40, 20)),
                )
                self.assertEqual(
                    slice_image(str(file), "horizontal", 2, "real")["points"][
                        3
                    ]["value"],
                    20,
                )
                set_tiff_band(2)
                self.assertEqual(
                    pixel_image(str(file), 2, 3, "real")["value"], 40
                )
                set_tiff_band(3)
                self.assertEqual(render(str(file))["width"], 6)
                set_tiff_band(1)

    def test_gslc_geocoded_axes_in_both_instruments(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "gslc.hdf5",
                "GSLC",
                "SSAR",
                width=8,
                height=4,
            )
            image = render(str(file))
            self.assertEqual(image["metadata"]["EPSG"], "32630")
            self.assertEqual(image["axes"]["column"]["origin"], 500000)
            self.assertEqual(image["axes"]["row"]["spacing"], -20)
            set_tiff_band(3)
            selected = render(str(file))
            self.assertEqual((selected["width"], selected["height"]), (6, 3))
            self.assertIn("SSAR / B / HH", selected["rasterBandNames"][2])
            with h5py.File(file, "a") as product:
                product["science/SSAR/GSLC/grids/frequencyB/xCoordinates"][
                    2
                ] += 2
            self.assertNotIn("axes", render(str(file)))

    def test_gcov_diagonal_power_is_preserved_and_cross_terms_are_available(
        self,
    ):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "gcov.h5", "GCOV", width=8, height=4
            )
            image = render(str(file))
            self.assertEqual(image["rasterBandCount"], 4)
            self.assertNotIn("scalingOptions", image)
            self.assertEqual(pixel_image(str(file), 2, 3)["value"], 20)
            self.assertIn("power", pixel_image(str(file), 2, 3)["valueLabel"])
            self.assertIsNone(pixel_image(str(file), 0, 0)["value"])
            polygon = [
                dict(row=0, column=0),
                dict(row=0, column=8),
                dict(row=4, column=8),
                dict(row=4, column=0),
            ]
            region = region_image(str(file), polygon)
            self.assertEqual(region["sampleCount"], 31)
            self.assertEqual(region["statistics"]["100th percentile"], 32)
            self.assertIn("power", region["valueLabel"])
            with self.assertRaisesRegex(ValueError, "complex scaling"):
                render(str(file), "power")

    def test_full_gcov_terms_keep_legacy_indices_and_complex_source_values(
        self,
    ):
        """All linear covariance terms share source axes, with cross-terms appended after diagonals."""
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "full.h5",
                "GCOV",
                width=8,
                height=4,
                full_covariance=True,
            )
            image = render(str(file))
            self.assertEqual(image["rasterBandCount"], 20)
            self.assertEqual(image["rasterBandNames"][7], "LSAR / B / VVVV (8)")
            self.assertEqual(image["rasterBandNames"][8], "LSAR / A / HHHV (9)")
            self.assertEqual(pixel_image(str(file), 2, 3)["value"], 20)
            for selection in range(9, 21):
                set_tiff_band(selection)
                cross = render(str(file), "real")
                self.assertEqual(len(cross["scalingOptions"]), 7)
                self.assertIn(
                    "cross-covariance", cross["metadata"]["Complex quantity"]
                )
                self.assertEqual(cross["axes"]["column"]["origin"], 500000)
                self.assertNotIn("rcs", cross["scalingOptions"])
            set_tiff_band(9)
            self.assertAlmostEqual(
                pixel_image(str(file), 2, 3, "real")["value"], 20
            )
            self.assertAlmostEqual(
                pixel_image(str(file), 2, 3, "imaginary")["value"], -20
            )
            self.assertAlmostEqual(
                pixel_image(str(file), 2, 3, "phase")["value"], -45
            )
            self.assertAlmostEqual(
                pixel_image(str(file), 2, 3, "power")["value"], 800
            )
            self.assertAlmostEqual(
                slice_image(str(file), "horizontal", 2, "real")["points"][3][
                    "value"
                ],
                20,
            )
            polygon = [
                dict(row=0, column=0),
                dict(row=0, column=8),
                dict(row=4, column=8),
                dict(row=4, column=0),
            ]
            region = region_image(str(file), polygon, "real")
            self.assertEqual(region["sampleCount"], 31)
            self.assertAlmostEqual(region["statistics"]["100th percentile"], 32)
            output = pathlib.Path(folder) / "cross.png"
            export_image(str(file), str(output), "imaginary")
            with Image.open(output) as preview:
                self.assertEqual(preview.size, (8, 4))
            set_tiff_band(1)
            self.assertNotIn("scalingOptions", render(str(file)))
            self.assertEqual(pixel_image(str(file), 2, 3)["value"], 20)

    def test_gcov_compact_polarizations_and_compound_complex_fill(self):
        """Compact covariance and paired r/i encodings retain zero and explicit fill semantics."""
        with tempfile.TemporaryDirectory() as folder:
            for component in ("f2", "f4", "f8"):
                file = write_nisar(
                    pathlib.Path(folder) / "compact.h5",
                    "GCOV",
                    instrument="SSAR",
                    width=8,
                    height=4,
                    full_covariance=True,
                )
                with h5py.File(file, "a") as product:
                    group = product["science/SSAR/GCOV/grids/frequencyA"]
                    del group["RHRV"]
                    dtype = np.dtype([("r", component), ("i", component)])
                    values = np.zeros((4, 8), dtype=dtype)
                    values["r"], values["i"] = 3, -4
                    values[0, 0] = (0, 0)
                    values[1, 1] = (99, 98)
                    data = group.create_dataset("RHRV", data=values)
                    data.attrs["_FillValue"] = np.array((99, 98), dtype=dtype)[
                        ()
                    ]
                set_tiff_band(1)
                image = render(str(file))
                self.assertEqual(image["rasterBandCount"], 6)
                set_tiff_band(5)
                self.assertEqual(
                    pixel_image(str(file), 2, 3, "real")["value"], 3
                )
                self.assertEqual(
                    pixel_image(str(file), 2, 3, "imaginary")["value"], -4
                )
                self.assertEqual(
                    pixel_image(str(file), 0, 0, "real")["value"], 0
                )
                self.assertIsNone(
                    pixel_image(str(file), 0, 0, "phase")["value"]
                )
                self.assertIsNone(pixel_image(str(file), 1, 1, "real")["value"])
                with h5py.File(file, "a") as product:
                    group = product["science/SSAR/GCOV/grids/frequencyA"]
                    for old, new in (
                        ("RHRH", "LHLH"),
                        ("RVRV", "LVLV"),
                        ("RHRV", "LHLV"),
                    ):
                        group.move(old, new)
                self.assertIn(
                    "LHLV",
                    render(str(file), "real")["metadata"][
                        "Polarization / term"
                    ],
                )

    def test_gcov_cross_terms_validate_grid_encoding_and_hdf5_links(self):
        """Malformed or external off-diagonal data fails before any sample read."""
        with tempfile.TemporaryDirectory() as folder:
            for invalid in ("shape", "type", "external", "soft"):
                file = write_nisar(
                    pathlib.Path(folder) / "invalid.h5",
                    "GCOV",
                    width=8,
                    height=4,
                )
                with h5py.File(file, "a") as product:
                    group = product["science/LSAR/GCOV/grids/frequencyA"]
                    del group["HHHV"]
                    if invalid == "shape":
                        group["HHHV"] = np.zeros((4, 7), dtype="complex64")
                    elif invalid == "type":
                        group["HHHV"] = np.zeros((4, 8), dtype="float32")
                    elif invalid == "external":
                        group["HHHV"] = h5py.ExternalLink("other.h5", "/data")
                    else:
                        group["HHHV"] = h5py.SoftLink("HHHH")
                with (
                    self.subTest(invalid=invalid),
                    self.assertRaises(ValueError),
                ):
                    open_image_reader(str(file))

    def test_zero_fill_mask_and_selected_source_export(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "gslc.h5", "GSLC", width=8, height=4
            )
            with h5py.File(file, "a") as product:
                data = product["science/LSAR/GSLC/grids/frequencyA/HH"]
                data[1, 1] = 0
                data.attrs["_FillValue"] = np.complex64(0)
            self.assertIsNone(pixel_image(str(file), 1, 1)["value"])
            set_tiff_band(2)
            output = pathlib.Path(folder) / "display.png"
            export_image(
                str(file),
                str(output),
                "real",
                dict(minimum=0, maximum=64, colors=["#000000", "#ffffff"]),
            )
            with Image.open(output) as image:
                self.assertGreater(image.getpixel((3, 2))[0], 140)
            result = subprocess.run(
                [
                    sys.executable,
                    str(plugin / "reader.py"),
                    str(file),
                    "--pixel",
                    "2",
                    "3",
                    "real",
                    "0",
                    "--tiff-band",
                    "2",
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            self.assertEqual(json.loads(result.stdout)["value"], 40)

    def test_non_nisar_unsupported_products_invalid_types_and_selection(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "product.h5", width=8, height=4
            )
            set_tiff_band(4)
            with self.assertRaisesRegex(ValueError, "selection"):
                render(str(file))
            set_tiff_band(1)
            with h5py.File(file, "a") as product:
                del product["science/LSAR/RSLC/swaths/frequencyA/HH"]
                product.create_dataset(
                    "science/LSAR/RSLC/swaths/frequencyA/HH",
                    data=np.ones((4, 8), dtype="float32"),
                )
            with self.assertRaisesRegex(ValueError, "complex"):
                render(str(file))
            with h5py.File(file, "a") as product:
                identification = product["science/LSAR/identification"]
                del identification["productType"]
                identification["productType"] = np.bytes_("RRSD")
            with self.assertRaisesRegex(ValueError, "not supported"):
                render(str(file))
            with h5py.File(file, "w") as product:
                product["arbitrary"] = np.ones((4, 8))
            with self.assertRaisesRegex(ValueError, "No installed scientific"):
                render(str(file))

    def test_external_soft_virtual_and_external_storage_are_rejected(self):
        for mode in ("external", "soft", "virtual", "storage"):
            with (
                self.subTest(mode=mode),
                tempfile.TemporaryDirectory() as folder,
            ):
                file = write_nisar(
                    pathlib.Path(folder) / "product.h5", width=8, height=4
                )
                with h5py.File(file, "a") as product:
                    group = product["science/LSAR/RSLC/swaths/frequencyA"]
                    del group["HH"]
                    if mode == "external":
                        group["HH"] = h5py.ExternalLink("missing.h5", "/secret")
                    elif mode == "soft":
                        group["HH"] = h5py.SoftLink(group["HV"].name)
                    elif mode == "virtual":
                        layout = h5py.VirtualLayout(
                            shape=(4, 8), dtype="complex64"
                        )
                        layout[:] = h5py.VirtualSource(
                            "missing.h5", "/secret", shape=(4, 8)
                        )
                        group.create_virtual_dataset("HH", layout)
                    else:
                        group.create_dataset(
                            "HH",
                            shape=(4, 8),
                            dtype="complex64",
                            external=[("pixels.bin", 0, 256)],
                        )
                with self.assertRaisesRegex(
                    ValueError, "NISAR.*(links|stored)"
                ):
                    render(str(file))

    def test_native_crops_reject_without_discarding_metadata(self):
        for kind in ("RSLC", "GSLC", "GCOV"):
            with (
                self.subTest(kind=kind),
                tempfile.TemporaryDirectory() as folder,
            ):
                file = write_nisar(
                    pathlib.Path(folder) / "product.h5", kind, width=8, height=4
                )
                selection = dict(
                    left=0,
                    top=0,
                    width=2,
                    height=2,
                    sourceWidth=8,
                    sourceHeight=4,
                )
                with self.assertRaisesRegex(
                    ValueError, "Native NISAR cropping"
                ):
                    crop_image(
                        str(file),
                        folder,
                        selection,
                        open_image_reader,
                        tiff_decode_guard,
                    )
                self.assertEqual(
                    [path.name for path in pathlib.Path(folder).iterdir()],
                    ["product.h5"],
                )

    def test_long_coordinate_vectors_retain_precision_and_check_later_blocks(
        self,
    ):
        with tempfile.TemporaryDirectory() as folder:
            with h5py.File(
                pathlib.Path(folder) / "coordinates.h5", "w"
            ) as product:
                values = 30_000_000 + np.arange(100003) * 0.001
                data = product.create_dataset("time", data=values)
                origin, step = coordinate(product, "time", len(values))
                self.assertEqual(origin, 30_000_000)
                self.assertAlmostEqual(step, 0.001, places=10)
                data[90000] += 0.01
                self.assertIsNone(coordinate(product, "time", len(values)))


if __name__ == "__main__":
    unittest.main()
