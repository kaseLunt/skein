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


SCENES = [{"name": f"m_361143{k}_{q}_11_060_20220612", "acquired": "2022-06-12", "agency": "USDA", "resolution_m": 0.6}
          for k, q in (("6", "ne"), ("6", "nw"), ("6", "se"), ("6", "sw"), ("7", "nw"), ("7", "sw"))]


def geotiff(bands: np.ndarray, nodata=None, mask=None) -> bytes:
    """An in-memory GeoTIFF as the export returns one: `bands` (count, rows, cols) over the south-west quadrant at 2.5 m,
    north edge first, with a nodata value or an internal mask when given."""
    import rasterio
    from rasterio.io import MemoryFile
    from rasterio.transform import Affine

    sw, px = bt.imagery_frames(VALLEY)[0], bt.IMAGERY_M_PER_PX
    with rasterio.Env(GDAL_TIFF_INTERNAL_MASK=True):
        with MemoryFile() as mem:
            with mem.open(driver="GTiff", width=bands.shape[2], height=bands.shape[1], count=bands.shape[0], dtype="uint8", nodata=nodata,
                          crs=f"EPSG:{sw['epsg']}", transform=Affine(px, 0.0, sw["x0"], 0.0, -px, sw["y1"])) as dst:
                dst.write(bands)
                if mask is not None:
                    dst.write_mask(mask)
            return mem.read()


def decode(path) -> np.ndarray:
    """A committed JPEG's one band, as GDAL decodes it."""
    import warnings

    import rasterio
    from rasterio.errors import NotGeoreferencedWarning

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with rasterio.open(path) as ds:
            return ds.read(1)


class ImageryFrameTest(unittest.TestCase):
    def test_four_quadrants_tile_the_pixel_frame_at_2_5_m(self):
        frames = bt.imagery_frames(VALLEY)
        self.assertEqual([(f["quad"], f["qx"], f["qy"]) for f in frames], [("sw", 0, 0), ("se", 1, 0), ("nw", 0, 1), ("ne", 1, 1)])
        # The tile's pixel frame: 5 m before sample (0, 0), 10,240 m a side, as the context ring's frame starts.
        self.assertEqual((frames[0]["x0"], frames[0]["y0"], frames[3]["x1"], frames[3]["y1"]), (717190.0, 4029380.0, 727430.0, 4039620.0))
        for f in frames:
            self.assertEqual((f["x1"] - f["x0"], f["y1"] - f["y0"]), (5120.0, 5120.0))
        self.assertEqual(5120.0 / bt.IMAGERY_PX, bt.IMAGERY_M_PER_PX)

    def test_the_vertical_axis_follows_the_rows(self):
        frames = bt.imagery_frames({**VALLEY, "rows": 512})
        self.assertEqual((frames[3]["x1"] - frames[0]["x0"], frames[3]["y1"] - frames[0]["y0"]), (10240.0, 5120.0))

    def test_the_export_request_is_pinned(self):
        self.assertEqual(bt.naip_params(bt.imagery_frames(VALLEY)[0]), {
            "bbox": "717190.0,4029380.0,722310.0,4034500.0", "bboxSR": 32611, "imageSR": 32611, "size": "2048,2048",
            "format": "tiff", "pixelType": "U8", "bandIds": "0,1,2", "interpolation": "RSP_BilinearInterpolation",
            "mosaicRule": '{"where":"Year = 2022 AND Category = 1"}', "f": "image",
        })

    def test_the_scene_query_is_pinned_over_the_whole_tile(self):
        p = bt.scene_params(VALLEY)
        self.assertEqual((p["where"], p["geometry"], p["inSR"], p["outFields"], p["orderByFields"], p["f"]),
                         ("Year = 2022 AND Category = 1", "717190.0,4029380.0,727430.0,4039620.0", 32611, "Name,acquisition_date,agency,resolution_value", "Name", "json"))


