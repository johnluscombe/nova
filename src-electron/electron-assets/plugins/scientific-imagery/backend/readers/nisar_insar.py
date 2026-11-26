"""Discover NISAR interferometric layers on their own radar and geocoded grids."""

from __future__ import annotations

from typing import Any, Final

import h5py

from .nisar import POLARIZATIONS, complex_dtype, local

# A real phase raster is a stored angle, never an I/Q amplitude.
LAYER_TYPES: Final = {
    "alongTrackOffsetVariance": (
        "real",
        "Along-track offset variance (square meters)",
    ),
    "slantRangeOffsetVariance": (
        "real",
        "Slant-range offset variance (square meters)",
    ),
    "crossOffsetVariance": ("real", "Cross-offset covariance (square meters)"),
    "snr": ("real", "Offset signal-to-noise ratio (unitless)"),
    "wrappedInterferogram": ("complex", "Complex wrapped interferogram"),
    "unwrappedPhase": ("real", "Unwrapped phase (radians)"),
    "coherenceMagnitude": ("real", "Coherence magnitude (unitless)"),
    "connectedComponents": ("category", "Connected component ID (categorical)"),
    "ionospherePhaseScreen": ("real", "Ionospheric phase screen (radians)"),
    "ionospherePhaseScreenUncertainty": (
        "real",
        "Ionospheric phase uncertainty (radians)",
    ),
    "validDataMask": ("category", "Valid-data bit flags"),
    "alongTrackOffset": ("real", "Along-track offset (meters)"),
    "slantRangeOffset": ("real", "Slant-range offset (meters)"),
    "correlationSurfacePeak": ("real", "Correlation surface peak (unitless)"),
    "mask": ("category", "Geometry/quality mask codes"),
}
WRAPPED_LAYERS: Final = (
    "wrappedInterferogram",
    "coherenceMagnitude",
    "validDataMask",
)
UNWRAPPED_LAYERS: Final = (
    "unwrappedPhase",
    "coherenceMagnitude",
    "connectedComponents",
    "ionospherePhaseScreen",
    "ionospherePhaseScreenUncertainty",
    "validDataMask",
)
OFFSET_LAYERS: Final = (
    "alongTrackOffset",
    "slantRangeOffset",
    "correlationSurfacePeak",
    "validDataMask",
)


def sections(kind: str) -> tuple[tuple[str, tuple[str, ...]], ...]:
    """List explicit science sections rather than traversing arbitrary HDF5 arrays.

    Args:
        kind: NISAR interferometric product identifier.
    """

    if kind == "GUNW":
        return (
            ("unwrappedInterferogram", UNWRAPPED_LAYERS),
            ("wrappedInterferogram", WRAPPED_LAYERS),
            ("pixelOffsets", OFFSET_LAYERS),
        )

    return (
        (
            "interferogram",
            WRAPPED_LAYERS if kind == "RIFG" else UNWRAPPED_LAYERS,
        ),
        ("pixelOffsets", OFFSET_LAYERS),
    )


def validate_layer(data: h5py.Group | h5py.Dataset, name: str) -> None:
    """Validate dimensions, numerical encoding, and physical units before any source read.

    Args:
        data: Candidate science dataset or malformed group.
        name: Recognized layer identifier defining its stored numerical meaning.
    """

    if (
        not isinstance(data, h5py.Dataset)
        or data.ndim != 2
        or min(data.shape) < 1
    ):
        raise ValueError(
            "NISAR interferometric layers must be nonempty two-dimensional datasets"
        )

    sample_kind, _ = LAYER_TYPES[name]
    if sample_kind == "complex":
        valid = complex_dtype(data.dtype)
    elif sample_kind == "category":
        valid = data.dtype.kind in "iu" and data.dtype.itemsize <= 4
    else:
        valid = data.dtype.kind == "f" and data.dtype.itemsize in (4, 8)

    if not valid:
        raise ValueError(f"Invalid NISAR interferometric encoding for {name}")

    units = data.attrs.get("units")
    if units is not None and sample_kind == "real":
        unit = (
            (units.decode("utf8") if isinstance(units, bytes) else str(units))
            .strip()
            .lower()
        )

        if "Phase" in name:
            expected = {"radian", "radians", "rad"}
        elif name.endswith("Variance"):
            expected = {
                "meters^2",
                "meters squared",
                "meter^2",
                "metres^2",
                "m^2",
                "m2",
                "m**2",
            }
        elif name.endswith("Offset"):
            expected = {"meter", "meters", "metre", "metres", "m"}
        else:
            expected = {"1", "unitless", "dimensionless"}

        if unit not in expected:
            raise ValueError(f"Unsupported NISAR units for {name}: {unit}")


def discover_layers(
    group: h5py.Group,
    kind: str,
    instrument: str,
    frequency: str,
    identification: h5py.Group,
) -> list[dict[str, Any]]:
    """Discover only known layers, using the appropriate grid for each resolution family.

    Args:
        group: Owning frequency group.
        kind: NISAR interferometric product identifier.
        instrument: LSAR or SSAR instrument identifier.
        frequency: A or B frequency identifier.
        identification: Mission and acquisition-pair metadata group.
    """

    result = []

    for section, names in sections(kind):
        section_group = local(group, section)
        if not isinstance(section_group, h5py.Group):
            continue

        for polarization in sorted(POLARIZATIONS):
            pol_group = local(section_group, polarization)
            if not isinstance(pol_group, h5py.Group):
                continue

            shape = None
            for name in names:
                data = local(pol_group, name)
                if data is None:
                    continue

                validate_layer(data, name)
                if shape is not None and data.shape != shape:
                    raise ValueError(
                        "NISAR interferometric layers within a polarization/grid must share dimensions"
                    )

                shape = data.shape
                coordinates = pol_group if kind == "GUNW" else section_group

                result.append(
                    dict(
                        instrument=instrument,
                        kind=kind,
                        frequency=frequency,
                        term=f"{polarization} / {section} / {name}",
                        polarization=polarization,
                        section=section,
                        layer=name,
                        data=data,
                        group=coordinates,
                        container=coordinates,
                        identification=identification,
                        off_diagonal=False,
                        sample_kind=LAYER_TYPES[name][0],
                        value_label=LAYER_TYPES[name][1],
                    )
                )

        mask = local(section_group, "mask")
        if mask is not None:
            validate_layer(mask, "mask")

            result.append(
                dict(
                    instrument=instrument,
                    kind=kind,
                    frequency=frequency,
                    term=f"{section} / mask",
                    polarization="Shared",
                    section=section,
                    layer="mask",
                    data=mask,
                    group=section_group,
                    container=section_group,
                    identification=identification,
                    off_diagonal=False,
                    sample_kind="category",
                    value_label=LAYER_TYPES["mask"][1],
                )
            )

    return result
