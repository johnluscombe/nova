"""Integration tests using real CPHD signal and per-vector data blocks."""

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
    def fixture(
        file,
        data,
        version="1.1.0",
        domain="FX",
        collect_type=None,
        encoding="CF8",
        factors=None,
    ):
        """Write one or more CPHD channels with independent signal and per-vector blocks."""

        signals = [data] if isinstance(data, np.ndarray) else data
        identifiers = (
            ["test"]
            if len(signals) == 1
            else [f"channel-{index + 1}" for index in range(len(signals))]
        )
        pvp_fields = {"TxTime": {"Offset": 0}}
        pvp_bytes = 8
        if collect_type is not None:
            pvp_fields.update(
                {
                    "TxPos": {"Offset": 1},
                    "RcvTime": {"Offset": 4},
                    "RcvPos": {"Offset": 5},
                    "SC0": {"Offset": 8},
                    "SCSS": {"Offset": 9},
                    "SRPPos": {"Offset": 10},
                }
            )
            pvp_bytes = 104
        if factors is not None:
            pvp_fields["AmpSF"] = {"Offset": pvp_bytes // 8}
            pvp_bytes += 8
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
            signal_offset += (
                samples.size * {"CF8": 8, "CI4": 4, "CI2": 2}[encoding]
            )
            pvp_offset += samples.shape[0] * pvp_bytes
        metadata = CPHDType(
            CollectionID={
                "CollectorName": "Synthetic",
                "CoreName": "Nova test",
                "Classification": "UNCLASSIFIED",
                "ReleaseInfo": "UNRESTRICTED",
                **(
                    {
                        "CollectType": collect_type,
                        "IlluminatorName": "Synthetic transmitter",
                    }
                    if collect_type
                    else {}
                ),
            },
            Global={"DomainType": domain},
            Data={
                "SignalArrayFormat": encoding,
                "NumBytesPVP": pvp_bytes,
                "Channels": channels,
            },
            PVP=pvp_fields,
        )
        pvps = {
            identifier: np.zeros(
                samples.shape[0], dtype=metadata.PVP.get_vector_dtype()
            )
            for identifier, samples in zip(identifiers, signals)
        }
        if collect_type is not None:
            for values in pvps.values():
                CphdReaderTests.populate_variant_pvps(
                    values, domain, collect_type
                )
        if factors is not None:
            for index, values in enumerate(pvps.values()):
                values["AmpSF"] = factors[index]
        from sarpy.io.phase_history.cphd import CPHDWritingDetails

        class VersionedDetails(CPHDWritingDetails):
            def _set_header(self, check_older_version):
                self._header = self.meta.make_file_header(use_version=version)

        with CPHDWriter1(
            str(file),
            writing_details=VersionedDetails(metadata),
            check_existence=False,
        ) as writer:
            if encoding == "CF8" and factors is None:
                writer.write_file(pvps, dict(zip(identifiers, signals)))
            else:
                writer.write_pvp_block(pvps)
                for identifier, signal in zip(identifiers, signals):
                    raw = np.empty(
                        (*signal.shape, 2),
                        dtype={"CF8": ">f4", "CI4": ">i2", "CI2": "i1"}[
                            encoding
                        ],
                    )
                    raw[..., 0], raw[..., 1] = signal.real, signal.imag
                    writer.write_raw(raw, index=identifier)

    @staticmethod
    def populate_variant_pvps(values, domain, collect_type):
        """Encode distinct sample domains and colocated/separated synthetic platforms."""
        times = np.arange(values.shape[0]) * 0.01
        values["TxTime"] = times
        values["RcvTime"] = times + 0.005
        values["SRPPos"] = [6378137, 0, 0]
        values["TxPos"] = np.column_stack(
            (
                np.full(times.size, 7000000),
                -100000 + times * 1000,
                np.full(times.size, 50000),
            )
        )
        values["RcvPos"] = values["TxPos"]
        if collect_type == "BISTATIC":
            values["RcvPos"][:, 2] += 10000
        values["SC0"] = 9.6e9 if domain == "FX" else -2e-6
        values["SCSS"] = 1e5 if domain == "FX" else 1e-8

    @staticmethod
    def legacy_fixture(file, data, sample_type="RE32F_IM32F"):
        """Serialize CPHD 0.3 XML through SarPy objects and write its legacy binary blocks."""
        from sarpy.io.phase_history.cphd0_3_elements.CPHD import CPHDType
        from sarpy.io.phase_history.cphd0_3_elements.VectorParameters import (
            VectorParametersType,
        )

        vectors = VectorParametersType(AmpSF=8)
        pvp_dtype = vectors.get_vector_dtype()
        metadata = CPHDType(
            CollectionInfo={
                "CollectorName": "Synthetic",
                "CoreName": "Nova legacy test",
                "Classification": "UNCLASSIFIED",
            },
            Global={"DomainType": "FX"},
            Data={
                "SampleType": sample_type,
                "NumBytesVBP": pvp_dtype.itemsize,
                "ArraySize": [
                    {"NumVectors": data.shape[0], "NumSamples": data.shape[1]}
                ],
            },
            VectorParameters=vectors,
        )
        xml = metadata.to_xml_bytes(urn="urn:CPHD:0.3.0")
        pvps = np.zeros(data.shape[0], dtype=pvp_dtype)
        pvps["AmpSF"] = 1
        dtype = {
            "RE32F_IM32F": ">f4",
            "RE16I_IM16I": ">i2",
            "RE08I_IM08I": "i1",
        }[sample_type]
        iq = np.empty((*data.shape, 2), dtype=dtype)
        iq[..., 0], iq[..., 1] = data.real, data.imag
        xml_offset = 1024
        pvp_offset = (xml_offset + len(xml) + 2 + 63) // 64 * 64
        signal_offset = pvp_offset + pvps.nbytes
        fields = {
            "XML_DATA_SIZE": len(xml),
            "XML_BYTE_OFFSET": xml_offset,
            "VB_DATA_SIZE": pvps.nbytes,
            "VB_BYTE_OFFSET": pvp_offset,
            "CPHD_DATA_SIZE": iq.nbytes,
            "CPHD_BYTE_OFFSET": signal_offset,
            "CLASSIFICATION": "UNCLASSIFIED",
            "RELEASE_INFO": "UNRESTRICTED",
        }
        header = "CPHD/0.3.0\n" + "".join(
            f"{key} := {value}\n" for key, value in fields.items()
        )
        with open(file, "wb") as stream:
            stream.write(header.encode() + b"\x0c\n")
            stream.seek(xml_offset)
            stream.write(xml + b"\x0c\n")
            stream.seek(pvp_offset)
            stream.write(pvps.tobytes())
            stream.seek(signal_offset)
            stream.write(iq.tobytes())

    def test_version_specific_source_operations(self):
        from readers import cphd, set_tiff_band
        from ribbon.data.export_numerical import export_numerical

        samples = (np.arange(24).reshape(4, 6) + 3j).astype(np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            try:
                for version in ("0.3.0", "1.0.0", "1.0.1", "1.1.0"):
                    with self.subTest(version=version):
                        source = pathlib.Path(directory) / f"v{version}.cphd"
                        if version == "0.3.0":
                            self.legacy_fixture(source, samples)
                        else:
                            self.fixture(source, samples, version=version)
                        self.assertEqual(
                            source.read_bytes().splitlines()[0],
                            f"CPHD/{version}".encode(),
                        )
                        before = source.read_bytes()
                        set_tiff_band(1)
                        result = reader.render(str(source), "real")
                        self.assertEqual(
                            (result["height"], result["width"]), samples.shape
                        )
                        self.assertEqual(
                            result["metadata"]["Collector"], "Synthetic"
                        )
                        self.assertEqual(
                            result["metadata"]["Classification"], "UNCLASSIFIED"
                        )
                        self.assertEqual(
                            result["metadata"]["CPHD version"], version
                        )
                        self.assertEqual(result["metadata"]["Domain"], "FX")
                        self.assertEqual(result["metadata"]["Channels"], "1")
                        self.assertEqual(
                            result["metadata"]["Signal format"],
                            "RE32F_IM32F" if version == "0.3.0" else "CF8",
                        )
                        self.assertEqual(
                            reader.pixel_image(str(source), 1, 2, "imaginary")[
                                "value"
                            ],
                            3,
                        )
                        self.assertEqual(
                            reader.slice_image(
                                str(source), "horizontal", 1, "real"
                            )["points"][2]["value"],
                            8,
                        )
                        polygon = [
                            {"row": 0, "column": 0},
                            {"row": 0, "column": 2},
                            {"row": 2, "column": 2},
                            {"row": 2, "column": 0},
                        ]
                        region = reader.region_image(
                            str(source), polygon, "real"
                        )
                        self.assertEqual(
                            region["statistics"]["50th percentile"], 3.5
                        )
                        self.assertEqual(sum(region["histogram"]["counts"]), 4)
                        output = pathlib.Path(directory) / f"v{version}.npz"
                        export_numerical(source, output, {"scaling": "real"})
                        with np.load(output, allow_pickle=False) as archive:
                            np.testing.assert_array_equal(
                                archive["values"], samples.real
                            )
                        self.assertEqual(source.read_bytes(), before)
            finally:
                set_tiff_band(1)

    def test_legacy_integer_samples_and_version_one_compressed_channels(self):
        from readers import cphd

        signals = [
            (np.arange(24).reshape(4, 6) - 5j).astype(np.complex64),
            np.full((3, 5), 7 + 2j, dtype=np.complex64),
        ]
        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "signals.cphd"
            for sample_type in ("RE16I_IM16I", "RE08I_IM08I"):
                with self.subTest(sample_type=sample_type):
                    self.legacy_fixture(source, signals[0], sample_type)
                    opened = cphd.open_reader(source)
                    try:
                        np.testing.assert_array_equal(
                            opened.read(slice(None), slice(None)), signals[0]
                        )
                        self.assertEqual(
                            opened.metadata()["Signal format"], sample_type
                        )
                    finally:
                        opened.close()
            for version in ("1.0.0", "1.0.1", "1.1.0"):
                with self.subTest(version=version):
                    self.compressed_fixture(source, signals, version=version)
                    for channel, expected in enumerate(signals, 1):
                        opened = cphd.open_reader(source, channel)
                        try:
                            self.assertEqual(
                                opened.metadata()["CPHD version"], version
                            )
                            np.testing.assert_array_equal(
                                opened.read(slice(None), slice(None)), expected
                            )
                        finally:
                            opened.close()

    @staticmethod
    def compressed_fixture(
        file,
        signals,
        codec="GZIP",
        sample_format="CF8",
        factors=None,
        mutate=None,
        version="1.1.0",
        domain="FX",
        collect_type=None,
    ):
        """Write independent compressed channels with explicit big-endian interleaved I/Q."""
        import gzip
        import zlib
        import bz2
        import lzma
        from sarpy.io.phase_history.cphd import CPHDDetails

        CphdReaderTests.fixture(
            file,
            signals,
            version=version,
            domain=domain,
            collect_type=collect_type,
        )
        details = CPHDDetails(str(file))
        metadata = details.cphd_meta
        details.close()
        metadata.Data.SignalCompressionID = codec
        metadata.Data.SignalArrayFormat = sample_format
        if factors is not None:
            metadata.PVP.AmpSF = {"Offset": metadata.Data.NumBytesPVP // 8}
            metadata.Data.NumBytesPVP += 8
        compress = {
            "GZIP": lambda data: gzip.compress(data, mtime=0),
            "ZLIB": zlib.compress,
            "DEFLATE": lambda data: zlib.compress(data, wbits=-15),
            "BZIP2": bz2.compress,
            "XZ": lzma.compress,
            "LZMA": lambda data: lzma.compress(data, format=lzma.FORMAT_ALONE),
        }[codec]
        blocks, pvps = {}, {}
        signal_offset = pvp_offset = 0
        for index, (entry, signal) in enumerate(
            zip(metadata.Data.Channels, signals)
        ):
            iq = np.empty(
                (*signal.shape, 2),
                dtype={"CF8": ">f4", "CI4": ">i2", "CI2": "i1"}[sample_format],
            )
            iq[..., 0], iq[..., 1] = signal.real, signal.imag
            payload = compress(iq.tobytes())
            if mutate:
                payload = mutate(payload)
            entry.CompressedSignalSize = len(payload)
            entry.SignalArrayByteOffset = signal_offset
            entry.PVPArrayByteOffset = pvp_offset
            signal_offset += len(payload)
            pvp_offset += signal.shape[0] * metadata.Data.NumBytesPVP
            blocks[entry.Identifier] = np.frombuffer(payload, dtype=np.uint8)
            pvps[entry.Identifier] = np.zeros(
                signal.shape[0], dtype=metadata.PVP.get_vector_dtype()
            )
            if collect_type is not None:
                CphdReaderTests.populate_variant_pvps(
                    pvps[entry.Identifier], domain, collect_type
                )
            if factors is not None:
                pvps[entry.Identifier]["AmpSF"] = factors[index]
        from sarpy.io.phase_history.cphd import CPHDWritingDetails

        class VersionedDetails(CPHDWritingDetails):
            def _set_header(self, check_older_version):
                self._header = self.meta.make_file_header(use_version=version)

        with CPHDWriter1(
            str(file),
            writing_details=VersionedDetails(metadata),
            check_existence=False,
        ) as writer:
            writer.write_file(pvps, blocks)

    def test_lossless_compressed_channels_preserve_formats_scaling_and_source_reads(
        self,
    ):
        from readers import cphd, set_tiff_band
        from ribbon.data.export_numerical import export_numerical

        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "compressed.cphd"
            signals = [
                (np.arange(24).reshape(4, 6) + 3j).astype(np.complex64),
                (np.arange(15).reshape(3, 5) - 4j).astype(np.complex64),
            ]
            factors = [np.array([1, 2, 3, 4]), np.array([2, 4, 6])]
            try:
                for codec in ("GZIP", "ZLIB", "DEFLATE", "BZIP2", "XZ", "LZMA"):
                    for sample_format in ("CF8", "CI4", "CI2"):
                        with self.subTest(
                            codec=codec, sample_format=sample_format
                        ):
                            self.compressed_fixture(
                                source, signals, codec, sample_format, factors
                            )
                            before = source.read_bytes()
                            for channel, signal in enumerate(signals, 1):
                                expected = (
                                    signal * factors[channel - 1][:, None]
                                )
                                opened = cphd.open_reader(source, channel)
                                temporary = opened._signal_file
                                try:
                                    self.assertEqual(
                                        opened.get_data_size_as_tuple(),
                                        (signal.shape,),
                                    )
                                    np.testing.assert_array_equal(
                                        opened.read(slice(None), slice(None)),
                                        expected,
                                    )
                                    np.testing.assert_array_equal(
                                        opened.read(
                                            slice(0, None, 2), slice(1, None, 2)
                                        ),
                                        expected[::2, 1::2],
                                    )
                                finally:
                                    opened.close()
                                self.assertTrue(temporary.closed)
                                set_tiff_band(channel)
                                result = reader.render(str(source), "real")
                                self.assertEqual(
                                    result["metadata"]["Signal compression"],
                                    codec,
                                )
                                self.assertEqual(result["rasterBandCount"], 2)
                                self.assertEqual(
                                    reader.pixel_image(
                                        str(source), 1, 2, "imaginary"
                                    )["value"],
                                    float(expected[1, 2].imag),
                                )
                                self.assertEqual(
                                    reader.slice_image(
                                        str(source), "horizontal", 1, "real"
                                    )["points"][2]["value"],
                                    float(expected[1, 2].real),
                                )
                                polygon = [
                                    {"row": 0, "column": 0},
                                    {"row": 0, "column": 2},
                                    {"row": 2, "column": 2},
                                    {"row": 2, "column": 0},
                                ]
                                region = reader.region_image(
                                    str(source), polygon, "real"
                                )
                                self.assertEqual(
                                    region["statistics"]["50th percentile"],
                                    float(np.median(expected[:2, :2].real)),
                                )
                                output = pathlib.Path(directory) / "values.npz"
                                export_numerical(
                                    source,
                                    output,
                                    {"scaling": "real", "band": channel},
                                )
                                with np.load(
                                    output, allow_pickle=False
                                ) as archive:
                                    np.testing.assert_array_equal(
                                        archive["values"], expected.real
                                    )
                            self.assertEqual(source.read_bytes(), before)
            finally:
                set_tiff_band(1)

    def test_compressed_stream_validation_and_temporary_cleanup(self):
        import gzip
        import bz2
        import lzma
        import zlib
        from unittest.mock import patch
        from readers import cphd_compression as compression

        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "payload"
            # Cross several decoder buffers with a high expansion ratio.
            raw = b"IQ" * (compression.DECODE_BLOCK_BYTES + 37)
            for codec, compress in (
                ("GZIP", gzip.compress),
                ("ZLIB", zlib.compress),
                ("DEFLATE", lambda value: zlib.compress(value, wbits=-15)),
                ("BZIP2", bz2.compress),
                ("XZ", lzma.compress),
            ):
                payload = compress(raw)
                source.write_bytes(b"prefix" + payload + b"other-channel")
                with compression.decompress_signal(
                    source, 6, len(payload), len(raw), codec
                ) as decoded:
                    self.assertEqual(decoded.read(), raw)
                for invalid, expected in (
                    (payload[:-2], len(raw)),
                    (payload + b"trailing", len(raw)),
                    (payload, len(raw) - 1),
                    (payload, len(raw) + 1),
                    (b"invalid", len(raw)),
                ):
                    with self.subTest(
                        codec=codec, size=expected, payload=len(invalid)
                    ):
                        source.write_bytes(invalid)
                        temporary = tempfile.TemporaryFile()
                        with patch.object(
                            compression.tempfile,
                            "TemporaryFile",
                            return_value=temporary,
                        ):
                            with self.assertRaises(
                                (
                                    ValueError,
                                    OSError,
                                    zlib.error,
                                    lzma.LZMAError,
                                )
                            ):
                                compression.decompress_signal(
                                    source, 0, len(invalid), expected, codec
                                )
                        self.assertTrue(temporary.closed)
            with self.assertRaisesRegex(
                ValueError, "Unsupported CPHD SignalCompressionID.*VENDOR-BAQ"
            ):
                compression.decompress_signal(source, 0, 10, 10, "VENDOR-BAQ")

    def test_corrupt_compressed_channel_does_not_prevent_opening_other_channels(
        self,
    ):
        import zlib
        from sarpy.io.phase_history.cphd import CPHDDetails
        from readers import cphd

        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "corrupt-channel.cphd"
            signals = [
                np.ones((2, 4), dtype=np.complex64),
                np.full((3, 5), 2j, dtype=np.complex64),
            ]
            self.compressed_fixture(source, signals)
            details = CPHDDetails(str(source))
            offset = details.cphd_header.SIGNAL_BLOCK_BYTE_OFFSET
            details.close()
            with source.open("r+b") as stream:
                stream.seek(offset)
                stream.write(b"BROKEN")
            with self.assertRaises(zlib.error):
                cphd.open_reader(source, 1)
            opened = cphd.open_reader(source, 2)
            try:
                np.testing.assert_array_equal(
                    opened.read(slice(None), slice(None)), signals[1]
                )
            finally:
                opened.close()

    def test_domains_and_collection_types_preserve_source_interpretation(self):
        import json
        from readers import cphd, set_tiff_band
        from ribbon.data.export_numerical import export_numerical

        signals = [
            (np.arange(24).reshape(4, 6) + 3j).astype(np.complex64),
            (np.arange(15).reshape(3, 5) - 4j).astype(np.complex64),
        ]
        with tempfile.TemporaryDirectory() as directory:
            try:
                for version in ("1.0.0", "1.0.1", "1.1.0"):
                    for domain in ("FX", "TOA"):
                        for collect_type in ("MONOSTATIC", "BISTATIC"):
                            for compressed in (False, True):
                                with self.subTest(
                                    version=version,
                                    domain=domain,
                                    collect_type=collect_type,
                                    compressed=compressed,
                                ):
                                    source = (
                                        pathlib.Path(directory) / "variant.cphd"
                                    )
                                    writer = (
                                        self.compressed_fixture
                                        if compressed
                                        else self.fixture
                                    )
                                    writer(
                                        source,
                                        signals,
                                        version=version,
                                        domain=domain,
                                        collect_type=collect_type,
                                    )
                                    before = source.read_bytes()
                                    for channel, expected in enumerate(
                                        signals, 1
                                    ):
                                        opened = cphd.open_reader(
                                            source, channel
                                        )
                                        try:
                                            np.testing.assert_array_equal(
                                                opened.read(
                                                    slice(None), slice(None)
                                                ),
                                                expected,
                                            )
                                            pvps = opened.reader.read_pvp_array(
                                                channel - 1
                                            )
                                            self.assertEqual(
                                                pvps["SC0"][0],
                                                9.6e9
                                                if domain == "FX"
                                                else -2e-6,
                                            )
                                            self.assertEqual(
                                                pvps["SCSS"][0],
                                                1e5 if domain == "FX" else 1e-8,
                                            )
                                            separation = np.linalg.norm(
                                                pvps["RcvPos"] - pvps["TxPos"],
                                                axis=1,
                                            )
                                            np.testing.assert_array_equal(
                                                separation,
                                                0
                                                if collect_type == "MONOSTATIC"
                                                else 10000,
                                            )
                                        finally:
                                            opened.close()
                                        set_tiff_band(channel)
                                        result = reader.render(
                                            str(source), "real"
                                        )
                                        self.assertEqual(
                                            result["metadata"]["Domain"], domain
                                        )
                                        self.assertEqual(
                                            result["metadata"][
                                                "Collection type"
                                            ],
                                            collect_type,
                                        )
                                        self.assertEqual(
                                            result["axes"]["row"]["label"],
                                            "Elapsed transmit time",
                                        )
                                        self.assertEqual(
                                            result["axes"]["column"]["unit"],
                                            "GHz" if domain == "FX" else "µs",
                                        )
                                        self.assertEqual(
                                            reader.pixel_image(
                                                str(source), 1, 2, "imaginary"
                                            )["value"],
                                            float(expected[1, 2].imag),
                                        )
                                        self.assertEqual(
                                            reader.slice_image(
                                                str(source),
                                                "horizontal",
                                                1,
                                                "real",
                                            )["points"][2]["value"],
                                            float(expected[1, 2].real),
                                        )
                                        polygon = [
                                            {"row": 0, "column": 0},
                                            {"row": 0, "column": 2},
                                            {"row": 2, "column": 2},
                                            {"row": 2, "column": 0},
                                        ]
                                        region = reader.region_image(
                                            str(source), polygon, "real"
                                        )
                                        self.assertEqual(
                                            region["statistics"][
                                                "50th percentile"
                                            ],
                                            float(
                                                np.median(expected[:2, :2].real)
                                            ),
                                        )
                                        self.assertEqual(
                                            sum(region["histogram"]["counts"]),
                                            4,
                                        )
                                        output = (
                                            pathlib.Path(directory)
                                            / "variant.npz"
                                        )
                                        export_numerical(
                                            source,
                                            output,
                                            {
                                                "scaling": "real",
                                                "band": channel,
                                            },
                                        )
                                        with np.load(
                                            output, allow_pickle=False
                                        ) as archive:
                                            np.testing.assert_array_equal(
                                                archive["values"], expected.real
                                            )
                                            metadata = json.loads(
                                                archive["metadata"].item()
                                            )["source_metadata"]
                                            self.assertEqual(
                                                metadata["Domain"], domain
                                            )
                                            self.assertEqual(
                                                metadata["Collection type"],
                                                collect_type,
                                            )
                                    self.assertEqual(
                                        source.read_bytes(), before
                                    )
            finally:
                set_tiff_band(1)

    def test_sample_axes_follow_pvps_and_fall_back_for_varying_or_invalid_vectors(
        self,
    ):
        from readers import cphd
        from readers.cphd_coordinates import sample_axis
        from sarpy.io.phase_history.cphd import CPHDReader
        import math

        signals = np.ones((4, 6), dtype=np.complex64)
        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "coordinates.cphd"
            for domain in ("FX", "TOA"):
                self.fixture(
                    source, signals, domain=domain, collect_type="BISTATIC"
                )
                result = reader.render(str(source))
                axis = result["axes"]["column"]
                self.assertEqual(
                    axis["label"],
                    "Frequency" if domain == "FX" else "Relative arrival time",
                )
                self.assertAlmostEqual(
                    axis["origin"], 9.6 if domain == "FX" else -2
                )
                self.assertAlmostEqual(
                    axis["spacing"], 0.0001 if domain == "FX" else 0.01
                )
                pixel = reader.pixel_image(str(source), 1, 2)
                self.assertAlmostEqual(
                    next(
                        item["value"]
                        for item in pixel["coordinates"]
                        if item.get("dimension") == "column"
                    ),
                    axis["origin"] + 2 * axis["spacing"],
                )
                self.assertEqual(
                    reader.slice_image(str(source), "horizontal", 1)[
                        "positionAxis"
                    ],
                    axis,
                )
                self.assertEqual(
                    reader.slice_image(str(source), "vertical", 1)[
                        "positionAxis"
                    ]["unit"],
                    "s",
                )

                # Change a single vector to prove no image-wide axis is invented.
                raw = CPHDReader(str(source))
                dtype = raw.cphd_meta.PVP.get_vector_dtype()
                offset = raw.cphd_header.PVP_BLOCK_BYTE_OFFSET
                raw.close()
                pvps = np.memmap(
                    source, dtype=dtype, mode="r+", offset=offset, shape=(4,)
                )
                pvps["SC0"][1] += 1e6 if domain == "FX" else 1e-6
                pvps.flush()
                changed = reader.render(str(source))
                self.assertEqual(changed["axes"]["column"]["unit"], "pixel")
                line = reader.slice_image(str(source), "horizontal", 1)[
                    "positionAxis"
                ]
                self.assertAlmostEqual(
                    line["origin"], 9.601 if domain == "FX" else -1
                )
                self.assertAlmostEqual(
                    next(
                        item["value"]
                        for item in reader.pixel_image(str(source), 1, 2)[
                            "coordinates"
                        ]
                        if item.get("dimension") == "column"
                    ),
                    line["origin"] + 2 * line["spacing"],
                )

                pvps["SCSS"][1] *= -1
                pvps.flush()
                descending = reader.slice_image(str(source), "horizontal", 1)[
                    "positionAxis"
                ]
                self.assertLess(descending["spacing"], 0)
                for invalid in (0, math.nan, math.inf):
                    pvps["SCSS"][1] = invalid
                    pvps.flush()
                    self.assertEqual(
                        reader.render(str(source))["axes"]["column"]["unit"],
                        "pixel",
                    )
                    self.assertFalse(
                        any(
                            item.get("dimension") == "column"
                            for item in reader.pixel_image(
                                str(source), 1, 2
                            ).get("coordinates", [])
                        )
                    )
                    self.assertNotIn(
                        "positionAxis",
                        reader.slice_image(str(source), "horizontal", 1),
                    )
                pvps._mmap.close()
            self.fixture(source, signals)
            self.assertEqual(
                reader.render(str(source))["axes"]["column"]["unit"], "pixel"
            )
            self.assertNotIn(
                "coordinates", reader.pixel_image(str(source), 1, 2)
            )
        for domain, origin, step, unit in (
            ("FX", 2e6, 1e3, "MHz"),
            ("FX", 2e3, 10, "kHz"),
            ("FX", 2, 1, "Hz"),
            ("TOA", 2, 1, "s"),
            ("TOA", 2e-3, 1e-4, "ms"),
            ("TOA", 2e-9, 1e-10, "ns"),
        ):
            self.assertEqual(sample_axis(domain, origin, step, 6)["unit"], unit)
        self.assertIsNone(sample_axis("UNKNOWN", 1, 1, 6))
        self.assertIsNone(sample_axis("FX", 1e308, 1e308, 6))

    def test_vector_coordinates_offer_exact_times_paths_and_defined_angles(
        self,
    ):
        from sarpy.io.phase_history.cphd import CPHDReader
        from readers import cphd
        from readers.cphd_vector_axes import coordinate_axis, vector_options
        from unittest.mock import patch
        from types import SimpleNamespace

        with tempfile.TemporaryDirectory() as directory:
            source = pathlib.Path(directory) / "geometry.cphd"
            self.fixture(
                source,
                np.ones((4, 6), dtype=np.complex64),
                collect_type="BISTATIC",
            )
            raw = CPHDReader(str(source))
            dtype = raw.cphd_meta.PVP.get_vector_dtype()
            offset = raw.cphd_header.PVP_BLOCK_BYTE_OFFSET
            raw.close()
            # Add SRPPos to the fixture's PVP layout below; exact equatorial ENU
            # geometry gives elevation 45°, azimuth 90°/0°, and bistatic angle 60°.
            pvps = np.memmap(
                source, dtype=dtype, mode="r+", offset=offset, shape=(4,)
            )
            reference = np.array([6378137, 0, 0])
            pvps["SRPPos"] = reference
            pvps["TxPos"] = reference + np.column_stack(
                (np.full(4, 1000), [1000, 1200, 1450, 1600], np.zeros(4))
            )
            pvps["RcvPos"] = reference + np.column_stack(
                (np.full(4, 1000), np.zeros(4), [1000, 1300, 1600, 1900])
            )
            pvps["TxTime"] = [10, 10.03, 10.1, 10.11]
            pvps["RcvTime"] = [10.005, 10.04, 10.12, 10.14]
            pvps.flush()
            pvps._mmap.close()
            opened = cphd.open_reader(source)
            try:
                options = {
                    item["id"]: item["axis"]
                    for item in opened.vector_coordinate_options()
                }
                np.testing.assert_allclose(
                    options["transmit-time"]["values"], [0, 0.03, 0.1, 0.11]
                )
                np.testing.assert_allclose(
                    options["transmit-distance"]["values"], [0, 200, 450, 600]
                )
                self.assertEqual(options["receive-distance"]["spacing"], 300)
                self.assertAlmostEqual(
                    options["transmit-elevation"]["values"][0], 45
                )
                self.assertAlmostEqual(
                    options["transmit-azimuth"]["origin"], 90
                )
                self.assertAlmostEqual(options["receive-azimuth"]["origin"], 0)
                self.assertAlmostEqual(
                    options["bistatic-angle"]["values"][0], 60
                )
                self.assertEqual(opened.axes()["row"], options["transmit-time"])
                self.assertEqual(
                    opened.output_info()["axisOptions"]["row"][0]["id"], "index"
                )
                coords = {
                    item["axisId"]: item["value"]
                    for item in opened.pixel_coordinates(2, 3)
                }
                self.assertAlmostEqual(coords["transmit-time"], 0.1)
                self.assertAlmostEqual(coords["transmit-distance"], 450)
                self.assertEqual(
                    opened.slice_axis("vertical", 1), options["transmit-time"]
                )
            finally:
                opened.close()
            line = reader.slice_image(str(source), "vertical", 1)
            np.testing.assert_allclose(
                line["positionAxis"]["values"], [0, 0.03, 0.1, 0.11]
            )
        self.assertIsNone(
            coordinate_axis("Invalid", "s", np.array([0, np.nan]))
        )
        with patch("readers.cphd_vector_axes.MAX_COORDINATE_VALUES", 2):
            self.assertIsNone(
                coordinate_axis("Irregular", "s", np.array([0, 1, 3]))
            )
            times = np.arange(5) * 0.25
            fake = SimpleNamespace(
                read_pvp_variable=lambda field, channel, rows: (
                    times[rows] if field == "TxTime" else None
                )
            )
            options = vector_options(fake, 0, 5)
            self.assertEqual(
                [item["id"] for item in options], ["transmit-time"]
            )
            self.assertEqual(options[0]["axis"]["spacing"], 0.25)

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