class LumaToneTest(unittest.TestCase):
    def test_rec_709_luma_of_the_three_bands_rounded_to_a_byte(self):
        rgb = np.zeros((3, 1, 4), dtype=np.uint8)
        rgb[0, 0, 0], rgb[1, 0, 1], rgb[2, 0, 2] = 255, 255, 255
        rgb[:, 0, 3] = 200
        y = bt.luma(rgb)
        self.assertEqual((y.dtype, y.tolist()), (np.dtype(np.uint8), [[54, 182, 18, 200]]))

    def test_luma_rounds_to_the_nearest_byte_never_down(self):
        # 0.7152 and 236.589: truncation would give 0 and 236.
        rgb = np.zeros((3, 1, 2), dtype=np.uint8)
        rgb[1, 0, 0] = 1
        rgb[0, 0, 1], rgb[1, 0, 1] = 255, 255
        self.assertEqual(bt.luma(rgb).tolist(), [[1, 237]])

    def test_the_tone_spans_the_mosaics_middle_99_percent_with_the_gamma(self):
        # 0..199 and 56..255 across two tiles, both tails inside the data: the 0.5th percentile falls between the 2nd and
        # 3rd smallest values (1.995) and the 99.5th between the 3rd and 2nd largest (253.005); a 99th would give 251.01.
        a = np.arange(200, dtype=np.uint8).reshape(10, 20)
        b = np.arange(56, 256, dtype=np.uint8).reshape(10, 20)
        t = bt.tone_of([a, b])
        self.assertEqual(t["gamma"], 1.5)
        self.assertAlmostEqual(t["lo"], 1.995, places=9)
        self.assertAlmostEqual(t["hi"], 253.005, places=9)


class QualityTest(unittest.TestCase):
    def test_the_highest_quality_whose_four_tiles_fit_the_target(self):
        grays = [np.zeros((2, 2), np.uint8)] * 4
        quality, blobs = bt.pick_quality(grays, 1_500_000, lambda g, q: b"x" * (q * 5000))
        self.assertEqual((quality, sum(len(b) for b in blobs)), (75, 1_500_000))

    def test_no_quality_that_fits_is_an_error(self):
        with self.assertRaises(RuntimeError):
            bt.pick_quality([np.zeros((2, 2), np.uint8)] * 4, 10, lambda g, q: b"x" * 100)

    def test_the_search_runs_from_95_down_to_30_and_no_further(self):
        grays = [np.zeros((2, 2), np.uint8)] * 4
        self.assertEqual(bt.pick_quality(grays, 4, lambda g, q: b"x")[0], 95)  # every quality fits: the first one tried
        self.assertEqual(bt.pick_quality(grays, 4, lambda g, q: b"x" if q <= 30 else b"xx")[0], 30)
        tried = []

        def only_29_fits(g, q):
            tried.append(q)
            return b"x" if q <= 29 else b"xx"

        with self.assertRaises(RuntimeError):
            bt.pick_quality(grays, 4, only_29_fits)
        self.assertEqual(tried[::4], list(range(95, 29, -1)))

    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_a_written_jpeg_is_one_gray_component_at_its_size(self):
        self.assertEqual(bt.jpeg_frame(bt.encode_jpeg(np.full((64, 32), 128, np.uint8), 73)), {"components": 1, "width": 32, "height": 64})

    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_the_quality_reaches_the_encoder(self):
        noise = np.random.default_rng(3).integers(0, 256, (256, 256), dtype=np.uint8)
        self.assertGreater(len(bt.encode_jpeg(noise, 90)), len(bt.encode_jpeg(noise, 50)))

    def test_the_frame_check_reads_a_color_jpegs_three_components_past_its_other_segments(self):
        # A three-component JPEG must never pass the gray check (OD40's key mutant). SOI, a 16-byte APP0 to step over,
        # then SOF0: 8 bits, 64 rows, 32 columns, three components; without a frame header there is no frame.
        app0 = b"\xff\xe0\x00\x10" + b"JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
        sof0 = b"\xff\xc0\x00\x11\x08\x00\x40\x00\x20\x03" + b"\x01\x22\x00\x02\x11\x01\x03\x11\x01"
        self.assertEqual(bt.jpeg_frame(b"\xff\xd8" + app0 + sof0), {"components": 3, "width": 32, "height": 64})
        self.assertIsNone(bt.jpeg_frame(b"\xff\xd8" + app0))
        # Without the start-of-image marker it is no JPEG, whatever segments follow.
        self.assertIsNone(bt.jpeg_frame(b"\x00\x00" + app0 + sof0))


