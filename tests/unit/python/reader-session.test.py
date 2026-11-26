"""Reader ownership and borrowed analysis state across successful and failing requests."""

from __future__ import annotations

# Support standalone tests and runpy-based fixture generation.
import sys as _test_sys
from pathlib import Path as _TestPath

_test_sys.path.insert(0, str(_TestPath(__file__).resolve().parent))
import scientific_test_setup  # Explicitly opt in to repository optional readers.

import io
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(
    0,
    str(ROOT / "src-electron/electron-assets/scientific/backend"),
)

from enums import ReaderType
from reader_session import ReaderSession
from ribbon.analysis.polygon import RegionAnalysis, region_grid, region_image
from source_context import SourceContext


class FakeReader:
    """A decoder without context-manager methods, backed by a closeable handle."""

    reader_type = ReaderType.TIFF

    def __init__(self) -> None:
        """Prepare source samples and a file-like handle for ownership assertions."""
        self.file = io.BytesIO(b"source")
        self.close_count = 0
        self.samples = np.arange(1, 7, dtype=np.float64).reshape(2, 3)

    def get_data_size_as_tuple(self) -> tuple[tuple[int, int], ...]:
        """Return the source shape independently of any analysis context."""
        return (self.samples.shape,)

    def read(
        self, rows: slice, columns: slice, index: int = 0, squeeze: bool = False
    ) -> np.ndarray:
        """Read source samples while the borrowed handle is open.

        Args:
            rows: Original source row slice.
            columns: Original source column slice.
            index: Unused first-image selection matching the reader protocol.
            squeeze: Whether to remove singleton dimensions.
        """
        if self.file.closed:
            raise ValueError("Source is closed")
        values = self.samples[rows, columns]
        return values.squeeze() if squeeze else values

    def close(self) -> None:
        """Count and release the owned handle."""
        self.close_count += 1
        self.file.close()


class ReaderSessionTests(unittest.TestCase):
    def test_open_is_lazy_and_success_closes_exactly_once(self) -> None:
        reader = FakeReader()
        opener = Mock(return_value=reader)
        session = ReaderSession("source", opener)
        opener.assert_not_called()
        with session as borrowed:
            self.assertIs(borrowed, reader)
            self.assertFalse(reader.file.closed)
        opener.assert_called_once_with("source")
        session.close()
        self.assertEqual(reader.close_count, 1)
        self.assertTrue(reader.file.closed)

    def test_body_failure_is_not_suppressed_and_reader_closes(self) -> None:
        reader = FakeReader()
        failure = ValueError("analysis failed")
        with self.assertRaises(ValueError) as raised:
            with ReaderSession("source", Mock(return_value=reader)):
                raise failure
        self.assertIs(raised.exception, failure)
        self.assertEqual(reader.close_count, 1)

    def test_failed_open_can_be_retried_without_closing_an_unowned_handle(
        self,
    ) -> None:
        reader = FakeReader()
        opener = Mock(side_effect=[OSError("missing source"), reader])
        session = ReaderSession("source", opener)
        with self.assertRaisesRegex(OSError, "missing source"):
            with session:
                self.fail("The context body must not run when opening fails")
        session.close()
        with session as borrowed:
            self.assertIs(borrowed, reader)
        self.assertEqual(reader.close_count, 1)

    def test_overlapping_entry_is_rejected_without_losing_the_original_reader(
        self,
    ) -> None:
        reader = FakeReader()
        opener = Mock(return_value=reader)
        session = ReaderSession("source", opener)
        with session:
            with self.assertRaisesRegex(RuntimeError, "already open"):
                with session:
                    self.fail("Nested entry must not replace the owned source")
            self.assertFalse(reader.file.closed)
        opener.assert_called_once()
        self.assertEqual(reader.close_count, 1)

    def test_region_analysis_borrows_source_and_preserves_result_schema(
        self,
    ) -> None:
        reader = FakeReader()
        vertices = [
            dict(row=0, column=0),
            dict(row=0, column=3),
            dict(row=2, column=3),
            dict(row=2, column=0),
        ]
        with ReaderSession("source", Mock(return_value=reader)) as borrowed:
            source = SourceContext.from_reader(borrowed)
            grid = region_grid(vertices, source.width, source.height)
            self.assertEqual(
                (grid.top, grid.bottom, grid.left, grid.right, grid.step),
                (0, 2, 0, 3, 1),
            )
            result = RegionAnalysis(
                source, vertices, grid, "amplitude", 0
            ).statistics()
            self.assertEqual(result["sampleCount"], 6)
            self.assertFalse(result["sampled"])
            self.assertEqual(result["statistics"]["100th percentile"], 6)
            self.assertEqual(reader.close_count, 0)
        self.assertEqual(reader.close_count, 1)

    def test_region_validation_failure_still_closes_the_factory_reader(
        self,
    ) -> None:
        reader = FakeReader()
        with patch("readers.open_image_reader", return_value=reader):
            with self.assertRaisesRegex(ValueError, "vertices"):
                region_image("source", [])
        self.assertEqual(reader.close_count, 1)

    def test_region_read_failure_still_closes_the_factory_reader(self) -> None:
        reader = FakeReader()
        vertices = [
            dict(row=0, column=0),
            dict(row=0, column=3),
            dict(row=2, column=0),
        ]
        with (
            patch("readers.open_image_reader", return_value=reader),
            patch.object(reader, "read", side_effect=OSError("decode failed")),
        ):
            with self.assertRaisesRegex(OSError, "decode failed"):
                region_image("source", vertices)
        self.assertEqual(reader.close_count, 1)


if __name__ == "__main__":
    unittest.main()
