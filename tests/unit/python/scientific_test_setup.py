"""Enable repository optional readers explicitly for standalone Python tests."""

import os
from pathlib import Path

os.environ["NOVA_TEST_SCIENTIFIC_PLUGINS"] = str(
    Path(__file__).resolve().parents[3] / "plugins"
)
