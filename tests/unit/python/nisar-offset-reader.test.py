"""Run the separately packaged NISAR reader against Nova's toolkit."""

import runpy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from scientific_test_support import NISAR_ROOT

globals().update(
    runpy.run_path(
        str(NISAR_ROOT / "tests/python/nisar-offset-reader.test.py"),
        run_name=__name__,
    )
)
