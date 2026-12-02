"""Run the separately packaged Capella reader against Nova's toolkit."""

import runpy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from scientific_test_support import CAPELLA_ROOT

globals().update(
    runpy.run_path(
        str(CAPELLA_ROOT / "tests/python/capella-detected-reader.test.py"),
        run_name=__name__,
    )
)
