"""Generate small UAVSAR-layout SLC, MLC, and GRD PolSAR annotation/binary fixtures."""

from pathlib import Path
import numpy as np


def write_uavsar(directory, width=32, height=24):
    """Write deterministic complex channels and real/complex covariance terms."""
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    rows, columns = np.indices((height, width))
    lines = [
        "; Synthetic Nova PolSAR example, not a NASA acquisition",
        "Site Description = Synthetic point patterns",
        "Acquisition Mode (&) = PolSAR",
        "val_endi (&) = LITTLE ENDIAN",
        "set_hddr (bytes) = 0",
        "set_tail (bytes) = 0",
    ]
    for kind, terms in (
        ("slc", ("HH", "HV", "VH", "VV")),
        ("mlc", ("HHHH", "HVHV", "VVVV", "HHHV", "HHVV", "HVVV")),
        ("grd", ("HHHH", "HVHV", "VVVV", "HHHV", "HHVV", "HVVV")),
    ):
        for index, term in enumerate(terms, 1):
            file = f"synthetic_{term}.{kind}"
            complex_values = kind == "slc" or term not in (
                "HHHH",
                "HVHV",
                "VVVV",
            )
            values = (
                index * ((columns + 1) + 1j * (rows + 2))
                if complex_values
                else index * (rows + columns + 1)
            )
            values = values.astype("<c8" if complex_values else "<f4")
            values[0, 0] = np.nan
            values.tofile(directory / file)
            lines.append(f"{kind}{term} = {file}")
        for variant in ("mag",) if kind == "slc" else ("pwr", "mag"):
            prefix = f"{kind}_{variant}"
            unit = "deg" if kind == "grd" else "m"
            fields = {
                "set_rows": (height, "pixels"),
                "set_cols": (width, "pixels"),
                "val_size": (4 if variant == "pwr" else 8, "bytes"),
                "set_proj": ("EQA" if kind == "grd" else "SCX", "&"),
                "row_addr": (35 if kind == "grd" else -100, unit),
                "col_addr": (-118 if kind == "grd" else 1000, unit),
                "row_mult": (-0.001 if kind == "grd" else 2, unit + "/pixel"),
                "col_mult": (0.001 if kind == "grd" else 3, unit + "/pixel"),
            }
            for key, (value, units) in fields.items():
                lines.append(f"{prefix}.{key} ({units}) = {value}")
    file = directory / "synthetic-polsar.ann"
    file.write_text("\n".join(lines) + "\n", encoding="utf8")
    return file


if __name__ == "__main__":
    print(write_uavsar(Path(__file__).parent))
