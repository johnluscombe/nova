"""NISAR source selection, complex32, covariance values, coordinates, and HDF5 bounds."""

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
plugin = root / "src-electron/electron-assets/plugins/scientific-imagery"
sys.path.insert(0, str(plugin))
write_nisar = runpy.run_path(str(root / "examples/data/nisar/generate-nisar.py"))[
    "write_nisar"
]
from image_operations import render, pixel_image, slice_image
from region_statistics import region_image
from readers import set_tiff_band, open_image_reader
from export_image import export_image
from crop import crop_image
from readers import tiff_decode_guard
from readers.nisar import coordinate


class NisarTests(unittest.TestCase):
    def tearDown(self):
        """Reset request-local source selection after each test."""
        set_tiff_band(1)

    def test_rslc_complex32_and_native_complex_scaling(self):
        for half in (False, True):
            with self.subTest(half=half), tempfile.TemporaryDirectory() as folder:
                file = write_nisar(
                    pathlib.Path(folder) / "rslc.h5", half=half, width=8, height=4
                )
                image = render(str(file))
                self.assertEqual(image["metadata"]["Format"], "NISAR RSLC")
                self.assertFalse(image["supportsCrop"])
                self.assertEqual(
                    image["rasterBandNames"],
                    ["LSAR / A / HH (1)", "LSAR / A / HV (2)", "LSAR / B / HH (3)"],
                )
                self.assertIn("phase", image["scalingOptions"])
                self.assertNotIn("sigma-zero", image["scalingOptions"])
                self.assertEqual(
                    image["axes"]["column"],
                    dict(label="Slant range", unit="m", origin=800000, spacing=5),
                )
                self.assertEqual(image["axes"]["row"]["spacing"], 0.01)
                self.assertIsNone(pixel_image(str(file), 0, 0)["value"])
                self.assertEqual(pixel_image(str(file), 2, 3, "real")["value"], 20)
                self.assertEqual(pixel_image(str(file), 2, 3, "imaginary")["value"], 40)
                self.assertAlmostEqual(
                    pixel_image(str(file), 2, 3, "phase")["value"],
                    np.degrees(np.arctan2(40, 20)),
                )
                self.assertEqual(
                    slice_image(str(file), "horizontal", 2, "real")["points"][3][
                        "value"
                    ],
                    20,
                )
                set_tiff_band(2)
                self.assertEqual(pixel_image(str(file), 2, 3, "real")["value"], 40)
                set_tiff_band(3)
                self.assertEqual(render(str(file))["width"], 6)
                set_tiff_band(1)

    def test_gslc_geocoded_axes_in_both_instruments(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "gslc.hdf5", "GSLC", "SSAR", width=8, height=4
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
                product["science/SSAR/GSLC/grids/frequencyB/xCoordinates"][2] += 2
            self.assertNotIn("axes", render(str(file)))

    def test_gcov_is_power_not_amplitude_squared_and_skips_cross_terms(self):
        with tempfile.TemporaryDirectory() as folder:
            file = write_nisar(
                pathlib.Path(folder) / "gcov.h5", "GCOV", width=8, height=4
            )
            image = render(str(file))
            self.assertEqual(image["rasterBandCount"], 3)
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
            file = write_nisar(pathlib.Path(folder) / "product.h5", width=8, height=4)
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
                identification["productType"] = np.bytes_("GUNW")
            with self.assertRaisesRegex(ValueError, "not supported"):
                render(str(file))
            with h5py.File(file, "w") as product:
                product["arbitrary"] = np.ones((4, 8))
            with self.assertRaisesRegex(ValueError, "Expected a NISAR"):
                render(str(file))

    def test_external_soft_virtual_and_external_storage_are_rejected(self):
        for mode in ("external", "soft", "virtual", "storage"):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as folder:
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
                        layout = h5py.VirtualLayout(shape=(4, 8), dtype="complex64")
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
                with self.assertRaisesRegex(ValueError, "NISAR.*(links|stored)"):
                    render(str(file))

    def test_native_crops_reject_without_discarding_metadata(self):
        for kind in ("RSLC", "GSLC", "GCOV"):
            with self.subTest(kind=kind), tempfile.TemporaryDirectory() as folder:
                file = write_nisar(
                    pathlib.Path(folder) / "product.h5", kind, width=8, height=4
                )
                selection = dict(
                    left=0, top=0, width=2, height=2, sourceWidth=8, sourceHeight=4
                )
                with self.assertRaisesRegex(ValueError, "Native NISAR cropping"):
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

    def test_long_coordinate_vectors_retain_precision_and_check_later_blocks(self):
        with tempfile.TemporaryDirectory() as folder:
            with h5py.File(pathlib.Path(folder) / "coordinates.h5", "w") as product:
                values = 30_000_000 + np.arange(100003) * 0.001
                data = product.create_dataset("time", data=values)
                origin, step = coordinate(product, "time", len(values))
                self.assertEqual(origin, 30_000_000)
                self.assertAlmostEqual(step, 0.001, places=10)
                data[90000] += 0.01
                self.assertIsNone(coordinate(product, "time", len(values)))


if __name__ == "__main__":
    unittest.main()
