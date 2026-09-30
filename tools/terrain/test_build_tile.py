"""Offline tests for the tile pipeline (no network)."""
import importlib.util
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


VALLEY = {"cols": 1024, "rows": 1024, "cell_m": 10.0, "provenance": {"epsg": 32611, "origin_easting": 717195.0, "origin_northing": 4029385.0}}
HAS_RASTERIO = importlib.util.find_spec("rasterio") is not None


class ReferencePointsTest(unittest.TestCase):
    def test_the_ring_spans_three_tiles_between_its_outermost_samples(self):
        self.assertEqual(bt.ring_half_m(VALLEY), 15340.0)

    # GDAL's transform, through rasterio: the tile builder's own dependency, absent where only these offline tests run.
    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_points_cover_the_ring_and_lie_near_the_tile(self):
        points = bt.reference_points(VALLEY)
        self.assertEqual((len(points), min(p["e"] for p in points), max(p["n"] for p in points)), (25, -10225.0, 20455.0))
        for p in points:
            self.assertAlmostEqual(p["lat"], 36.43, delta=0.2)
            self.assertAlmostEqual(p["lon"], -114.52, delta=0.2)

    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_the_fixture_names_the_libraries_that_computed_it(self):
        # Task 6 review M8: another PROJ can move the last digits, so the fixture records the versions.
        self.assertEqual(sorted(bt.reference_versions()), ["gdal", "proj", "rasterio"])


class ContextFrameTest(unittest.TestCase):
    def test_three_tiles_wide_centred_on_the_tile_in_40_m_cells(self):
        f = bt.context_frame(VALLEY)
        self.assertEqual(f["x1"] - f["x0"], bt.CONTEXT_SIZE * bt.CONTEXT_CELL_M)
        self.assertEqual(f["x1"] - f["x0"], 30720.0)
        # Centred on the tile's pixel frame, whose south-west edge is 5 m before sample (0, 0).
        self.assertEqual((f["x0"] + f["x1"]) / 2.0, 717195.0 - 5.0 + 5120.0)
        # Sample (0, 0) lies at ENU -10,225 m: the ring's outermost samples, as the web expects.
        self.assertEqual((f["x0"] + 20.0 - 717195.0, f["y0"] + 20.0 - 4029385.0), (-10225.0, -10225.0))

    def test_the_request_is_pinned(self):
        # CD3: the one request the committed context.u16 came from, recorded beside it in context.json.
        self.assertEqual(bt.dem_params(bt.context_frame(VALLEY), bt.CONTEXT_SIZE), {
            "bbox": "706950.0,4019140.0,737670.0,4049860.0",
            "bboxSR": 32611,
            "imageSR": 32611,
            "size": "768,768",
            "format": "tiff",
            "pixelType": "F32",
            "interpolation": "RSP_BilinearInterpolation",
            "f": "image",
        })


class BuildContextTest(unittest.TestCase):
    def test_writes_the_heights_and_a_header_that_places_and_checksums_them(self):
        import hashlib
        import json
        import tempfile
        from pathlib import Path
        from unittest import mock

        heights = 600.0 + np.arange(bt.CONTEXT_SIZE * bt.CONTEXT_SIZE, dtype=np.float64).reshape(bt.CONTEXT_SIZE, bt.CONTEXT_SIZE) % 700.0
        with tempfile.TemporaryDirectory() as tmp:
            tile_json = Path(tmp) / "tile.json"
            tile_json.write_text(json.dumps(VALLEY), encoding="utf-8")
            with mock.patch.object(bt, "fetch_dem", return_value=heights) as fetch:
                result = bt.build_context(tile_json)
            fetch.assert_called_once_with(bt.context_frame(VALLEY), bt.CONTEXT_SIZE)
            blob = (Path(tmp) / "context.u16").read_bytes()
            header = json.loads((Path(tmp) / "context.json").read_text(encoding="utf-8"))
        self.assertEqual((result["bytes"], len(blob)), (768 * 768 * 2, 768 * 768 * 2))
        self.assertEqual((header["format"], header["cols"], header["rows"], header["cell_m"], header["heights"]), ("skein-context-v1", 768, 768, 40.0, "context.u16"))
        self.assertEqual((header["origin_e"], header["origin_n"], header["height_offset_m"]), (-10225.0, -10225.0, 600.0))
        source = header["provenance"]["source"]
        self.assertEqual((source["url"], source["params"]), (bt.DEM_URL, bt.dem_params(bt.context_frame(VALLEY), bt.CONTEXT_SIZE)))
        self.assertEqual(header["provenance"]["sha256"], hashlib.sha256(blob).hexdigest())
        self.assertNotIn("context", json.dumps(VALLEY))


class CommittedContextTest(unittest.TestCase):
    def test_the_committed_ring_is_the_one_its_header_records(self):
        import hashlib
        import json
        from pathlib import Path

        tile = Path(__file__).resolve().parents[2] / "scenarios" / "tiles" / "valley-of-fire"
        header = json.loads((tile / "context.json").read_text(encoding="utf-8"))
        blob = (tile / "context.u16").read_bytes()
        self.assertEqual(hashlib.sha256(blob).hexdigest(), header["provenance"]["sha256"])
        self.assertEqual(len(blob), header["cols"] * header["rows"] * 2)
        frame = bt.context_frame(json.loads((tile / "tile.json").read_text(encoding="utf-8")))
        self.assertEqual(header["provenance"]["source"]["params"], bt.dem_params(frame, bt.CONTEXT_SIZE))


if __name__ == "__main__":
    unittest.main()
