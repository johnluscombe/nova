"""Run the independently packaged NASA reader against Nova's toolkit."""

import runpy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from scientific_test_support import NASA_ROOT

globals().update(
    runpy.run_path(
        str(NASA_ROOT / "tests/python/uavsar-reader.test.py"), run_name=__name__
    )
)
