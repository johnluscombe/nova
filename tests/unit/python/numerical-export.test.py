"""Verify source quantities, precision, masking, and metadata in numerical exports."""

import sys
from pathlib import Path
import json
import runpy
import tempfile
import unittest
import zipfile

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import scientific_test_setup

fixtures = runpy.run_path(str(Path(__file__).parent / "sicd-reader.test.py"))
from ribbon.data.export_numerical import export_numerical


class NumericalExportTests(unittest.TestCase):
    def test_scalar_values_npz_csv_and_polygon_offsets(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.nitf"
            data = (np.arange(20).reshape(4, 5) + 1j * 2).astype(np.complex64)
            fixtures["SicdPreviewTests"]().fixture(source, data)
            before = source.read_bytes()
            output = Path(directory) / "values.npz"
            export_numerical(source, output, {"scaling": "real"})
            with np.load(output, allow_pickle=False) as archive:
                np.testing.assert_array_equal(archive["values"], data.real)
                self.assertEqual(archive["values"].dtype, np.float64)
                metadata = json.loads(archive["metadata"].item())
                self.assertFalse(metadata["sampled"])
                self.assertEqual(metadata["scaling"], "real")
                self.assertEqual(
                    metadata["source_metadata"]["Pixel type"], "RE32F_IM32F"
                )
                self.assertNotIn("Classification", metadata["source_metadata"])
            polygon = [
                {"row": 1, "column": 1},
                {"row": 1, "column": 4},
                {"row": 4, "column": 1},
            ]
            export_numerical(
                source, output, {"scaling": "imaginary", "polygon": polygon}
            )
            with np.load(output, allow_pickle=False) as archive:
                self.assertEqual(archive["values"].shape, (3, 3))
                self.assertEqual(archive["values"][0, 0], 2)
                self.assertTrue(np.isnan(archive["values"][-1, -1]))
                self.assertEqual(
                    json.loads(archive["metadata"].item())["row_offset"], 1
                )
            csv = Path(directory) / "values.csv"
            export_numerical(source, csv, {"scaling": "amplitude"})
            rows = np.loadtxt(csv, delimiter=",", skiprows=3)
            np.testing.assert_array_equal(
                rows[:, 0], np.repeat(np.arange(4), 5)
            )
            np.testing.assert_allclose(
                rows[:, 2], np.abs(data).reshape(-1), rtol=1e-6
            )
            self.assertEqual(before, source.read_bytes())

    def test_uncompressed_npz_preserves_values_and_metadata(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.nitf"
            data = np.full((4, 5), 3 + 4j, dtype=np.complex64)
            fixtures["SicdPreviewTests"]().fixture(source, data)
            compressed = Path(directory) / "compressed.npz"
            uncompressed = Path(directory) / "uncompressed.npz"
            export_numerical(source, compressed, {"scaling": "real"})
            export_numerical(
                source, uncompressed, {"scaling": "real", "compressed": False}
            )
            for output, method in (
                (compressed, zipfile.ZIP_DEFLATED),
                (uncompressed, zipfile.ZIP_STORED),
            ):
                with zipfile.ZipFile(output) as archive:
                    self.assertTrue(
                        all(
                            entry.compress_type == method
                            for entry in archive.infolist()
                        )
                    )
            with (
                np.load(compressed, allow_pickle=False) as first,
                np.load(uncompressed, allow_pickle=False) as second,
            ):
                np.testing.assert_array_equal(first["values"], second["values"])
                self.assertEqual(
                    first["metadata"].item(), second["metadata"].item()
                )

    def test_relative_power_uses_one_reference_across_source_tiles(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "power.nitf"
            data = np.full((70, 2), 3 + 4j, dtype=np.complex64)
            fixtures["SicdPreviewTests"]().fixture(source, data)
            output = Path(directory) / "power.npz"
            export_numerical(
                source, output, {"scaling": "relative-power", "peakPower": 100}
            )
            with np.load(output, allow_pickle=False) as archive:
                np.testing.assert_allclose(
                    archive["values"], 10 * np.log10(25 / 100)
                )
            with self.assertRaises(ValueError):
                export_numerical(source, source, {"scaling": "real"})
            with self.assertRaises(ValueError):
                export_numerical(
                    source, Path(directory) / "bad.png", {"scaling": "real"}
                )


if __name__ == "__main__":
    unittest.main()
