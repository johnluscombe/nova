"""CPHD phase-history access, channel metadata, and vector/sample coordinate axes."""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np

from enums import ReaderType
from .cphd_compression import decompress_signal
from .cphd_coordinates import sample_axis
from .cphd_vector_axes import vector_options

if TYPE_CHECKING:
    from contracts import (
        ImageAxes,
        ImageAxis,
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
    collection = (
        "CollectionID"
        if getattr(metadata, "CollectionID", None) is not None
        else "CollectionInfo"
    )
    fields = {
        "Collector": f"{collection}.CollectorName",
        "Collection type": f"{collection}.CollectType",
        "Illuminator": f"{collection}.IlluminatorName",
        "Collection": f"{collection}.CoreName",
        "Classification": f"{collection}.Classification",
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

    if "Signal format" not in result:
        sample_type = getattr(
            getattr(metadata, "Data", None), "SampleType", None
        )
        if sample_type is not None:
            result["Signal format"] = str(sample_type)

    compression = getattr(
        getattr(metadata, "Data", None), "SignalCompressionID", None
    )
    if compression is not None:
        result["Signal compression"] = str(compression)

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

    signal_matrix = True

    reader_type = ReaderType.CPHD

    def __init__(self, reader: Reader, channel: int) -> None:
        """Borrow an opened CPHD reader after validating its selected channel.

        Args:
            reader: Raw SarPy reader; ownership transfers after successful validation.
            channel: One-based channel selection, independent for each worker request.
        """
        compression = getattr(
            reader.cphd_meta.Data, "SignalCompressionID", None
        )
        channels = getattr(reader.cphd_meta.Data, "Channels", None)
        sizes = (
            tuple((entry.NumVectors, entry.NumSamples) for entry in channels)
            if compression is not None
            else reader.get_data_size_as_tuple()
        )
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

        self._vector_options = None
        self._axes_cache = None
        self._axes_checked = False
        self._signal_file = None
        self._signal = None
        if compression is not None:
            entry = channels[self.channel_index]
            dtype = {"CF8": ">f4", "CI4": ">i2", "CI2": "i1"}.get(
                self.cphd_meta.Data.SignalArrayFormat
            )
            if dtype is None or any(value < 1 for value in self.size):
                raise ValueError(
                    "Invalid CPHD compressed signal format or dimensions"
                )
            if (
                entry.SignalArrayByteOffset < 0
                or entry.CompressedSignalSize is None
                or entry.SignalArrayByteOffset + entry.CompressedSignalSize
                > reader.cphd_header.SIGNAL_BLOCK_SIZE
            ):
                raise ValueError(
                    "CPHD compressed channel exceeds the signal block"
                )
            self._signal_file = decompress_signal(
                reader.cphd_details.file_name,
                reader.cphd_header.SIGNAL_BLOCK_BYTE_OFFSET
                + entry.SignalArrayByteOffset,
                entry.CompressedSignalSize,
                self.size[0] * self.size[1] * 2 * np.dtype(dtype).itemsize,
                compression,
            )
            try:
                self._signal = np.memmap(
                    self._signal_file,
                    dtype=dtype,
                    mode="r",
                    shape=(*self.size, 2),
                )
            except BaseException:
                self._signal_file.close()
                raise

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
        if self._signal is not None:
            raw = self._signal[rows, columns, :]
            samples = raw[..., 0].astype(np.complex64)
            samples.imag = raw[..., 1]
            factors = self.reader.read_pvp_variable(
                "AmpSF", self.channel_index, rows
            )
            if factors is not None:
                samples *= np.asarray(factors, dtype=np.float32)[:, np.newaxis]
            return np.squeeze(samples) if squeeze else samples
        return self.reader.read(
            rows, columns, index=self.channel_index, squeeze=squeeze
        )

    def metadata(self) -> Metadata:
        """Report the selected channel identity without changing the source metadata tree."""
        result = {
            **cphd_metadata(self.cphd_meta, self.channel_index),
            "CPHD version": self.reader.cphd_details.cphd_version,
        }
        from .cphd_vector_axes import MAX_COORDINATE_VALUES

        if self.size[0] > MAX_COORDINATE_VALUES:
            result["Vector coordinate choices"] = (
                "Large channel: index and regular elapsed-time coordinates only; "
                f"exact nonuniform time/path/angle tables are limited to {MAX_COORDINATE_VALUES:,} vectors."
            )
        return result

    def sample_coordinates(self, rows: slice) -> tuple[Samples, Samples] | None:
        """Read sample-zero coordinates and increments without allocating the entire PVP block.

        Args:
            rows: Selected source-vector range.
        """
        origins = self.reader.read_pvp_variable("SC0", self.channel_index, rows)
        spacings = self.reader.read_pvp_variable(
            "SCSS", self.channel_index, rows
        )
        if origins is None or spacings is None:
            return None
        return origins, spacings

    def slice_axis(self, orientation: str, index: int) -> ImageAxis | None:
        """Provide the selected vector's true sample mapping for a horizontal slice.

        Args:
            orientation: Horizontal sample line or vertical vector line.
            index: Fixed source row or column for this slice.
        """
        if orientation != "horizontal":
            return self.axes()["row"]
        coordinates = self.sample_coordinates(slice(index, index + 1))
        if coordinates is None:
            return None
        origins, spacings = coordinates
        return sample_axis(
            self.cphd_meta.Global.DomainType,
            float(origins[0]),
            float(spacings[0]),
            self.size[1],
        )

    def pixel_coordinates(self, row: int, column: int) -> list[JsonObject]:
        """Return the hovered sample's coordinate using its own vector's PVPs.

        Args:
            row: Zero-based source vector.
            column: Zero-based source sample.
        """
        coordinates = []
        for option in self.vector_coordinate_options():
            axis = option["axis"]
            value = (
                axis["values"][row]
                if "values" in axis
                else axis["origin"] + row * axis["spacing"]
            )
            coordinates.append(
                {
                    "axisId": option["id"],
                    "dimension": "row",
                    "label": axis["label"],
                    "unit": axis["unit"],
                    "value": value,
                }
            )
        axis = self.slice_axis("horizontal", row)
        if axis is not None:
            coordinates.append(
                {
                    "axisId": "sample",
                    "dimension": "column",
                    "label": axis["label"],
                    "unit": axis["unit"],
                    "value": axis["origin"] + column * axis["spacing"],
                }
            )
        return coordinates

    def vector_coordinate_options(self) -> list[JsonObject]:
        """Cache metadata-backed choices for the selected source channel."""
        if self._vector_options is None:
            self._vector_options = vector_options(
                self.reader, self.channel_index, self.size[0]
            )
        return self._vector_options

    def axes(self) -> ImageAxes | None:
        """Use a physical sample axis only when every vector has an identical valid mapping."""
        if self._axes_checked:
            return self._axes_cache
        axes = image_axes()
        options = self.vector_coordinate_options()
        if options:
            axes["row"] = options[0]["axis"]
        first = self.sample_coordinates(slice(0, 1))
        axis = self.slice_axis("horizontal", 0) if first is not None else None
        if axis is not None:
            origin, spacing = first[0][0], first[1][0]
            for start in range(0, self.size[0], 65536):
                coordinates = self.sample_coordinates(
                    slice(start, min(start + 65536, self.size[0]))
                )
                if coordinates is None or not (
                    np.all(coordinates[0] == origin)
                    and np.all(coordinates[1] == spacing)
                ):
                    axis = None
                    break
        if axis is not None:
            axes["column"] = axis
        self._axes_cache = axes
        self._axes_checked = True
        return axes

    def output_info(self) -> JsonObject:
        """Advertise channel choices through the shared one-based source selector."""
        return {
            "axisOptions": {
                "row": [
                    {
                        "id": "index",
                        "axis": {
                            "label": "Vector index",
                            "unit": "pixel",
                            "origin": 0,
                            "spacing": 1,
                        },
                    },
                    *self.vector_coordinate_options(),
                ],
                "column": [
                    {
                        "id": "index",
                        "axis": {
                            "label": "Sample index",
                            "unit": "pixel",
                            "origin": 0,
                            "spacing": 1,
                        },
                    },
                    *(
                        [{"id": "sample", "axis": self.axes()["column"]}]
                        if self.axes()["column"]["unit"] != "pixel"
                        else []
                    ),
                ],
            },
            "rasterBand": self.channel_index + 1,
            "rasterBandCount": len(self.channel_names),
            "rasterBandNames": self.channel_names,
        }

    def close(self) -> None:
        """Release the underlying CPHD file and signal mappings."""
        try:
            if self._signal is not None:
                self._signal._mmap.close()
                self._signal = None
            if self._signal_file is not None:
                self._signal_file.close()
                self._signal_file = None
        finally:
            self.reader.close()


def open_reader(file_path: PathInput, channel: int = 1) -> Reader:
    """Open one CPHD channel, decoding supported lossless signal streams when needed.

    Args:
        file_path: Local source product path; the input is never overwritten.
        channel: One-based channel selection.
    """
    from sarpy.io.phase_history.cphd import CPHDReader

    reader = CPHDReader(str(file_path))
    try:
        return CphdChannelReader(reader, channel)
    except Exception:
        reader.close()
        raise
