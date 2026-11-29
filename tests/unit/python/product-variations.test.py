"""Cross-standard regression fixtures for real signal encodings and NITF packaging."""

from pathlib import Path
import runpy
import sys
import tempfile
import unittest

import numpy as np

ROOT = Path(__file__).resolve().parents[3]
FIXTURES = Path(__file__).resolve().parent
sicd = runpy.run_path(str(FIXTURES / "sicd-reader.test.py"))
sidd = runpy.run_path(str(FIXTURES / "sidd-reader.test.py"))
cphd = runpy.run_path(str(FIXTURES / "cphd-reader.test.py"))
crsd = runpy.run_path(str(FIXTURES / "crsd-reader.test.py"))
reader = sicd["reader"]
from readers import open_image_reader
from ribbon.data.export_numerical import export_numerical

SICD_VERSIONS = ("1.0.0", "1.0.1", "1.1.0", "1.2.0", "1.2.1", "1.3.0")


def irregular_cphd(file, signals):
    """Write irregular vector times and sample coordinates into independent channels."""
    from sarpy.io.phase_history.cphd import CPHDReader

    cphd["CphdReaderTests"].fixture(file, signals, collect_type="BISTATIC")
    opened = CPHDReader(str(file))
    dtype = opened.cphd_meta.PVP.get_vector_dtype()
    offset = opened.cphd_header.PVP_BLOCK_BYTE_OFFSET
    channels = opened.cphd_meta.Data.Channels
    opened.close()
    for channel in channels:
        values = np.memmap(
            file,
            dtype=dtype,
            mode="r+",
            offset=offset + channel.PVPArrayByteOffset,
            shape=(channel.NumVectors,),
        )
        vector = np.arange(channel.NumVectors)
        values["TxTime"] = 0.01 * vector + 0.0001 * vector**2
        values["RcvTime"] = values["TxTime"] + 0.005
        values["SC0"] += vector * 1e5
        values.flush()
        values._mmap.close()


