"""CRSD 1.0 receive-signal access through SARkit metadata and bounded array reads."""

from __future__ import annotations

import os
from types import SimpleNamespace
from typing import TYPE_CHECKING, Final

from enums import ReaderType

if TYPE_CHECKING:
    from typing import Any

    import numpy as np
    from contracts import (
        ImageAxes,
        Metadata,
        PathInput,
        Reader,
        Samples,
        ScientificMetadata,
    )
    from lxml import etree


CRSD_SUPPORTED_HEADERS: Final = ("CRSDsar/1.0", "CRSDrcv/1.0")
CRSD_HEADER_LINE_BYTES: Final = 256
CRSD_MAX_XML_BYTES: Final = 32 * 1024 * 1024


class CrsdReader:
    """Adapt the first uncompressed CRSD receive channel to Nova's matrix interface.

    Stored I/Q samples are converted to complex values and multiplied by each
    vector's AmpSF. No image geometry, frequency axis, or RCS calibration is
    inferred from the receive matrix.
    """

    signal_matrix = True

    reader_type = ReaderType.CRSD

    def __init__(self, file_path: PathInput) -> None:
        """Validate the container and array bounds before mapping signal and PVP blocks.

        Args:
            file_path: Local source product path; the input is never overwritten.
        """

        self.file = open(file_path, "rb")
        self.signal = None
        self.pvps = None

        try:
            root = self._read_container()
            receive, channel = self._read_channel(root)
            self._map_pvps(receive, channel)
        except Exception:
            self.close()
            raise

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return first-channel vector and sample counts without reading signal arrays."""

        return ((self.height, self.width),)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Read only the selected vectors/samples and apply their amplitude scale factors.

        Args:
            rows: Zero-based source row slice, including its requested stride.
            columns: Zero-based source column slice, including its requested stride.
            index: Zero-based source image/channel index.
            squeeze: Whether singleton source dimensions may be removed.
        """

        import numpy as np

        if index != 0:
            raise ValueError("Only the first CRSD channel is currently exposed")

        values = self.signal[rows, columns]
        if self.signal_format == "CF8":
            values = values.astype(np.complex128)
        else:
            real_values = values["real"].astype(np.float64)
            imaginary_values = values["imag"].astype(np.float64)
            values = real_values + 1j * imaginary_values

        factors = np.asarray(self.pvps["AmpSF"][rows], dtype=np.float64)
        factors = np.where(
            np.isfinite(factors) & (factors >= 0), factors, np.nan
        )
        values = values * factors[:, None]

        return values.squeeze() if squeeze else values

    def close(self) -> None:
        """Release mapped buffers and the source file, including partially initialized readers."""

        for name in ("signal", "pvps"):
            array = getattr(self, name, None)
            if array is not None:
                array._mmap.close()
                setattr(self, name, None)

        self.file.close()

    def _read_container(self) -> etree._Element:
        """Validate the header, XML bounds, and matching CRSD schema."""

        import sarkit.crsd as skcrsd
        from lxml import etree

        first = (
            self.file.readline(CRSD_HEADER_LINE_BYTES).decode("ascii").strip()
        )
        if first not in CRSD_SUPPORTED_HEADERS:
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
            or not 0 < xml_size <= CRSD_MAX_XML_BYTES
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

        return root

    def _read_channel(
        self, root: etree._Element
    ) -> tuple[etree._Element, etree._Element]:
        """Map the first uncompressed receive channel after validating its dimensions.

        Args:
            root: Owning product directory or HDF5 container.
        """

        import sarkit.crsd as skcrsd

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

        return receive, channel

    def _map_pvps(
        self, receive: etree._Element, channel: etree._Element
    ) -> None:
        """Map amplitude scale factors using the declared per-vector record stride.

        Args:
            receive: Validated CRSD receive-data XML element.
            channel: Selected CRSD receive-channel XML element.
        """

        import numpy as np
        import sarkit.crsd as skcrsd

        pvp_dtype = skcrsd.get_pvp_dtype(self.xml).newbyteorder(">")
        stride = int(receive.findtext("{*}NumBytesPVP"))
        if stride < pvp_dtype.itemsize or "AmpSF" not in (
            pvp_dtype.names or ()
        ):
            raise ValueError("Invalid CRSD per-vector parameters")

        pvp_dtype = np.dtype(
            {
                "names": pvp_dtype.names,
                "formats": [
                    pvp_dtype.fields[name][0] for name in pvp_dtype.names
                ],
                "offsets": [
                    pvp_dtype.fields[name][1] for name in pvp_dtype.names
                ],
                "itemsize": stride,
            }
        )
        self.pvps = self._map_array(
            "PVP",
            int(channel.findtext("{*}PVPArrayByteOffset")),
            pvp_dtype,
            (self.height,),
        )

    def _map_array(
        self,
        block: str,
        relative_offset: int,
        dtype: np.dtype[Any],
        shape: tuple[int, ...],
    ) -> np.memmap:
        """Require arrays to fit both their declared block and the actual file.

        Args:
            block: Header key identifying the source data block.
            relative_offset: Byte offset relative to the selected source block.
            dtype: Stored NumPy sample layout.
            shape: Expected source array dimensions.
        """

        import math

        import numpy as np

        block_offset = int(self.header[f"{block}_BLOCK_BYTE_OFFSET"])
        block_size = int(self.header[f"{block}_BLOCK_SIZE"])
        array_bytes = math.prod(shape) * dtype.itemsize
        if (
            block_offset < 0
            or block_size < 0
            or relative_offset < 0
            or relative_offset + array_bytes > block_size
            or block_offset + block_size > self.file_size
        ):
            raise ValueError(
                f"CRSD {block} array is outside its declared file block"
            )

        return np.memmap(
            self.file,
            mode="r",
            dtype=dtype,
            offset=block_offset + relative_offset,
            shape=shape,
        )


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Expose CRSD matrix dimensions without inventing image geometry or calibration.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=reader.height, NumCols=reader.width),
        received_signal=reader,
    )


def image_metadata(reader: Reader) -> Metadata:
    """Describe the selected receive channel and the scope of the displayed samples.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    result = {
        "Format": ReaderType.CRSD,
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
        value = reader.xml.findtext(
            "/".join("{*}" + part for part in path.split("/"))
        )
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


def image_axes() -> ImageAxes | None:
    """Use vector/sample indices; CRSD samples are not assumed to be frequency or distance."""

    return {
        key: {"label": label, "unit": "pixel", "origin": 0, "spacing": 1}
        for key, label in (("row", "Vector"), ("column", "Sample"))
    }
