#!/usr/bin/env python3
"""Far Valleys' candidate search (docs/perf/m2a-ui/far-valleys-design.md): the design rule R1-R6 read from
`skein coverage-map` on scratch scenarios under target/far-valleys-search/, at two readings.

- As written (+h): the map's own margin, `reach_margin_db`, the radio's hysteresis h (2 dB by default).
- The shadow side (-h): the same map with every drone's transmit power raised by 2h in a scratch radio. Both drone
  budgets the map reads, drone to station and drone to drone, grow by 2h, so a link it counts as closed at h is one
  whose real margin is at least -h: a link the hysteresis holds once it is up (M2 3.4).

For F1 (Valley Watch's site) and the eight F2 sites, with the scenario's fleet and with the fleet lowered to 150 m:
1. The cells map of the bare site.
2. Far squares: 1.6 km, corners on a 200 m grid. Every cell closes only after the mast at every altitude (base < h <=
   mast), a road crosses the square, and a cell within 1.5 km closes at 2 m at the search altitude (R6's launch).
3. Near squares: 2 km, every cell closed at 2 m at every altitude, crossed by a road.
4. The six Far x Near combinations farthest apart (each square at most once on both sides), read at both readings.
Before those: the committed scenario at both readings, and F1's two-team candidate (the committed Far valley with a
Near square and a near team at the station) at both readings, written to target/far-valleys-search/f1-candidate.json
for tools/metrics/mesh-timeline.mjs.

Usage (after cargo build --release -p skein-cli): python tools/metrics/far-valleys-search.py
"""
import json
import os
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "target", "far-valleys-search")
BIN = os.path.join(ROOT, "target", "release", "skein.exe" if os.name == "nt" else "skein")
BASE = os.path.join(ROOT, "scenarios", "far-valleys.json")
# Everything the readings need from the radio, the fleet and the tile comes from each map's own JSON: `margin_db` (h),
# `drone_tx_dbm`, `search_agl`, `cell_m`, `cols` and `rows`. What follows is the plan's search (Task 2, Step 3).
SITES = [(5115, 5115), (2558, 2558), (5115, 2558), (7673, 2558), (2558, 5115), (7673, 5115), (2558, 7673),
         (5115, 7673), (7673, 7673)]
LOW = {"search_agl": 150, "observation_agl": [150, 150, 150]}
FAR_M, NEAR_M, STEP_M, LAUNCH_M, COMBOS = 1600, 2000, 200, 1500.0, 6


def base():
    s = json.load(open(BASE, encoding="utf-8"))
    rel = os.path.relpath(os.path.join(ROOT, "scenarios"), OUT).replace(os.sep, "/")
    s["terrain"], s["roads"] = f"{rel}/{s['terrain']}", f"{rel}/{s['roads']}"
    return s


def rect(r):
    x0, y0, x1, y1 = r
    return [{"e": x0, "n": y0}, {"e": x1, "n": y0}, {"e": x1, "n": y1}, {"e": x0, "n": y1}]


