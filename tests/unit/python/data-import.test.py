"""Common importer discovery, precision, plane mapping, coordinates, and safe reads."""

import json
import runpy
import sys
import tempfile
import unittest
from pathlib import Path
import h5py
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0, str(ROOT / "src-electron/electron-assets/scientific/backend")
)
sys.path.insert(0, str(ROOT / "src-electron/electron-assets/plugins"))
import readers.registry as registry
from raster.backend.data_import.reader import ArrayReader, preview_source
from raster.backend.data_import.sources import inspect_source
from readers.registry import set_provider_directory
from ribbon.data.export_numerical import export_numerical
from ribbon.image.add_image import render
from ribbon.view.pixel_values import pixel_image

write_examples = runpy.run_path(
    str(ROOT / "examples/data/numeric/generate-numeric.py")
)["write_examples"]


def configuration(
    file: str | Path,
    dataset: str = "",
    shape: list[int] | None = None,
    **overrides: object,
) -> dict[str, object]:
    """Create a complete reproducible interpretation for backend test fixtures."""
    found = inspect_source(str(file))
    item = next(
        (item for item in found["datasets"] if item["name"] == dataset), None
    ) or next((item for item in found["datasets"] if item["supported"]), None)
    shape = shape if shape is not None else item["shape"] if item else [4, 6]
    value = dict(
        kind="nova-data-import-v1",
        source=str(file),
        format=found["format"],
        dataset=dataset or (item["name"] if item else ""),
        shape=shape,
        rowAxis=len(shape) - 2 if len(shape) > 1 else -1,
        columnAxis=len(shape) - 1 if shape else -1,
        indices=[0] * len(shape),
        dtype="float32",
        byteOrder="little",
        offset=0,
        delimiter="auto",
        headerRows=0,
        csvLayout="matrix",
        valueColumn=0,
        xColumn=-1,
        rowCoordinates="",
        columnCoordinates="",
        rowLabel="Row",
        columnLabel="Column",
        rowUnit="pixel",
        columnUnit="pixel",
        rowOrigin=0,
        columnOrigin=0,
        rowSpacing=1,
        columnSpacing=1,
    )
    value.update(found["defaults"])
    value.update(shape=shape)
    value.update(overrides)
    return value


class DataImportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary = tempfile.TemporaryDirectory()
        self.directory = write_examples(self.temporary.name)
        set_provider_directory(
            str(ROOT / "src-electron/electron-assets/plugins/raster")
        )

    def tearDown(self) -> None:
        registry._provider_directory = None
        self.temporary.cleanup()

    def test_numpy_discovery_complex_slices_and_numeric_export(self) -> None:
        config = configuration(
            self.directory / "arrays.npz",
            "values",
            columnCoordinates="x",
            columnUnit="s",
        )
        reader = ArrayReader(config)
        try:
            np.testing.assert_array_equal(
                reader.read(slice(1, 3), slice(2, 5)),
                [[8, 9, 10], [14, 15, 16]],
            )
            self.assertEqual(
                reader.axes()["column"]["values"], [0, 0.5, 1, 1.5, 2, 2.5]
            )
        finally:
            reader.close()
        config = configuration(self.directory / "complex-cube.npy")
        config["indices"][0] = 1
        reader = ArrayReader(config, 2)
        try:
            self.assertEqual(
                reader.read(slice(2, 3), slice(3, 4))[0, 0], 115 + 2j
            )
            self.assertEqual(reader.output_info()["rasterBandCount"], 2)
        finally:
            reader.close()
        descriptor = self.directory / "source.novaarray"
        descriptor.write_text(json.dumps(config))
        rendered = render(str(descriptor), "real")
        self.assertIn("imaginary", rendered["scalingOptions"])
        self.assertFalse(rendered["supportsNativeSave"])
        self.assertEqual(rendered["sourceConfiguration"], config)
        self.assertEqual(
            pixel_image(str(descriptor), 2, 3, "imaginary")["value"], 2
        )
        output = self.directory / "export.npz"
        export_numerical(str(descriptor), output, {"scaling": "real"})
        with np.load(output) as data:
            self.assertEqual(data["values"][2, 3], 15)

    def test_raw_offset_byte_order_interleave_and_bounds(self) -> None:
        config = configuration(
            self.directory / "big-endian.bin",
            shape=[4, 6],
            dtype="int16",
            byteOrder="big",
            offset=16,
        )
        reader = ArrayReader(config)
        try:
            self.assertEqual(reader.read(slice(2, 3), slice(3, 4))[0, 0], 15)
        finally:
            reader.close()
        config = configuration(
            self.directory / "bip.raw",
            shape=[4, 6, 2],
            rowAxis=0,
            columnAxis=1,
            dtype="float32",
        )
        reader = ArrayReader(config, 2)
        try:
            self.assertEqual(reader.read(slice(2, 3), slice(3, 4))[0, 0], 115)
        finally:
            reader.close()
        config["offset"] = 1
        with self.assertRaisesRegex(ValueError, "bytes"):
            ArrayReader(config)
        config["indices"][0] = 100
        with self.assertRaisesRegex(ValueError, "slice index"):
            ArrayReader(config)

    def test_matlab_versions_and_hdf5_axis_mapping(self) -> None:
        for file, dataset in (
            ("classic.mat", "matrix"),
            ("v4.mat", "matrix"),
            ("v73.mat", "/matrix"),
        ):
            with self.subTest(file=file):
                config = configuration(self.directory / file, dataset)
                self.assertEqual(config["shape"], [4, 6])
                self.assertEqual(preview_source(config)["values"][2][3], 15)
        config = configuration(self.directory / "v73.mat", "/complex_matrix")
        reader = ArrayReader(config)
        try:
            self.assertEqual(reader.sample_kind, "complex")
            self.assertEqual(
                reader.read(slice(2, 3), slice(3, 4))[0, 0], 15 + 2j
            )
        finally:
            reader.close()
        config = configuration(
            self.directory / "datasets.h5",
            "/science/cube",
            rowAxis=2,
            columnAxis=1,
        )
        reader = ArrayReader(config, 2)
        try:
            self.assertEqual(reader.get_data_size_as_tuple(), ((6, 4),))
            self.assertEqual(reader.read(slice(3, 4), slice(2, 3))[0, 0], 115)
        finally:
            reader.close()

    def test_csv_matrix_columns_coordinates_and_missing_samples(self) -> None:
        config = configuration(self.directory / "matrix.csv")
        self.assertEqual(preview_source(config)["values"][2][3], 15)
        source = self.directory / "columns.csv"
        found = inspect_source(str(source))
        self.assertEqual(found["defaults"]["headerRows"], 1)
        config = configuration(
            source,
            shape=[4],
            rowAxis=-1,
            columnAxis=0,
            csvLayout="columns",
            valueColumn=1,
            xColumn=0,
        )
        reader = ArrayReader(config)
        try:
            self.assertEqual(
                reader.read(slice(0, 1), slice(0, 4)).tolist(),
                [[10, 11, 13, 17]],
            )
            self.assertEqual(
                reader.axes()["column"]["values"], [0, 0.25, 0.8, 1.5]
            )
        finally:
            reader.close()
        source.write_text("1,,3\n4,5,6\n")
        config = configuration(source)
        self.assertIsNone(preview_source(config)["values"][0][1])

    def test_complex_csv_parser_and_selected_dataset_metadata(self) -> None:
        source = self.directory / "complex.csv"
        inspected = inspect_source(str(source), {"dtype": "complex128"})
        self.assertEqual(inspected["defaults"]["dtype"], "complex128")
        config = configuration(
            self.directory / "matrix.csv",
            source=str(source),
            dtype="complex128",
        )
        reader = ArrayReader(config)
        try:
            self.assertEqual(
                reader.read(slice(2, 3), slice(3, 4))[0, 0], 15 + 2j
            )
        finally:
            reader.close()
        from raster.backend.data_import.reader import raw_metadata

        config = configuration(self.directory / "datasets.h5", "/science/cube")
        descriptor = self.directory / "metadata.novaarray"
        descriptor.write_text(json.dumps(config))
        data = json.loads(raw_metadata(str(descriptor))["content"])
        self.assertEqual(
            data["dataset_attributes"]["units"], "uncalibrated samples"
        )

    def test_csv_can_select_numeric_values_while_ignoring_text_columns(
        self,
    ) -> None:
        source = self.directory / "mixed.csv"
        source.write_text("label,value\nfirst,2\nsecond,3\n")
        inspected = inspect_source(str(source))
        self.assertEqual(inspected["columns"], ["label", "value"])
        config = configuration(
            source,
            shape=[2],
            rowAxis=-1,
            columnAxis=0,
            csvLayout="columns",
            valueColumn=1,
        )
        self.assertEqual(preview_source(config)["values"], [[2, 3]])

    def test_declared_npz_size_is_checked_before_allocation(self) -> None:
        import io
        import zipfile

        stream = io.BytesIO()
        np.lib.format.write_array_header_1_0(
            stream,
            {
                "descr": "<f8",
                "fortran_order": False,
                "shape": (100000000, 100000000),
            },
        )
        source = self.directory / "oversized.npz"
        with zipfile.ZipFile(source, "w") as archive:
            archive.writestr("array.npy", stream.getvalue())
        self.assertFalse(
            inspect_source(str(source))["datasets"][0]["supported"]
        )
        config = configuration(source, "array")
        with self.assertRaisesRegex(ValueError, "memory limit"):
            ArrayReader(config)

    def test_object_arrays_external_links_shape_changes_and_unsafe_integers(
        self,
    ) -> None:
        source = self.directory / "objects.npz"
        np.savez(source, unsafe=np.array([{"unsafe": True}], dtype=object))
        self.assertFalse(
            inspect_source(str(source))["datasets"][0]["supported"]
        )
        config = configuration(self.directory / "matrix.npy")
        config["shape"] = [2, 12]
        with self.assertRaisesRegex(ValueError, "dimensions changed"):
            ArrayReader(config)
        source = self.directory / "links.h5"
        with h5py.File(source, "w") as handle:
            handle["external"] = h5py.ExternalLink(
                str(self.directory / "datasets.h5"), "/science/cube"
            )
        config = configuration(source, dataset="/external", shape=[2, 4, 6])
        with self.assertRaisesRegex(ValueError, "external and soft"):
            ArrayReader(config)
        source = self.directory / "large.npy"
        np.save(source, np.array([[2**63 - 1]], dtype="int64"))
        config = configuration(source)
        reader = ArrayReader(config)
        try:
            with self.assertRaisesRegex(ValueError, r"2\^53"):
                reader.read(slice(0, 1), slice(0, 1))
        finally:
            reader.close()


if __name__ == "__main__":
    unittest.main()
