"""Generate a linked synthetic CPHD → SICD → SIDD example chain."""

from pathlib import Path
import runpy
import sys

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tests/unit/python"))
DATA = Path(__file__).resolve().parent


def main():
    """Reuse the tested point-target fixture and Nova's actual product formation code."""
    sys.path.insert(
        0,
        str(
            ROOT
            / "src-electron/electron-assets/plugins/scientific-imagery/backend"
        ),
    )
    fixtures = runpy.run_path(str(ROOT / "tests/unit/python/formation.test.py"))
    for name in ("cphd", "sicd", "sidd"):
        (DATA / name).mkdir(exist_ok=True)
    cphd = DATA / "cphd/point-target.cphd"
    sicd = DATA / "sicd/point-target.sicd"
    sidd = DATA / "sidd/point-target.sidd"
    # Formation/export reject existing outputs; generate into temporary storage first.
    import tempfile
    import shutil

    with tempfile.TemporaryDirectory() as directory:
        temporary = Path(directory)
        source = temporary / cphd.name
        formed = temporary / sicd.name
        detected = temporary / sidd.name
        fixtures["FormationTests"].fixture(source)
        fixtures["formation"].form_sicd(
            str(source),
            str(formed),
            dict(
                algorithm="backprojection",
                imageSize=128,
                pixelSpacing=0.5,
                maxVectors=64,
                window="uniform",
            ),
        )
        from ribbon.data.create_sidd import create_sidd

        create_sidd(
            str(formed),
            str(detected),
            dict(
                version=3,
                bitDepth=8,
                contrast="density",
                interpolation="nearest",
                pixelSpacing=0,
            ),
        )
        for original, output in (
            (source, cphd),
            (formed, sicd),
            (detected, sidd),
        ):
            shutil.copyfile(original, output)
            print(output)


if __name__ == "__main__":
    main()
