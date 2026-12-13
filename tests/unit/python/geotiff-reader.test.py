"""GeoTIFF source, coordinates, masking, band selection, and lossless crops."""

from __future__ import annotations
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
import numpy as np
import rasterio
from rasterio.transform import Affine, from_origin
from scientific_test_support import NGA_ROOT

sys.dont_write_bytecode = True
plugin = (
    pathlib.Path(__file__).resolve().parents[3]
    / "src-electron/electron-assets/scientific/backend"
)
sys.path.insert(0, str(plugin))
from PIL import Image
from readers import open_image_reader, set_tiff_band
from ribbon.analysis.polygon import region_image
from ribbon.analysis.slice import slice_image
from ribbon.edit.crop import crop_image
from ribbon.image.add_image import render
from ribbon.image.save import export_image
from ribbon.view.pixel_values import pixel_image


def fixture(
    file: str | Path,
    crs: str = "EPSG:32630",
    transform: rasterio.Affine | None = None,
    dtype: str = "float32",
) -> np.ndarray:
    """Write two known source bands, including a NoData pixel and an internal mask."""
    values = np.arange(1, 33, dtype=dtype).reshape(4, 8)
    if dtype != "complex64":
        values[0, 0] = -9999
    with (
        rasterio.Env(GDAL_TIFF_INTERNAL_MASK=True),
        rasterio.open(
            file,
            "w",
            driver="GTiff",
            width=8,
            height=4,
            count=2,
            dtype=dtype,
            crs=crs,
            transform=transform or from_origin(500000, 4500000, 10, 20),
            nodata=-9999,
        ) as data,
    ):
        data.write(values, 1)
        data.write(values * 10, 2)
        mask = np.full((4, 8), 255, dtype="uint8")
        mask[0, 0] = mask[1, 1] = 0
        data.write_mask(mask)
        data.set_band_description(2, "Elevation")
        data.update_tags(2, quantity="height")
    return values


