"""Generate small real containers for the cross-standard reader regression matrix."""

from pathlib import Path
import runpy

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUTPUT = Path(__file__).resolve().parent
fixtures = runpy.run_path(
    str(ROOT / "tests/unit/python/product-variations.test.py")
)


def main():
    """Reuse tested writers so examples exercise the same documented source values."""
    grid = np.arange(24 * 32).reshape(24, 32)
    complex_data = (grid % 100 - 50 + 4j).astype(np.complex64)
    factors = np.resize([1, 0.5, 2, 4], 24)
    mono = (grid % 200).astype(np.uint8)
    mono16 = mono.astype(np.uint16) * 300
    rgb = np.stack((mono, mono // 2, 255 - mono), axis=-1)

    sicd = fixtures["sicd"]["SicdPreviewTests"]()
    for version in fixtures["SICD_VERSIONS"]:
        sicd.fixture(
            OUTPUT / "sicd" / f"synthetic-v{version}.sicd",
            complex_data,
            version=version,
        )
    integer_data = complex_data.copy()
    integer_data[0, 0] = -32768 + 32767j
    integer_data[-1, -1] = 32767 - 32768j
    sicd.fixture(
        OUTPUT / "sicd/synthetic-int16.sicd",
        integer_data,
        encoding="RE16I_IM16I",
    )
    sicd.fixture(
        OUTPUT / "sicd/synthetic-segmented.sicd", complex_data, row_limit=5
    )
    sicd.fixture(
        OUTPUT / "sicd/synthetic-amplitude-phase.sicd",
        grid % 16,
        encoding="AMP8I_PHS8I",
        amp_table=np.arange(256, dtype=float) ** 2 / 16,
        phase_codes=(grid % 8 * 32).astype(np.uint8),
    )

    sidd = fixtures["sidd"]["SiddReaderTests"]()
    for version in (1, 2, 3):
        for name, encoding, data in (
            ("mono8", "MONO8I", mono),
            ("mono16", "MONO16I", mono16),
            ("rgb", "RGB24I", rgb),
        ):
            sidd.fixture(
                OUTPUT / "sidd" / f"synthetic-v{version}-{name}.sidd",
                data,
                encoding=encoding,
                version=version,
            )
    sidd.fixture(
        OUTPUT / "sidd/synthetic-segmented.sidd",
        mono16,
        encoding="MONO16I",
        row_limit=5,
    )
    sidd.fixture(
        OUTPUT / "sidd/synthetic-associated-sicd.nitf",
        mono,
        version=3,
        associated_sicd=True,
    )
    sidd.fixture(
        OUTPUT / "sidd/synthetic-multiple-images.nitf",
        mono,
        version=3,
        associated_sicd=True,
        additional_images=[(mono16[:12, :16], "MONO16I")],
        row_limit=5,
    )

    for encoding in ("CF8", "CI4", "CI2"):
        fixtures["cphd"]["CphdReaderTests"].fixture(
            OUTPUT / "cphd" / f"synthetic-scaled-{encoding.lower()}.cphd",
            complex_data,
            encoding=encoding,
            factors=[factors],
        )
        for variant in ("sar", "rcv"):
            fixtures["crsd"]["CrsdReaderTests"].fixture(
                OUTPUT
                / "crsd"
                / f"synthetic-{variant}-{encoding.lower()}.crsd",
                complex_data,
                encoding=encoding,
                factors=factors,
                variant=variant,
                array_offset=64,
            )
    fixtures["irregular_cphd"](
        OUTPUT / "cphd/synthetic-irregular.cphd", [complex_data]
    )


if __name__ == "__main__":
    main()
