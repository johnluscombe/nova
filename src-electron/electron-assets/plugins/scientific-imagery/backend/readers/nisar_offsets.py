"""Discover standalone NISAR offset estimates and their independent quality grids."""

from __future__ import annotations

import re
from typing import Any, Final

import h5py

from .nisar import POLARIZATIONS, local
from .nisar_insar import LAYER_TYPES, validate_layer

OFFSET_MEASUREMENTS: Final = (
    "alongTrackOffset",
    "slantRangeOffset",
    "alongTrackOffsetVariance",
    "slantRangeOffsetVariance",
    "crossOffsetVariance",
    "correlationSurfacePeak",
    "snr",
)
MAX_OFFSET_LAYERS: Final = 64


def discover_offsets(
    group: h5py.Group,
    kind: str,
    instrument: str,
    frequency: str,
    identification: h5py.Group,
) -> list[dict[str, Any]]:
    """Resolve known measurements under numerically ordered estimation layers.

    Args:
        group: Owning frequency group.
        kind: Standalone ROFF or GOFF product identifier.
        instrument: LSAR or SSAR identifier.
        frequency: A or B frequency identifier.
        identification: Mission and acquisition-pair annotations.
    """

    section = local(group, "pixelOffsets")
    if not isinstance(section, h5py.Group):
        return []
    result = []

    def append(
        data_group: h5py.Group,
        name: str,
        coordinates: h5py.Group,
        polarization: str,
        estimation_layer: str = "Shared",
    ) -> None:
        """Validate and append one explicitly recognized source quantity.

        Args:
            data_group: Group owning the measurement.
            name: Recognized dataset name.
            coordinates: Exact grid group for this dataset.
            polarization: Source polarization or shared mask designation.
            estimation_layer: Numbered estimation layer or shared designation.
        """

        data = local(data_group, name)
        if data is None:
            return
        validate_layer(data, name)
        result.append(
            dict(
                instrument=instrument,
                kind=kind,
                frequency=frequency,
                term=f"{polarization} / pixelOffsets / "
                + (
                    f"{estimation_layer} / "
                    if estimation_layer != "Shared"
                    else ""
                )
                + name,
                polarization=polarization,
                section="pixelOffsets",
                layer=name,
                estimation_layer=estimation_layer,
                data=data,
                group=coordinates,
                container=coordinates,
                identification=identification,
                off_diagonal=False,
                sample_kind=LAYER_TYPES[name][0],
                value_label=LAYER_TYPES[name][1],
            )
        )

    for polarization in sorted(POLARIZATIONS):
        pol = local(section, polarization)
        if not isinstance(pol, h5py.Group):
            continue
        layer_names = [
            name for name in pol if re.fullmatch(r"layer[1-9][0-9]*", name)
        ]
        if len(layer_names) > MAX_OFFSET_LAYERS:
            raise ValueError("NISAR offset estimation layer count exceeds 64")
        for layer_name in sorted(layer_names, key=lambda name: int(name[5:])):
            layer = local(pol, layer_name)
            if not isinstance(layer, h5py.Group):
                raise ValueError(
                    "NISAR offset estimation layers must be groups"
                )
            coordinates = layer if kind == "GOFF" else section
            start = len(result)
            for name in OFFSET_MEASUREMENTS:
                append(layer, name, coordinates, polarization, layer_name)
            shapes = {item["data"].shape for item in result[start:]}
            if len(shapes) > 1:
                raise ValueError(
                    "NISAR offset measurements within an estimation layer must share dimensions"
                )
        append(
            pol,
            "validDataMask",
            pol if kind == "GOFF" else section,
            polarization,
        )

    append(section, "mask", section, "Shared")
    return result