class ProductVariationTests(unittest.TestCase):
    def assert_source_operations(
        self, source, expected, scaling="real", places=4
    ):
        """Compare original values across previews, pixels, slices, regions, and NPZ export."""
        before = Path(source).read_bytes()
        result = reader.render(str(source), scaling)
        self.assertEqual((result["height"], result["width"]), expected.shape)
        for row, column in (
            (0, 0),
            (3, 2),
            (expected.shape[0] - 1, expected.shape[1] - 1),
        ):
            self.assertAlmostEqual(
                reader.pixel_image(str(source), row, column, scaling)["value"],
                float(expected[row, column]),
                places=places,
            )
        line = reader.slice_image(str(source), "vertical", 2, scaling)
        np.testing.assert_allclose(
            [point["value"] for point in line["points"]],
            expected[:, 2],
            atol=10 ** (-places),
            rtol=1e-5,
        )
        polygon = [
            {"row": 1, "column": 1},
            {"row": 1, "column": 4},
            {"row": 4, "column": 4},
            {"row": 4, "column": 1},
        ]
        region = reader.region_image(str(source), polygon, scaling)
        self.assertAlmostEqual(
            region["statistics"]["50th percentile"],
            float(np.median(expected[1:4, 1:4])),
            places=places,
        )
        self.assertEqual(sum(region["histogram"]["counts"]), 9)
        output = Path(source).with_suffix(".npz")
        export_numerical(source, output, {"scaling": scaling})
        with np.load(output, allow_pickle=False) as archive:
            np.testing.assert_allclose(
                archive["values"], expected, atol=10 ** (-places), rtol=1e-5
            )
        self.assertEqual(Path(source).read_bytes(), before)
        return result

    def test_modern_sicd_versions_and_segmented_source_reads(self):
        from sarpy.io.complex.sicd import SICDDetails
        from lxml import etree

        data = (np.arange(48).reshape(6, 8) - 20 + 3j).astype(np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            for version in SICD_VERSIONS:
                for segmented in (False, True):
                    with self.subTest(version=version, segmented=segmented):
                        source = (
                            Path(directory) / f"sicd-{version}-{segmented}.sicd"
                        )
                        sicd["SicdPreviewTests"]().fixture(
                            source,
                            data,
                            version=version,
                            row_limit=2 if segmented else None,
                        )
                        details = SICDDetails(str(source))
                        xml = details.get_des_bytes(0)
                        self.assertEqual(
                            etree.QName(etree.fromstring(xml)).namespace,
                            f"urn:SICD:{version}",
                        )
                        self.assertEqual(
                            len(details.img_headers), 3 if segmented else 1
                        )
                        details.close()
                        self.assert_source_operations(source, data.real)

    def test_sicd_amplitude_lookup_and_nonzero_phase_codes(self):
        table = np.arange(256, dtype=np.float64) ** 2 / 16
        indices = np.arange(48).reshape(6, 8) % 16
        phases = np.tile(
            np.array([0, 64, 128, 192, 32, 96, 160, 224], dtype=np.uint8),
            (6, 1),
        )
        expected = (
            table[indices] * np.exp(2j * np.pi * phases.astype(float) / 256)
        ).astype(np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "lookup.sicd"
            sicd["SicdPreviewTests"]().fixture(
                source,
                indices,
                encoding="AMP8I_PHS8I",
                amp_table=table,
                phase_codes=phases,
                row_limit=2,
            )
            self.assert_source_operations(source, expected.real, places=3)
            self.assertAlmostEqual(
                reader.pixel_image(str(source), 3, 3, "imaginary")["value"],
                float(expected[3, 3].imag),
                places=3,
            )
            self.assertAlmostEqual(
                reader.pixel_image(str(source), 3, 3, "power")["value"],
                float(abs(expected[3, 3]) ** 2),
                places=3,
            )

    def test_sicd_signed_integer_limits_preserve_real_and_imaginary_values(
        self,
    ):
        data = np.resize(
            np.array([-32768 + 32767j, 32767 - 32768j], dtype=np.complex64),
            (6, 8),
        )
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "integer-limits.sicd"
            sicd["SicdPreviewTests"]().fixture(
                source, data, encoding="RE16I_IM16I", row_limit=2
            )
            self.assert_source_operations(source, data.real)
            self.assertEqual(
                reader.pixel_image(str(source), 2, 3, "imaginary")["value"],
                -32768,
            )

    def test_sidd_versions_encodings_and_segment_boundaries(self):
        from sarpy.io.product.sidd import SIDDDetails

        base = np.arange(48).reshape(6, 8)
        with tempfile.TemporaryDirectory() as directory:
            for version in (1, 2, 3):
                for encoding in ("MONO8I", "MONO16I", "RGB24I"):
                    with self.subTest(version=version, encoding=encoding):
                        data = (
                            (base * 1000).astype(np.uint16)
                            if encoding == "MONO16I"
                            else base.astype(np.uint8)
                        )
                        if encoding == "RGB24I":
                            data = np.stack((data, data * 2, data * 3), axis=-1)
                            expected = data @ np.array([0.2126, 0.7152, 0.0722])
                        else:
                            expected = data.astype(float)
                        source = (
                            Path(directory) / f"sidd-{version}-{encoding}.sidd"
                        )
                        sidd["SiddReaderTests"]().fixture(
                            source,
                            data,
                            encoding=encoding,
                            version=version,
                            row_limit=2,
                        )
                        details = SIDDDetails(str(source))
                        self.assertIn(
                            f"sidd{version}_elements",
                            type(details.sidd_meta[0]).__module__,
                        )
                        self.assertEqual(len(details.img_headers), 3)
                        details.close()
                        self.assert_source_operations(
                            source, expected, scaling="amplitude"
                        )

    def test_sidd_multiple_images_and_associated_sicd_do_not_change_selected_pixels(
        self,
    ):
        first = np.arange(48, dtype=np.uint8).reshape(6, 8)
        second = np.full((4, 5), 31000, dtype=np.uint16)
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "multi-image.nitf"
            sidd["SiddReaderTests"]().fixture(
                source,
                first,
                version=3,
                associated_sicd=True,
                additional_images=[(second, "MONO16I")],
                row_limit=2,
            )
            opened = open_image_reader(str(source))
            try:
                self.assertEqual(len(opened.get_sidds_as_tuple()), 2)
                self.assertEqual(len(opened.sicd_meta), 1)
                self.assertEqual(opened.get_data_size_as_tuple()[1][:2], (4, 5))
            finally:
                opened.close()
            result = self.assert_source_operations(
                source, first.astype(float), scaling="amplitude"
            )
            self.assertEqual(result["metadata"]["Format"], "SIDD / NITF")
            self.assertIn("First of 2", result["metadata"]["Image selection"])

    def test_uncompressed_cphd_integer_formats_apply_amplitude_scaling(self):
        factors = np.array([0, 0.5, 1, 2, 3, 4])
        with tempfile.TemporaryDirectory() as directory:
            for encoding in ("CI2", "CI4", "CF8"):
                with self.subTest(encoding=encoding):
                    limit = {"CI2": 127, "CI4": 32767, "CF8": 1000}[encoding]
                    data = np.resize(
                        np.array(
                            [-limit - 1 + 1j * limit, limit - 1j * (limit + 1)],
                            dtype=np.complex64,
                        ),
                        (6, 8),
                    )
                    source = Path(directory) / f"{encoding}.cphd"
                    cphd["CphdReaderTests"].fixture(
                        source, data, encoding=encoding, factors=[factors]
                    )
                    self.assert_source_operations(
                        source, data.real * factors[:, None]
                    )
                    self.assertEqual(
                        reader.pixel_image(str(source), 0, 2, "power")["value"],
                        0,
                    )

    def test_cphd_irregular_vector_and_per_vector_sample_coordinates(self):
        data = np.full((6, 8), 3 + 4j, dtype=np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "irregular.cphd"
            irregular_cphd(source, [data])
            result = self.assert_source_operations(source, data.real)
            np.testing.assert_allclose(
                result["axes"]["row"]["values"],
                [0.01 * i + 0.0001 * i**2 for i in range(6)],
            )
            self.assertEqual(result["axes"]["column"]["unit"], "pixel")
            line = reader.slice_image(str(source), "horizontal", 3)
            self.assertAlmostEqual(line["positionAxis"]["origin"], 9.6003)

    def test_crsd_sar_and_receive_only_formats_with_scaled_extreme_samples(
        self,
    ):
        with tempfile.TemporaryDirectory() as directory:
            for variant in ("sar", "rcv"):
                for encoding, limit in (
                    ("CF8", 1000),
                    ("CI4", 32767),
                    ("CI2", 127),
                ):
                    with self.subTest(variant=variant, encoding=encoding):
                        data = np.resize(
                            np.array(
                                [-limit - 1 + 1j * limit, limit - 1j * limit],
                                dtype=np.complex64,
                            ),
                            (6, 8),
                        )
                        factors = np.array([0, 0.5, 1, 2, 3, 4])
                        source = Path(directory) / f"{variant}-{encoding}.crsd"
                        crsd["CrsdReaderTests"].fixture(
                            source,
                            data,
                            encoding=encoding,
                            factors=factors,
                            variant=variant,
                            array_offset=64,
                        )
                        result = self.assert_source_operations(
                            source, data.real * factors[:, None]
                        )
                        self.assertEqual(
                            result["metadata"]["Product type"], f"CRSD{variant}"
                        )
                        self.assertEqual(
                            reader.pixel_image(str(source), 0, 2, "power")[
                                "value"
                            ],
                            0,
                        )


if __name__ == "__main__":
    unittest.main()
