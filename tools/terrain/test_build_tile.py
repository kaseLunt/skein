"""Offline tests for the tile pipeline (no network)."""
import math
import unittest

import numpy as np

import build_tile as bt


class QuantizeTest(unittest.TestCase):
    def test_round_trip_within_half_a_step(self):
        rng = np.random.default_rng(1)
        heights = rng.uniform(500.0, 1400.0, size=(8, 8))
        offset, blob = bt.quantize(heights)
        q = np.frombuffer(blob, dtype="<u2").reshape(8, 8)
        back = offset + q.astype(np.float64) * bt.HEIGHT_SCALE_M
        self.assertLessEqual(float(np.abs(back - heights).max()), bt.HEIGHT_SCALE_M / 2 + 1e-9)
        self.assertEqual(offset, math.floor(float(heights.min())))


class ClipTest(unittest.TestCase):
    def test_clips_a_crossing_polyline(self):
        runs = bt.clip_polyline([(-10.0, 5.0), (5.0, 5.0), (5.0, 20.0)], 10.0, 10.0)
        self.assertEqual(len(runs), 1)
        run = runs[0]
        self.assertAlmostEqual(run[0][0], 0.0)
        self.assertAlmostEqual(run[-1][1], 10.0)

    def test_drops_a_polyline_outside_the_box(self):
        self.assertEqual(bt.clip_polyline([(20.0, 20.0), (30.0, 30.0)], 10.0, 10.0), [])

    def test_splits_a_polyline_that_leaves_and_returns(self):
        runs = bt.clip_polyline([(2.0, 2.0), (2.0, 15.0), (8.0, 15.0), (8.0, 2.0)], 10.0, 10.0)
        self.assertEqual(len(runs), 2)


class GraphTest(unittest.TestCase):
    def test_snaps_shared_endpoints_and_drops_small_components(self):
        polylines = [
            ("local", [(0.0, 0.0), (800.0, 0.0)]),
            ("local", [(800.3, 0.2), (800.0, 800.0)]),  # shares an endpoint within 1 m
            ("trail", [(5000.0, 5000.0), (5200.0, 5000.0)]),  # isolated, 200 m
        ]
        g = bt.build_graph(polylines)
        self.assertEqual(g["format"], "skein-roads-v1")
        self.assertEqual(len(g["edges"]), 2)
        self.assertEqual(len(g["nodes"]), 3)
        a, b = g["edges"]
        self.assertIn(a["b"], (b["a"], b["b"]))
        for edge in g["edges"]:
            self.assertEqual(edge["points"][0], g["nodes"][edge["a"]])
            self.assertEqual(edge["points"][-1], g["nodes"][edge["b"]])

    def test_duplicate_edges_are_removed(self):
        line = [(0.0, 0.0), (1500.0, 0.0)]
        g = bt.build_graph([("primary", line), ("primary", list(line))])
        self.assertEqual(len(g["edges"]), 1)


class HillshadeTest(unittest.TestCase):
    def test_shape_and_range(self):
        heights = np.fromfunction(lambda r, c: 10.0 * np.sin(c / 5.0), (32, 32))
        shade = bt.hillshade(heights)
        self.assertEqual(shade.shape, (32, 32))
        self.assertEqual(shade.dtype, np.uint8)
        self.assertGreater(int(shade.max()), int(shade.min()))


if __name__ == "__main__":
    unittest.main()
