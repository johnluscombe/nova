"""Validate external scientific requests before any source reader is opened."""

from __future__ import annotations
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
sys.path.insert(0, str(ROOT / "src-electron/electron-assets/plugins"))
from pydantic import ValidationError
from raster.backend.data_import.schemas import (
    ImportConfiguration,
    InspectionOptions,
)
from request_models import (
    REQUESTS,
    ColorScalePayload,
    CropPayload,
    NumericalExportPayload,
    ProviderManifest,
    parse_request,
)


class RequestModelTests(unittest.TestCase):
    def test_every_wire_operation_maps_to_its_discriminated_schema(
        self,
    ) -> None:
        palette = json.dumps(
            {"minimum": None, "maximum": 10, "colors": ["#000000", "#ffffff"]}
        )
        polygon = json.dumps(
            [
                {"row": 0, "column": 0},
                {"row": 0, "column": 2},
                {"row": 2, "column": 0},
            ]
        )
        crop = json.dumps(
            {
                "left": 0,
                "top": 0,
                "width": 2,
                "height": 3,
                "sourceWidth": 5,
                "sourceHeight": 6,
            }
        )
        for arguments, command in (
            ([], "render"),
            (["--identify"], "identify"),
            (["--metadata"], "metadata"),
            (["--scaling", "real"], "render"),
            (["--display", "power", palette], "render"),
            (["--export", "/tmp/image.png", "power", palette], "export"),
            (
                ["--export-numerical", "/tmp/data.npz", '{"compressed":false}'],
                "numerical",
            ),
            (["--crop", "/tmp/crop", crop], "crop"),
            (["--region", polygon, "amplitude", "0"], "region"),
            (["--pixel", "1", "2", "real", "0"], "pixel"),
            (["--slice", "horizontal", "2"], "slice"),
        ):
            with self.subTest(arguments=arguments):
                request = parse_request(
                    ["reader.py", "/tmp/source", *arguments]
                )
                self.assertEqual(request.command, command)

    def test_wire_rejects_wrong_arity_invalid_scaling_and_nonfinite_values(
        self,
    ) -> None:
        for arguments in (
            ["--identify", "extra"],
            ["--slice", "diagonal", "1"],
            ["--slice", "horizontal", "-1"],
            ["--scaling", "invented"],
            ["--pixel", "0", "0", "power", "nan"],
            ["--export-numerical", "/tmp/data.npz", '{"compressed":1}'],
        ):
            with (
                self.subTest(arguments=arguments),
                self.assertRaises(ValueError),
            ):
                parse_request(["reader.py", "/tmp/source", *arguments])
        with self.assertRaises(ValueError):
            parse_request(["reader.py"])

    def test_strict_scalars_and_unknown_fields_are_rejected(self) -> None:
        for payload in (
            {
                "command": "pixel",
                "source": "/tmp/source",
                "row": True,
                "column": 0,
                "scaling": "power",
                "peak": 0,
            },
            {"command": "render", "source": "/tmp/source", "surprise": 1},
            {
                "command": "region",
                "source": "/tmp/source",
                "scaling": "power",
                "peak": 0,
                "polygon": [{"row": False, "column": 0}] * 3,
            },
        ):
            with self.assertRaises(ValidationError):
                REQUESTS.validate_python(payload)
        with self.assertRaises(ValidationError):
            CropPayload.model_validate(
                {
                    "left": 0.5,
                    "top": 0,
                    "width": 1,
                    "height": 1,
                    "sourceWidth": 2,
                    "sourceHeight": 2,
                }
            )
        with self.assertRaises(ValidationError):
            NumericalExportPayload.model_validate({"peakPower": float("inf")})

    def test_color_scale_bounds_and_palette_limits(self) -> None:
        valid = {"minimum": 0, "maximum": 10, "colors": ["#000000", "#ffffff"]}
        self.assertEqual(
            ColorScalePayload.model_validate(valid).model_dump(), valid
        )
        for changes in (
            {"minimum": True},
            {"maximum": 0},
            {"colors": ["red", "blue"]},
            {"colors": ["#ffffff"]},
            {"maximum": float("nan")},
        ):
            with self.assertRaises(ValidationError):
                ColorScalePayload.model_validate({**valid, **changes})

    def test_provider_identity_is_validated_but_plugin_capabilities_are_preserved(
        self,
    ) -> None:
        valid = {
            "apiVersion": 1,
            "id": "example.reader",
            "name": "Example",
            "main": "index.js",
            "extensions": ["example"],
            "parameters": {"python": "auto"},
        }
        self.assertEqual(
            ProviderManifest.model_validate(valid).model_dump()["parameters"],
            valid["parameters"],
        )
        for changes in (
            {"apiVersion": True},
            {"apiVersion": 2},
            {"extensions": "example"},
            {"id": ""},
        ):
            with self.assertRaises(ValidationError):
                ProviderManifest.model_validate({**valid, **changes})

    def test_reader_settings_reject_duplicates_and_invalid_bounds(self) -> None:
        from reader import worker_arguments

        for args in (
            ("--tiff-band", "0"),
            ("--max-tiff-pixels", "-1"),
            ("--tiff-band", "1", "--tiff-band", "2"),
        ):
            with self.assertRaises(ValueError):
                worker_arguments(["reader.py", "/tmp/source", *args])

    def test_import_descriptor_geometry_and_inspection_fields(self) -> None:
        value = {
            "kind": "nova-data-import-v1",
            "source": str(ROOT / "data.npy"),
            "format": "npy",
            "dataset": "",
            "shape": [3, 4],
            "rowAxis": 0,
            "columnAxis": 1,
            "indices": [0, 0],
            "dtype": "float32",
            "byteOrder": "little",
            "offset": 0,
            "delimiter": "auto",
            "headerRows": 0,
            "csvLayout": "matrix",
            "valueColumn": 0,
            "xColumn": -1,
            "rowLabel": "Row",
            "columnLabel": "Column",
        }
        self.assertEqual(
            ImportConfiguration.model_validate(value).shape, [3, 4]
        )
        for changes in (
            {"shape": [True, 4]},
            {"indices": [3, 0]},
            {"columnAxis": 0},
            {"source": "relative.npy"},
            {"rowSpacing": 0},
            {"extra": 1},
        ):
            with self.assertRaises(ValidationError):
                ImportConfiguration.model_validate({**value, **changes})
        with self.assertRaises(ValidationError):
            InspectionOptions.model_validate({"headerRows": True})
        with self.assertRaises(ValidationError):
            InspectionOptions.model_validate({"unknown": 1})


if __name__ == "__main__":
    unittest.main()
