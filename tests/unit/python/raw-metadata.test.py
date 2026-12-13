"""Embedded metadata extraction preserves source structures and original XML."""

import json
import sys
import unittest
from pathlib import Path
from scientific_test_support import example_path, provider_path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
import readers.registry as registry
from readers.registry import raw_metadata, set_provider_directory


class RawMetadataTests(unittest.TestCase):
    def tearDown(self) -> None:
        registry._provider_directory = None

    def read(self, family: str, sample: str) -> dict[str, object]:
        set_provider_directory(str(provider_path(family)))
        source = example_path(family, sample)
        before = source.read_bytes()
        result = raw_metadata(source)
        self.assertEqual(source.read_bytes(), before)
        return result

    def test_other_family_structures(self) -> None:
        for family, sample, expected in (
            ("raster", "envi/envi-demo.hdr", "ENVI"),
            ("raster", "envi/envi-demo.dat", "ENVI"),
            ("raster", "raster/color-pattern.png", '"EXIF"'),
        ):
            with self.subTest(family=family):
                self.assertIn(expected, self.read(family, sample)["content"])


if __name__ == "__main__":
    unittest.main()
