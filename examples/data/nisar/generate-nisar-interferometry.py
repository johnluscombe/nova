"""Generate synthetic NISAR RIFG/RUNW/GUNW layouts with distinct science grids."""

from pathlib import Path

import h5py
import numpy as np


def coordinates(
    group: h5py.Group,
    shape: tuple[int, int],
    geocoded: bool,
    scale: float = 1,
) -> None:
    """Write explicit center vectors for the particular science grid."""

    height, width = shape

    if geocoded:
        group["xCoordinates"] = 500000 + np.arange(width) * 20 / scale
        group["yCoordinates"] = 4500000 - np.arange(height) * 20 / scale
        group["projection"] = 32630
    else:
        group["slantRange"] = 800000 + np.arange(width) * 5 / scale
        time = group.create_dataset(
            "zeroDopplerTime", data=np.arange(height) * 0.01 / scale
        )
        time.attrs["units"] = "seconds since 2026-01-01T00:00:00Z"


def science_sections(kind: str) -> list[tuple[str, list[str]]]:
    """List each product's science sections in their stable reader-test order."""

    if kind == "RIFG":
        sections = [
            (
                "interferogram",
                ["wrappedInterferogram", "coherenceMagnitude", "validDataMask"],
            )
        ]
    else:
        section_name = (
            "interferogram" if kind == "RUNW" else "unwrappedInterferogram"
        )
        sections = [
            (
                section_name,
                [
                    "unwrappedPhase",
                    "coherenceMagnitude",
                    "connectedComponents",
                    "ionospherePhaseScreen",
                    "ionospherePhaseScreenUncertainty",
                    "validDataMask",
                ],
            )
        ]

    if kind == "GUNW":
        sections.append(
            (
                "wrappedInterferogram",
                ["wrappedInterferogram", "coherenceMagnitude", "validDataMask"],
            )
        )

    sections.append(
        (
            "pixelOffsets",
            [
                "alongTrackOffset",
                "slantRangeOffset",
                "correlationSurfacePeak",
                "validDataMask",
            ],
        )
    )

    return sections


def science_samples(
    name: str,
    rows: np.ndarray,
    columns: np.ndarray,
    shape: tuple[int, int],
) -> tuple[np.ndarray, np.generic, str]:
    """Build predictable values, an explicit fill sentinel, and physical units."""

    units = "1"

    if name == "wrappedInterferogram":
        values = np.exp(1j * (rows * 0.1 + columns * 0.2)).astype("complex64")
        fill = np.complex64(np.nan + 1j * np.nan)
    elif name in ("validDataMask", "connectedComponents"):
        values = np.full(
            shape, 3 if name == "validDataMask" else 1, dtype="uint16"
        )
        fill = np.uint16(65535)
    elif name == "coherenceMagnitude":
        values = (0.2 + columns / (shape[1] + 1) * 0.6).astype("float32")
        fill = np.float32(-9999)
    elif name == "correlationSurfacePeak":
        values = np.full(shape, 0.8, dtype="float32")
        fill = np.float32(-9999)
    else:
        values = (rows * 0.5 + columns * 0.25 - 2).astype("float32")
        fill = np.float32(-9999)
        units = "radians" if "Phase" in name else "meters"

        if name.endswith("Uncertainty"):
            values = np.abs(values)

    # Tests distinguish explicit missing data from genuine zero-valued samples.
    values[0, 0] = fill
    if name != "wrappedInterferogram":
        values[1, 1] = 0

    return values, fill, units


def write_insar(
    file: str | Path,
    kind: str = "GUNW",
    width: int = 32,
    height: int = 24,
    instrument: str = "LSAR",
) -> Path:
    """Write deterministic complex phase, real angles, coherence, offsets, and flags."""

    with h5py.File(file, "w") as product:
        root = product.create_group(f"science/{instrument}")
        identification = root.create_group("identification")
        for key, value in dict(
            missionId="NISAR",
            productType=kind,
            productVersion="synthetic",
            referenceZeroDopplerStartTime="2026-01-01T00:00:00Z",
            secondaryZeroDopplerStartTime="2026-01-13T00:00:00Z",
        ).items():
            identification[key] = np.bytes_(value)

        container_name = "grids" if kind == "GUNW" else "swaths"
        container = root.create_group(f"{kind}/{container_name}")
        frequencies = ("A",) if kind == "GUNW" else ("A", "B")

        for frequency in frequencies:
            group = container.create_group("frequency" + frequency)

            for section, names in science_sections(kind):
                # Wrapped grids are denser; offset grids deliberately use fewer samples.
                if section == "wrappedInterferogram":
                    scale = 2
                elif section == "pixelOffsets":
                    scale = 0.5
                else:
                    scale = 1

                shape = (
                    max(2, int(height * scale)),
                    max(2, int(width * scale)),
                )
                section_group = group.create_group(section)
                coordinates(section_group, shape, kind == "GUNW", scale)
                rows, columns = np.indices(shape)

                for polarization in ("HH", "VV"):
                    polarization_group = section_group.create_group(
                        polarization
                    )
                    if kind == "GUNW":
                        coordinates(polarization_group, shape, True, scale)

                    for name in names:
                        values, fill, units = science_samples(
                            name, rows, columns, shape
                        )
                        data = polarization_group.create_dataset(
                            name,
                            data=values,
                            chunks=(1, min(shape[1], 64)),
                            compression="gzip",
                        )
                        data.attrs["units"] = units
                        data.attrs["_FillValue"] = fill

                mask = np.zeros(shape, dtype="uint8")
                mask[0, 0] = 255
                data = section_group.create_dataset("mask", data=mask)
                data.attrs["_FillValue"] = np.uint8(255)

    return Path(file)


if __name__ == "__main__":
    for kind in ("RIFG", "RUNW", "GUNW"):
        print(
            write_insar(
                Path(__file__).with_name(f"nisar-demo-{kind.lower()}.h5"), kind
            )
        )
