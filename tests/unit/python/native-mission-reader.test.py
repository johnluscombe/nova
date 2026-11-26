"""Native RADARSAT/RCM and COSMO-SkyMed/CSG decoding, selection and failure cases."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


from pathlib import Path
import re
import runpy
import sys
import tempfile
import unittest
import warnings

import h5py
import numpy as np
import rasterio

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIRECTORY = ROOT / "src-electron/electron-assets/scientific/backend"
sys.path.insert(0, str(BACKEND_DIRECTORY))
from readers import open_image_reader, set_tiff_band
from readers.cosmo import CosmoReader
from readers.radarsat import RadarsatReader, probe_product
from ribbon.analysis.polygon import region_image
from ribbon.analysis.slice import slice_image
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image

write_radar = runpy.run_path(
    str(ROOT / "examples/data/radarsat/generate-radarsat.py")
)["write_product"]
write_cosmo = runpy.run_path(
    str(ROOT / "examples/data/cosmo-skymed/generate-cosmo.py")
)["write_product"]


class NativeMissionTests(unittest.TestCase):
    def tearDown(self):
        set_tiff_band(1)

    def test_all_missions_preserve_complex_values_selection_and_shared_operations(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            for mission in ("RS2", "RCM", "CSK", "CSG"):
                with self.subTest(mission=mission):
                    folder = Path(directory) / mission
                    if mission in ("RS2", "RCM"):
                        source = write_radar(folder, mission, width=8, height=4)
                    else:
                        source = write_cosmo(
                            folder / "source.h5", mission, width=8, height=4
                        )

                    offset = 0.25 if mission == "CSG" else 0
                    self._assert_preview_and_values(source, offset)
                    self._assert_regions_and_strides(source, offset)
                    self._assert_selected_measurement_export(
                        source, folder, offset
                    )

    def _assert_preview_and_values(self, source: Path, offset: float) -> None:
        """Verify shared preview capabilities and exact first-measurement values."""

        result = render(str(source), "real")
        self.assertEqual((result["height"], result["width"]), (4, 8))
        self.assertEqual(result["rasterBandCount"], 2)
        self.assertFalse(result["supportsCrop"])
        self.assertEqual(len(result["scalingOptions"]), 7)
        self.assertNotIn("axes", result)

        self.assertEqual(
            pixel_image(str(source), 2, 3, "real", 1)["value"], 204 + offset
        )
        self.assertEqual(
            pixel_image(str(source), 2, 3, "imaginary", 1)["value"], -5 + offset
        )
        self.assertAlmostEqual(
            pixel_image(str(source), 2, 3, "power", 1)["value"],
            (204 + offset) ** 2 + (-5 + offset) ** 2,
        )
        self.assertEqual(
            slice_image(str(source), "horizontal", 2, "real")["points"][3][
                "value"
            ],
            204 + offset,
        )

    def _assert_regions_and_strides(self, source: Path, offset: float) -> None:
        """Check full-image polygon counts and exact sampled source coordinates."""

        polygon = [
            {"row": 0, "column": 0},
            {"row": 0, "column": 8},
            {"row": 4, "column": 8},
            {"row": 4, "column": 0},
        ]
        self.assertEqual(
            region_image(str(source), polygon, "real", 1)["sampleCount"], 32
        )

        reader = open_image_reader(source)
        try:
            actual = reader.read(slice(1, 4, 2), slice(1, 8, 3))
            rows, columns = np.arange(1, 4, 2), np.arange(1, 8, 3)
            expected = (
                rows[:, None] * 100
                + columns
                + 1
                + offset
                + 1j * (-(columns + 2) + offset)
            )
            np.testing.assert_array_equal(actual, expected)
        finally:
            reader.close()

    def _assert_selected_measurement_export(
        self, source: Path, folder: Path, offset: float
    ) -> None:
        """Select the second measurement and export its source-derived pixels."""

        set_tiff_band(2)
        self.assertEqual(render(str(source), "imaginary")["rasterBand"], 2)
        self.assertEqual(
            pixel_image(str(source), 2, 3, "real", 1)["value"], 1204 + offset
        )
        self.assertEqual(
            pixel_image(str(source), 2, 3, "imaginary", 1)["value"], -5 + offset
        )

        output = folder / "selected.png"
        export_image(str(source), output, "imaginary")
        self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))
        set_tiff_band(1)

    def test_radarsat_native_complex_tiff_is_not_reinterpreted_as_packed_dn(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            for mission in ("RS2", "RCM"):
                source = write_radar(
                    Path(directory) / mission, mission, width=8, height=4
                )
                image = (
                    source.parent / "image_HV.tif"
                    if mission == "RS2"
                    else source.parent.parent / "imagery/image_HV.tif"
                )

                with warnings.catch_warnings():
                    warnings.simplefilter(
                        "ignore", rasterio.errors.NotGeoreferencedWarning
                    )
                    with rasterio.open(
                        image,
                        "w",
                        driver="GTiff",
                        width=8,
                        height=4,
                        count=1,
                        dtype="complex_int16",
                    ) as target:
                        target.write(
                            np.full((4, 8), -1234 + 567j, dtype="complex64"), 1
                        )

                set_tiff_band(2)
                self.assertEqual(
                    pixel_image(str(source), 2, 3, "real", 1)["value"], -1234
                )
                self.assertEqual(
                    pixel_image(str(source), 2, 3, "imaginary", 1)["value"], 567
                )

    def test_radarsat_rejects_unknown_products_missing_unsafe_and_mismatched_companions(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            for mission in ("RS2", "RCM"):
                source = write_radar(
                    Path(directory) / mission, mission, width=8, height=4
                )
                original = source.read_text()
                self.assertTrue(probe_product(source))

                for old, new in (
                    ("<productType>SLC", "<productType>GRD"),
                    ("image_HH.tif", "missing.tif"),
                    ("image_HH.tif", "../../escape.tif"),
                ):
                    source.write_text(original.replace(old, new))
                    with (
                        self.subTest(mission=mission, new=new),
                        self.assertRaises(ValueError),
                    ):
                        RadarsatReader(source, 1, 0)

                source.write_text(original)
                with self.assertRaisesRegex(ValueError, "polarization"):
                    RadarsatReader(source, 3, 0)
                with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                    RadarsatReader(source, 1, 31)

                source.write_text(
                    original.replace(
                        "<product ",
                        '<!DOCTYPE product [<!ENTITY x SYSTEM "file:///etc/passwd">]><product ',
                        1,
                    )
                )
                with self.assertRaisesRegex(ValueError, "document type"):
                    RadarsatReader(source, 1, 0)

                source.write_text(
                    original.replace("/" + mission.lower() + "/", "/unknown/")
                )
                self.assertFalse(probe_product(source))

    def test_radarsat_complex_nitf_companions_preserve_both_components(self):
        with tempfile.TemporaryDirectory() as directory:
            for mission in ("RS2", "RCM"):
                source = write_radar(
                    Path(directory) / mission, mission, width=8, height=4
                )
                xml = source.read_text().replace(
                    "<bitsPerSample>16", "<bitsPerSample>32"
                )
                if mission == "RS2":
                    for polarization in ("HH", "HV"):
                        target = source.parent / f"{polarization}.ntf"
                        with rasterio.open(
                            target,
                            "w",
                            driver="NITF",
                            width=8,
                            height=4,
                            count=1,
                            dtype="complex64",
                        ) as image:
                            image.write(
                                np.full(
                                    (4, 8), -99.25 + 42.5j, dtype="complex64"
                                ),
                                1,
                            )
                        xml = xml.replace(
                            f"image_{polarization}.tif", target.name
                        )
                else:
                    target = source.parent.parent / "imagery/source.ntf"
                    with rasterio.open(
                        target,
                        "w",
                        driver="NITF",
                        width=8,
                        height=4,
                        count=2,
                        dtype="complex64",
                    ) as image:
                        image.write(
                            np.full(
                                (2, 4, 8), -99.25 + 42.5j, dtype="complex64"
                            )
                        )
                    xml = re.sub(r"<ipdf.*?</ipdf>", "", xml).replace(
                        "</imageAttributes>",
                        "<ipdf>../imagery/source.ntf</ipdf></imageAttributes>",
                    )
                    xml = xml.replace(
                        "<dataType>Integer", "<dataType>Floating-Point"
                    )

                source.write_text(xml)
                reader = RadarsatReader(source, 2, 0)
                try:
                    self.assertEqual(
                        reader.read(slice(2, 3), slice(3, 4))[0, 0],
                        -99.25 + 42.5j,
                    )
                finally:
                    reader.close()

    def test_cosmo_fill_values_and_links_are_not_confused_with_valid_zero(self):
        with tempfile.TemporaryDirectory() as directory:
            source = write_cosmo(
                Path(directory) / "source.h5", width=8, height=4
            )
            with h5py.File(source, "a") as data:
                data["S01/SBI"][0, 0] = (0, 0)
                data["S01/SBI"][0, 1] = (-32768, -32768)
                data["S01/SBI"].attrs["_FillValue"] = -32768

            self.assertEqual(
                pixel_image(str(source), 0, 0, "real", 1)["value"], 0
            )
            self.assertIsNone(
                pixel_image(str(source), 0, 1, "real", 1)["value"]
            )
            with self.assertRaisesRegex(ValueError, "maxTiffPixels"):
                CosmoReader(source, 1, 31)
            with self.assertRaisesRegex(ValueError, "layer"):
                CosmoReader(source, 3, 0)

            with h5py.File(source, "a") as data:
                del data["S01/SBI"]
                data["S01/SBI"] = h5py.ExternalLink("other.h5", "/signal")
            with self.assertRaisesRegex(ValueError, "external"):
                CosmoReader(source, 1, 0)

    def test_cosmo_reads_exact_strides_across_wide_source_chunks(self):
        with tempfile.TemporaryDirectory() as directory:
            source = write_cosmo(
                Path(directory) / "wide.h5", width=66000, height=2
            )
            reader = CosmoReader(source, 2, 0)
            try:
                columns = np.arange(7, 65999, 97)
                real = (1101 + columns).astype(np.int16).astype(np.float64)
                imaginary = (-(columns + 2)).astype(np.int16).astype(np.float64)
                expected = real + 1j * imaginary
                actual = reader.read(slice(1, 2), slice(7, 65999, 97))
                np.testing.assert_array_equal(actual[0], expected)
                self.assertEqual(
                    reader.read(slice(0, 0), slice(0, 3)).shape, (0, 3)
                )
                with self.assertRaisesRegex(ValueError, "positive strides"):
                    reader.read(slice(None, None, -1), slice(None))
            finally:
                reader.close()

    def test_cosmo_rejects_detected_products_and_unknown_encodings(self):
        with tempfile.TemporaryDirectory() as directory:
            source = write_cosmo(
                Path(directory) / "source.h5", width=8, height=4
            )
            with h5py.File(source, "a") as data:
                data.attrs["Product Type"] = "DGM_B"
            with self.assertRaisesRegex(ValueError, "SCS complex"):
                CosmoReader(source, 1, 0)

            with h5py.File(source, "a") as data:
                data.attrs["Product Type"] = "SCS_B"
                del data["S01/SBI"]
                data["S01"].create_dataset(
                    "SBI", data=np.zeros((4, 8), dtype="float32")
                )
            with self.assertRaisesRegex(ValueError, "row × column × 2"):
                CosmoReader(source, 1, 0)


if __name__ == "__main__":
    unittest.main()
