"""Run the separately packaged NGA reader's integration tests against Nova."""

import runpy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from scientific_test_support import NGA_ROOT

globals().update(
    runpy.run_path(
        str(NGA_ROOT / "tests/python/product-variations.test.py"),
        run_name=__name__,
    )
)
