"""Generate small numeric sources for the shared Data Import dialog."""

from pathlib import Path
import h5py
import numpy as np
from scipy.io import savemat


def write_examples(directory: str | Path) -> Path:
    """Write deterministic raw, NumPy, MATLAB, HDF5, and CSV samples."""
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    matrix = np.arange(24).reshape(4, 6)
    cube = np.stack((matrix, matrix + 100)).astype(np.float32)
    np.save(directory / "matrix.npy", matrix)
    np.save(directory / "complex-cube.npy", (cube + 2j).astype(np.complex64))
    np.savez_compressed(
        directory / "arrays.npz",
        values=matrix,
        x=np.arange(6) * 0.5,
        description="Synthetic numeric example",
    )
    savemat(
        directory / "classic.mat",
        {
            "matrix": matrix.astype(np.float32),
            "complex_cube": cube + 2j,
            "labels": "not a numeric image",
        },
        do_compression=True,
    )
    savemat(directory / "v4.mat", {"matrix": matrix.astype(float)}, format="4")
    (directory / "complex.csv").write_text(
        "\n".join(",".join(f"{value}+2j" for value in row) for row in matrix)
        + "\n"
    )
    with h5py.File(directory / "datasets.h5", "w") as source:
        source["science/cube"] = cube
        source["coordinates/x"] = np.arange(6) * 0.5
        source["coordinates/y"] = np.arange(4) * 10
        source["science/cube"].attrs["units"] = "uncalibrated samples"
    with h5py.File(directory / "v73.mat", "w", userblock_size=512) as source:
        source["matrix"] = matrix.T.astype(float)
        source["matrix"].attrs["MATLAB_class"] = np.bytes_("double")
        value = np.empty(
            matrix.T.shape, dtype=[("real", "float64"), ("imag", "float64")]
        )
        value["real"], value["imag"] = matrix.T, 2
        source["complex_matrix"] = value
        source["complex_matrix"].attrs["MATLAB_class"] = np.bytes_("double")
    with (directory / "v73.mat").open("r+b") as source:
        source.write(
            b"MATLAB 7.3 MAT-file, synthetic Nova example".ljust(128, b" ")
        )
    (directory / "big-endian.bin").write_bytes(
        b"SYNTHETIC HEADER".ljust(16, b" ") + matrix.astype(">i2").tobytes()
    )
    np.stack((matrix, matrix + 100), axis=-1).astype("<f4").tofile(
        directory / "bip.raw"
    )
    np.savetxt(directory / "matrix.csv", matrix, delimiter=",", fmt="%d")
    (directory / "columns.csv").write_text(
        "time,value\n0,10\n0.25,11\n0.8,13\n1.5,17\n"
    )
    return directory


if __name__ == "__main__":
    write_examples(Path(__file__).resolve().parent)
