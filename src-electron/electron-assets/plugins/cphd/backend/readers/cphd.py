"""CPHD phase-history access, channel metadata, and vector/sample coordinate axes."""

from __future__ import annotations

from typing import TYPE_CHECKING

from enums import ReaderType

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        JsonObject,
        Samples,
        Metadata,
        PathInput,
        Reader,
        ScientificMetadata,
    )


def cphd_metadata(
    metadata: ScientificMetadata, channel_index: int = 0
) -> Metadata:
    """Describe the selected CPHD channel, signal representation, and sample domain.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
        channel_index: Zero-based selected source channel.
    """

    result = {
        "Format": ReaderType.CPHD,
        "Preview data": "Selected channel phase history (not a formed image)",
    }
    fields = {
        "Collector": "CollectionID.CollectorName",
        "Collection": "CollectionID.CoreName",
        "Classification": "CollectionID.Classification",
        "Domain": "Global.DomainType",
        "Signal format": "Data.SignalArrayFormat",
        "Channels": "Data.NumCPHDChannels",
    }

    for label, path in fields.items():
        value = metadata

        for part in path.split("."):
            value = getattr(value, part, None)

        if value is not None:
            result[label] = str(value)

    channels = getattr(getattr(metadata, "Data", None), "Channels", None)

    if channels:
        result["Channel"] = str(channels[channel_index].Identifier)

    return result


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Adapt selected-channel CPHD dimensions to the common complex-sample scaling interface.

    CPHD receives no image geometry or radiometric calibration assumptions.

    Args:
        reader: Opened source reader; ownership remains with the caller unless stated
            otherwise.
    """

    from types import SimpleNamespace

    height, width = reader.get_data_size_as_tuple()[0]

    return SimpleNamespace(
        ImageData=SimpleNamespace(NumRows=height, NumCols=width),
        phase_history=reader.cphd_meta,
        nova_reader=reader,
    )


def image_axes() -> ImageAxes | None:
    """Expose vector/sample indices without implying formed-image spatial geometry."""

    return {
        key: {"label": label, "unit": "pixel", "origin": 0, "spacing": 1}
        for key, label in (("row", "Vector"), ("column", "Sample"))
    }


class CphdChannelReader:
    """Expose one CPHD channel as image zero for every shared source operation."""

    reader_type = ReaderType.CPHD

    def __init__(self, reader: Reader, channel: int) -> None:
        """Borrow an opened CPHD reader after validating its selected channel.

        Args:
            reader: Raw SarPy reader; ownership transfers after successful validation.
            channel: One-based channel selection, independent for each worker request.
        """
        sizes = reader.get_data_size_as_tuple()
        if type(channel) is not int or channel < 1 or channel > len(sizes):
            raise ValueError("CPHD channel is outside the available range")
        self.reader = reader
        self.channel_index = channel - 1
        self.cphd_meta = reader.cphd_meta
        self.size = sizes[self.channel_index]
        channels = getattr(
            getattr(self.cphd_meta, "Data", None), "Channels", None
        )
        self.channel_names = [
            str(channels[index].Identifier)[:100]
            if channels
            else f"Channel {index + 1}"
            for index in range(len(sizes))
        ]

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return only the selected channel dimensions, including unequal channel grids."""
        return (self.size,)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> Samples:
        """Map shared image-zero requests onto the selected raw channel.

        Args:
            rows: Source vector slice.
            columns: Source sample slice.
            index: Selected image index, which must be zero.
            squeeze: Whether singleton dimensions may be removed.
        """
        if index != 0:
            raise ValueError(
                "Selected CPHD channel reads require image index zero"
            )
        return self.reader.read(
            rows, columns, index=self.channel_index, squeeze=squeeze
        )

    def metadata(self) -> Metadata:
        """Report the selected channel identity without changing the source metadata tree."""
        return cphd_metadata(self.cphd_meta, self.channel_index)

    def axes(self) -> ImageAxes | None:
        """Keep vector/sample indices distinct from formed-image spatial coordinates."""
        return image_axes()

    def output_info(self) -> JsonObject:
        """Advertise channel choices through the shared one-based source selector."""
        return {
            "rasterBand": self.channel_index + 1,
            "rasterBandCount": len(self.channel_names),
            "rasterBandNames": self.channel_names,
        }

    def close(self) -> None:
        """Release the underlying CPHD file and signal mappings."""
        self.reader.close()


def open_reader(file_path: PathInput, channel: int = 1) -> Reader:
    """Open one CPHD channel and reject unsupported compressed signal arrays.

    Args:
        file_path: Local source product path; the input is never overwritten.
        channel: One-based channel selection.
    """
    from sarpy.io.phase_history.cphd import CPHDReader

    reader = CPHDReader(file_path)
    try:
        if getattr(reader.cphd_meta.Data, "SignalCompressionID", None):
            raise ValueError("Compressed CPHD signal arrays are not supported")
        return CphdChannelReader(reader, channel)
    except Exception:
        reader.close()
        raise