class FetchRetryTest(unittest.TestCase):
    def test_a_5xx_is_tried_again_and_the_last_failure_raises_but_a_404_does_not_wait(self):
        import urllib.error
        from unittest import mock

        bad = urllib.error.HTTPError("u", 502, "Bad Gateway", {}, None)
        gone = urllib.error.HTTPError("u", 404, "Not Found", {}, None)
        with mock.patch.object(bt, "fetch", side_effect=[bad, bad, b"ok"]) as f, mock.patch.object(bt.time, "sleep") as s:
            self.assertEqual(bt.fetch_retry("u", {}, tries=4, wait_s=5.0), b"ok")
        self.assertEqual((f.call_count, [c.args[0] for c in s.call_args_list]), (3, [5.0, 10.0]))
        with mock.patch.object(bt, "fetch", side_effect=[bad] * 4), mock.patch.object(bt.time, "sleep"):
            with self.assertRaises(urllib.error.HTTPError):
                bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
        with mock.patch.object(bt, "fetch", side_effect=[gone]) as f, mock.patch.object(bt.time, "sleep") as s:
            with self.assertRaises(urllib.error.HTTPError):
                bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
        self.assertEqual((f.call_count, s.call_count), (1, 0))

    def test_every_5xx_from_500_is_a_server_error_and_every_4xx_a_client_one(self):
        import urllib.error
        from unittest import mock

        e500 = urllib.error.HTTPError("u", 500, "Internal Server Error", {}, None)
        e503 = urllib.error.HTTPError("u", 503, "Service Unavailable", {}, None)
        with mock.patch.object(bt, "fetch", side_effect=[e500, e503, b"ok"]) as f, mock.patch.object(bt.time, "sleep"):
            self.assertEqual(bt.fetch_retry("u", {}, tries=4, wait_s=5.0), b"ok")
        self.assertEqual(f.call_count, 3)
        for code in (400, 499):
            with mock.patch.object(bt, "fetch", side_effect=[urllib.error.HTTPError("u", code, "", {}, None)]) as f, mock.patch.object(bt.time, "sleep"):
                with self.assertRaises(urllib.error.HTTPError):
                    bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
            self.assertEqual(f.call_count, 1, code)

    def test_a_dropped_or_timed_out_connection_is_tried_again_within_the_same_bound(self):
        import http.client
        import urllib.error
        from unittest import mock

        for make in (lambda: urllib.error.URLError("connection refused"), ConnectionResetError, TimeoutError,
                     lambda: http.client.IncompleteRead(b"partial")):
            error = make()
            with self.subTest(error=type(error).__name__):
                with mock.patch.object(bt, "fetch", side_effect=[error, b"ok"]) as f, mock.patch.object(bt.time, "sleep") as s:
                    self.assertEqual(bt.fetch_retry("u", {}, tries=4, wait_s=5.0), b"ok")
                self.assertEqual((f.call_count, [c.args[0] for c in s.call_args_list]), (2, [5.0]))
                with mock.patch.object(bt, "fetch", side_effect=[make() for _ in range(4)]) as f, mock.patch.object(bt.time, "sleep"):
                    with self.assertRaises(type(error)):
                        bt.fetch_retry("u", {}, tries=4, wait_s=5.0)
                self.assertEqual(f.call_count, 4)


@unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
class FetchRgbTest(unittest.TestCase):
    def setUp(self):
        n = bt.IMAGERY_PX
        # Each row its own values, never 0: the export's row 0, its north edge, must come back first.
        rows = 1 + np.arange(n) % 250
        self.src = np.ascontiguousarray(np.broadcast_to(rows[None, :, None] + np.arange(3)[:, None, None], (3, n, n))).astype(np.uint8)
        self.frame = bt.imagery_frames(VALLEY)[0]

    def fetch_rgb(self, data: bytes) -> np.ndarray:
        from unittest import mock

        with mock.patch.object(bt, "fetch_retry", return_value=data) as f:
            try:
                return bt.fetch_rgb(self.frame)
            finally:
                f.assert_called_once_with(bt.NAIP_URL + "/exportImage", bt.naip_params(self.frame))

    def test_the_bands_come_back_in_the_exports_row_order(self):
        rgb = self.fetch_rgb(geotiff(self.src))
        self.assertEqual((rgb.shape, rgb.dtype), ((3, bt.IMAGERY_PX, bt.IMAGERY_PX), np.dtype(np.uint8)))
        self.assertTrue(np.array_equal(rgb, self.src))

    def test_an_error_body_raises_and_names_the_quadrant(self):
        with self.assertRaisesRegex(RuntimeError, "NAIP returned an error for the sw quadrant"):
            self.fetch_rgb(b'{"error":{"code":400,"message":"Invalid bbox"}}')

    def test_missing_pixels_raise_whether_black_fill_nodata_or_masked(self):
        black = self.src.copy()
        black[:, :16, :16] = 0
        nodata = self.src.copy()
        nodata[:, :16, :16] = 7  # every band at the nodata value: an empty pixel, though 7 is no black fill
        mask = np.full(self.src.shape[1:], 255, np.uint8)
        mask[:16, :16] = 0
        for name, data in (("black fill", geotiff(black)), ("nodata", geotiff(nodata, nodata=7)), ("mask", geotiff(self.src, mask=mask))):
            with self.subTest(name):
                with self.assertRaisesRegex(RuntimeError, "left 256 pixels of the sw quadrant empty"):
                    self.fetch_rgb(data)


class SceneQueryTest(unittest.TestCase):
    def test_each_scenes_day_is_read_in_utc_from_the_catalog(self):
        import json
        from unittest import mock

        # 2022-06-12T02:30Z and 21:30Z: the UTC day on any machine, never a local evening before or morning after.
        doc = {"features": [{"attributes": {"Name": "m_a", "acquisition_date": 1655001000000, "agency": "USDA", "resolution_value": 0.6}},
                            {"attributes": {"Name": "m_b", "acquisition_date": 1655069400000, "agency": "USDA", "resolution_value": 0.6}}]}
        with mock.patch.object(bt, "fetch_retry", return_value=json.dumps(doc).encode()) as f:
            scenes = bt.scene_query(VALLEY)
        f.assert_called_once_with(bt.NAIP_URL + "/query", bt.scene_params(VALLEY))
        self.assertEqual(scenes, [{"name": "m_a", "acquired": "2022-06-12", "agency": "USDA", "resolution_m": 0.6},
                                  {"name": "m_b", "acquired": "2022-06-12", "agency": "USDA", "resolution_m": 0.6}])

    def test_a_catalog_error_raises(self):
        from unittest import mock

        with mock.patch.object(bt, "fetch_retry", return_value=b'{"error":{"code":400,"message":"Invalid query"}}'):
            with self.assertRaisesRegex(RuntimeError, "NAIP catalog"):
                bt.scene_query(VALLEY)


