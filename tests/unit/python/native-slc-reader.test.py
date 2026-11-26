"""Vendor SLC source samples, detection, bounded reads, masks, and malformed containers."""

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.


from pathlib import Path
import runpy
import sys
import tempfile
import unittest
import json
import numpy as np
import h5py
import rasterio

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image
from ribbon.analysis.slice import slice_image
from ribbon.analysis.polygon import region_image
from ribbon.image.save import export_image
from readers import open_image_reader
from readers.native_slc import probe_tiff

capella = runpy.run_path(
    str(ROOT / "examples/data/capella/generate-capella.py")
)["write_capella"]
iceye = runpy.run_path(str(ROOT / "examples/data/iceye/generate-iceye.py"))


class NativeSlcTests(unittest.TestCase):
    def test_formats_preserve_complex_source_values_and_disable_native_crop(
        self,
    ):
        """All native containers expose the same seven uncalibrated source quantities."""
        with tempfile.TemporaryDirectory() as directory:
            for name, writer, vendor in (
                ("capella.tif", capella, "Capella"),
                ("iceye.h5", iceye["write_iceye"], "ICEYE"),
                ("iceye.tif", iceye["write_iceye_cog"], "ICEYE"),
            ):
                with self.subTest(name=name):
                    source = Path(directory) / name
                    writer(source, width=8, height=4)
                    result = render(str(source), "real")
                    self.assertEqual(
                        result["metadata"]["Format"], f"{vendor} SLC"
                    )
                    self.assertEqual(
                        (result["width"], result["height"]), (8, 4)
                    )
                    self.assertFalse(result["supportsCrop"])
                    self.assertEqual(len(result["scalingOptions"]), 7)
                    self.assertEqual(
                        pixel_image(str(source), 2, 3, "real", 1)["value"], 4
                    )
                    self.assertEqual(
                        pixel_image(str(source), 2, 3, "imaginary", 1)["value"],
                        4,
                    )
                    self.assertAlmostEqual(
                        pixel_image(str(source), 2, 3, "power", 1)["value"], 32
                    )
                    self.assertEqual(
                        slice_image(str(source), "horizontal", 2, "real")[
                            "points"
                        ][3]["value"],
                        4,
                    )
                    polygon = [
                        dict(row=0, column=0),
                        dict(row=0, column=4),
                        dict(row=3, column=4),
                        dict(row=3, column=0),
                    ]
                    self.assertGreater(
                        region_image(str(source), polygon, "power", 1)[
                            "sampleCount"
                        ],
                        0,
                    )
                    output = Path(directory) / (name + ".png")
                    export_image(str(source), str(output), "real")
                    self.assertTrue(output.read_bytes().startswith(b"\x89PNG"))

    def test_hdf5_datasets_are_local_and_dimensions_match(self):
        """Reject malformed arrays, external references, and unrelated HDF5 identities."""
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "iceye.h5"
            for invalid in (
                "shape",
                "external",
                "soft",
                "dimensions",
                "identity",
                "dtype",
            ):
                iceye["write_iceye"](source, width=8, height=4)
                with h5py.File(source, "a") as data:
                    if invalid == "shape":
                        del data["s_q"]
                        data["s_q"] = np.zeros((4, 7), dtype="int16")
                    elif invalid in ("external", "soft"):
                        del data["s_q"]
                        data["s_q"] = (
                            h5py.ExternalLink("other.h5", "/q")
                            if invalid == "external"
                            else h5py.SoftLink("/s_i")
                        )
                    elif invalid == "dimensions":
                        data["number_of_range_samples"][()] = 7
                    elif invalid == "identity":
                        del data["satellite_name"]
                        data["satellite_name"] = np.bytes_("unrelated")
                    else:
                        del data["s_q"]
                        data["s_q"] = np.zeros((4, 8), dtype="complex64")
                with (
                    self.subTest(invalid=invalid),
                    self.assertRaises(ValueError),
                ):
                    open_image_reader(str(source))

    def test_tiff_detection_masks_and_real_layout_rejection(self):
        """Never mistake ordinary rasters or amplitude products for complex SLCs."""
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "source.tif"
            capella(source, width=8, height=4)
            self.assertTrue(probe_tiff(source))
            with rasterio.open(source, "r+") as data:
                mask = np.full((4, 8), 255, dtype="uint8")
                mask[2, 3] = 0
                data.write_mask(mask)
            self.assertIsNone(
                pixel_image(str(source), 2, 3, "real", 1)["value"]
            )
            with rasterio.open(
                source,
                "w",
                driver="GTiff",
                width=8,
                height=4,
                count=1,
                dtype="float32",
            ) as data:
                data.write(np.ones((4, 8), dtype="float32"), 1)
            self.assertFalse(probe_tiff(source))
            with rasterio.open(source, "r+") as data:
                data.update_tags(
                    TIFFTAG_IMAGEDESCRIPTION=json.dumps(
                        {"product_type": "SLC", "collect": {"image": {}}}
                    )
                )
            self.assertTrue(probe_tiff(source))
            with self.assertRaisesRegex(ValueError, "complex measurement band"):
                render(str(source))

    def test_hdf5_wide_strides_and_integer_extremes(self):
        """Keep original sample indices and avoid signed integer overflow in I/Q arithmetic."""
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "iceye.h5"
            iceye["write_iceye"](source, width=70000, height=2)
            with h5py.File(source, "a") as data:
                data["s_i"][0, 65536] = -32768
                data["s_q"][0, 65536] = 32767
            reader = open_image_reader(str(source))
            try:
                values = reader.read(slice(0, 1), slice(0, 70000, 65536))
                self.assertEqual(values[0, 1], -32768 + 32767j)
            finally:
                reader.close()


if __name__ == "__main__":
    unittest.main()
