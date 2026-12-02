"""Embedded metadata extraction preserves source structures and original XML."""

from scientific_test_support import NGA_ROOT, NASA_ROOT


from pathlib import Path
import json
import sys
import unittest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
from readers.registry import raw_metadata, set_provider_directory
import readers.registry as registry


class RawMetadataTests(unittest.TestCase):
    def tearDown(self):
        registry._provider_directory = None

    def read(self, family, sample):
        set_provider_directory(
            str(
                NGA_ROOT / "dist"
                if family in ("sicd", "sidd", "cphd", "crsd")
                else NASA_ROOT / "dist"
                if family == "uavsar"
                else ROOT / "src-electron/electron-assets/plugins" / family
            )
        )
        source = (
            (
                NGA_ROOT
                if family in ("sicd", "sidd", "cphd", "crsd")
                else NASA_ROOT
                if family == "uavsar"
                else ROOT
            )
            / "examples/data"
            / sample
        )
        before = source.read_bytes()
        result = raw_metadata(source)
        self.assertEqual(source.read_bytes(), before)
        return result

    def test_original_cphd_xml_and_pvp_structure(self):
        from sarpy.io.phase_history.cphd import CPHDDetails

        result = self.read("cphd", "cphd/synthetic-irregular.cphd")
        details = CPHDDetails(
            str(NGA_ROOT / "examples/data/cphd/synthetic-irregular.cphd")
        )
        try:
            self.assertEqual(
                result["content"].encode(), details.get_cphd_bytes()
            )
            self.assertIn("<PVP>", result["content"])
        finally:
            details.close()

    def test_all_nitf_metadata_extensions_and_headers(self):
        for family, sample in (
            ("sicd", "sicd/point-target.sicd"),
            ("sidd", "sidd/synthetic-multiple-images.nitf"),
        ):
            with self.subTest(family=family):
                result = json.loads(self.read(family, sample)["content"])
                self.assertIn("NITF file header", result)
                self.assertGreater(len(result["Image headers"]), 0)
                self.assertGreaterEqual(
                    len(result["Data extensions"]), 1 if family == "sicd" else 3
                )
                self.assertIn("<SICD", " ".join(result["Data extensions"]))

    def test_other_family_structures(self):
        for family, sample, expected in (
            ("crsd", "crsd/synthetic.crsd", "<"),
            ("uavsar", "uavsar/synthetic-polsar.ann", "="),
            ("raster", "envi/envi-demo.hdr", "ENVI"),
            ("raster", "envi/envi-demo.dat", "ENVI"),
            ("raster", "raster/color-pattern.png", '"EXIF"'),
            ("capella", "capella/synthetic-capella-geo.tif", '"tags"'),
            ("nisar", "nisar/nisar-demo-roff.h5", '"attributes"'),
        ):
            with self.subTest(family=family):
                self.assertIn(expected, self.read(family, sample)["content"])


if __name__ == "__main__":
    unittest.main()
