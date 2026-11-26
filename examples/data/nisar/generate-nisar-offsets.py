"""Generate tiny synthetic ROFF/GOFF products, not real acquisition data."""

from pathlib import Path
import runpy

import h5py
import numpy as np

coordinates = runpy.run_path(
    str(Path(__file__).with_name("generate-nisar-interferometry.py"))
)["coordinates"]


def write_offsets(
    file: str | Path, kind: str = "GOFF", instrument: str = "LSAR"
) -> Path:
    """Write two frequencies, polarizations and estimation layers with known values."""

    if kind not in ("ROFF", "GOFF"):
        raise ValueError("Expected ROFF or GOFF")
    geocoded = kind == "GOFF"
    with h5py.File(file, "w") as product:
        root = product.create_group(f"science/{instrument}")
        identity = root.create_group("identification")
        for key, value in dict(
            missionId="NISAR",
            productType=kind,
            productVersion="synthetic",
            referenceZeroDopplerStartTime="2026-01-01T00:00:00Z",
            secondaryZeroDopplerStartTime="2026-01-13T00:00:00Z",
        ).items():
            identity[key] = np.bytes_(value)
        for frequency in ("A", "B"):
            section = root.create_group(
                f"{kind}/{'grids' if geocoded else 'swaths'}/frequency{frequency}/pixelOffsets"
            )
            coordinates(section, (4, 8), geocoded)
            mask = section.create_dataset(
                "mask", data=np.zeros((4, 8), dtype="uint32")
            )
            mask.attrs["_FillValue"] = np.uint32(255)
            for pol_index, polarization in enumerate(("HH", "VV")):
                pol = section.create_group(polarization)
                if geocoded:
                    coordinates(pol, (4, 8), True)
                flags = pol.create_dataset(
                    "validDataMask", data=np.full((4, 8), 3, dtype="uint8")
                )
                flags.attrs["_FillValue"] = np.uint8(255)
                # Deliberately create out of order to exercise numeric layer sorting.
                for layer_index in (2, 1):
                    layer = pol.create_group(f"layer{layer_index}")
                    shape = (6, 10) if geocoded and layer_index == 2 else (4, 8)
                    if geocoded:
                        coordinates(layer, shape, True, layer_index)
                    rows, columns = np.indices(shape)
                    for name in (
                        "alongTrackOffset",
                        "slantRangeOffset",
                        "alongTrackOffsetVariance",
                        "slantRangeOffsetVariance",
                        "crossOffsetVariance",
                        "correlationSurfacePeak",
                        "snr",
                    ):
                        values = (
                            rows * 0.5
                            + columns * 0.25
                            - 2
                            + (layer_index - 1) * 10
                            + pol_index * 100
                        ).astype("float32")
                        if name == "correlationSurfacePeak":
                            values[:] = 0.8
                        elif (
                            name.endswith("Variance")
                            and name != "crossOffsetVariance"
                        ):
                            values = np.abs(values)
                        values[0, 0] = -9999
                        values[1, 1] = 0
                        data = layer.create_dataset(
                            name,
                            data=values,
                            chunks=(1, shape[1]),
                            compression="gzip",
                        )
                        data.attrs["_FillValue"] = np.float32(-9999)
                        data.attrs["units"] = (
                            "meters^2"
                            if name.endswith("Variance")
                            else "meters"
                            if name.endswith("Offset")
                            else "1"
                        )
    return Path(file)


if __name__ == "__main__":
    for kind in ("ROFF", "GOFF"):
        print(
            write_offsets(
                Path(__file__).with_name(f"nisar-demo-{kind.lower()}.h5"), kind
            )
        )
