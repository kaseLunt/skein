#!/usr/bin/env python3
"""Build a Skein terrain tile from public-domain US data.

Elevation: USGS 3DEP 1/3 arc-second (~10 m) through the 3DEPElevation ImageServer.
Roads:     US Census TIGER/Line through the TIGERweb Transportation MapServer.

Writes <out>/<id>/tile.json, height.u16, roads.json, preview.png and stats.json.

    python tools/terrain/build_tile.py --id red-rock --name "Red Rock, NV" --lat 36.14 --lon -115.47 --out build/tiles
    python tools/terrain/build_tile.py --candidates tools/terrain/candidates.json --out build/tiles

Writes GDAL's latitude and longitude of points over a tile's context ring, which web/src/ui/mgrs.ts is tested against:

    python tools/terrain/build_tile.py --reference-points scenarios/tiles/valley-of-fire/tile.json --out web/src/ui/fixtures/utm-reference.json

Writes a tile's display-only context ring, context.u16 and context.json beside tile.json (M1.5 design §4.4, TR6), from one
3DEP request whose every parameter is pinned (`dem_params`); context.json records the request, the day and the SHA-256:

    python tools/terrain/build_tile.py --context scenarios/tiles/valley-of-fire/tile.json

The committed Valley of Fire ring came from that command on 2026-09-30, one request to
https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage with
bbox=706950.0,4019140.0,737670.0,4049860.0 (EPSG:32611) at 768 × 768: context.u16, 1,179,648 B,
SHA-256 2cec6a7c0fb3ad99d086bd3d6a6807893321051ae6b7c94e649ca4aa03cdb0be (test_build_tile.py checks it against context.json).
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import urllib.parse
import urllib.request
import warnings
from pathlib import Path

import numpy as np

CELL_M = 10.0
SIZE = 1024
HEIGHT_SCALE_M = 0.1
EXTENT_M = (SIZE - 1) * CELL_M
DEM_URL = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage"
ROADS_URL = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/{layer}/query"
ROAD_LAYERS = (2, 6, 8)  # Primary Roads, Secondary Roads (72k scale), Local Roads
ROAD_CLASSES = {"S1100": "primary", "S1200": "secondary", "S1400": "local", "S1500": "trail"}
ROAD_COLORS = {"primary": (255, 214, 102), "secondary": (240, 190, 90), "local": (220, 170, 110), "trail": (170, 140, 110)}
MIN_COMPONENT_M = 1000.0
SNAP_M = 1.0
USER_AGENT = "skein-terrain-pipeline/0.1"
CONTEXT_CELL_M = 40.0
CONTEXT_SIZE = 768  # 30.72 km of 40 m cells: three tiles wide (M1.5 design §4.4, TR6)


def utm_epsg(lat: float, lon: float) -> tuple[int, int]:
    zone = int((lon + 180.0) // 6.0) + 1
    return (32600 if lat >= 0 else 32700) + zone, zone


def tile_frame(lat: float, lon: float) -> dict:
    from rasterio.warp import transform

    epsg, zone = utm_epsg(lat, lon)
    xs, ys = transform("EPSG:4326", f"EPSG:{epsg}", [lon], [lat])
    half = SIZE * CELL_M / 2.0
    x0 = math.floor((xs[0] - half) / CELL_M) * CELL_M
    y0 = math.floor((ys[0] - half) / CELL_M) * CELL_M
    return {
        "epsg": epsg,
        "zone": zone,
        "x0": x0,
        "y0": y0,
        "x1": x0 + SIZE * CELL_M,
        "y1": y0 + SIZE * CELL_M,
        # Pixel centers: sample (0, 0) is the center of the south-west pixel.
        "origin_e": x0 + CELL_M / 2.0,
        "origin_n": y0 + CELL_M / 2.0,
    }


def fetch(url: str, params: dict) -> bytes:
    request = urllib.request.Request(url + "?" + urllib.parse.urlencode(params), headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=180) as response:
        return response.read()


def dem_params(frame: dict, size: int = SIZE) -> dict:
    """The 3DEP exportImage request for `frame` at `size` × `size` pixels: every parameter pinned (CD3)."""
    return {
        "bbox": f"{frame['x0']},{frame['y0']},{frame['x1']},{frame['y1']}",
        "bboxSR": frame["epsg"],
        "imageSR": frame["epsg"],
        "size": f"{size},{size}",
        "format": "tiff",
        "pixelType": "F32",
        "interpolation": "RSP_BilinearInterpolation",
        "f": "image",
    }


def fetch_dem(frame: dict, size: int = SIZE) -> np.ndarray:
    """Elevation in meters, shape (size, size), row 0 at the south edge."""
    from rasterio.io import MemoryFile

    data = fetch(DEM_URL, dem_params(frame, size))
    if data[:1] == b"{":
        raise RuntimeError(f"3DEP returned an error: {data[:300]!r}")
    with MemoryFile(data) as mem, mem.open() as ds:
        arr = ds.read(1).astype(np.float64)
        nodata = ds.nodata
    if arr.shape != (size, size):
        raise RuntimeError(f"expected a {size}x{size} DEM, got {arr.shape}")
    if nodata is not None and bool((arr == nodata).any()):
        raise RuntimeError("DEM contains nodata cells; choose a tile fully inside 3DEP coverage")
    if not bool(np.isfinite(arr).all()):
        raise RuntimeError("DEM contains non-finite values")
    return np.flipud(arr)


def quantize(heights: np.ndarray) -> tuple[float, bytes]:
    offset = float(math.floor(float(heights.min())))
    q = np.round((heights - offset) / HEIGHT_SCALE_M)
    if float(q.max()) > 65535.0:
        raise ValueError("relief exceeds the 16-bit height range")
    return offset, q.astype("<u2").tobytes()


def fetch_roads(frame: dict) -> list[tuple[str, list[tuple[float, float]]]]:
    """Road polylines in local tile coordinates (meters from the south-west sample)."""
    from rasterio.warp import transform

    src = f"EPSG:{frame['epsg']}"
    lons, lats = transform(src, "EPSG:4326",
                           [frame["x0"], frame["x1"], frame["x1"], frame["x0"]],
                           [frame["y0"], frame["y0"], frame["y1"], frame["y1"]])
    bbox = f"{min(lons)},{min(lats)},{max(lons)},{max(lats)}"
    out: list[tuple[str, list[tuple[float, float]]]] = []
    for layer in ROAD_LAYERS:
        doc = json.loads(fetch(ROADS_URL.format(layer=layer), {
            "where": "1=1",
            "geometry": bbox,
            "geometryType": "esriGeometryEnvelope",
            "inSR": 4326,
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "MTFCC",
            "returnGeometry": "true",
            "outSR": 4326,
            "f": "json",
        }))
        if "error" in doc:
            raise RuntimeError(f"TIGERweb layer {layer}: {doc['error']}")
        if doc.get("exceededTransferLimit"):
            raise RuntimeError(f"TIGERweb layer {layer}: too many features for one query")
        for feature in doc.get("features", []):
            cls = ROAD_CLASSES.get((feature.get("attributes") or {}).get("MTFCC"))
            if cls is None:
                continue
            for path in (feature.get("geometry") or {}).get("paths", []):
                xs, ys = transform("EPSG:4326", src, [p[0] for p in path], [p[1] for p in path])
                out.append((cls, [(x - frame["origin_e"], y - frame["origin_n"]) for x, y in zip(xs, ys)]))
    return out


def clip_segment(p, q, xmax: float, ymax: float):
    """Liang–Barsky clip of segment p→q to [0, xmax] × [0, ymax]; None when outside."""
    (x0, y0), (x1, y1) = p, q
    dx, dy = x1 - x0, y1 - y0
    t0, t1 = 0.0, 1.0
    for pk, qk in ((-dx, x0), (dx, xmax - x0), (-dy, y0), (dy, ymax - y0)):
        if pk == 0.0:
            if qk < 0.0:
                return None
            continue
        t = qk / pk
        if pk < 0.0:
            t0 = max(t0, t)
        else:
            t1 = min(t1, t)
        if t0 > t1:
            return None
    return (x0 + t0 * dx, y0 + t0 * dy), (x0 + t1 * dx, y0 + t1 * dy)


def clip_polyline(points, xmax: float, ymax: float) -> list[list[tuple[float, float]]]:
    runs: list[list[tuple[float, float]]] = []
    current: list[tuple[float, float]] = []
    for p, q in zip(points, points[1:]):
        clipped = clip_segment(p, q, xmax, ymax)
        if clipped is None:
            if current:
                runs.append(current)
                current = []
            continue
        a, b = clipped
        if current and math.dist(current[-1], a) < 1e-6:
            current.append(b)
        else:
            if current:
                runs.append(current)
            current = [a, b]
    if current:
        runs.append(current)
    return runs


def _length(points) -> float:
    return sum(math.dist(a, b) for a, b in zip(points, points[1:]))


def build_graph(polylines) -> dict:
    """Snap endpoints into nodes, drop duplicates and components shorter than MIN_COMPONENT_M."""
    nodes: list[tuple[float, float]] = []
    index: dict[tuple[int, int], int] = {}

    def node_id(p) -> int:
        key = (round(p[0] / SNAP_M), round(p[1] / SNAP_M))
        if key not in index:
            index[key] = len(nodes)
            nodes.append((round(p[0], 2), round(p[1], 2)))
        return index[key]

    edges = []
    seen = set()
    for cls, raw in polylines:
        pts = [(round(x, 2), round(y, 2)) for x, y in raw]
        pts = [p for i, p in enumerate(pts) if i == 0 or math.dist(p, pts[i - 1]) >= 0.01]
        if len(pts) < 2 or _length(pts) < 1.0:
            continue
        a, b = node_id(pts[0]), node_id(pts[-1])
        pts[0], pts[-1] = nodes[a], nodes[b]
        if len(pts) < 2 or _length(pts) < 1.0:
            continue
        key = (min(a, b), max(a, b), round(_length(pts)))
        if key in seen:
            continue
        seen.add(key)
        edges.append({"a": a, "b": b, "class": cls, "points": pts})

    parent = list(range(len(nodes)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in edges:
        parent[find(e["a"])] = find(e["b"])
    total: dict[int, float] = {}
    for e in edges:
        root = find(e["a"])
        total[root] = total.get(root, 0.0) + _length(e["points"])
    kept = [e for e in edges if total[find(e["a"])] >= MIN_COMPONENT_M]

    remap: dict[int, int] = {}
    out_nodes: list[list[float]] = []
    for e in kept:
        for end in ("a", "b"):
            if e[end] not in remap:
                remap[e[end]] = len(out_nodes)
                out_nodes.append(list(nodes[e[end]]))
    out_edges = [{
        "a": remap[e["a"]],
        "b": remap[e["b"]],
        "class": e["class"],
        "points": [list(p) for p in e["points"]],
    } for e in kept]
    return {"format": "skein-roads-v1", "nodes": out_nodes, "edges": out_edges}


def hillshade(heights: np.ndarray, azimuth_deg: float = 315.0, altitude_deg: float = 45.0) -> np.ndarray:
    """uint8 hillshade; input and output rows run south to north."""
    gy, gx = np.gradient(heights, CELL_M)
    slope = np.arctan(np.hypot(gx, gy))
    aspect = np.arctan2(-gx, gy)
    az, alt = math.radians(azimuth_deg), math.radians(altitude_deg)
    shade = np.sin(alt) * np.cos(slope) + np.cos(alt) * np.sin(slope) * np.cos(az - aspect)
    return (np.clip(shade, 0.0, 1.0) * 255.0).astype(np.uint8)


def write_preview(path: Path, heights: np.ndarray, graph: dict) -> None:
    import rasterio
    from rasterio.errors import NotGeoreferencedWarning

    shade = hillshade(heights)
    rgb = np.stack([shade, shade, shade], axis=-1)
    rows, cols = heights.shape
    for edge in graph["edges"]:
        color = ROAD_COLORS[edge["class"]]
        for (x0, y0), (x1, y1) in zip(edge["points"], edge["points"][1:]):
            steps = max(1, int(math.dist((x0, y0), (x1, y1)) / (CELL_M / 2)))
            for i in range(steps + 1):
                t = i / steps
                c = int(round((x0 + (x1 - x0) * t) / CELL_M))
                r = int(round((y0 + (y1 - y0) * t) / CELL_M))
                if 0 <= r < rows and 0 <= c < cols:
                    rgb[r, c] = color
    image = np.flipud(rgb)  # north up
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", NotGeoreferencedWarning)
        with rasterio.open(path, "w", driver="PNG", width=cols, height=rows, count=3, dtype="uint8") as dst:
            dst.write(image.transpose(2, 0, 1))


def stats(heights: np.ndarray, graph: dict) -> dict:
    degree: dict[int, int] = {}
    km: dict[str, float] = {}
    for e in graph["edges"]:
        for end in ("a", "b"):
            degree[e[end]] = degree.get(e[end], 0) + 1
        km[e["class"]] = km.get(e["class"], 0.0) + _length(e["points"]) / 1000.0
    relief = float(heights.max() - heights.min())
    road_km = sum(km.values())
    return {
        "relief_m": round(relief, 1),
        "min_m": round(float(heights.min()), 1),
        "max_m": round(float(heights.max()), 1),
        "road_km": round(road_km, 1),
        "road_km_by_class": {k: round(v, 1) for k, v in sorted(km.items())},
        "junctions": sum(1 for d in degree.values() if d >= 3),
        "dead_ends": sum(1 for d in degree.values() if d == 1),
        "meets_relief": 300.0 <= relief <= 900.0,
        "meets_roads": road_km >= 40.0,
    }


def ring_half_m(tile: dict) -> float:
    """Half the context ring's side between its outermost samples, m: 1.5 tiles less half a ring cell."""
    return 1.5 * tile["cols"] * tile["cell_m"] - CONTEXT_CELL_M / 2.0


