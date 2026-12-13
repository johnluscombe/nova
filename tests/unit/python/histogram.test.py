"""Run finite-value histogram tests without requiring a scientific image fixture."""

import pathlib
import sys
import unittest
import numpy as np
from scientific_test_support import NGA_ROOT

sys.path.insert(
    0,
    str(
        pathlib.Path(__file__).resolve().parents[3]
        / "src-electron/electron-assets/scientific/backend"
    ),
)
from ribbon.view.histogram import image_histogram


class HistogramTests(unittest.TestCase):
    def test_finite_counts_and_upper_endpoint(self) -> None:
        result = image_histogram(np.array([0.0, 0.0, 1.0, np.nan, np.inf]))
        self.assertEqual(sum(result["counts"]), 3)
        self.assertEqual(result["counts"][0], 2)
        self.assertEqual(result["counts"][-1], 1)
        self.assertEqual(len(result["edges"]), 257)

    def test_constant_empty_and_extreme_values(self) -> None:
        self.assertEqual(
            image_histogram(np.array([np.nan])), {"counts": [], "edges": []}
        )
        for values in (
            [5.0, 5.0],
            [np.finfo(float).max],
            [-np.finfo(float).max, np.finfo(float).max],
            [1.0, np.nextafter(1.0, 2.0)],
        ):
            result = image_histogram(np.array(values))
            self.assertEqual(sum(result["counts"]), len(values))
            self.assertTrue(
                all(a < b for a, b in zip(result["edges"], result["edges"][1:]))
            )
            self.assertTrue(all(np.isfinite(result["edges"])))


if __name__ == "__main__":
    unittest.main()
