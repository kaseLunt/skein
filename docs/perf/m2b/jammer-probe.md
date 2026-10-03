# M2b jammer probe

`skein probe-jammers --scenario scenarios/valley-watch-contested.json --powers 1,10 --out docs/perf/m2b/jammer-probe.json`

This deterministic scenario-design diagnostic completes the probe deferred from `bench-links`
(M2 design §3.5 and §14). It calls the existing interference and terrain link helpers, without
constructing a simulation, consuming randomness, or changing simulation state or digests.

Each scripted source is an independent candidate; its schedule is ignored. The command also
includes `highest-grid-cell`: the highest terrain elevation at a 500 m cell centre on the tile,
ties to the lower cell id, using the first source's height, gain and bandwidth. This is an explicit
high-ground comparison, not a search for an optimal source site. Each candidate is evaluated at
the requested powers (default 1 and 10 W), at both 250 and 400 m AGL.

The output records the full source parameters and coordinates, receiver antenna coordinates and
AGL, and the 500 m sampling grid. `sample_cells` lists the cells whose centres are on the terrain
tile. Each case reports its raised footprint, share of
sampled cells raised, median NI, and `longest_closable_link_m` in `sample_cells` order. The latter
is the longest **two-way** link to another sampled drone antenna at the same AGL, with both
directions starting down and evaluated using the existing link-up predicate. Distances are 3D
antenna separations; zero means no sampled peer closes a link. It is a sampled terrain result,
not a continuous maximum range. The below-1-km and below-2-km shares include zeros.

The chosen contested site is `scenario-source-1`. Compare its 1/10 W rows with the high-ground
rows at both altitudes; the committed D24 and mesh-contact evidence separately establish what
the actual moving fleet experiences. The 400 m rows provide the diagnostic required before
designing the later Stranded/climb slice.

## Recorded comparison

Captured on 2026-10-02 with the **debug, unoptimized** native build produced by the focused CLI
tests. This report is deterministic geometry/data, not a performance measurement. Exact command:

```text
target/debug/skein.exe probe-jammers --scenario scenarios/valley-watch-contested.json --powers 1,10 --out docs/perf/m2b/jammer-probe.json
```

There are 400 sampled centres on the tile. The covering grid's partial edge cells whose centres
fall outside the tile are excluded. The scenario site is `(6615, 5115)` m; the high-ground
comparison is `(1750, 750)` m. The JSON records their absolute antenna heights and every receiver
coordinate.

| Candidate | W | AGL m | Raised samples | Longest link <1 km | Longest link <2 km |
|---|---:|---:|---:|---:|---:|
| Scenario site | 1 | 250 | 27.00% | 5.50% | 14.00% |
| Scenario site | 10 | 250 | 30.25% | 25.75% | 27.50% |
| High-ground comparison | 1 | 250 | 45.50% | 5.75% | 10.25% |
| High-ground comparison | 10 | 250 | 64.25% | 16.25% | 51.50% |
| Scenario site | 1 | 400 | 32.75% | 7.00% | 18.75% |
| Scenario site | 10 | 400 | 36.75% | 31.50% | 33.25% |
| High-ground comparison | 1 | 400 | 62.50% | 6.75% | 16.00% |
| High-ground comparison | 10 | 400 | 74.50% | 26.50% | 68.75% |

These results support retaining the current scenario site at 10 W: its raised region covers a
minority of samples at both altitudes, while more samples have only short closable links than at
1 W. The high-ground comparison raises substantially more of the sampled tile. The existing
20-seed contested run independently demonstrates the moving fleet's disruption and successful
measurement of the region. No scenario parameter or runtime evidence was changed for this probe.