def coverage(tag, s, cells=False):
    path = os.path.join(OUT, tag + ".json")
    json.dump(s, open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    out = os.path.join(OUT, tag + "-map.json")
    subprocess.run([BIN, "coverage-map", "--scenario", path, "--out", out] + (["--cells", "true"] if cells else []),
                   check=True)
    return json.load(open(out, encoding="utf-8"))


def both(tag, s):
    """The map as written (+h) and at the shadow side (-h): the drones' transmit power raised by 2h, h unchanged."""
    written = coverage(tag, s)
    h, tx = written["margin_db"], written["drone_tx_dbm"]
    shadow = json.loads(json.dumps(s))
    shadow["radio"] = {**shadow.get("radio", {}), "drone_tx_dbm": tx + 2 * h}
    read = coverage(tag + "-shadow", shadow)
    assert (read["margin_db"], read["drone_tx_dbm"]) == (h, tx + 2 * h), (tag, read["margin_db"], read["drone_tx_dbm"])
    return written, read


def site(gs, low):
    s = base()
    s["ground_station"] = {"e": gs[0], "n": gs[1]}
    s["fleet"] = {"count": 12, "launch_center": {"e": gs[0], "n": gs[1]}, "launch_radius": 300, "policy": "custody"}
    s["patrol"]["center"] = {"e": gs[0], "n": gs[1]}
    s["areas"], s["vehicles"] = [], {"count": 6}
    if low:
        s["drone"] = LOW
    return s


def road_samples():
    r = json.load(open(os.path.join(ROOT, "scenarios", "tiles", "valley-of-fire", "roads.json"), encoding="utf-8"))
    out = []
    for i, e in enumerate(r["edges"]):
        for (x0, y0), (x1, y1) in zip(e["points"], e["points"][1:]):
            n = max(1, int(((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5 / 10))
            out += [(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, i) for k in range(n + 1)]
    return out


ROADS = None


def roads_in(r):
    return sorted({i for x, y, i in ROADS if r[0] < x < r[2] and r[1] < y < r[3]})


def gap(a, b):
    dx, dy = max(a[0] - b[2], b[0] - a[2], 0), max(a[1] - b[3], b[1] - a[3], 0)
    return (dx * dx + dy * dy) ** 0.5


def to_rect(x, y, r):
    dx, dy = max(r[0] - x, 0, x - r[2]), max(r[1] - y, 0, y - r[3])
    return (dx * dx + dy * dy) ** 0.5


def squares(ok, side, m):
    """The squares of `side` m, corners on the `STEP_M` grid, over the map's whole cells, every cell `ok`, crossed by a
    road."""
    cell, cols, rows = int(m["cell_m"]), m["cols"], m["rows"]
    out = []
    for y0 in range(0, rows * cell - side + 1, STEP_M):
        for x0 in range(0, cols * cell - side + 1, STEP_M):
            r = (x0, y0, x0 + side, y0 + side)
            cs = [row * cols + c for row in range(y0 // cell, r[3] // cell) for c in range(x0 // cell, r[2] // cell)]
            if all(ok[k] for k in cs) and roads_in(r):
                out.append(r)
    return out


def launch(m, r):
    """R6: the best cell within 1.5 km of `r` whose 2 m link closes with the map's margin at its search altitude."""
    layer = next(l for l in m["layers"] if l["agl_m"] == m["search_agl"])
    cell, cols, h, best = int(m["cell_m"]), m["cols"], m["margin_db"], None
    for k, v in enumerate(layer["base_db"]):
        x, y = (k % cols) * cell + cell // 2, (k // cols) * cell + cell // 2
        d = to_rect(x, y, r)
        if v >= h and 0 < d <= LAUNCH_M and (best is None or v > best[2]):
            best = (x, y, v, round(d))
    return best


def rule(written, shadow, far, near, alts):
    """R1-R4 at each reading: the worst altitude of each."""
    def read(m):
        a = {(x["area"], x["agl_m"]): x for x in m["areas"]}
        p = {(x["a"], x["b"], x["agl_m"]): x["linked_share"] for x in m["pairs"]}
        p.update({(b, a_, g): v for (a_, b, g), v in list(p.items())})
        r1 = max(a[(far, g)]["base_share"] for g in alts)
        r2 = min(a[(far, g)]["mast_share"] for g in alts)
        r3 = max(p[(far, near, g)] for g in alts)
        r4 = min(a[(near, g)]["base_share"] for g in alts)
        ok = r1 <= 0.10 and r2 >= 0.95 and r3 <= 0.02 and r4 >= 0.90
        return f"R1 {r1:.3f} R2 {r2:.3f} R3 {r3:.3f} R4 {r4:.3f} {'pass' if ok else 'FAIL'}"
    return read(written), read(shadow)


def search(gs, low):
    tag = f"site-{gs[0]}-{gs[1]}" + ("-low" if low else "")
    m = coverage(tag + "-cells", site(gs, low), cells=True)
    alts = [l["agl_m"] for l in m["layers"]]
    n, h = m["cols"] * m["rows"], m["margin_db"]
    gain = [all(l["base_db"][k] < h <= l["mast_db"][k] for l in m["layers"]) for k in range(n)]
    heard = [all(l["base_db"][k] >= h for l in m["layers"]) for k in range(n)]
    fars = [(r, launch(m, r)) for r in squares(gain, FAR_M, m)]
    fars = [f for f in fars if f[1]]
    nears = squares(heard, NEAR_M, m)
    layers = ", ".join(f"{l['agl_m']:.0f} m {100 * l['base_share']:.1f} -> {100 * l['mast_share']:.1f} %" for l in m["layers"])
    print(f"\n== {'F1' if gs == (5115, 5115) else 'F2'} site {gs}, {'fleet at 150 m' if low else 'fleet as written'}: {layers}")
    print(f"   cells closed only after the mast at every altitude {sum(gain)}, closed at 2 m at every altitude "
          f"{sum(heard)}; Far squares {len(fars)}, Near squares {len(nears)}")
    if not fars or not nears:
        print("   no candidate: no Far or no Near square")
        return
    picks, used_f, used_n = [], set(), set()
    for g, f, nr in sorted(((gap(f[0], nr), f, nr) for f in fars for nr in nears), key=lambda x: -x[0]):
        if f[0] in used_f or nr in used_n:
            continue
        picks.append((g, f, nr))
        used_f.add(f[0])
        used_n.add(nr)
        if len(picks) == COMBOS:
            break
    s = site(gs, low)
    s["areas"] = [{"name": f"F{i}", "priority": 1, "polygon": rect(p[1][0])} for i, p in enumerate(picks)] + \
                 [{"name": f"N{i}", "priority": 1, "polygon": rect(p[2])} for i, p in enumerate(picks)]
    written, shadow = both(tag + "-combos", s)
    for i, (g, (far, (lx, ly, lv, ld)), near) in enumerate(picks):
        w, sh = rule(written, shadow, f"F{i}", f"N{i}", alts)
        print(f"   Far {far} roads {roads_in(far)}, launch ({lx}, {ly}) {lv:+.1f} dB at {ld} m; Near {near} roads "
              f"{roads_in(near)}; {g:.0f} m apart")
        print(f"      +h: {w}\n      -h: {sh}")


def committed():
    """The committed scenario at both readings: its station's reach, and Far valley's (R1, R2) by altitude."""
    written, shadow = both("far-valleys", base())
    print("== Far Valleys as committed (scenarios/far-valleys.json): the team alone (F3)")
    for reading, m in (("+h", written), ("-h", shadow)):
        print(f"      {reading}: " + ", ".join(f"{l['agl_m']:.0f} m {100 * l['base_share']:.1f} -> {100 * l['mast_share']:.1f} %"
                                          for l in m["layers"]) + "; Far valley base/mast " +
              ", ".join(f"{a['agl_m']:.0f} m {a['base_share']:.3f}/{a['mast_share']:.3f}" for a in m["areas"]))


def f1_candidate():
    s = base()
    far = s["areas"][0]
    s["fleet"] = [{"count": 12, "launch_center": {"e": 5115, "n": 5115}, "launch_radius": 300, "policy": "custody"},
                  s["fleet"]]
    s["areas"] = [{"name": "Near", "priority": 1, "polygon": rect((0, 2000, 2000, 4000))}, far]
    s["vehicles"] = {"count": 6, "start_edges": [10, 15] + s["vehicles"]["start_edges"]}
    written, shadow = both("f1-candidate", s)
    alts = [l["agl_m"] for l in written["layers"]]
    w, sh = rule(written, shadow, "Far valley", "Near", alts)
    print("\n== F1's two-team candidate (target/far-valleys-search/f1-candidate.json): Far valley as committed, Near "
          f"(0, 2000)-(2000, 4000) roads {roads_in((0, 2000, 2000, 4000))}, 12 drones at the station")
    print(f"      +h: {w}\n      -h: {sh}")
    for reading, m in (("+h", written), ("-h", shadow)):
        print(f"      pair by altitude at {reading}: " +
              ", ".join(f"{p['agl_m']:.0f} m {p['linked_share']:.3f}" for p in m["pairs"]))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    ROADS = road_samples()
    committed()
    f1_candidate()
    for low in (False, True):
        for gs in SITES:
            search(gs, low)
    sys.stdout.flush()