def reference_points(tile: dict) -> list[dict]:
    """ENU points over the context ring with GDAL's latitude and longitude: web/src/ui/mgrs.ts is tested against them."""
    from rasterio.warp import transform

    prov = tile["provenance"]
    half, centre = ring_half_m(tile), (tile["cols"] - 1) * tile["cell_m"] / 2.0
    steps = (-1.0, -0.5, 0.0, 0.5, 1.0)
    points = [(centre + de * half, centre + dn * half) for de in steps for dn in steps]
    lons, lats = transform(f"EPSG:{prov['epsg']}", "EPSG:4326",
                           [prov["origin_easting"] + e for e, _ in points], [prov["origin_northing"] + n for _, n in points])
    return [{"e": e, "n": n, "lat": lat, "lon": lon} for (e, n), lat, lon in zip(points, lats, lons)]


def reference_versions() -> dict:
    """The libraries that computed the reference points (Task 6 review M8): another PROJ can move their last digits, and
    the fixture then says why."""
    import rasterio

    return {"rasterio": rasterio.__version__, "gdal": rasterio.__gdal_version__, "proj": rasterio.__proj_version__}


def context_frame(tile: dict) -> dict:
    """The context ring's frame (M1.5 design §4.4, TR6): 768 cells of 40 m, three tiles wide, centred on the tile."""
    prov, side = tile["provenance"], tile["cols"] * tile["cell_m"]
    x0 = prov["origin_easting"] - tile["cell_m"] / 2.0 - side
    y0 = prov["origin_northing"] - tile["cell_m"] / 2.0 - side
    return {"epsg": prov["epsg"], "x0": x0, "y0": y0, "x1": x0 + 3.0 * side, "y1": y0 + 3.0 * side}


