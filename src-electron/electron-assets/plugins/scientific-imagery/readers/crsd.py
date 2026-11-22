"""CRSD 1.0 receive-signal access through SARkit metadata and bounded array reads."""

import os
from types import SimpleNamespace


class CrsdReader:
    """Adapt the first uncompressed CRSD receive channel to Nova's matrix interface.

    Stored I/Q samples are converted to complex values and multiplied by each
    vector's AmpSF. No image geometry, frequency axis, or RCS calibration is
    inferred from the receive matrix.
    """

    reader_type = "CRSD"

    def __init__(self, file_path):
        """Validate the container and array bounds before mapping signal and PVP blocks."""

        import numpy as np
        import sarkit.crsd as skcrsd
        from lxml import etree

        self.file = open(file_path, "rb")
        self.signal = None
        self.pvps = None
        try:
            first = self.file.readline(256).decode("ascii").strip()
            if first not in ("CRSDsar/1.0", "CRSDrcv/1.0"):
                raise ValueError(
                    "Supported CRSD inputs are CRSDsar/1.0 and CRSDrcv/1.0; "
                    "transmit-only products, older drafts, and other versions are not supported"
                )
            self.version = first.split("/")[1]
            self.product_type = first.split("/")[0]
            self.file.seek(0)
            _, self.header = skcrsd.read_file_header(self.file)
            self.file_size = os.fstat(self.file.fileno()).st_size
            xml_offset = int(self.header["XML_BLOCK_BYTE_OFFSET"])
            xml_size = int(self.header["XML_BLOCK_SIZE"])
            if (
                xml_offset < 0
                or not 0 < xml_size <= 32 * 1024 * 1024
                or xml_offset + xml_size > self.file_size
            ):
                raise ValueError("Invalid or oversized CRSD XML block")
            self.file.seek(0)
            source = skcrsd.Reader(self.file)
            self.xml = source.metadata.xmltree
            root = self.xml.getroot()
            schema_info = skcrsd.VERSION_INFO.get(etree.QName(root).namespace)
            if (
                schema_info is None
                or schema_info["version"] != self.version
                or etree.QName(root).localname != self.product_type
            ):
                raise ValueError(
                    "CRSD header and XML schema do not describe the same supported product"
                )
            receive = root.find("{*}Data/{*}Receive")
            if receive is None:
                raise ValueError("CRSD contains no receive signal data")
            if receive.find("{*}SignalCompression") is not None:
                raise ValueError("Compressed CRSD signal arrays are not supported")
            channels = receive.findall("{*}Channel")
            if not channels:
                raise ValueError("CRSD contains no receive channels")
            channel = channels[0]
            self.channel_id = channel.findtext("{*}ChId")
            self.channel_count = len(channels)
            self.height = int(channel.findtext("{*}NumVectors"))
            self.width = int(channel.findtext("{*}NumSamples"))
            if not self.channel_id or self.height <= 0 or self.width <= 0:
                raise ValueError("Invalid CRSD channel dimensions or identifier")
            self.signal_format = receive.findtext("{*}SignalArrayFormat")
            if self.signal_format not in ("CF8", "CI4", "CI2"):
                raise ValueError("Unsupported CRSD signal array format")
            dtype = skcrsd.binary_format_string_to_dtype(
                self.signal_format
            ).newbyteorder(">")
            self.signal = self._map_array(
                "SIGNAL",
                int(channel.findtext("{*}SignalArrayByteOffset")),
                dtype,
                (self.height, self.width),
            )
            pvp_dtype = skcrsd.get_pvp_dtype(self.xml).newbyteorder(">")
            stride = int(receive.findtext("{*}NumBytesPVP"))
            if stride < pvp_dtype.itemsize or "AmpSF" not in (pvp_dtype.names or ()):
                raise ValueError("Invalid CRSD per-vector parameters")
            pvp_dtype = np.dtype(
                {
                    "names": pvp_dtype.names,
                    "formats": [pvp_dtype.fields[name][0] for name in pvp_dtype.names],
                    "offsets": [pvp_dtype.fields[name][1] for name in pvp_dtype.names],
                    "itemsize": stride,
                }
            )
            self.pvps = self._map_array(
                "PVP",
                int(channel.findtext("{*}PVPArrayByteOffset")),
                pvp_dtype,
                (self.height,),
            )
        except Exception:
            self.close()
            raise

    def _map_array(self, block, relative_offset, dtype, shape):
        """Require arrays to fit both their declared block and the actual file."""

        import math
        import numpy as np

        start = int(self.header[f"{block}_BLOCK_BYTE_OFFSET"])
        size = int(self.header[f"{block}_BLOCK_SIZE"])
        length = math.prod(shape) * dtype.itemsize
        if (
            start < 0
            or size < 0
            or relative_offset < 0
            or relative_offset + length > size
            or start + size > self.file_size
        ):
            raise ValueError(f"CRSD {block} array is outside its declared file block")
        return np.memmap(
            self.file,
            mode="r",
            dtype=dtype,
            offset=start + relative_offset,
            shape=shape,
        )

    def get_data_size_as_tuple(self):
        """Return first-channel vector and sample counts without reading signal arrays."""

        return ((self.height, self.width),)

    def read(self, rows, columns, index=0, squeeze=False):
        """Read only the selected vectors/samples and apply their amplitude scale factors."""

        import numpy as np

        if index != 0:
            raise ValueError("Only the first CRSD channel is currently exposed")
        values = self.signal[rows, columns]
        if self.signal_format == "CF8":
            values = values.astype(np.complex128)
        else:
            values = values["real"].astype(np.float64) + 1j * values["imag"].astype(
                np.float64
            )
        factors = np.asarray(self.pvps["AmpSF"][rows], dtype=np.float64)
        factors = np.where(np.isfinite(factors) & (factors >= 0), factors, np.nan)
        values = values * factors[:, None]
        return values.squeeze() if squeeze else values

    def close(self):
        """Release mapped buffers and the source file, including partially initialized readers."""

        for name in ("signal", "pvps"):
            array = getattr(self, name, None)
            if array is not None:
                array._mmap.close()
                setattr(self, name, None)
        self.file.close()