class GeoTiffTests(unittest.TestCase):
    def tearDown(self) -> None:
        """Restore the request-local band between in-process tests."""
        set_tiff_band(1)

    def test_metadata_axes_masks_and_selected_band(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.tif"
            values = fixture(file)
            result = render(str(file))
            self.assertEqual(result["metadata"]["Format"], "GeoTIFF")
            self.assertEqual(result["metadata"]["CRS"], "EPSG:32630")
            self.assertEqual(
                result["metadata"]["CRS definition"], "WGS 84 / UTM zone 30N"
            )
            self.assertEqual(
                result["metadata"]["Coordinate system"], "Projected"
            )
            self.assertIn("metre", result["metadata"]["Coordinate units"])
            self.assertTrue(result["metadata"]["CRS WKT"].startswith("PROJCS["))
            self.assertEqual(
                result["metadata"]["Overviews"],
                "None stored (full-resolution data only)",
            )
            self.assertEqual(result["rasterBandCount"], 2)
            self.assertEqual(
                result["axes"]["column"],
                dict(label="Easting", unit="m", origin=500005, spacing=10),
            )
            self.assertEqual(result["axes"]["row"]["origin"], 4499990)
            self.assertEqual(result["axes"]["row"]["spacing"], -20)
            self.assertIsNone(pixel_image(str(file), 0, 0)["value"])
            self.assertIsNone(pixel_image(str(file), 1, 1)["value"])
            self.assertEqual(result["statistics"]["0th percentile"], 2)
            set_tiff_band(2)
            self.assertEqual(
                pixel_image(str(file), 2, 3)["value"], float(values[2, 3] * 10)
            )
            self.assertEqual(
                slice_image(str(file), "horizontal", 2)["points"][3]["value"],
                200,
            )
            self.assertEqual(
                render(str(file))["metadata"]["Band description"], "Elevation"
            )
            polygon = [
                {"row": 0, "column": 0},
                {"row": 0, "column": 8},
                {"row": 4, "column": 8},
                {"row": 4, "column": 0},
            ]
            region = region_image(str(file), polygon)
            self.assertEqual(region["sampleCount"], 30)
            self.assertEqual(region["statistics"]["100th percentile"], 320)

    def test_geographic_rotated_and_pixel_center_coordinates(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.tif"
            fixture(
                file,
                crs="EPSG:4326",
                transform=from_origin(-120, 40, 0.01, 0.02),
            )
            axes = render(str(file))["axes"]
            self.assertEqual(axes["column"]["unit"], "degree")
            self.assertAlmostEqual(axes["column"]["origin"], -119.995)
            self.assertAlmostEqual(axes["row"]["origin"], 39.99)
            fixture(file, transform=Affine(10, 2, 500000, 1, -20, 4500000))
            result = render(str(file))
            self.assertNotIn("axes", result)
            self.assertIn("rotated", result["metadata"]["Coordinate notice"])

    def test_point_rasters_and_projected_feet_keep_center_coordinates(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "point.tif"
            fixture(
                file,
                crs="EPSG:4326",
                transform=from_origin(-120, 40, 0.01, 0.02),
            )
            with rasterio.open(file, "r+") as data:
                data.update_tags(AREA_OR_POINT="Point")
            self.assertAlmostEqual(
                render(str(file))["axes"]["column"]["origin"], -119.995
            )
            fixture(
                file, crs="EPSG:2227", transform=from_origin(1000, 2000, 10, 20)
            )
            result = render(str(file))
            with rasterio.open(file) as data:
                factor = data.crs.linear_units_factor[1]
            self.assertAlmostEqual(
                result["axes"]["column"]["origin"], 1005 * factor
            )
            self.assertAlmostEqual(
                result["axes"]["row"]["spacing"], -20 * factor
            )

    def test_crop_preserves_all_bands_crs_mask_and_shifted_transform(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.tif"
            fixture(file)
            selection = dict(
                left=1, top=1, width=3, height=2, sourceWidth=8, sourceHeight=4
            )
            from readers import tiff_decode_guard

            output = crop_image(
                str(file),
                folder,
                selection,
                open_image_reader,
                tiff_decode_guard,
            )["path"]
            with (
                rasterio.open(file) as original,
                rasterio.open(output) as cropped,
            ):
                self.assertEqual(cropped.crs, original.crs)
                self.assertEqual(
                    cropped.transform,
                    original.transform * Affine.translation(1, 1),
                )
                self.assertEqual(cropped.count, 2)
                np.testing.assert_array_equal(
                    cropped.read(), original.read()[:, 1:3, 1:4]
                )
                self.assertEqual(cropped.dataset_mask()[0, 0], 0)
                self.assertEqual(cropped.descriptions[1], "Elevation")
                self.assertEqual(cropped.tags(2)["quantity"], "height")
            set_tiff_band(2)
            self.assertIsNone(pixel_image(output, 0, 0)["value"])

    def test_worker_band_validation_and_export(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "source.tif"
            fixture(file)
            result = subprocess.run(
                [
                    sys.executable,
                    str(plugin / "reader.py"),
                    str(file),
                    "--pixel",
                    "2",
                    "3",
                    "amplitude",
                    "0",
                    "--tiff-band",
                    "2",
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["value"], 200)
            set_tiff_band(3)
            with self.assertRaisesRegex(ValueError, "band"):
                render(str(file))
            set_tiff_band(2)
            output = pathlib.Path(folder) / "display.png"
            export_image(
                str(file),
                str(output),
                "amplitude",
                dict(minimum=0, maximum=320, colors=["#000000", "#ffffff"]),
            )
            with Image.open(output) as image:
                self.assertEqual(image.size, (8, 4))
                self.assertGreater(np.asarray(image)[2, 3, 0], 100)

    def test_crop_keeps_independent_nodata_masks_for_each_band(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "nodata.tif"
            values = np.ones((2, 4, 8), dtype="float32")
            values[0, 1, 1], values[1, 2, 2] = -9999, -9999
            with rasterio.open(
                file,
                "w",
                driver="GTiff",
                width=8,
                height=4,
                count=2,
                dtype="float32",
                crs="EPSG:4326",
                transform=from_origin(1, 2, 0.01, 0.01),
                nodata=-9999,
            ) as data:
                data.write(values)
            from readers import tiff_decode_guard

            output = crop_image(
                str(file),
                folder,
                dict(
                    left=1,
                    top=1,
                    width=3,
                    height=2,
                    sourceWidth=8,
                    sourceHeight=4,
                ),
                open_image_reader,
                tiff_decode_guard,
            )["path"]
            with (
                rasterio.open(file) as original,
                rasterio.open(output) as cropped,
            ):
                np.testing.assert_array_equal(
                    cropped.read(masked=True).mask,
                    original.read(masked=True).mask[:, 1:3, 1:4],
                )

    def test_complex_bands_are_rejected_without_silently_losing_phase(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "complex.tif"
            fixture(file, dtype="complex64")
            with self.assertRaisesRegex(ValueError, "Complex GeoTIFF"):
                render(str(file))

    def test_cog_windows_keep_exact_sample_indices_and_nodata(self) -> None:
        from rasterio.shutil import copy

        with tempfile.TemporaryDirectory() as folder:
            source = pathlib.Path(folder) / "source.tif"
            cog = pathlib.Path(folder) / "optimized.tif"
            fixture(source)
            copy(source, cog, driver="COG", compress="DEFLATE")
            reader = open_image_reader(str(cog))
            try:
                samples = reader.read(slice(0, 4, 2), slice(1, 8, 3))
                np.testing.assert_array_equal(
                    samples, np.array([[2, 5, 8], [18, 21, 24]])
                )
                self.assertIsNone(pixel_image(str(cog), 0, 0)["value"])
                self.assertEqual(reader.metadata()["Storage layout"], "COG")
            finally:
                reader.close()

    def test_overview_metadata_describes_dimensions_instead_of_an_array(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "pyramid.tif"
            fixture(file)
            with rasterio.open(file, "r+") as data:
                data.build_overviews([2, 4], rasterio.enums.Resampling.nearest)
            info = render(str(file))["metadata"]
            self.assertEqual(
                info["Overviews"],
                "2× downsampled — 4 × 2 pixels\n4× downsampled — 2 × 1 pixels",
            )

    def test_wide_strides_cross_decode_chunks_without_resampling(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            file = pathlib.Path(folder) / "wide.tif"
            values = np.arange(140000, dtype="float32").reshape(1, -1)
            with rasterio.open(
                file,
                "w",
                driver="GTiff",
                width=140000,
                height=1,
                count=1,
                dtype="float32",
                crs="EPSG:4326",
                transform=from_origin(1, 2, 0.0001, 0.0001),
            ) as data:
                data.write(values, 1)
            reader = open_image_reader(str(file))
            try:
                np.testing.assert_array_equal(
                    reader.read(slice(0, 1), slice(5, 139999, 127)),
                    values[:, 5:139999:127],
                )
            finally:
                reader.close()


if __name__ == "__main__":
    unittest.main()
