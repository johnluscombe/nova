"""Install optional readers only in scientific integration-test processes."""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
NGA_ROOT = ROOT / "node_modules/@nova/nga-imagery-reader"
NASA_ROOT = ROOT / "node_modules/@nova/nasa-airborne-sar-reader"
NISAR_ROOT = ROOT / "node_modules/@nova/nisar-reader"
CAPELLA_ROOT = ROOT / "node_modules/@nova/capella-reader"
sys.path.insert(0, str(CAPELLA_ROOT / "tests/python"))
sys.path.insert(0, str(NISAR_ROOT / "tests/python"))
sys.path.insert(0, str(NGA_ROOT / "tests/python"))
sys.path.insert(0, str(NASA_ROOT / "tests/python"))
os.environ.setdefault(
    "NOVA_SCIENTIFIC_TOOLKIT",
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
os.environ.setdefault(
    "NOVA_SCIENTIFIC_PLUGIN_DIRECTORIES",
    os.pathsep.join(
        str(root / "dist")
        for root in (NGA_ROOT, NASA_ROOT, NISAR_ROOT, CAPELLA_ROOT)
    ),
)


def family_root(family: str) -> Path:
    """Locate an installed reader package or the app for bundled families."""
    optional = {
        "sicd": NGA_ROOT,
        "sidd": NGA_ROOT,
        "cphd": NGA_ROOT,
        "crsd": NGA_ROOT,
        "uavsar": NASA_ROOT,
        "nisar": NISAR_ROOT,
        "capella": CAPELLA_ROOT,
    }
    return optional.get(family, ROOT)


def example_path(family: str, sample: str) -> Path:
    """Locate a synthetic fixture in the repository owning its reader."""
    return family_root(family) / "examples/data" / sample


def provider_path(family: str) -> Path:
    """Locate a packaged optional provider or a bundled provider directory."""
    root = family_root(family)
    return (
        root / "dist"
        if root != ROOT
        else ROOT / "src-electron/electron-assets/plugins" / family
    )
