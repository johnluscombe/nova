"""SSC/COSAR source bytes, validity, companion safety, numerical operations and export."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


from pathlib import Path
import runpy
import struct
import sys
import tempfile
import unittest
import warnings

import numpy as np
import rasterio

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from readers import open_image_reader, set_tiff_band
from readers.cosar import CosarSamples
from readers.terrasar import TerraSarReader
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image

fixture = runpy.run_path(
    str(ROOT / "examples/data/terrasar/generate-terrasar.py")
)


class TerraSarTests(unittest.TestCase):
    def tearDown(self):
        set_tiff_band(1)

    def test_versions_match_independent_gdal_decode_and_preserve_native_axes_order(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            for version in (1, 2):
                with self.subTest(version=version):
                    entry = fixture["write_product"](
                        Path(directory), version, width=16, height=8
                    )

                    measurement = entry.parent / "IMAGEDATA/image_HH.cos"
                    for source in (entry, measurement):
                        reader = open_image_reader(source)

                        try:
                            samples = reader.read(
                                slice(1, 8, 3), slice(2, 16, 4)
                            )
                            columns = np.arange(2, 16, 4)
                            rows = np.arange(1, 8, 3)
                            expected = (
                                rows[:, None] * 100
                                + columns
                                + 1
                                - 1j * (columns + 2)
                            )
                            if version == 2:
                                expected += 0.5 + 0.5j
                            np.testing.assert_array_equal(samples, expected)

                            # Verify the fixture through an independent COSAR decoder.
                            with warnings.catch_warnings():
                                warnings.simplefilter(
                                    "ignore",
                                    rasterio.errors.NotGeoreferencedWarning,
                                )
                                with rasterio.open(
                                    measurement,
                                    driver="COSAR",
                                ) as data:
                                    np.testing.assert_array_equal(
                                        samples, data.read(1)[1:8:3, 2:16:4]
                                    )
                            self.assertEqual(
                                reader.get_data_size_as_tuple(), ((8, 16),)
                            )
                            self.assertIsNone(reader.axes())
                        finally:
                            reader.close()

                    source_path = str(entry)
                    sample_offset = 0.5 if version == 2 else 0
                    result = render(source_path, "real")
                    self.assertEqual(
                        result["metadata"]["Format"], "TerraSAR-X SSC"
                    )
                    self.assertEqual(
                        result["rasterBandNames"], ["HH (1)", "HV (2)"]
                    )
                    self.assertFalse(result["supportsCrop"])
                    self.assertEqual(len(result["scalingOptions"]), 7)
                    self.assertEqual(
                        pixel_image(str(entry), 2, 3, "real", 1)["value"],
                        204 + sample_offset,
                    )
                    self.assertEqual(
                        pixel_image(str(entry), 2, 3, "imaginary", 1)["value"],
                        -5 + sample_offset,
                    )
                    horizontal_slice = slice_image(
                        source_path, "horizontal", 2, "real"
                    )
                    self.assertEqual(
                        horizontal_slice["points"][3]["value"],
                        204 + sample_offset,
                    )

                    set_tiff_band(2)
                    self.assertEqual(
                        render(str(entry), "real")["metadata"]["Measurement"],
                        "HV (2)",
                    )
                    self.assertEqual(
                        pixel_image(str(entry), 2, 3, "real", 1)["value"],
                        (float(np.float16(1204.5)) if version == 2 else 1204),
                    )

                    output = entry.parent / "export.png"
                    export_image(str(entry), output, "phase")
                    self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
                    set_tiff_band(1)

    def test_detected_products_samples_axes_layers_and_operations(self):
        """All detected variants preserve DN, masks, layers and their geometry."""

        for kind in ("MGD", "GEC", "EEC"):
            with (
                self.subTest(kind=kind),
                tempfile.TemporaryDirectory() as directory,
            ):
                entry = fixture["write_detected_product"](
                    Path(directory), kind, 16, 8
                )
                reader = open_image_reader(entry)
                try:
                    samples = reader.read(slice(0, 8, 3), slice(0, 16, 4))
                    self.assertTrue(np.isnan(samples[0, 0]))
                    self.assertEqual(samples[1, 1], 53)
                    axes = reader.axes()
                    if kind == "MGD":
                        self.assertIsNone(axes)
                    else:
                        self.assertEqual(axes["column"]["origin"], 500001)
                        self.assertEqual(axes["row"]["origin"], 5999998.5)
                        self.assertEqual(axes["row"]["spacing"], -3)
                finally:
                    reader.close()
                result = render(str(entry))
                self.assertEqual(
                    result["metadata"]["Format"], f"TerraSAR-X {kind}"
                )
                self.assertEqual(
                    result["rasterBandNames"], ["HH (1)", "HV (2)"]
                )
                self.assertFalse(result["supportsCrop"])
                self.assertEqual(
                    pixel_image(str(entry), 2, 3, "amplitude", 1)["value"], 36
                )
                self.assertEqual(
                    slice_image(str(entry), "horizontal", 2, "amplitude")[
                        "points"
                    ][3]["value"],
                    36,
                )
                polygon = [
                    {"row": 0, "column": 0},
                    {"row": 0, "column": 16},
                    {"row": 8, "column": 16},
                    {"row": 8, "column": 0},
                ]
                region = region_image(str(entry), polygon, "amplitude", 1)
                self.assertEqual(region["sampleCount"], 127)
                self.assertTrue(region["statistics"])
                set_tiff_band(2)
                self.assertEqual(
                    pixel_image(str(entry), 2, 3, "amplitude", 1)["value"], 1036
                )
                self.assertEqual(
                    render(str(entry))["metadata"]["Measurement"], "HV (2)"
                )
                output = Path(directory) / "export.png"
                export_image(str(entry), output, "amplitude")
                self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
                with self.assertRaises(ValueError):
                    render(str(entry), "phase")
                set_tiff_band(1)
                with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                    from readers.terrasar import open_terrasar

                    open_terrasar(entry, 1, 127)

    def test_detected_rejects_mismatched_and_unsafe_packages(self):
        """Malformed identity, dimensions and escaping companions fail explicitly."""

        with tempfile.TemporaryDirectory() as directory:
            entry = fixture["write_detected_product"](
                Path(directory), "GEC", 16, 8
            )
            original = entry.read_text()
            for old, new in (
                ("<productType>GEC", "<productType>OTHER"),
                ("<imageDataFormat>GEOTIFF", "<imageDataFormat>COSAR"),
                ("<numberOfRows>8", "<numberOfRows>9"),
                ("<path>IMAGEDATA", "<path>../outside"),
                ("image_HH.tif", "missing.tif"),
            ):
                entry.write_text(original.replace(old, new))
                with self.subTest(new=new), self.assertRaises(ValueError):
                    open_image_reader(entry)
            entry.write_text(original)
            set_tiff_band(3)
            with self.assertRaisesRegex(ValueError, "layer"):
                open_image_reader(entry)

    def test_long_rows_retain_exact_samples_across_chunk_boundaries(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "wide.cos"
            fixture["write_cosar"](source, width=70000, height=2)
            reader = CosarSamples(source, 0)
            try:
                columns = np.arange(7, 69999, 217)
                real = (101 + columns).astype(np.int16).astype(np.float64)
                imaginary = (-(columns + 2)).astype(np.int16).astype(np.float64)
                expected = real + 1j * imaginary
                samples = reader.read(slice(1, 2), slice(7, 69999, 217))
                np.testing.assert_array_equal(samples[0], expected)
                self.assertEqual(
                    reader.read(slice(0, 0), slice(0, 3)).shape, (0, 3)
                )
            finally:
                reader.close()

    def test_both_validity_dimensions_exclude_padding_without_discarding_valid_zero(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            entry = fixture["write_product"](
                Path(directory), width=16, height=8
            )
            source = entry.parent / "IMAGEDATA/image_HH.cos"
            data = bytearray(source.read_bytes())
            stride = struct.unpack_from(">I", data, 20)[0]

            # A genuine zero sample remains valid; invalid pixels deliberately store nonzero DN.
            struct.pack_into(">hh", data, 5 * stride + 8 + 2 * 4, 0, 0)
            source.write_bytes(data)
            self.assertIsNone(pixel_image(str(entry), 0, 0, "real", 1)["value"])
            self.assertIsNone(
                pixel_image(str(entry), 0, 15, "real", 1)["value"]
            )
            self.assertEqual(
                pixel_image(str(entry), 1, 2, "real", 1)["value"], 0
            )

            polygon = [
                {"row": 0, "column": 0},
                {"row": 0, "column": 16},
                {"row": 8, "column": 16},
                {"row": 8, "column": 0},
            ]
            region = region_image(str(entry), polygon, "real", 1)
            self.assertEqual(region["sampleCount"], 126)
            self.assertFalse(region["sampled"])
            self.assertTrue(region["statistics"])

    def test_malformed_truncated_multi_burst_and_bad_validity_records(self):
        with tempfile.TemporaryDirectory() as directory:
            entry = fixture["write_product"](
                Path(directory), width=16, height=8
            )
            source = entry.parent / "IMAGEDATA/image_HH.cos"
            original = source.read_bytes()

            for data in (original[:40], original[:-1], original + original):
                source.write_bytes(data)
                with self.assertRaises(ValueError):
                    CosarSamples(source, 0)

            for offset, number in ((32, 3), (8, 0), (20, 4), (24, 13)):
                data = bytearray(original)
                struct.pack_into(">I", data, offset, number)
                source.write_bytes(data)
                with self.subTest(offset=offset), self.assertRaises(ValueError):
                    CosarSamples(source, 0)

            source.write_bytes(original)
            with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                TerraSarReader(entry, 1, 127)
            with self.assertRaisesRegex(ValueError, "layer"):
                TerraSarReader(entry, 3, 0)

            data = bytearray(original)
            stride = struct.unpack_from(">I", data, 20)[0]
            struct.pack_into(">I", data, 4 * stride + 4, 17)
            source.write_bytes(data)
            reader = CosarSamples(source, 0)
            try:
                with self.assertRaisesRegex(ValueError, "validity"):
                    reader.read(slice(0, 1), slice(0, 2))
                with self.assertRaisesRegex(ValueError, "positive strides"):
                    reader.read(slice(None, None, -1), slice(None))
            finally:
                reader.close()

    def test_product_identity_dimensions_missing_unsafe_and_entity_references(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            entry = fixture["write_product"](
                Path(directory), width=16, height=8
            )
            original = entry.read_text()
            for old, new in (
                ("TSX-1", "SENTINEL-1"),
                ("<productType>SSC", "<productType>MGD"),
                ("<numberOfRows>8", "<numberOfRows>9"),
                ("<path>IMAGEDATA", "<path>../outside"),
                ("<path>IMAGEDATA", "<path>https://example.com"),
                ("image_HH.cos", "missing.cos"),
            ):
                entry.write_text(original.replace(old, new))
                with self.subTest(new=new), self.assertRaises(ValueError):
                    TerraSarReader(entry, 1, 0)

            entry.write_text(
                original.replace(
                    "<level1Product",
                    '<!DOCTYPE level1Product [<!ENTITY x SYSTEM "file:///etc/passwd">]><level1Product',
                    1,
                )
            )
            with self.assertRaisesRegex(ValueError, "document type"):
                TerraSarReader(entry, 1, 0)


if __name__ == "__main__":
    unittest.main()
