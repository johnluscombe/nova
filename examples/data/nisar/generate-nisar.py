"""Generate small NISAR-layout fixtures; these are synthetic, not mission products."""

from pathlib import Path
import h5py
import numpy as np


def write_nisar(
    file,
    kind="RSLC",
    instrument="LSAR",
    half=False,
    width=64,
    height=48,
    full_covariance=False,
):
    """Write frequency A/B layers with known complex DN or diagonal power samples."""
    with h5py.File(file, "w") as product:
        product.attrs["description"] = (
            "Synthetic Nova NISAR-layout demonstration; not a validated mission product"
        )
        root = product.create_group(f"science/{instrument}")
        identification = root.create_group("identification")
        for key, value in dict(
            missionId="NISAR",
            productType=kind,
            productVersion="0.0",
            productSpecificationVersion="synthetic",
            absoluteOrbitNumber=42,
            trackNumber=12,
            frameNumber=34,
            orbitPassDirection="Ascending",
            lookDirection="Right",
            zeroDopplerStartTime="2026-01-01T00:00:00Z",
            zeroDopplerEndTime="2026-01-01T00:00:01Z",
        ).items():
            identification.create_dataset(
                key, data=np.bytes_(value) if isinstance(value, str) else value
            )
        container = root.create_group(
            f"{kind}/{'swaths' if kind == 'RSLC' else 'grids'}"
        )
        if kind == "RSLC":
            time = container.create_dataset(
                "zeroDopplerTime", data=np.arange(height) * 0.01
            )
            time.attrs["units"] = "seconds since 2026-01-01T00:00:00Z"
        container.create_dataset(
            "listOfFrequencies", data=np.array([b"A", b"B"])
        )
        for number, frequency in enumerate(("A", "B"), 1):
            group = container.create_group(f"frequency{frequency}")
            columns = width if frequency == "A" else max(2, width - 2)
            rows = (
                height
                if kind == "RSLC" or frequency == "A"
                else max(2, height - 1)
            )
            polarizations = (
                (
                    ("HH", "HV", "VH", "VV")
                    if instrument == "LSAR"
                    else ("RH", "RV")
                )
                if kind == "GCOV" and full_covariance
                else ("HH", "HV")
                if frequency == "A"
                else ("HH",)
            )
            group.create_dataset(
                "listOfPolarizations", data=np.array(polarizations, dtype="S2")
            )
            if kind == "RSLC":
                group.create_dataset(
                    "slantRange", data=800000 + np.arange(columns) * 5.0
                )
            else:
                group.create_dataset(
                    "xCoordinates", data=500000 + np.arange(columns) * 10.0
                )
                group.create_dataset(
                    "yCoordinates", data=4500000 - np.arange(rows) * 20.0
                )
                group.create_dataset("xCoordinateSpacing", data=10.0)
                group.create_dataset("yCoordinateSpacing", data=-20.0)
                group.create_dataset("projection", data=32630)
            for index, polarization in enumerate(polarizations, 1):
                values = (
                    (
                        np.arange(rows * columns).reshape(rows, columns) + 1
                    ).astype("float32")
                    * number
                    * index
                )
                term = polarization * 2 if kind == "GCOV" else polarization
                if kind != "GCOV":
                    values = (values + 2j * values).astype("complex64")
                values[0, 0] = np.nan
                if half and kind != "GCOV":
                    samples = np.empty(
                        values.shape, dtype=[("r", "<f2"), ("i", "<f2")]
                    )
                    samples["r"], samples["i"] = values.real, values.imag
                else:
                    samples = values
                data = group.create_dataset(
                    term,
                    data=samples,
                    chunks=(1, min(columns, 64)),
                    compression="gzip",
                )
                data.attrs["units"] = "1" if kind == "GCOV" else "DN"
                data.attrs["_FillValue"] = (
                    np.array((np.nan, np.nan), dtype=samples.dtype)[()]
                    if samples.dtype.names
                    else np.array(np.nan, dtype=samples.dtype)[()]
                )
            if kind == "GCOV" and full_covariance:
                for left, first in enumerate(polarizations):
                    for right in range(left + 1, len(polarizations)):
                        base = (
                            np.arange(rows * columns).reshape(rows, columns) + 1
                        ).astype("float32")
                        values = (
                            number
                            * base
                            * np.sqrt((left + 1) * (right + 1))
                            * np.exp(1j * (left - right) * np.pi / 4)
                        ).astype("complex64")
                        values[0, 0] = np.nan
                        cross = group.create_dataset(
                            first + polarizations[right],
                            data=values,
                            chunks=(1, min(columns, 64)),
                            compression="gzip",
                        )
                        cross.attrs["units"] = "1"
                        cross.attrs["_FillValue"] = np.complex64(
                            np.nan + 1j * np.nan
                        )
            elif kind == "GCOV" and frequency == "A":
                group.create_dataset(
                    "HHHV", data=np.ones((rows, columns), dtype="complex64")
                )
    return file


if __name__ == "__main__":
    for product_type in ("RSLC", "GSLC", "GCOV"):
        write_nisar(
            Path(__file__).parent / f"nisar-demo-{product_type.lower()}.h5",
            product_type,
            half=product_type == "RSLC",
            full_covariance=product_type == "GCOV",
        )

    write_nisar(
        Path(__file__).parent / "nisar-demo-gcov-compact.h5",
        "GCOV",
        instrument="SSAR",
        full_covariance=True,
    )
