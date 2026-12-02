"""Install optional readers only in scientific integration-test processes."""

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
NGA_ROOT = ROOT / "node_modules/@nova/nga-imagery-reader"
NASA_ROOT = ROOT / "node_modules/@nova/nasa-airborne-sar-reader"
sys.path.insert(0, str(NGA_ROOT / "tests/python"))
sys.path.insert(0, str(NASA_ROOT / "tests/python"))
os.environ.setdefault(
    "NOVA_SCIENTIFIC_TOOLKIT",
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
os.environ.setdefault(
    "NOVA_SCIENTIFIC_PLUGIN_DIRECTORIES",
    os.pathsep.join(str(root / "dist") for root in (NGA_ROOT, NASA_ROOT)),
)