def build_context(tile_json: Path) -> dict:
    """Write context.u16 and context.json beside tile.json: display-only terrain the engine never reads.

    context.json records where the heights came from (the service, the request's every parameter, the day) and the
    SHA-256 of context.u16, so the committed file can be traced to its request and checked against it (CD3).
    """
    import datetime
    import hashlib

    tile = json.loads(tile_json.read_text(encoding="utf-8"))
    frame, prov = context_frame(tile), tile["provenance"]
    heights = fetch_dem(frame, CONTEXT_SIZE)
    offset, blob = quantize(heights)
    digest = hashlib.sha256(blob).hexdigest()
    header = {
        "format": "skein-context-v1", "cols": CONTEXT_SIZE, "rows": CONTEXT_SIZE, "cell_m": CONTEXT_CELL_M,
        "height_scale_m": HEIGHT_SCALE_M, "height_offset_m": offset, "heights": "context.u16",
        "origin_e": frame["x0"] + CONTEXT_CELL_M / 2.0 - prov["origin_easting"],
        "origin_n": frame["y0"] + CONTEXT_CELL_M / 2.0 - prov["origin_northing"],
        "provenance": {
            "elevation": "USGS 3DEP 1/3 arc-second via 3DEPElevation ImageServer, resampled to 40 m (public domain)",
            "epsg": frame["epsg"],
            "source": {"url": DEM_URL, "params": dem_params(frame, CONTEXT_SIZE),
                       "fetched": datetime.datetime.now(datetime.timezone.utc).date().isoformat()},
            "sha256": digest,
        },
    }
    (tile_json.parent / "context.u16").write_bytes(blob)
    # LF on any platform: committed as generated.
    (tile_json.parent / "context.json").write_text(json.dumps(header, indent=2) + "\n", encoding="utf-8", newline="\n")
    return {"bytes": len(blob), "min_m": round(float(heights.min()), 1), "max_m": round(float(heights.max()), 1), "sha256": digest}


