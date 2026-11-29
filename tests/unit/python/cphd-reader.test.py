"""Integration tests using real CPHD signal and per-vector data blocks."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


import importlib.util
import sys

sys.dont_write_bytecode = True
import pathlib
import tempfile
import unittest
import numpy as np
from sarpy.io.phase_history.cphd import CPHDWriter1
from sarpy.io.phase_history.cphd1_elements.CPHD import CPHDType

sys.path.insert(
    0,
    str(
        pathlib.Path(__file__).resolve().parents[3]
        / "src-electron/electron-assets/scientific/backend"
    ),
)

spec = importlib.util.spec_from_file_location(
    "reader",
    pathlib.Path(__file__).resolve().parents[3]
    / "src-electron/electron-assets/scientific/backend/reader.py",
)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


class CphdReaderTests(unittest.TestCase):
    @staticmethod
    def fixture(file, data):
        """Write one or more CPHD channels with independent signal and per-vector blocks."""

        signals = [data] if isinstance(data, np.ndarray) else data
        identifiers = (
            ["test"]
            if len(signals) == 1
            else [f"channel-{index + 1}" for index in range(len(signals))]
        )
        channels = []
        signal_offset, pvp_offset = 0, 0
        for identifier, samples in zip(identifiers, signals):
            channels.append(
                {
                    "Identifier": identifier,
                    "NumVectors": samples.shape[0],
                    "NumSamples": samples.shape[1],
                    "SignalArrayByteOffset": signal_offset,
                    "PVPArrayByteOffset": pvp_offset,
                }
            )
            signal_offset += samples.size * 8
            pvp_offset += samples.shape[0] * 8
        metadata = CPHDType(
            CollectionID={
                "CollectorName": "Synthetic",
                "CoreName": "Nova test",
                "Classification": "UNCLASSIFIED",
                "ReleaseInfo": "UNRESTRICTED",
            },
            Global={"DomainType": "FX"},
            Data={
                "SignalArrayFormat": "CF8",
                "NumBytesPVP": 8,
                "Channels": channels,
            },
            PVP={"TxTime": {"Offset": 0}},
        )
        pvps = {
            identifier: np.zeros(
                samples.shape[0], dtype=metadata.PVP.get_vector_dtype()
            )
            for identifier, samples in zip(identifiers, signals)
        }
        with CPHDWriter1(str(file), metadata, check_existence=False) as writer:
            writer.write_file(pvps, dict(zip(identifiers, signals)))

    def test_preview_scaling_pixels_slices_and_regions(self):
        with tempfile.TemporaryDirectory() as directory:
            file = pathlib.Path(directory) / "signal.cphd"
            data = (np.arange(32).reshape(4, 8) + 2j).astype("complex64")
            self.fixture(file, data)
            result = reader.render(str(file), "real")
            self.assertEqual((result["height"], result["width"]), (4, 8))
            self.assertEqual(result["metadata"]["Format"], "CPHD")
            self.assertEqual(result["metadata"]["Channel"], "test")
            self.assertEqual(result["metadata"]["Domain"], "FX")
            self.assertEqual(result["axes"]["row"]["label"], "Vector")
            self.assertEqual(result["axes"]["column"]["unit"], "pixel")
            self.assertEqual(len(result["scalingOptions"]), 7)
            self.assertEqual(result["statistics"]["100th percentile"], 31)
            self.assertEqual(
                reader.pixel_image(str(file), 2, 3, "imaginary")["value"], 2
            )
            self.assertEqual(
                reader.slice_image(str(file), "horizontal", 2, "real")[
                    "points"
                ][3]["value"],
                19,
            )
            self.assertEqual(
                reader.slice_image(str(file), "vertical", 3, "real")["points"][
                    2
                ]["value"],
                19,
            )
            polygon = [
                {"row": 1, "column": 2},
                {"row": 1, "column": 4},
                {"row": 3, "column": 4},
                {"row": 3, "column": 2},
            ]
            region = reader.region_image(str(file), polygon, "real")
            self.assertEqual(region["sampleCount"], 4)
            self.assertEqual(region["statistics"]["50th percentile"], 14.5)

            with self.assertRaises(ValueError):
                reader.render(str(file), "rcs")

    def test_channel_selection_is_consistent_across_all_source_operations(self):
        from readers import set_tiff_band
        from ribbon.data.export_numerical import export_numerical
        from readers import cphd
        import json

        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "channels.cphd"
            first = np.full((4, 8), 1 + 2j, dtype=np.complex64)
            second = (np.arange(15).reshape(3, 5) + 10 + 7j).astype(
                np.complex64
            )
            self.fixture(source, [first, second])
            before = source.read_bytes()
            try:
                for band, signal in ((1, first), (2, second), (1, first)):
                    set_tiff_band(band)
                    result = reader.render(str(source), "real")
                    self.assertEqual(
                        (result["height"], result["width"]), signal.shape
                    )
                    self.assertEqual(result["rasterBand"], band)
                    self.assertEqual(result["rasterBandCount"], 2)
                    self.assertEqual(
                        result["rasterBandNames"], ["channel-1", "channel-2"]
                    )
                    self.assertEqual(
                        result["metadata"]["Channel"], f"channel-{band}"
                    )
                    self.assertEqual(
                        reader.pixel_image(str(source), 1, 2, "real")["value"],
                        float(signal[1, 2].real),
                    )
                    self.assertEqual(
                        reader.pixel_image(str(source), 1, 2, "imaginary")[
                            "value"
                        ],
                        float(signal[1, 2].imag),
                    )
                    self.assertEqual(
                        reader.slice_image(
                            str(source), "horizontal", 1, "real"
                        )["points"][2]["value"],
                        float(signal[1, 2].real),
                    )
                    polygon = [
                        {"row": 0, "column": 0},
                        {"row": 0, "column": 2},
                        {"row": 2, "column": 2},
                        {"row": 2, "column": 0},
                    ]
                    region = reader.region_image(str(source), polygon, "real")
                    self.assertEqual(region["sampleCount"], 4)
                    self.assertEqual(
                        region["statistics"]["50th percentile"],
                        float(np.median(signal[:2, :2].real)),
                    )
                    self.assertEqual(sum(region["histogram"]["counts"]), 4)
                    output = pathlib.Path(directory) / f"channel-{band}.npz"
                    export_numerical(
                        source, output, {"scaling": "real", "band": band}
                    )
                    with np.load(output, allow_pickle=False) as archive:
                        np.testing.assert_array_equal(
                            archive["values"], signal.real
                        )
                        self.assertEqual(
                            json.loads(archive["metadata"].item())[
                                "source_metadata"
                            ]["Channel"],
                            f"channel-{band}",
                        )
                for band in (0, 3, True):
                    with self.assertRaises(ValueError):
                        cphd.open_reader(str(source), band)
                self.assertEqual(source.read_bytes(), before)
            finally:
                set_tiff_band(1)

    def test_bounded_preview(self):
        with tempfile.TemporaryDirectory() as directory:
            file = pathlib.Path(directory) / "large.cphd"
            self.fixture(file, np.ones((2, 8193), dtype="complex64"))
            self.assertTrue(
                reader.render(str(file))["previewDataUrl"].startswith(
                    "data:image/png;base64,"
                )
            )
            self.assertLessEqual(
                len(reader.slice_image(str(file), "horizontal", 0)["points"]),
                4096,
            )


if __name__ == "__main__":
    unittest.main()
