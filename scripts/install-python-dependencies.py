"""Install development reader dependencies using each requirement file's directory."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
requirements = [
    ROOT / "requirements-dev.txt",
    ROOT / "src-electron/electron-assets/scientific/backend/requirements.txt",
    ROOT
    / "src-electron/electron-assets/plugins/raster/backend/requirements.txt",
]
if "--base-only" not in sys.argv:
    requirements.extend(
        ROOT / "node_modules/@nova" / name / "dist/requirements.txt"
        for name in (
            "nga-imagery-reader",
            "nasa-airborne-sar-reader",
            "nisar-reader",
            "capella-reader",
        )
    )
for file in requirements:
    if not file.is_file():
        raise SystemExit(
            f"Missing {file}; run npm ci before installing test readers"
        )
    subprocess.run(
        [sys.executable, "-m", "pip", "install", "-r", str(file)],
        cwd=file.parent,
        check=True,
    )
