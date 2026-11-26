"""CPHD phase-history access, channel metadata, and vector/sample coordinate axes."""

from __future__ import annotations

from typing import TYPE_CHECKING

from enums import ReaderType

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        Metadata,
        PathInput,
        Reader,
        ScientificMetadata,
    )


def cphd_metadata(metadata: ScientificMetadata) -> Metadata:
    """Describe the first CPHD channel, signal representation, and sample domain.

    Args:
        metadata: Source metadata or the format adapter used for numerical
            interpretation.
    """

    result = {
        "Format": ReaderType.CPHD,
        "Preview data": "First channel phase history (not a formed image)",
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
        result["Channel"] = str(channels[0].Identifier)

    return result


def complex_metadata(reader: Reader) -> ScientificMetadata:
    """Adapt first-channel CPHD dimensions to the common complex-sample scaling interface.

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
    )


def image_axes() -> ImageAxes | None:
    """Expose vector/sample indices without implying formed-image spatial geometry."""

    return {
        key: {"label": label, "unit": "pixel", "origin": 0, "spacing": 1}
        for key, label in (("row", "Vector"), ("column", "Sample"))
    }


def open_reader(file_path: PathInput) -> Reader:
    """Open the first CPHD channel and reject unsupported compressed signal arrays.

    Args:
        file_path: Local source product path; the input is never overwritten.
    """

    from sarpy.io.phase_history.cphd import CPHDReader

    reader = CPHDReader(file_path)
    if getattr(reader.cphd_meta.Data, "SignalCompressionID", None):
        reader.close()
        raise ValueError("Compressed CPHD signal arrays are not supported")

    return reader
