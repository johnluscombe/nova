"""ENVI layouts, endian conversion, source operations, paired files, and exports."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


import pathlib
import sys
import tempfile
import unittest
import numpy as np
import rasterio
from rasterio.transform import from_origin

sys.dont_write_bytecode = True
plugin = (
    pathlib.Path(__file__).resolve().parents[3]
    / "src-electron/electron-assets/scientific/backend"
)
sys.path.insert(0, str(plugin))
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from readers import (
    open_image_reader,
    set_tiff_band,
    set_tiff_pixel_limit,
    tiff_decode_guard,
)
from ribbon.analysis.polygon import region_image
from ribbon.edit.crop import crop_image
from ribbon.image.save import export_image


def fixture(file, layout="bsq", endian="<", offset=0):
    """Write known two-band samples independently of GDAL's writer."""
    values = np.arange(1, 49, dtype=np.float32).reshape(2, 4, 6)
    values[0, 0, 0] = -9999
    stored = {
        "bsq": values,
        "bil": values.transpose(1, 0, 2),
        "bip": values.transpose(1, 2, 0),
    }[layout]
    file.write_bytes(b"X" * offset + stored.astype(endian + "f4").tobytes())
    file.with_suffix(".hdr").write_text(
        f"""ENVI
samples = 6
lines = 4
bands = 2
header offset = {offset}
file type = ENVI Standard
data type = 4
interleave = {layout}
byte order = {int(endian == ">")}
data ignore value = -9999
band names = {{Red, Near infrared}}
wavelength = {{650, 850}}
wavelength units = Nanometers
bbl = {{1, 0}}
map info = {{UTM, 1, 1, 500000, 4500000, 10, 20, 30, North, WGS-84, units=Meters}}
""",
        encoding="utf8",
    )
    return values


class EnviTests(unittest.TestCase):
    def tearDown(self):
        """Reset worker-local settings between cases."""
        set_tiff_band(1)
        set_tiff_pixel_limit(1_000_000_000)

    def test_layouts_byte_order_offsets_and_named_bands(self):
        for layout in ("bsq", "bil", "bip"):
            for endian in ("<", ">"):
                with (
                    self.subTest(layout=layout, endian=endian),
                    tempfile.TemporaryDirectory() as folder,
                ):
                    file = pathlib.Path(folder) / "source.dat"
                    values = fixture(file, layout, endian, 32)
                    result = render(str(file.with_suffix(".hdr")))
                    self.assertEqual(result["metadata"]["Format"], "ENVI")
                    self.assertEqual(result["metadata"]["Wavelength"], "650")
                    self.assertEqual(
                        result["rasterBandNames"],
                        [
                            "Red (650 Nanometers) (1)",
                            "Near infrared (850 Nanometers) (2)",
                        ],
                    )
                    self.assertEqual(result["axes"]["column"]["origin"], 500005)
                    reader = open_image_reader(str(file))
                    try:
                        actual = reader.read(slice(0, 4, 2), slice(0, 6, 2))
                        self.assertTrue(np.isnan(actual[0, 0]))
                        np.testing.assert_array_equal(
                            actual[1], values[0, 2, ::2]
                        )
                    finally:
                        reader.close()
                    set_tiff_band(2)
                    selected = render(str(file))
                    self.assertEqual(selected["rasterBand"], 2)
                    self.assertEqual(
                        selected["metadata"]["Good band flag"], "0"
                    )
                    reader = open_image_reader(str(file))
                    try:
                        np.testing.assert_array_equal(
                            reader.read(slice(0, 4), slice(0, 6)), values[1]
                        )
                    finally:
                        reader.close()
                    set_tiff_band(1)

    def test_source_operations_crop_and_export(self):
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.dat"
            values = fixture(file)
            set_tiff_band(2)
            self.assertEqual(
                pixel_image(str(file), 2, 3)["value"], float(values[1, 2, 3])
            )
            result = slice_image(str(file), "horizontal", 2)
            self.assertEqual(
                [point["value"] for point in result["points"]],
                values[1, 2].tolist(),
            )
            region = region_image(
                str(file),
                [
                    {"row": 0, "column": 0},
                    {"row": 0, "column": 5},
                    {"row": 3, "column": 5},
                    {"row": 3, "column": 0},
                ],
            )
            self.assertGreater(region["sampleCount"], 0)
            selection = dict(
                left=1, top=1, width=3, height=2, sourceWidth=6, sourceHeight=4
            )
            cropped = crop_image(
                str(file),
                folder,
                selection,
                open_image_reader,
                tiff_decode_guard,
            )
            with rasterio.open(cropped["path"]) as data:
                self.assertEqual(data.driver, "GTiff")
                self.assertEqual(data.count, 2)
                np.testing.assert_array_equal(data.read(), values[:, 1:3, 1:4])
                self.assertEqual(data.transform.c, 500010)
            output = pathlib.Path(folder) / "display.png"
            export_image(str(file), str(output), "amplitude")
            self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))

    def test_missing_ambiguous_non_envi_and_limits(self):
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.dat"
            fixture(file)
            set_tiff_pixel_limit(10)
            with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                render(str(file))
            set_tiff_pixel_limit(1_000_000_000)
            set_tiff_band(3)
            with self.assertRaisesRegex(ValueError, "band"):
                render(str(file))
            set_tiff_band(1)
            other = file.with_suffix(".img")
            other.write_bytes(file.read_bytes())
            with self.assertRaisesRegex(ValueError, "exactly one"):
                render(str(file.with_suffix(".hdr")))
            other.unlink()
            file.unlink()
            with self.assertRaisesRegex(ValueError, "exactly one"):
                render(str(file.with_suffix(".hdr")))
            file.write_bytes(b"not a raster")
            file.with_suffix(".hdr").unlink()
            with self.assertRaises(rasterio.errors.RasterioIOError):
                render(str(file))

    def test_complex_bands_rejected_explicitly(self):
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "complex.img"
            with rasterio.open(
                file,
                "w",
                driver="ENVI",
                width=2,
                height=2,
                count=1,
                dtype="complex64",
                transform=from_origin(0, 10, 1, 1),
            ) as data:
                data.write(np.ones((1, 2, 2), dtype=np.complex64))
            with self.assertRaisesRegex(ValueError, "Complex"):
                render(str(file))

    def test_appended_header_extensionless_data_and_pixel_axes(self):
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.dat"
            fixture(file)
            header = file.with_suffix(".hdr")
            content = header.read_text().split("map info =")[0]
            appended = pathlib.Path(str(file) + ".hdr")
            header.rename(appended)
            appended.write_text(content)
            self.assertNotIn("axes", render(str(appended)))
            self.assertEqual(render(str(file))["width"], 6)
            appended.rename(header)
            file.rename(file.with_suffix(""))
            self.assertEqual(render(str(header))["rasterBandCount"], 2)


if __name__ == "__main__":
    unittest.main()
