"""Metadata-backed CPHD vector coordinates, independent of the viewer's menu UI."""

from __future__ import annotations

from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    from contracts import ImageAxis, JsonObject, Reader, Samples

# Keep optional exact coordinate tables within the worker's bounded JSON response.
MAX_COORDINATE_VALUES = 32768


def coordinate_axis(label: str, unit: str, values: Samples) -> ImageAxis | None:
    """Keep regular coordinates affine and retain exact values for irregular grids.

    Args:
        label: Explicit physical quantity and reference frame.
        unit: Viewer-supported physical unit.
        values: One finite coordinate for each original source vector.
    """
    values = np.asarray(values, dtype=np.float64)
    if values.size == 0 or not np.isfinite(values).all():
        return None
    origin = float(values[0])
    step = float(values[1] - values[0]) if values.size > 1 else 1.0
    if step != 0 and np.allclose(
        values, origin + np.arange(values.size) * step, rtol=1e-13, atol=1e-12
    ):
        return {"label": label, "unit": unit, "origin": origin, "spacing": step}
    if values.size > MAX_COORDINATE_VALUES:
        return None
    return {
        "label": label,
        "unit": unit,
        "origin": origin,
        "spacing": 1,
        "values": values.tolist(),
    }


def vector_options(
    reader: Reader, channel: int, count: int
) -> list[JsonObject]:
    """Offer only coordinates supported by valid selected-channel PVPs.

    Angles are measured at the scene reference point in its local WGS84 ENU
    frame. Path distance is cumulative ECEF chord distance from the first vector.

    Args:
        reader: Borrowed SarPy reader providing the original PVPs.
        channel: Zero-based selected channel.
        count: Number of original vectors in that channel.
    """
    options = []

    def add(identifier: str, label: str, unit: str, values: Samples) -> None:
        """Append one valid mapping, keeping its stable menu identifier.

        Args:
            identifier: Persisted coordinate-choice identifier.
            label: Human-readable quantity with an explicit reference.
            unit: Physical unit of the coordinates.
            values: Exact source-vector coordinates.
        """
        axis = coordinate_axis(label, unit, values)
        if axis is not None:
            options.append({"id": identifier, "axis": axis})

    for field, identifier, label in (
        ("TxTime", "transmit-time", "Elapsed transmit time"),
        ("RcvTime", "receive-time", "Elapsed receive time"),
    ):
        # Large channels can still expose regular time coordinates without an
        # unbounded table or loading their entire PVP block into memory.
        first = reader.read_pvp_variable(
            field, channel, slice(0, min(2, count))
        )
        if first is None or not np.isfinite(first).all():
            continue
        start = float(first[0])
        if count > MAX_COORDINATE_VALUES:
            step = float(first[1] - first[0])
            regular = step > 0
            if not regular:
                continue
            for offset in range(0, count, MAX_COORDINATE_VALUES):
                times = reader.read_pvp_variable(
                    field,
                    channel,
                    slice(offset, min(offset + MAX_COORDINATE_VALUES, count)),
                )
                if not np.allclose(
                    times - start,
                    np.arange(offset, offset + len(times)) * step,
                    rtol=1e-13,
                    atol=1e-12,
                ):
                    regular = False
                    break
            if regular:
                options.append(
                    {
                        "id": identifier,
                        "axis": {
                            "label": label,
                            "unit": "s",
                            "origin": 0,
                            "spacing": step,
                        },
                    }
                )
        else:
            times = reader.read_pvp_variable(field, channel)
            if np.isfinite(times).all() and (
                count == 1 or np.all(np.diff(times) > 0)
            ):
                add(identifier, label, "s", times - start)

    if count > MAX_COORDINATE_VALUES:
        return options

    reference = reader.read_pvp_variable("SRPPos", channel)
    valid_reference = (
        reference is not None
        and np.isfinite(reference).all()
        and np.all(np.linalg.norm(reference, axis=1) > 1e6)
    )
    directions = {}
    for field, prefix, label in (
        ("TxPos", "transmit", "Transmitter"),
        ("RcvPos", "receive", "Receiver"),
    ):
        positions = reader.read_pvp_variable(field, channel)
        if (
            positions is None
            or not np.isfinite(positions).all()
            or np.any(np.linalg.norm(positions, axis=1) < 1e6)
        ):
            continue
        distances = np.r_[
            0.0, np.cumsum(np.linalg.norm(np.diff(positions, axis=0), axis=1))
        ]
        if distances[-1] > 0:
            add(f"{prefix}-distance", f"{label} path distance", "m", distances)
        if not valid_reference:
            continue
        delta = positions - reference
        ranges = np.linalg.norm(delta, axis=1)
        if np.any(ranges <= 0):
            continue
        directions[prefix] = delta / ranges[:, None]
        from sarpy.geometry.geocoords import ecf_to_geodetic

        lat_lon = np.deg2rad(ecf_to_geodetic(reference)[:, :2])
        lat, lon = lat_lon[:, 0], lat_lon[:, 1]
        east = np.column_stack((-np.sin(lon), np.cos(lon), np.zeros(count)))
        north = np.column_stack(
            (
                -np.sin(lat) * np.cos(lon),
                -np.sin(lat) * np.sin(lon),
                np.cos(lat),
            )
        )
        up = np.column_stack(
            (np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat))
        )
        e = np.sum(delta * east, axis=1)
        n = np.sum(delta * north, axis=1)
        u = np.sum(delta * up, axis=1)
        add(
            f"{prefix}-elevation",
            f"{label} elevation at SRP",
            "degree",
            np.rad2deg(np.arctan2(u, np.hypot(e, n))),
        )
        if np.all(np.hypot(e, n) > 1e-6):
            add(
                f"{prefix}-azimuth",
                f"{label} azimuth at SRP (unwrapped)",
                "degree",
                np.rad2deg(np.unwrap(np.arctan2(e, n))),
            )
    if (
        "transmit" in directions
        and "receive" in directions
        and getattr(
            getattr(reader.cphd_meta, "CollectionID", None)
            or getattr(reader.cphd_meta, "CollectionInfo", None),
            "CollectType",
            None,
        )
        == "BISTATIC"
    ):
        cosine = np.sum(directions["transmit"] * directions["receive"], axis=1)
        add(
            "bistatic-angle",
            "Bistatic angle at SRP",
            "degree",
            np.rad2deg(np.arccos(np.clip(cosine, -1, 1))),
        )
    return options