class BuildImageryTest(unittest.TestCase):
    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_writes_four_gray_tiles_and_a_header_beside_tile_json_and_leaves_it_alone(self):
        import hashlib
        import json
        import tempfile
        from pathlib import Path
        from unittest import mock

        def rgb(frame):
            # Each quadrant its own range of values, with no wrap (30 to 219 at most): a quadrant written under another's
            # name differs from its own encoding below, and one quadrant's percentiles are never the mosaic's.
            base = 30 * (frame["qx"] + 2 * frame["qy"])
            # A broadcast sum, not np.indices: a few MB per quadrant, not hundreds.
            px = np.arange(bt.IMAGERY_PX)
            return (np.arange(3)[:, None, None] + (px[None, :, None] + px[None, None, :]) // 32 + base).astype(np.uint8)

        # A seventh scene from another day, listed last: the header's days come out sorted.
        scenes = SCENES + [{"name": "m_3611435_ne_11_060_20220530", "acquired": "2022-05-30", "agency": "USDA", "resolution_m": 0.6}]
        frames = bt.imagery_frames(VALLEY)
        grays = [bt.luma(rgb(f)) for f in frames]
        with tempfile.TemporaryDirectory() as tmp:
            tile_json = Path(tmp) / "tile.json"
            tile_json.write_text(json.dumps(VALLEY), encoding="utf-8")
            before = tile_json.read_bytes()
            with mock.patch.object(bt, "fetch_rgb", side_effect=rgb), mock.patch.object(bt, "scene_query", return_value=scenes):
                result = bt.build_imagery(tile_json)
            header = json.loads((Path(tmp) / "imagery.json").read_text(encoding="utf-8"))
            blobs = {t["file"]: (Path(tmp) / t["file"]).read_bytes() for t in header["tiles"]}
            self.assertEqual(tile_json.read_bytes(), before)
        self.assertEqual([t["file"] for t in header["tiles"]], ["imagery-sw.jpg", "imagery-se.jpg", "imagery-nw.jpg", "imagery-ne.jpg"])
        self.assertEqual((header["format"], header["px"], header["m_per_px"], header["origin_e"], header["origin_n"], header["size_m"]),
                         ("skein-imagery-v1", 2048, 2.5, -5.0, -5.0, 10240.0))
        for t, f, gray in zip(header["tiles"], frames, grays):
            blob = blobs[t["file"]]
            self.assertEqual((t["quad"], t["qx"], t["qy"]), (f["quad"], f["qx"], f["qy"]))
            self.assertEqual((t["bytes"], t["sha256"], bt.jpeg_frame(blob)), (len(blob), hashlib.sha256(blob).hexdigest(), {"components": 1, "width": 2048, "height": 2048}))
            # GDAL's encoder is deterministic: each file is its own quadrant's luma at the recorded quality.
            self.assertEqual(blob, bt.encode_jpeg(gray, header["quality"]), t["quad"])
        self.assertLessEqual(sum(t["bytes"] for t in header["tiles"]), bt.IMAGERY_TARGET_B)
        self.assertEqual(header["tone"], bt.tone_of(grays))
        self.assertEqual(header["tone"]["gamma"], 1.5)
        self.assertLess(header["tone"]["lo"], header["tone"]["hi"])
        self.assertEqual((header["provenance"]["scenes"], header["provenance"]["acquired"]), ([s["name"] for s in scenes], ["2022-05-30", "2022-06-12"]))
        self.assertEqual(header["provenance"]["source"]["params"], [bt.naip_params(f) for f in frames])
        self.assertEqual(result["quality"], header["quality"])


class CommittedImageryTest(unittest.TestCase):
    def test_the_committed_tiles_are_the_ones_the_header_records(self):
        import hashlib
        import json
        from pathlib import Path

        tile = Path(__file__).resolve().parents[2] / "scenarios" / "tiles" / "valley-of-fire"
        header = json.loads((tile / "imagery.json").read_text(encoding="utf-8"))
        total = 0
        for t in header["tiles"]:
            blob = (tile / t["file"]).read_bytes()
            total += len(blob)
            self.assertEqual((hashlib.sha256(blob).hexdigest(), bt.jpeg_frame(blob)), (t["sha256"], {"components": 1, "width": 2048, "height": 2048}))
        self.assertLessEqual(total, bt.IMAGERY_LIMIT_B)
        self.assertNotIn("imagery", (tile / "tile.json").read_text(encoding="utf-8"))
        frames = bt.imagery_frames(json.loads((tile / "tile.json").read_text(encoding="utf-8")))
        self.assertEqual(header["provenance"]["source"]["params"], [bt.naip_params(f) for f in frames])
        # Each scene's name ends in its acquisition day, YYYYMMDD; every one is among the recorded days.
        for name in header["provenance"]["scenes"]:
            self.assertIn(f"{name[-8:-4]}-{name[-4:-2]}-{name[-2:]}", header["provenance"]["acquired"], name)

    @unittest.skipUnless(HAS_RASTERIO, "needs rasterio (GDAL)")
    def test_the_committed_tone_is_the_committed_pixels(self):
        # The tone is taken before JPEG; the decoded mosaic's percentiles stay within a level of it (106 and 186 exactly
        # when built), so a hand-edited tone or a wrong percentile fails here.
        import json
        from pathlib import Path

        tile = Path(__file__).resolve().parents[2] / "scenarios" / "tiles" / "valley-of-fire"
        header = json.loads((tile / "imagery.json").read_text(encoding="utf-8"))
        lo, hi = np.percentile(np.concatenate([decode(tile / t["file"]).ravel() for t in header["tiles"]]), bt.TONE_PERCENTILES)
        self.assertLessEqual(abs(lo - header["tone"]["lo"]), 1.0)
        self.assertLessEqual(abs(hi - header["tone"]["hi"]), 1.0)
        self.assertEqual(header["tone"]["gamma"], bt.IMAGERY_GAMMA)


if __name__ == "__main__":
    unittest.main()