def complex_metadata(reader):
    """Expose CRSD matrix dimensions without inventing image geometry or calibration."""

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=reader.height, NumCols=reader.width),
        received_signal=reader,
    )


def image_metadata(reader):
    """Describe the selected receive channel and the scope of the displayed samples."""

    result = {
        "Format": "CRSD",
        "CRSD version": reader.version,
        "Product type": reader.product_type,
        "Preview data": "First receive channel (not a formed image)",
        "Channel": reader.channel_id,
        "Channels": reader.channel_count,
        "Signal format": reader.signal_format,
        "Sample values": "Stored complex samples multiplied by per-vector AmpSF; not RCS calibrated",
    }
    for label, path in (
        ("Product", "ProductInfo/ProductName"),
        ("Classification", "ProductInfo/Classification"),
        ("Receive sensor", "ReceiveInfo/SensorName"),
        ("Transmit sensor", "TransmitInfo/SensorName"),
        ("Collection time (UTC)", "Global/CollectionRefTime"),
    ):
        value = reader.xml.findtext("/".join("{*}" + part for part in path.split("/")))
        if value is not None:
            result[label] = value
    parameters = reader.xml.findall("{*}Channel/{*}Parameters")
    for channel in parameters:
        if channel.findtext("{*}Identifier") == reader.channel_id:
            for label, field in (
                ("Sample rate (Hz)", "Fs"),
                ("Reference frequency (Hz)", "F0Ref"),
                ("Receive bandwidth (Hz)", "BWInst"),
            ):
                value = channel.findtext("{*}" + field)
                if value is not None:
                    result[label] = value
            break
    return result


def image_axes():
    """Use vector/sample indices; CRSD samples are not assumed to be frequency or distance."""

    return {
        key: {"label": label, "unit": "pixel", "origin": 0, "spacing": 1}
        for key, label in (("row", "Vector"), ("column", "Sample"))
    }
