"""Generate tiny synthetic COSMO-SkyMed/CSG native HDF5 complex fixtures."""

from pathlib import Path

import h5py
import numpy as np

ROOT = Path(__file__).resolve().parent
POLARIZATIONS = ("HH", "HV")
CHUNK_COLUMNS = 32


def iq_samples(
    row_indices: np.ndarray,
    column_indices: np.ndarray,
    layer_index: int,
    mission: str,
) -> np.ndarray:
    """Create predictable samples in the mission's native I/Q encoding.

    Args:
        row_indices: Zero-based source row coordinates.
        column_indices: Zero-based source column coordinates.
        layer_index: Zero-based polarization layer, offsetting each layer's DN.
        mission: CSK for signed int16 samples or CSG for float32 samples.
    """

    real = row_indices * 100 + column_indices + 1 + layer_index * 1000
    imaginary = -(column_indices + 2)
    samples = np.stack((real, imaginary), axis=-1)

    # A fractional offset makes the CSG fixture's floating-point values distinct.
    if mission == "CSG":
        return samples.astype("float32") + 0.25

    return samples.astype("int16")


def write_product(
    file_path: Path, mission: str = "CSK", width: int = 32, height: int = 24
) -> Path:
    """Write two swaths with known native int16 or float32 I/Q values.

    Args:
        file_path: Destination HDF5 file; its parent directory is created if needed.
        mission: Mission identifier stored in the product, normally CSK or CSG.
        width: Number of source columns in each swath.
        height: Number of source rows in each swath.
    """

    file_path = Path(file_path)
    file_path.parent.mkdir(parents=True, exist_ok=True)
    row_indices, column_indices = np.indices((height, width))

    with h5py.File(file_path, "w") as product:
        collection_attributes = {
            "Mission ID": mission,
            "Product Type": "SCS_B",
            "Satellite ID": f"{mission}1",
            "Acquisition Mode": "STRIPMAP",
            "Look Side": "RIGHT",
            "Orbit Direction": "ASCENDING",
            "Scene Sensing Start UTC": "2024-01-01T00:00:00Z",
            "Scene Sensing Stop UTC": "2024-01-01T00:00:01Z",
        }
        for name, value in collection_attributes.items():
            product.attrs[name] = np.bytes_(value)

        for layer_index, polarization in enumerate(POLARIZATIONS):
            swath = product.create_group(f"S{layer_index + 1:02}")
            swath.attrs["Polarisation"] = np.bytes_(polarization)

            samples = iq_samples(
                row_indices, column_indices, layer_index, mission
            )
            measurement_name = "SBI" if mission == "CSK" else "IMG"
            chunk_shape = (1, min(width, CHUNK_COLUMNS), 2)

            swath.create_dataset(
                measurement_name,
                data=samples,
                chunks=chunk_shape,
                compression="gzip",
            )

    return file_path


if __name__ == "__main__":
    for mission in ("CSK", "CSG"):
        print(
            write_product(ROOT / f"synthetic-{mission.lower()}-scs.h5", mission)
        )
