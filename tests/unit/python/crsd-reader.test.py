"""Synthetic CRSD 1.0 signal tests using SARkit's real container writer."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


import sys

sys.dont_write_bytecode = True
from pathlib import Path
import importlib.util
import json
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
from lxml import etree
import sarkit.crsd as skcrsd

ROOT = Path(__file__).resolve().parents[3]
PLUGIN = ROOT / "src-electron/electron-assets/scientific/backend"
sys.path.insert(0, str(PLUGIN))
spec = importlib.util.spec_from_file_location(
    "crsd_worker", PLUGIN / "reader.py"
)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)


class CrsdReaderTests(unittest.TestCase):
    @staticmethod
    def fixture(
        file,
        data,
        encoding="CF8",
        factors=None,
        variant="sar",
        compressed=False,
        array_offset=0,
    ):
        """Write signal, PVP, PPP, and support blocks for a small synthetic SAR collection.

        The XML template is SARkit's MIT-licensed CRSD 1.0 example. Signal values
        and per-vector amplitude factors are test data, not a physical collection.
        """

        xml = etree.parse(
            str(ROOT / "tests/fixtures/crsd/example-crsd-1.0.xml")
        )
        if variant == "rcv":
            namespace = etree.QName(xml.getroot()).namespace
            xml.getroot().tag = f"{{{namespace}}}CRSDrcv"
            for path in (
                "SARInfo",
                "TransmitInfo",
                "TxSequence",
                "PPP",
                "DwellPolynomials",
                "ErrorParameters",
                "Global/Transmit",
                "SceneCoordinates/ExtendedArea",
                "SceneCoordinates/ImageGrid",
                "Data/Transmit",
                "Channel/Parameters/SARImage",
                "ReferenceGeometry/SARImage",
                "ReferenceGeometry/TxParameters",
                "PVP/TxPulseIndex",
            ):
                element = xml.find(
                    "/".join("{*}" + part for part in path.split("/"))
                )
                if element is not None:
                    element.getparent().remove(element)
            removed = set()
            for element in list(xml.find("{*}SupportArray")):
                if etree.QName(element).localname in (
                    "FxResponseArray",
                    "XMArray",
                ):
                    removed.add(element.findtext("{*}Identifier"))
                    element.getparent().remove(element)
            support = xml.find("{*}Data/{*}Support")
            for element in list(support.findall("{*}SupportArray")):
                if element.findtext("{*}SAId") in removed:
                    support.remove(element)
            support.find("{*}NumSupportArrays").text = str(
                len(support.findall("{*}SupportArray"))
            )

        if compressed:
            namespace = etree.QName(xml.getroot()).namespace
            compression = etree.Element(f"{{{namespace}}}SignalCompression")
            etree.SubElement(
                compression, f"{{{namespace}}}Identifier"
            ).text = "synthetic-unsupported-codec"
            etree.SubElement(
                compression, f"{{{namespace}}}CompressedSignalSize"
            ).text = "64"
            xml.find("{*}Data/{*}Receive").insert(3, compression)

        channel = xml.find("{*}Data/{*}Receive/{*}Channel")
        channel.find("{*}SignalArrayByteOffset").text = str(array_offset)
        channel.find("{*}PVPArrayByteOffset").text = str(array_offset)
        channel.find("{*}NumVectors").text = str(data.shape[0])
        channel.find("{*}NumSamples").text = str(data.shape[1])
        xml.find("{*}Data/{*}Receive/{*}SignalArrayFormat").text = encoding
        xml.find("{*}Channel/{*}Parameters/{*}RefVectorIndex").text = "0"
        sequences = xml.findall("{*}Data/{*}Transmit/{*}TxSequence")
        for sequence in sequences:
            sequence.find("{*}NumPulses").text = str(data.shape[0])
        pulse_index = xml.find("{*}TxSequence/{*}Parameters/{*}RefPulseIndex")
        if pulse_index is not None:
            pulse_index.text = "0"
        pvps = np.zeros(data.shape[0], dtype=skcrsd.get_pvp_dtype(xml))
        pvps["AmpSF"] = 1 if factors is None else factors
        pvps["SIGNAL"] = 1
        dtype = skcrsd.binary_format_string_to_dtype(encoding)
        signal = np.zeros(data.shape, dtype=dtype)
        if encoding == "CF8":
            signal[:] = data
        else:
            signal["real"] = data.real
            signal["imag"] = data.imag
        schema = etree.XMLSchema(
            etree.parse(str(next(iter(skcrsd.VERSION_INFO.values()))["schema"]))
        )
        schema.assertValid(xml)
        channel_id = channel.findtext("{*}ChId")
        with (
            Path(file).open("wb") as stream,
            skcrsd.Writer(stream, skcrsd.Metadata(xmltree=xml)) as writer,
        ):
            if compressed:
                writer.write_signal_compressed(np.zeros(64, dtype=np.uint8))
            else:
                writer.write_signal(channel_id, signal)
            writer.write_pvp(channel_id, pvps)
            for sequence in sequences:
                writer.write_ppp(
                    sequence.findtext("{*}TxId"),
                    np.zeros(data.shape[0], dtype=skcrsd.get_ppp_dtype(xml)),
                )
            for support in xml.findall("{*}Data/{*}Support/{*}SupportArray"):
                identifier = support.findtext("{*}SAId")
                metadata = next(
                    element
                    for element in xml.find("{*}SupportArray")
                    if element.findtext("{*}Identifier") == identifier
                )
                support_dtype = skcrsd.binary_format_string_to_dtype(
                    metadata.findtext("{*}ElementFormat")
                )
                shape = (
                    int(support.findtext("{*}NumRows")),
                    int(support.findtext("{*}NumCols")),
                )
                writer.write_support_array(
                    identifier, np.zeros(shape, dtype=support_dtype)
                )
        return xml

    def test_encodings_scaling_and_source_operations(self):
        """Read all uncompressed encodings and apply AmpSF consistently to each operation."""

        data = (np.arange(32).reshape(4, 8) - 10 + 2j).astype(np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            for encoding in ("CF8", "CI4", "CI2"):
                with self.subTest(encoding=encoding):
                    file = Path(directory) / f"signal-{encoding}.crsd"
                    self.fixture(file, data, encoding, [1, 2, 3, 4])
                    result = reader.render(str(file), "real")
                    self.assertEqual(
                        (result["height"], result["width"]), (4, 8)
                    )
                    self.assertEqual(result["metadata"]["Format"], "CRSD")
                    self.assertEqual(
                        result["metadata"]["Product type"], "CRSDsar"
                    )
                    self.assertEqual(result["axes"]["row"]["label"], "Vector")
                    self.assertEqual(len(result["scalingOptions"]), 7)
                    self.assertEqual(
                        reader.pixel_image(str(file), 2, 3, "real")["value"], 27
                    )
                    self.assertEqual(
                        reader.pixel_image(str(file), 2, 3, "imaginary")[
                            "value"
                        ],
                        6,
                    )
                    horizontal = reader.slice_image(
                        str(file), "horizontal", 2, "real"
                    )
                    self.assertEqual(horizontal["points"][3]["value"], 27)
                    self.assertEqual(
                        horizontal["positionLabel"], "Sample (pixel)"
                    )
                    vertical = reader.slice_image(
                        str(file), "vertical", 3, "real"
                    )
                    self.assertEqual(vertical["points"][2]["value"], 27)
                    self.assertEqual(
                        vertical["positionLabel"], "Vector (pixel)"
                    )
                    polygon = [
                        {"row": 2, "column": 3},
                        {"row": 2, "column": 4},
                        {"row": 3, "column": 4},
                        {"row": 3, "column": 3},
                    ]
                    region = reader.region_image(str(file), polygon, "real")
                    self.assertEqual(region["sampleCount"], 1)
                    self.assertEqual(
                        region["statistics"]["50th percentile"], 27
                    )
                    with self.assertRaisesRegex(
                        ValueError, "Scaling is unavailable"
                    ):
                        reader.render(str(file), "rcs")

    def test_bounded_reads_and_nonzero_array_offsets(self):
        """Honor binary offsets and avoid SARkit's whole-channel allocation on large reads."""

        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "wide.crsd"
            data = np.arange(4 * 8194).reshape(4, 8194).astype(np.complex64)
            self.fixture(file, data, array_offset=64)
            with patch.object(
                skcrsd.Reader,
                "read_signal",
                side_effect=AssertionError("Full-channel read"),
            ):
                result = reader.render(str(file))
                self.assertEqual(
                    (result["height"], result["width"]), data.shape
                )
                self.assertEqual(
                    reader.pixel_image(str(file), 2, 8193, "real")["value"],
                    float(data[2, 8193].real),
                )
                line = reader.slice_image(str(file), "horizontal", 2, "real")
                self.assertLessEqual(len(line["points"]), 4096)
                self.assertEqual(line["points"][-1]["position"], 8193)

    def test_receive_only_and_compressed_products(self):
        """Read a schema-valid receive-only file and reject unsupported compressed signals."""

        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "receive.crsd"
            self.fixture(
                file, np.full((4, 8), 3 + 4j, dtype=np.complex64), variant="rcv"
            )
            result = reader.render(str(file))
            self.assertEqual(result["metadata"]["Product type"], "CRSDrcv")
            self.assertEqual(reader.pixel_image(str(file), 0, 0)["value"], 5)
            self.fixture(
                file, np.ones((4, 8), dtype=np.complex64), compressed=True
            )
            with self.assertRaisesRegex(ValueError, "Compressed CRSD"):
                reader.render(str(file))

    def test_display_export_and_worker_protocol(self):
        """Exercise the actual CLI, including custom colors and source-resolution raster export."""

        from PIL import Image

        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "source.crsd"
            output = Path(directory) / "colored.png"
            self.fixture(file, np.arange(32).reshape(4, 8).astype(np.complex64))
            scale = {
                "minimum": 0,
                "maximum": 31,
                "colors": ["#0000ff", "#ff0000"],
            }
            for arguments in (
                ["--display", "real", json.dumps(scale)],
                ["--export", str(output), "real", json.dumps(scale)],
            ):
                process = subprocess.run(
                    [
                        sys.executable,
                        "-B",
                        str(PLUGIN / "reader.py"),
                        str(file),
                        *arguments,
                    ],
                    capture_output=True,
                    text=True,
                    check=True,
                )
                json.loads(process.stdout)
            with Image.open(output) as image:
                self.assertEqual(image.size, (8, 4))
                self.assertEqual(image.getpixel((0, 0)), (0, 0, 255))
                self.assertEqual(image.getpixel((7, 3)), (255, 0, 0))

    def test_unsupported_headers_and_truncated_blocks_fail(self):
        """Reject draft/transmit-only inputs and incomplete binary arrays with explicit errors."""

        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / "source.crsd"
            for header in (b"CRSD/1.0.0\n", b"CRSDtx/1.0\n", b"CRSDsar/2.0\n"):
                file.write_bytes(header)
                with self.assertRaisesRegex(
                    ValueError, "Supported CRSD inputs"
                ):
                    reader.render(str(file))
            self.fixture(file, np.ones((4, 8), dtype=np.complex64))
            file.write_bytes(file.read_bytes()[:-8])
            with self.assertRaisesRegex(ValueError, "outside its declared"):
                reader.render(str(file))


if __name__ == "__main__":
    unittest.main()