def build(tile_id: str, name: str, lat: float, lon: float, out_dir: Path) -> dict:
    frame = tile_frame(lat, lon)
    heights = fetch_dem(frame)
    offset, blob = quantize(heights)
    runs = []
    for cls, line in fetch_roads(frame):
        runs.extend((cls, run) for run in clip_polyline(line, EXTENT_M, EXTENT_M))
    graph = build_graph(runs)
    directory = out_dir / tile_id
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "height.u16").write_bytes(blob)
    header = {
        "format": "skein-terrain-v1",
        "name": name,
        "cols": SIZE,
        "rows": SIZE,
        "cell_m": CELL_M,
        "height_scale_m": HEIGHT_SCALE_M,
        "height_offset_m": offset,
        "heights": "height.u16",
        "provenance": {
            "elevation": "USGS 3DEP 1/3 arc-second via 3DEPElevation ImageServer (public domain)",
            "roads": "US Census TIGER/Line via TIGERweb Transportation (public domain)",
            "epsg": frame["epsg"],
            "origin_easting": frame["origin_e"],
            "origin_northing": frame["origin_n"],
            "center_lat": lat,
            "center_lon": lon,
        },
    }
    (directory / "tile.json").write_text(json.dumps(header, indent=2) + "\n", encoding="utf-8")
    (directory / "roads.json").write_text(json.dumps(graph, separators=(",", ":")) + "\n", encoding="utf-8")
    write_preview(directory / "preview.png", heights, graph)
    result = {"id": tile_id, "name": name, "lat": lat, "lon": lon, **stats(heights, graph)}
    (directory / "stats.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def write_summary(out_dir: Path, results: list[dict]) -> Path:
    lines = [
        "# Terrain tile shortlist",
        "",
        "Criteria (spec §5.6): relief 300–900 m, at least 40 km of roads, at least three road-connected valleys (check the preview).",
        "",
        "| id | name | relief m | roads km | junctions | dead ends | relief ok | roads ok | preview |",
        "|---|---|---:|---:|---:|---:|:-:|:-:|---|",
    ]
    for r in results:
        lines.append(
            f"| {r['id']} | {r['name']} | {r['relief_m']} | {r['road_km']} | {r['junctions']} | {r['dead_ends']} | "
            f"{'yes' if r['meets_relief'] else 'no'} | {'yes' if r['meets_roads'] else 'no'} | {r['id']}/preview.png |"
        )
    path = out_dir / "summary.md"
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--candidates", type=Path)
    parser.add_argument("--id")
    parser.add_argument("--name")
    parser.add_argument("--lat", type=float)
    parser.add_argument("--lon", type=float)
    parser.add_argument("--reference-points", type=Path, metavar="TILE_JSON",
                        help="write GDAL's latitude and longitude of points over the tile's context ring to --out (a JSON file)")
    parser.add_argument("--context", type=Path, metavar="TILE_JSON", help="write the display-only context ring beside TILE_JSON")
    args = parser.parse_args(argv)
    if args.context:
        print(json.dumps(build_context(args.context)), flush=True)
        return 0
    if args.reference_points:
        if args.out is None:
            parser.error("--reference-points needs --out FILE")
        tile = json.loads(args.reference_points.read_text(encoding="utf-8"))
        doc = {"epsg": tile["provenance"]["epsg"], "source": "rasterio.warp.transform (GDAL), tools/terrain/build_tile.py --reference-points",
               "versions": reference_versions(), "points": reference_points(tile)}
        # LF on any platform: the fixture is committed as generated.
        args.out.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8", newline="\n")
        return 0
    if args.out is None:
        parser.error("give --out")
    if args.candidates:
        entries = json.loads(args.candidates.read_text(encoding="utf-8"))
    elif args.id and args.lat is not None and args.lon is not None:
        entries = [{"id": args.id, "name": args.name or args.id, "lat": args.lat, "lon": args.lon}]
    else:
        parser.error("give --candidates, or --id with --lat and --lon")
    results = []
    for entry in entries:
        print(f"building {entry['id']} …", flush=True)
        results.append(build(entry["id"], entry["name"], entry["lat"], entry["lon"], args.out))
        print(json.dumps(results[-1]), flush=True)
    print(f"summary: {write_summary(args.out, results)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
