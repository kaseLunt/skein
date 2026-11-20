# M1.5a Canvas and Chrome Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal.** "The map fills the screen: a labeled boundary with real terrain beyond it, the banner, and a
status strip with a mission clock" (design §8). M1.5a lays the frame that M1.5b–d, M2 and M3 build
into:
- tokens, IBM Plex and icons;
- the tool rail, and one full-bleed canvas under docked panels;
- the exercise boundary and the context terrain;
- the status strip, with `T+` time and the time chip;
- the lens bar, the cursor readout and the notices;
- the laptop layout.

**Architecture.**
- **The frame** (Task 2). `ui/layout.ts` computes every zone from the window size and what is open,
  and writes the sizes as custom properties on `.app`. One canvas spans the list slot, the centre
  and the inspector, and the docked panels cover part of it. What they leave is the *visible stage*,
  published as `stageBounds` for the camera's fit, the label solver and the draw popover. Opening a
  panel never resizes the canvas or moves the map.
- **The furniture** (Task 3) lives in `.visible-stage`, a box the width of the visible stage. Every
  piece is `data-chrome`, so labels keep clear of it.
- **Type** (Task 1). IBM Plex WOFF2 files sit in `web/src/fonts/`, fingerprinted by Vite through the
  stylesheet and the preloads. Metric-matched local fallbacks keep the swap from moving anything, and
  a Node test reads every file's `cmap` against the characters the UI shows.
- **Time** (Tasks 4 and 5). Every moment the view shows is `T+mm:ss`, and a time chip reads the
  playhead against the head. The timeline band hosts the notice line, the rates and the readout.
- **Ground** (Tasks 6–8).
  - MGRS and latitude and longitude come from the tile's UTM frame, with no library.
  - The boundary replaces the tile edge.
  - The context ring is 768 × 768 display-only heights, loaded after the first frame. It is drawn as
    one mesh with the exercise area cut out, and the map is clamped inside it.
- **The engine is untouched:** no Rust change, no digest moves, and parity is unaffected.

**Tech stack.** React 19, three 0.185, @react-three/fiber 9, zustand 5, Vite 8, Vitest 4, Playwright
1.61, `@axe-core/playwright` 4.13.0; Python with `rasterio` and `numpy` for `tools/terrain`.
**No new package.** The IBM Plex font files are owner-approved data (OD11): WOFF2 under the SIL Open
Font License, self-hosted, with no npm package.

**Spec.**
- [Design](../specs/2026-09-29-m1-5-c2-frame-design.md) ("design §n"): §3, §4.1–§4.4, §4.12, §5, §7,
  §8 and Appendix A.
- [Build notes](../specs/2026-09-29-m1-5-c2-frame-build-notes.md) ("notes §n"): §4.1, §5, §6, §8,
  §9, §10 and §12.
- [Main spec](../specs/2026-09-24-skein-design.md) ("main §n"): §4.3, §7, §8.2 and §9.

**North-star check (OD6).** Moment 1, "Held at a glance: a professional C2 screen, a full-bleed map
on real terrain". M1.5a builds the full-bleed map, the terrain beyond the exercise area, and the
strip that carries the custody figure. It adds no autonomy.

## Global Constraints

- **Repository.** The root is `C:\Users\kasel\source\repos\skein`. Use Git Bash, with LF line
  endings. Work on the branch the controller cuts from `main` after PR #5 merges.
- **Scope.** `web/`, `tools/terrain/`, two new files in `scenarios/tiles/valley-of-fire/`, and docs.
  - No Rust changes.
  - `bash tools/metrics/summaries.sh --check` passes with nothing regenerated.
  - If any `docs/metrics/*.json` changes, stop and report.
- **Tokens** (design §4.1). They live only in `app.css` `:root`, and in `scene/palette.ts` for what
  the scene draws:
  - `--panel-raised #182230`: hover, chip grounds and the neutral notice.
  - `--banner #007a33` and `--banner-ink #ffffff`: the marking only (5.5:1).
  - `--muted #8593a1` is also `COLORS.boundary`.
  - Every M1d token keeps its value and meaning. `--link`, `--white-cell` and `--white-cell-ink` are
    M2's and are not added.
- **The banner** (OD10, F4, F46).
  - It reads `UNCLASSIFIED // EXERCISE — SIMULATED DATA`, white on `#007a33`, in 12 px Plex Sans
    600, 20 px tall, at both edges.
  - It sits at z-index 40, never covered.
  - Its tooltip reads `Simulation on public data · no classified information · independent project`.
- **Type** (design §4.2, F8).
  - The faces are Plex Sans 400 and 600, and Plex Mono 400 and 600. Mono is for identifiers, clocks,
    coordinates and the timeline readout; Sans, with tabular figures, is for the rest.
  - The sizes are 12, 13, 15 and 20 px, on line heights of 16, 18, 20 and 24. Nothing is under 12 px.
  - Sans 400, Sans 600 and Mono 400 are preloaded.
  - The Sans list is Latin-1 plus `— – − … → σ χ ≥ ’`. The Mono list is ASCII plus `· × ° − —` (R8).
  - The committed files total ≤ 250,000 B.
- **Layout** (design §3), in px:

  | Viewport | Banners | Strip | Rail | Timeline | Canvas | Visible stage: none · card · list · both |
  |---|---|---|---|---|---|---|
  | 1600 × 900 | 20 + 20 | 44 | 48 | 72 | 1552 × 744 | 1552 · 1232 · 1280 · 960 (60 %) |
  | 1366 × 768, compact | 20 + 20 | 44 | 48 | 72 | 1318 × 612 | 1318 · 998 · 1046 · 998 (the card takes the slot) |
  | 1366 × 630, compact and short | 20 + 20 | 44 | 48 | 56 | 1318 × 490 | as at 1366 × 768 |

  The list is 272 px and the card 320 px. The layout is compact below 1500 px wide, and short below
  720 px tall. The list panels are M1.5b's, so in M1.5a the slot opens only for the card.
- **Budgets** (design §7; main §8.2).
  - On the desktop: TTI ≤ 3 s, LCP ≤ 2.5 s and CLS ≤ 0.1.
  - Fonts ≤ 250 KB committed.
  - Context ≤ 1.2 MB, fetched after the first frame.
  - Main bundle, JS + CSS gzipped: ≤ 354,732 + 51,200 B.
  - The rest are M1.5d's.
- **Readability rules stand** (main §9).
  - Colours are written only in `palette.ts` and `:root`.
  - Line widths are written only in `lineWidths.ts` or a `--line-*` token. CSS lines are whole
    pixels, at least 2.
  - `readability.test.ts` enforces both. Icons use `strokeWidth={LINE_PX.icon}`, never a literal.
- **Browser suites.** Run `npm run build` first, since they use `npm run preview` on port 5190. Port
  5191 is the controller's. Never stop a process you did not start.
- **CI** runs Playwright about 3.6× slower, on 2 cores. Time each new smoke test. One over about 15 s
  here gets `test.setTimeout(...)` with a comment giving the local time and the reason. Never raise
  the global 60 s.
- **Code.**
  - Edits are exact; each anchor occurs once. If a review has since changed an anchor, apply the
    stated intent.
  - Run `cd web && npm run lint && npm run typecheck` before each commit (`noUnusedLocals` and
    `noUnusedParameters` are on).
- **Captures.**
  - Run `cd web && npm run build && CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts`. The
    captures land in `web/captures/m1-5/` (git-ignored), and each report lists them.
  - The names are design §8's: `a-five-seconds-1600`, `-1366` and `-1366x630`, `a-3d-context`,
    `a-truth-3d`, `a-boundary-truth`, `a-replay` and `a-cursor-2x`. Later tasks retake them.
- **Commits.** Conventional, staged by file name, with no trailers.
- **Coordinates.** ENU metres; three.js maps (e, n, u) → (x = e, y = u, z = −n). UTM easting is
  `origin_easting + e`, and northing is `origin_northing + n` (notes §5).

## Review Focus

Each item is pinned by a test in its owning task:
1. **Resizes.** A resize across 1500 px or 720 px leaves the card in the wrong slot, stale bounds for
   the camera or the labels, or the canvas showing past the ring.
   - Task 2: the unit test `a panel never resizes the canvas`, and the smoke test
     `a resize across 1500 px and 720 px …`.
   - Task 8, smoke: `… at the farthest zoom-out it covers the canvas, and still does in a larger window`.
2. **The 1366 × 768 and 1366 × 630 layouts.**
   - Task 2: the `frameLayout` unit tests (1,046, 998 and 490 px).
   - Task 5, smoke: `below 1500 px the rates fold into one menu … and the strip fits`.
   - Task 10: the readability reference scenes at both sizes, and the axe scene `laptop, card in the
     list slot`.
3. **Fonts that fail to load.**
   - Task 1: `fontCoverage.test.ts`, covering the character tables, tabular figures and each
     fallback's overrides.
   - Task 1, smoke: `the fallback faces keep Plex's widths` and `with the Plex files blocked …
     nothing overflows, no two labels overlap`.
4. **The banner covering labels, or being covered.**
   - Task 2, smoke: `the classification banner at both edges … over everything`, checked with the
     keys list open and with a notice.
   - Task 2: the solver's bounds test, and `labelsOutside` (no label outside the visible stage or
     under `[data-chrome]`).
   - Task 10: the readability suite's `outside` and `underChrome`, zero in every scene.
5. **Keys that conflict.** Task 5, `keys.test.ts`:
   - every key is bound once, and none is claimed by a later slice;
   - every key a title names is bound;
   - with the keys list open, only `?` and Esc act.
6. **The lens switch's move (F11).** Task 3, smoke: `the lens bar stands at the visible stage's top
   left, beside the card; 1, 2 and 3 still switch; the furniture never overlaps`.
7. **The full-bleed map's pointer handling.** Task 2, smoke: `the map under the docked card`.
   - A click in the card keeps the selection.
   - A drag from the map across the card pans and selects nothing.
   - The wheel over the card leaves the zoom.
   - A click on open ground clears the selection.

## How this plan resolves the spec's open points

- **R1. Fonts go in `web/src/fonts/`.** Vite's `publicDir` is `../scenarios`, so `web/public/` is
  never served. `url('../fonts/…')` and `index.html`'s `/src/fonts/…` preloads resolve to one
  fingerprinted asset. Task 1 checks the built HTML, and falls back to a `transformIndexHtml` hook
  if Vite leaves the preloads unrewritten.
- **R2. The rail holds Draw only.** Its panels arrive in M1.5b and M1.5c. The keys control is the
  strip's `?`, as design §4.3's table puts it; the sketch's second `?` is not duplicated.
- **R3. Below 1500 px the card takes the list slot with a close control.** There is no list yet to
  go back to. M1.5b makes it the back control ("Tracks") and adds ↑/↓.
- **R4. The fit treats the furniture as an obstacle (design §3.1).** It keeps a 56 px band at the
  top (the lens bar's row), 24 px elsewhere, and centres the tile in the rest. The smoke framing
  test's formula follows.
- **R5. Zoom-out and the ring.**
  - The ring is three tiles wide, centred on the tile. Its outermost samples lie at ENU
    −10,225 … 20,455 m.
  - On the map, the canvas's four corners are kept inside it every frame, through tilt, turn and
    panel offsets.
  - The limit is `ringSide / max(canvas side)`, 1.28× past the fit at 1600 × 900 (design: "about
    1.4×", est.), since the fit keeps the lens bar's row. Task 10 reports it.
  - 3D keeps a distance limit, and the ring fades over its outer 2 km.
- **R6. The ring mesh stays at most 150,000 vertices.** It uses every other 40 m sample, with the
  tile's edges inserted, plus a skirt: 149,512 vertices. It is lit per pixel from a normal texture of
  the 40 m heights.
- **R7. The label reads `EXERCISE AREA · 10.24 KM`,** the tile as built (1,024 × 10 m). The drawn
  line joins the outermost samples, 10.23 km apart.
- **R8. The readout's off-map `—` renders in Plex Mono,** so the Mono list gains U+2014. Plex Mono's
  Latin-1 split carries it (U+2013–2014), and the coverage test checks.
- **R9. Map labels set identifiers (`D12`, `T12.3`, `V4`, `GS`) in Plex Mono** (F8), measured by a
  second ruler. Badges and area names stay Sans.
- **R10. The View-as legend stays under the lens bar** until the Layers panel takes it (M1.5c).
- **R11. The keys later slices own are claimed now** in `KEY_PLAN`:
  - `F` and `/` for M1.5b; `L`, `N` and `O` for M1.5c; `B` for M1.5d;
  - `C` and `X` for M2; `A` and `D` for M3.
- **R12. The zoom buttons move to M1.5b,** with fly-to, `F` and the off-screen chevrons: the camera
  commands the rig gains together. M1.5a arranges compass and scale bottom right, where they will
  join.
- **R13. Captures.** The `a-five-seconds-*` scenes are T+05:10 (tick 3100). The two 1366 ones show a
  selected custodian, so the card-in-slot rule is visible.
- **R14. Amendments.** The brief names design "§13" and "F1–F43". The design's amendments table is
  its §10, with the texts in notes §12. Its choices run to F46, all confirmed (OD13): F45 (the
  neutral notice) and F46 (the banner's tooltip) are built here, and F44 (the stale cue) in M1.5c.
  Neither document splits the amendments by slice, so Task 9 applies the texts for what M1.5a builds
  and the decision-level ones, and names each other text's slice.

## File structure

| File | Responsibility | Task |
|---|---|---|
| `web/src/fonts/*` (8 WOFF2, `OFL.txt`, `README.md`), `.gitattributes`, `web/index.html` | IBM Plex, self-hosted and preloaded | 1 |
| `web/src/ui/glyphs.ts` (+ test), `web/src/fontCoverage.test.ts`, `web/src/budgets.test.ts` | The characters each face draws; WOFF2 `cmap`, `GSUB`, `hhea`; budgets | 1, 8 |
| `web/src/ui/app.css`, `web/src/ui/icons.tsx`, `web/src/scene/lineWidths.ts` | Faces, tokens, the frame, the furniture; the icon set; `LINE_PX.icon`, `.boundary` | 1–8 |
| `web/src/ui/layout.ts` (+ test), `Banner.tsx`, `ToolRail.tsx`, `Panel.tsx`, `App.tsx`, `main.tsx`, `scene/Scene.tsx` | The frame's grid, the docked inspector, the full-bleed stage | 2, 3, 6, 8 |
| `web/src/ui/labelSolver.ts`, `LabelLayer.tsx`, `labels.ts`, `labelKeys.ts` | Labels inside the visible stage; Mono identifiers; the boundary label | 1, 2, 7 |
| `web/src/scene/cameraMath.ts`, `CameraRig.tsx` | `fitPose`; the ring clamp | 2, 8 |
| `web/src/ui/StageChrome.tsx`, `LensSwitch.tsx`, `Overlays.tsx`, `DrawTool.tsx`, `probe/ProbePanel.tsx` | The furniture, the lens bar, the neutral notice, the probe's pill | 2, 3 |
| `web/src/ui/Hud.tsx`, `hudMath.ts`, `format.ts` | The status strip, `T+` time, the time chip | 4 |
| `web/src/ui/Timeline.tsx`, `EventStrip.tsx`, `timelineMath.ts`, `keys.ts`, `state/store.ts` | The timeline band, the notice line, the rates menu, the key plan | 4–6, 8 |
| `web/src/ui/mgrs.ts` (+ test), `ui/fixtures/utm-reference.json`, `ui/CursorReadout.tsx`, `scene/pointer.ts` | Grid references and the readout | 6 |
| `web/src/scene/boundary.ts` (+ test), `Boundary.tsx` (replaces `TileEdge.tsx`), `palette.ts` | The exercise boundary | 7 |
| `tools/terrain/build_tile.py` (+ test); `scenarios/tiles/valley-of-fire/context.{json,u16}` | `--reference-points`, `--context` | 6, 8 |
| `web/src/scene/contextTerrain.ts` (+ test), `ContextTerrain.tsx`, `terrainMaterial.ts`, `web/src/startParams.ts` | The ring | 8 |
| `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`, `readability.spec.ts`, `a11y.spec.ts`, `web/src/readability.test.ts` | Tests and captures | 1–10 |
| `docs/specs/2026-09-24-skein-design.md`, `docs/specs/2026-09-28-m2-contested-design.md` | The amendments M1.5a owns | 9 |
| `docs/releases/m1-5a.md`, `docs/perf/m1-5/a-desktop.json`, `docs/roadmap.md`, `CLAUDE.md`, `.claude/agents/readability-auditor.md` | Close-out | 10 |

Each task's **Interfaces** block names what it takes from earlier tasks.

---

### Task 1: IBM Plex, the new tokens, and every text glyph as an icon

**Files:**
- Create:
  - `web/src/fonts/` (Step 1);
  - `web/src/ui/glyphs.ts` and `glyphs.test.ts`;
  - `web/src/fontCoverage.test.ts` and `web/src/budgets.test.ts`;
  - `web/e2e/capture-m1-5.spec.ts`.
- Modify:
  - `.gitattributes`, `web/index.html`;
  - `web/src/ui/app.css`, `icons.tsx`, `Hud.tsx`, `DronePanel.tsx`, `TrackPanel.tsx` and `DrawTool.tsx`;
  - `web/src/ui/labels.ts`, `labels.test.ts` and `LabelLayer.tsx`;
  - `web/src/scene/lineWidths.ts`, `web/src/readability.test.ts`;
  - `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `LINE_PX`, `LabelText`, `LabelState.measure`.
- Produces:
  - `ui/glyphs.ts`: `type Face = 'sans' | 'mono'`, `SANS_MARKS`, `MONO_MARKS`,
    `faceChars(face): ReadonlySet<number>`, `outsideFace(text, face): string[]`, `NAME_PROBLEM`,
    and `nameProblem(name): string | null`.
  - The tokens `--panel-raised`, `--banner`, `--banner-ink`, `--font-sans` and `--font-mono`, and the
    class `.mono`.
  - `LINE_PX.icon = 1.5`.
  - Icons, taking `{ size?: 16 | 20 }`: `DrawIcon`, `KeysIcon`, `CloseIcon`, `ChevronLeftIcon` and
    `ChevronRightIcon`. And `DotIcon`, `ChosenIcon` and `ChosenEarlierIcon`.
  - `LabelText.mono?: boolean`; `LabelState.measure: (text: string, mono: boolean) => number`.

- [ ] **Step 1: Take the font files from IBM's release**

From the latest `@ibm/plex-sans` and `@ibm/plex-mono` release archives on
https://github.com/IBM/plex/releases:
1. From `fonts/split/woff2/`, copy these into `web/src/fonts/` under the same names:
   - `IBMPlexSans-{Regular,SemiBold}-{Latin1,Pi,Greek}.woff2` (six files);
   - `IBMPlexMono-{Regular,SemiBold}-Latin1.woff2` (two files).
2. Copy the archive's `LICENSE.txt` to `web/src/fonts/OFL.txt`.
3. Keep the release's CSS open: Step 4 takes its `unicode-range` values.

If there is no `fonts/split/woff2/`, **stop and report**: subsetting needs a tool outside the
approved list.

Create `web/src/fonts/README.md`. It says:
- the files are IBM Plex Sans and Mono, © IBM Corp., under the SIL OFL 1.1 (`OFL.txt`; OD11);
- they are the Latin-1 split of Sans 400 and 600 and Mono 400 and 600, plus the Pi and Greek splits
  of Sans, unmodified from `fonts/split/woff2/`;
- the two release tags;
- `src/fontCoverage.test.ts` checks them;
- a `## SHA-256` section with the output of `cd web/src/fonts && sha256sum *.woff2`.

In `.gitattributes`, after `*.png binary` add `*.woff2 binary`.

- [ ] **Step 2: Write the failing tests**

Create `web/src/ui/glyphs.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { NAME_PROBLEM, faceChars, nameProblem, outsideFace } from './glyphs';

describe('the characters each Plex face draws (design §4.2)', () => {
  test("Sans draws Latin-1 and the words' marks; Mono the identifiers, clocks and coordinates", () => {
    expect(outsideFace('Valley Watch — Valley of Fire, NV · 11/12 held · χ² ≥ 5.99 → D12’s', 'sans')).toEqual([]);
    expect(outsideFace('T+05:10 / 20:00 · 11S QA 2231 3450 · 612 m · 36.43012° N · —', 'mono')).toEqual([]);
    expect(outsideFace('▸ ● ✓', 'sans')).toEqual(['▸', '●', '✓']);
    expect(outsideFace('σ', 'mono')).toEqual(['σ']);
    expect([faceChars('sans').has(0xff), faceChars('mono').has(0xe9)]).toEqual([true, false]);
  });

  test('an area name the type cannot show is refused, with the reason (build notes §6)', () => {
    expect([nameProblem('Ridge watch 2'), nameProblem('Crête Nord')]).toEqual([null, null]);
    expect([nameProblem('Ridge ✓'), nameProblem('山')]).toEqual([NAME_PROBLEM, NAME_PROBLEM]);
  });
});
```

Create `web/src/fontCoverage.test.ts`:
```ts
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';
import { type Face, faceChars, outsideFace } from './ui/glyphs';

/*
 * Font coverage (design §4.2; build notes §6, I-5): every character the view shows as text is one its IBM Plex face draws,
 * so no text falls back to a system font. The committed WOFF2 files are read with Node's Brotli.
 */

const SRC = fileURLToPath(new URL('.', import.meta.url));
const FONTS = join(SRC, 'fonts');
const CSS = readFileSync(join(SRC, 'ui/app.css'), 'utf8');

/** WOFF2's known table tags, by the index a table directory entry's flags carry (WOFF2, table 1). */
const KNOWN_TAGS = ('cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx ' +
  'BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG_ sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort ' +
  'morx opbd prop trak Zapf Silf Glat Gloc Feat Sill').split(' ').map((t) => t.replace('_', ' '));

interface Table {
  data: DataView;
  transformed: boolean;
}

/** A WOFF2 file's tables, decompressed, each with whether WOFF2 stored it transformed. */
function woff2(file: string): Map<string, Table> {
  const bytes = readFileSync(join(FONTS, file));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== 0x774f4632 || view.getUint32(4) === 0x74746366) throw new Error(`${file}: not a single WOFF2 font`);
  let p = 48;
  const base128 = (): number => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const b = bytes[p++];
      v = v * 128 + (b & 0x7f);
      if ((b & 0x80) === 0) return v;
    }
    throw new Error(`${file}: a UIntBase128 longer than 5 bytes`);
  };
  const entries: { tag: string; length: number; transformed: boolean }[] = [];
  for (let t = 0; t < view.getUint16(12); t++) {
    const flags = bytes[p++];
    let tag = KNOWN_TAGS[flags & 0x3f];
    if ((flags & 0x3f) === 63) {
      tag = bytes.toString('latin1', p, p + 4);
      p += 4;
    }
    const original = base128();
    // glyf and loca are transformed at version 0; every other table only at a non-zero version.
    const transformed = tag === 'glyf' || tag === 'loca' ? flags >> 6 === 0 : flags >> 6 !== 0;
    entries.push({ tag, length: transformed ? base128() : original, transformed });
  }
  // The tables follow one another in directory order, unpadded, in one Brotli stream.
  const data = brotliDecompressSync(bytes.subarray(p, p + view.getUint32(20)));
  const tables = new Map<string, Table>();
  let at = 0;
  for (const e of entries) {
    tables.set(e.tag, { data: new DataView(data.buffer, data.byteOffset + at, e.length), transformed: e.transformed });
    at += e.length;
  }
  return tables;
}

function table(tables: Map<string, Table>, tag: string): DataView {
  const t = tables.get(tag);
  if (!t) throw new Error(`no ${tag} table`);
  return t.data;
}

/** The glyph a code point maps to in a `cmap`, format 12 or 4 in a Unicode encoding; 0 for none. */
function glyphOf(cmap: DataView): (cp: number) => number {
  let f12 = -1;
  let f4 = -1;
  for (let i = 0; i < cmap.getUint16(2); i++) {
    const [platform, encoding, offset] = [cmap.getUint16(4 + i * 8), cmap.getUint16(6 + i * 8), cmap.getUint32(8 + i * 8)];
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    if (cmap.getUint16(offset) === 12) f12 = offset;
    if (cmap.getUint16(offset) === 4) f4 = offset;
  }
  if (f12 >= 0) {
    return (cp) => {
      for (let g = 0; g < cmap.getUint32(f12 + 12); g++) {
        const o = f12 + 16 + g * 12;
        if (cp >= cmap.getUint32(o) && cp <= cmap.getUint32(o + 4)) return cmap.getUint32(o + 8) + (cp - cmap.getUint32(o));
      }
      return 0;
    };
  }
  if (f4 < 0) throw new Error('no Unicode cmap');
  const segs = cmap.getUint16(f4 + 6) / 2;
  const [ends, starts] = [f4 + 14, f4 + 16 + segs * 2];
  const [deltas, offsets] = [starts + segs * 2, starts + segs * 4];
  return (cp) => {
    for (let s = 0; s < segs; s++) {
      if (cp > cmap.getUint16(ends + s * 2)) continue;
      const start = cmap.getUint16(starts + s * 2);
      if (cp < start) return 0;
      const [delta, range] = [cmap.getInt16(deltas + s * 2), cmap.getUint16(offsets + s * 2)];
      if (range === 0) return (cp + delta) & 0xffff;
      const g = cmap.getUint16(offsets + s * 2 + range + (cp - start) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/** Whether `GSUB` lists `tnum`, or the digits 0–9 share one advance width: figures tabular either way. */
function tabular(tables: Map<string, Table>): boolean {
  const gsub = tables.get('GSUB')?.data;
  if (gsub) {
    const list = gsub.getUint16(6);
    for (let i = 0; i < gsub.getUint16(list); i++) {
      const o = list + 2 + i * 6;
      if (String.fromCharCode(...[0, 1, 2, 3].map((k) => gsub.getUint8(o + k))) === 'tnum') return true;
    }
  }
  const glyph = glyphOf(table(tables, 'cmap'));
  const metrics = table(tables, 'hhea').getUint16(34);
  const hmtx = tables.get('hmtx')!;
  // A transformed hmtx is a flags byte, then the advances alone; otherwise (advance, lsb) pairs.
  const advance = (g: number) => (hmtx.transformed ? hmtx.data.getUint16(1 + Math.min(g, metrics - 1) * 2) : hmtx.data.getUint16(Math.min(g, metrics - 1) * 4));
  return new Set([...'0123456789'].map((c) => advance(glyph(c.codePointAt(0)!)))).size === 1;
}

interface Declared {
  family: string;
  weight: number;
  /** The WOFF2 file under fonts/, or null for a local fallback. */
  file: string | null;
  range: [number, number][];
  block: string;
}

/** Every `@font-face` in app.css. */
function declared(): Declared[] {
  return [...CSS.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, block]) => ({
    family: /font-family:\s*'([^']+)'/.exec(block)![1],
    weight: Number(/font-weight:\s*(\d+)/.exec(block)![1]),
    file: /url\('\.\.\/fonts\/([^']+)'\)/.exec(block)?.[1] ?? null,
    range: (/unicode-range:\s*([^;]+);/.exec(block)?.[1] ?? 'U+0-10FFFF').split(',').map((part): [number, number] => {
      const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
      return [parseInt(a, 16), parseInt(b ?? a, 16)];
    }),
    block,
  }));
}

const ROLE: Record<string, Face> = { 'IBM Plex Sans': 'sans', 'IBM Plex Mono': 'mono' };
const hex = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
const claims = (f: Declared, cp: number) => f.range.some(([a, b]) => cp >= a && cp <= b);

describe('the Plex faces draw every character their role shows (design §4.2)', () => {
  const faces = declared().filter((f) => f.file !== null);

  test('the faces are Sans 400 and 600 and Mono 400 and 600, from committed files, every file declared', () => {
    expect([...new Set(faces.map((f) => `${f.family} ${f.weight}`))].sort()).toEqual(['IBM Plex Mono 400', 'IBM Plex Mono 600', 'IBM Plex Sans 400', 'IBM Plex Sans 600']);
    const files = [...new Set(faces.map((f) => f.file!))].sort();
    expect(readdirSync(FONTS).filter((n) => n.endsWith('.woff2')).sort()).toEqual(files);
    for (const f of files) expect(statSync(join(FONTS, f)).size, f).toBeGreaterThan(0);
  });

  test("each face draws its role's characters, each from a file whose unicode-range claims it", () => {
    const missing: string[] = [];
    for (const key of new Set(faces.map((f) => `${f.family}|${f.weight}`))) {
      const [family, weight] = key.split('|');
      const files = faces.filter((f) => f.family === family && String(f.weight) === weight).map((f) => ({ f, glyph: glyphOf(table(woff2(f.file!), 'cmap')) }));
      for (const cp of faceChars(ROLE[family])) {
        if (!files.some(({ f, glyph }) => claims(f, cp) && glyph(cp) !== 0)) missing.push(`${family} ${weight}: ${hex(cp)} ${String.fromCodePoint(cp)}`);
      }
    }
    expect(missing).toEqual([]);
  });

  test("Plex Sans keeps tabular figures after IBM's split", () => {
    const withDigits = faces.filter((f) => f.family === 'IBM Plex Sans' && claims(f, 0x30));
    expect(withDigits.length).toBe(2);
    for (const f of withDigits) expect(tabular(woff2(f.file!)), f.file!).toBe(true);
  });
});

describe('the words the view shows draw in Plex Sans (design §4.2)', () => {
  const sources = (dir = ''): string[] =>
    readdirSync(join(SRC, dir)).flatMap((name) => {
      const path = dir ? `${dir}/${name}` : name;
      if (statSync(join(SRC, path)).isDirectory()) return name === 'wasm' || name === 'fixtures' ? [] : sources(path);
      return /\.(ts|tsx|css)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
    });

  test('every non-ASCII character in the source is one Plex Sans draws: every other mark is an icon', () => {
    const found: string[] = [];
    for (const path of sources()) {
      const text = readFileSync(join(SRC, path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
      const odd = outsideFace([...text].filter((c) => c.codePointAt(0)! > 0x7e).join(''), 'sans');
      if (odd.length > 0) found.push(`${path}: ${odd.map((c) => `${hex(c.codePointAt(0)!)} ${c}`).join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  test('the scenario, area and tile names the chrome shows draw in Plex Sans', () => {
    const root = join(SRC, '../../scenarios');
    const names: string[] = [];
    for (const f of readdirSync(root).filter((n) => n.endsWith('.json'))) {
      const s = JSON.parse(readFileSync(join(root, f), 'utf8')) as { name: string; areas?: { name: string }[] };
      names.push(s.name, ...(s.areas ?? []).map((a) => a.name));
    }
    for (const d of readdirSync(join(root, 'tiles'))) names.push((JSON.parse(readFileSync(join(root, 'tiles', d, 'tile.json'), 'utf8')) as { name: string }).name);
    expect(names.flatMap((n) => outsideFace(n, 'sans').map((c) => `${n}: ${c}`))).toEqual([]);
  });
});

test("each metric-matched fallback's ascent, descent and line gap are Plex's own at its size-adjust (design §4.2)", () => {
  const off: string[] = [];
  for (const fb of declared().filter((f) => f.file === null)) {
    const family = fb.family === 'Plex Sans Fallback' ? 'IBM Plex Sans' : 'IBM Plex Mono';
    const t = woff2(declared().find((f) => f.family === family && f.weight === fb.weight && claims(f, 0x41))!.file!);
    const [upm, hhea] = [table(t, 'head').getUint16(18), table(t, 'hhea')];
    const adjust = Number(/size-adjust:\s*([\d.]+)%/.exec(fb.block)![1]) / 100;
    const want = { ascent: hhea.getInt16(4), descent: -hhea.getInt16(6), 'line-gap': hhea.getInt16(8) };
    for (const [k, units] of Object.entries(want)) {
      const v = (100 * units) / upm / adjust;
      const got = Number(new RegExp(`${k}-override:\\s*([\\d.]+)%`).exec(fb.block)?.[1]);
      if (!(Math.abs(got - v) <= 0.05)) off.push(`${fb.family} ${fb.weight}: ${k}-override: ${v.toFixed(2)}%, not ${got}%`);
    }
  }
  expect(off).toEqual([]);
});
```

Create `web/src/budgets.test.ts`:
```ts
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

/* The asset budgets of design §7 that a file's size decides (build notes §8: `ls -l`). */
const SRC = fileURLToPath(new URL('.', import.meta.url));

describe('asset budgets (design §7)', () => {
  test('the committed Plex files take at most 250 KB', () => {
    const dir = join(SRC, 'fonts');
    const bytes = readdirSync(dir).filter((f) => f.endsWith('.woff2')).reduce((n, f) => n + statSync(join(dir, f)).size, 0);
    console.log(`fonts: ${bytes} B`);
    expect(bytes).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(250_000);
  });
});
```

In `web/src/readability.test.ts`:
1. Replace the whole `one type family, tabular figures, nothing under 12 px anywhere` test (from its
   `test(` line through its `});`) with:
```ts
  test('one type family, IBM Plex: Sans for words, Mono for identifiers, clocks and coordinates; tabular figures; nothing under 12 px', () => {
    const css = read(STYLESHEET);
    const { tokens, rest } = cssTokens();
    expect(tokens['font-sans']).toBe("'IBM Plex Sans', 'Plex Sans Fallback', sans-serif");
    expect(tokens['font-mono']).toBe("'IBM Plex Mono', 'Plex Mono Fallback', monospace");
    expect(css).toMatch(/:root\s*{[^}]*font-family: var\(--font-sans\);/);
    // Outside the @font-face rules a family is only ever one of the two tokens, and no script sets one.
    const families = [...rest.replace(/@font-face\s*{[^}]*}/g, '').matchAll(/font-family:\s*([^;}]+)/g)].map((m) => m[1].trim());
    expect(families.length).toBeGreaterThan(0);
    expect(families.filter((f) => f !== 'var(--font-sans)' && f !== 'var(--font-mono)')).toEqual([]);
    expect(sources().filter(isScript).filter((p) => /fontFamily|font-family/.test(read(p)))).toEqual([]);
    const faces = new Set([...css.matchAll(/@font-face\s*{[^}]*?font-family:\s*'([^']+)'/g)].map((m) => m[1]));
    expect(faces).toEqual(new Set(['IBM Plex Sans', 'IBM Plex Mono', 'Plex Sans Fallback', 'Plex Mono Fallback']));
    expect(css).toMatch(/font-variant-numeric: tabular-nums/);
    expect(css).toMatch(new RegExp(`:root\\s*{[^}]*font-size: ${ROOT_PX}px`));
    const sizes = sources().flatMap((path) => fontSizes(read(path), isScript(path), tokens).map((s) => ({ path, ...s })));
    expect(sizes.length).toBeGreaterThan(0);
    expect(sizes.filter(tooSmall).map(({ path, decl, px }) => `${path}: ${decl} (${px} px)`)).toEqual([]);
  });
```
2. In `the notices and the falling custody figure reach 4.5:1: …`, replace its first expectation
   (`text` on `line`) with:
```ts
    // The neutral notice, and chip grounds (F45, F6).
    for (const ink of ['text', 'muted', 'control']) expect(contrast(parseHex(tokens[ink]), parseHex(tokens['panel-raised'])), ink).toBeGreaterThanOrEqual(4.5);
```
   After that test, insert:
```ts
  test('the classification banner: white on its green reaches 4.5:1, and the green is used for nothing else (OD10)', () => {
    expect(tokens.banner).toBe('#007a33');
    expect(contrast(parseHex(tokens['banner-ink']), parseHex(tokens.banner))).toBeGreaterThanOrEqual(4.5);
    const css = cssTokens().rest.replace(/\/\*[\s\S]*?\*\//g, '');
    expect([...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , d]) => /var\(--banner(-ink)?\)/.test(d)).map(([, s]) => s.trim())).toEqual(['.banner']);
  });
```

In `web/src/ui/labels.test.ts`, every expected `droneLabel`, `trackLabel` and `ghostLabel` literal gains
`mono: true` after its `line1`. `toEqual` counts the new field.

In `web/e2e/smoke.spec.ts`:
1. Change the first import to `import { type BrowserContext, type Page, expect, test } from '@playwright/test';`.
2. The dot becomes an icon, so the custody figure's text starts with its count:
   - `/^● \d+\/12( held| · duplicates)$/` (twice) becomes `/^\d+\/12( held| · duplicates)$/`;
   - `/^● \d+\/12 in custody · evaluator$/` becomes `/^\d+\/12 in custody · evaluator$/`.
3. After `keyPrefix`, add `platformFonts`; then append the two tests after it:
```ts
/** The platform fonts that drew the text of the element `selector` (CDP `CSS.getPlatformFontsForNode`). */
async function platformFonts(page: Page, selector: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument');
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
  await cdp.detach();
  return fonts.map((f) => f.familyName);
}
```
```ts
test("the chrome draws in IBM Plex, and the fallback faces keep Plex's widths, so the swap moves nothing (design §4.2)", async ({ page }) => {
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(() => document.fonts.ready);
  // The platform may name a weight's face in full (`IBM Plex Sans SemiBold`): the family is the prefix.
  expect(await platformFonts(page, '.brand')).toEqual([expect.stringMatching(/^IBM Plex Sans/)]);
  expect(await platformFonts(page, '[data-testid="clock"]')).toEqual([expect.stringMatching(/^IBM Plex Mono/)]);
  const faces = [400, 600].flatMap((weight) => [
    { plex: "'IBM Plex Sans'", fallback: "'Plex Sans Fallback'", weight },
    { plex: "'IBM Plex Mono'", fallback: "'Plex Mono Fallback'", weight },
  ]);
  const measured = await page.evaluate(async (list) => {
    const sample = 'SKEIN Valley Watch · 11/12 held · 13 custody · 37 search · T+05:10 D37 T12.26 0123456789';
    const ctx = document.createElement('canvas').getContext('2d')!;
    const out: { face: string; loaded: boolean; ratio: number }[] = [];
    for (const f of list) {
      const loaded = await Promise.all([document.fonts.load(`${f.weight} 100px ${f.plex}`, sample), document.fonts.load(`${f.weight} 100px ${f.fallback}`, sample)])
        .then((r) => r.every((x) => x.length > 0))
        .catch(() => false);
      ctx.font = `${f.weight} 100px ${f.plex}`;
      const plex = ctx.measureText(sample).width;
      ctx.font = `${f.weight} 100px ${f.fallback}`;
      out.push({ face: `${f.fallback} ${f.weight}`, loaded, ratio: ctx.measureText(sample).width / plex });
    }
    return out;
  }, faces);
  console.log(JSON.stringify(measured));
  expect(measured.filter((m) => !m.loaded).map((m) => m.face), 'a fallback with no local Arial, Liberation, Courier New or Cousine').toEqual([]);
  // Within 1 %: a miss prints the factor to multiply that face's size-adjust by.
  expect(measured.filter((m) => Math.abs(m.ratio - 1) > 0.01).map((m) => `${m.face}: ratio ${m.ratio.toFixed(4)}; size-adjust × ${(1 / m.ratio).toFixed(4)}`)).toEqual([]);
});

test('with the Plex files blocked, the frame falls back to its metric-matched faces: nothing overflows, no two labels overlap', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route(/\.woff2(\?|$)/, (route) => route.abort());
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3100);
  });
  await page.waitForTimeout(900);
  expect(await platformFonts(page, '.brand')).toEqual([expect.stringMatching(/^(Arial|Liberation Sans|Arimo)/)]);
  expect(await platformFonts(page, '[data-testid="clock"]')).toEqual([expect.stringMatching(/^(Courier New|Liberation Mono|Cousine)/)]);
  const facts = await page.evaluate(() => {
    const header = document.querySelector('header')!;
    const boxes = [...document.querySelectorAll('.label:not([hidden])')].map((e) => e.getBoundingClientRect());
    let overlaps = 0;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    return { overflow: header.scrollWidth - header.clientWidth, labels: boxes.length, overlaps };
  });
  expect(facts.labels).toBeGreaterThan(0);
  expect(facts).toMatchObject({ overflow: 0, overlaps: 0 });
  expect(errors).toEqual([]);
});
```

Create `web/e2e/capture-m1-5.spec.ts`:
```ts
import { type Page, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/*
 * M1.5a's screenshots (design §8), for the controller, the reviewers and M1.5d's design review (opt-in):
 *   CAPTURE=1 npx playwright test e2e/capture-m1-5.spec.ts
 * Written to web/captures/m1-5/<name>.png, which git ignores. Valley Watch, seed 1, paused.
 */

const OUT = fileURLToPath(new URL('../captures/m1-5/', import.meta.url));

interface Store {
  getState(): { session: object | null; curr: { links: Float32Array } | null; pause(): void; seek(tick: number): Promise<void>; select(s: { kind: 'drone'; id: number } | null): void };
}
type Win = { __skeinStore: Store };

/** Valley Watch, seed 1, at `width × height`, paused on `tick`, drawn. */
async function openAt(page: Page, width: number, height: number, tick: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async (t) => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(t);
  }, tick);
  await page.waitForTimeout(900);
}

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

test('@capture a-five-seconds-1600: the five-second scene, T+05:10, at 1600 × 900', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await shot(page, 'a-five-seconds-1600');
});
```

- [ ] **Step 3: Run the tests and watch them fail**

Run: `cd web && npx vitest run src/ui/glyphs.test.ts src/fontCoverage.test.ts src/budgets.test.ts src/readability.test.ts src/ui/labels.test.ts`
Expected: FAIL.
- `./glyphs` does not resolve.
- `declared()` throws: app.css has no `@font-face`.
- `font-sans` and `panel-raised` are undefined.
- `labels.test.ts` finds no `mono`.
- `budgets.test.ts` passes.

- [ ] **Step 4: Implement**

Create `web/src/ui/glyphs.ts`:
```ts
/*
 * The characters each IBM Plex face must draw (design §4.2; build notes §6). Plex Sans draws the words: printable ASCII,
 * the no-break space to ÿ, and the few marks the words use. Plex Mono draws identifiers, clocks, coordinates and the
 * timeline readout: ASCII and their marks, the readout's off-map dash among them. Every other mark is an icon
 * (`icons.tsx`). `fontCoverage.test.ts` reads the committed files' character tables against these lists.
 */

export type Face = 'sans' | 'mono';

export const SANS_MARKS = '—–−…→σχ≥’';
export const MONO_MARKS = '·×°−—';

const codes = (s: string) => [...s].map((c) => c.codePointAt(0)!);
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const LISTS: Record<Face, ReadonlySet<number>> = {
  sans: new Set([...run(0x20, 0x7e), ...run(0xa0, 0xff), ...codes(SANS_MARKS)]),
  mono: new Set([...run(0x20, 0x7e), ...codes(MONO_MARKS)]),
};

/** The code points `face` must draw. */
export function faceChars(face: Face): ReadonlySet<number> {
  return LISTS[face];
}

/** The characters of `text` that `face` does not draw, each once, in order. */
export function outsideFace(text: string, face: Face): string[] {
  const out: string[] = [];
  for (const c of text) if (!LISTS[face].has(c.codePointAt(0)!) && !out.includes(c)) out.push(c);
  return out;
}

/** Why an area name is refused: the map could not draw it in its own type. */
export const NAME_PROBLEM = 'The map cannot show a character in this name: use letters, digits and common punctuation';

/** The operator's area name against the Sans list (build notes §6): the reason it is refused, or null. */
export function nameProblem(name: string): string | null {
  return outsideFace(name, 'sans').length > 0 ? NAME_PROBLEM : null;
}
```

In `web/src/ui/app.css`, insert at the top of the file, before `:root {`, the rules below. The
`unicode-range` values are IBM's; if the release's CSS differs, copy its values verbatim, since the
coverage test is the check.
```css
/*
 * IBM Plex (design §4.2, OD11): self-hosted from IBM's release under the OFL (fonts/OFL.txt), the Latin-1 split of each
 * face with the Pi and Greek splits the Sans words need, each with IBM's `unicode-range`. `fontCoverage.test.ts` reads
 * every file's character table against the characters its role shows. Sans 400 and 600 and Mono 400 are preloaded.
 */
@font-face { font-family: 'IBM Plex Sans'; font-weight: 400; font-display: swap; src: url('../fonts/IBMPlexSans-Regular-Latin1.woff2') format('woff2'); unicode-range: U+0000, U+000D, U+0020-007E, U+00A0-00A3, U+00A4-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+2074, U+20AC, U+2122, U+2212, U+FB01-FB02; }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 400; font-display: swap; src: url('../fonts/IBMPlexSans-Regular-Pi.woff2') format('woff2'); unicode-range: U+0E3F, U+2032-2033, U+2070, U+2075-2079, U+2080-2081, U+2083, U+2085-2089, U+2113, U+2116, U+2126, U+212E, U+2150-2151, U+2153-215E, U+2190-2199, U+21A9-21AA, U+21B0-21B3, U+21B6-21B7, U+21BA-21BB, U+21C4, U+21C6, U+2202, U+2206, U+220F, U+2211, U+221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+25CA, U+2713, U+274C, U+2B0E-2B11, U+EBE1-EBE7, U+ECE0, U+EFCC; }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 400; font-display: swap; src: url('../fonts/IBMPlexSans-Regular-Greek.woff2') format('woff2'); unicode-range: U+0384-038A, U+038C, U+038E-03A1, U+03A3-03CE; }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 600; font-display: swap; src: url('../fonts/IBMPlexSans-SemiBold-Latin1.woff2') format('woff2'); unicode-range: U+0000, U+000D, U+0020-007E, U+00A0-00A3, U+00A4-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+2074, U+20AC, U+2122, U+2212, U+FB01-FB02; }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 600; font-display: swap; src: url('../fonts/IBMPlexSans-SemiBold-Pi.woff2') format('woff2'); unicode-range: U+0E3F, U+2032-2033, U+2070, U+2075-2079, U+2080-2081, U+2083, U+2085-2089, U+2113, U+2116, U+2126, U+212E, U+2150-2151, U+2153-215E, U+2190-2199, U+21A9-21AA, U+21B0-21B3, U+21B6-21B7, U+21BA-21BB, U+21C4, U+21C6, U+2202, U+2206, U+220F, U+2211, U+221A, U+221E, U+222B, U+2248, U+2260, U+2264-2265, U+25CA, U+2713, U+274C, U+2B0E-2B11, U+EBE1-EBE7, U+ECE0, U+EFCC; }
@font-face { font-family: 'IBM Plex Sans'; font-weight: 600; font-display: swap; src: url('../fonts/IBMPlexSans-SemiBold-Greek.woff2') format('woff2'); unicode-range: U+0384-038A, U+038C, U+038E-03A1, U+03A3-03CE; }
@font-face { font-family: 'IBM Plex Mono'; font-weight: 400; font-display: swap; src: url('../fonts/IBMPlexMono-Regular-Latin1.woff2') format('woff2'); unicode-range: U+0000, U+000D, U+0020-007E, U+00A0-00A3, U+00A4-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+2074, U+20AC, U+2122, U+2212, U+FB01-FB02; }
@font-face { font-family: 'IBM Plex Mono'; font-weight: 600; font-display: swap; src: url('../fonts/IBMPlexMono-SemiBold-Latin1.woff2') format('woff2'); unicode-range: U+0000, U+000D, U+0020-007E, U+00A0-00A3, U+00A4-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2013-2014, U+2018-201A, U+201C-201E, U+2020-2022, U+2026, U+2030, U+2039-203A, U+2044, U+2074, U+20AC, U+2122, U+2212, U+FB01-FB02; }
/*
 * Metric-matched fallbacks (design §4.2): the platform's Arial or Courier New (Liberation, Arimo or Cousine on Linux),
 * scaled to Plex's widths (`size-adjust`, measured by the smoke test "the fallback faces keep Plex's widths") and set on
 * Plex's ascent, descent and line gap at that size (`fontCoverage.test.ts`), so the swap to Plex moves nothing.
 */
@font-face { font-family: 'Plex Sans Fallback'; font-weight: 400; src: local('Arial'), local('ArialMT'), local('Liberation Sans'), local('LiberationSans'), local('Arimo'); size-adjust: 100%; ascent-override: 102.5%; descent-override: 27.5%; line-gap-override: 0%; }
@font-face { font-family: 'Plex Sans Fallback'; font-weight: 600; src: local('Arial Bold'), local('Arial-BoldMT'), local('Liberation Sans Bold'), local('LiberationSans-Bold'), local('Arimo Bold'); size-adjust: 100%; ascent-override: 102.5%; descent-override: 27.5%; line-gap-override: 0%; }
@font-face { font-family: 'Plex Mono Fallback'; font-weight: 400; src: local('Courier New'), local('CourierNewPSMT'), local('Liberation Mono'), local('LiberationMono'), local('Cousine'); size-adjust: 100%; ascent-override: 102.5%; descent-override: 27.5%; line-gap-override: 0%; }
@font-face { font-family: 'Plex Mono Fallback'; font-weight: 600; src: local('Courier New Bold'), local('CourierNewPS-BoldMT'), local('Liberation Mono Bold'), local('LiberationMono-Bold'), local('Cousine Bold'); size-adjust: 100%; ascent-override: 102.5%; descent-override: 27.5%; line-gap-override: 0%; }
```
The fallbacks' `size-adjust` and overrides are measurements, finalised in Step 5.

In the same file:
- In `:root`, replace:
```css
  font-family: Inter, system-ui, -apple-system, 'Segoe UI', sans-serif;
  font-size: 13px;
  line-height: 1.3;
```
with:
```css
  /* A raised neutral ground (design §4.1, F6): hover, chip grounds, the neutral notice. */
  --panel-raised: #182230;
  /* The classification marking (OD10): a marking, never a state (spec §9 rule 1). White on it reads 5.5:1. */
  --banner: #007a33;
  --banner-ink: #ffffff;
  /* One type family, IBM Plex (design §4.2, F8): Sans for words, Mono for identifiers, clocks and coordinates. */
  --font-sans: 'IBM Plex Sans', 'Plex Sans Fallback', sans-serif;
  --font-mono: 'IBM Plex Mono', 'Plex Mono Fallback', monospace;
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 18px;
```
- After the `button, input, select { … }` rule, add:
```css
/* Identifiers, clocks, coordinates and the timeline readout (design §4.2, F8). */
.mono { font-family: var(--font-mono); }
/* An icon of the hand-built set (design §4.12, TR4): strokes stay 1.5 px at 16 and 20 px. */
.icon * { vector-effect: non-scaling-stroke; }
```
- Make these edits:
  - In `.custody-figure { … font-size: 20px; …}`, add `line-height: 24px;` after `font-size: 20px;`.
  - Replace `.custody-figure .dot { color: var(--friendly); }` with
    `.custody-figure .dot { display: inline-flex; margin-right: 6px; vertical-align: 1px; color: var(--friendly); }`.
  - In `.panel h2 { … }`, add `line-height: 20px;`.
  - In `.alternatives .mark { … }`, add `vertical-align: -3px;`.
- After the `.draw-popover input` rule, add:
```css
.draw-popover .field-problem { max-width: 220px; font-size: 12px; line-height: 16px; color: var(--attention); white-space: normal; }
```

In `web/index.html`, after `<title>Skein</title>`, insert:
```html
    <!-- The three faces of the first paint (design §4.2): Vite fingerprints them with the stylesheet's copies. -->
    <link rel="preload" href="/src/fonts/IBMPlexSans-Regular-Latin1.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/src/fonts/IBMPlexSans-SemiBold-Latin1.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/src/fonts/IBMPlexMono-Regular-Latin1.woff2" as="font" type="font/woff2" crossorigin />
```

In `web/src/scene/lineWidths.ts`, after `drawOutline: 2,` insert:
```ts
  /** An icon's stroke (design §4.12): 1.5 px at 16 and 20 px, held by `vector-effect`. */
  icon: 1.5,
```

In `web/src/ui/icons.tsx`, replace the opening comment (`/*` … `*/`) with the first block below
(imports, then the new comment), and append the second block after `NextIcon`:
```tsx
import type { ReactNode } from 'react';
import { LINE_PX } from '../scene/lineWidths';

/*
 * The hand-built icon set (design §4.12, TR4): every non-letter mark the view shows, on a 16 px grid drawn at 16 px, or
 * 20 px in the tool rail, in the text colour. Filled shapes for the transport (⏮ ⏭ ▶ may draw as colour emoji), 1.5 px
 * strokes for the rest. Each icon's button carries its name and key; the icon is hidden from assistive technology.
 */
```
```tsx
/** A stroked icon of the set, from its shapes on the 16 px grid. */
function stroked(shapes: ReactNode) {
  return function Icon({ size = 16 }: { size?: 16 | 20 }) {
    return (
      <svg className="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={LINE_PX.icon} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {shapes}
      </svg>
    );
  };
}

/** Draw a watch area: an outline with its first point. */
export const DrawIcon = stroked(<><path d="M2.5 12.5 5 3.5l8.5 2.5-2 7.5z" /><circle cx="2.5" cy="12.5" r="1.25" fill="currentColor" /></>);
/** The keys list: a keyboard. */
export const KeysIcon = stroked(<><rect x="1.75" y="4.25" width="12.5" height="7.5" rx="1.5" /><path d="M4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01M5 9.5h6" /></>);
export const CloseIcon = stroked(<path d="m4 4 8 8m0-8-8 8" />);
export const ChevronLeftIcon = stroked(<path d="M10 3.5 5.5 8l4.5 4.5" />);
export const ChevronRightIcon = stroked(<path d="m6 3.5 4.5 4.5L6 12.5" />);
/** WHY's option chosen in an earlier round, where the text had ▹: the pointer, open. */
export const ChosenEarlierIcon = stroked(<path d="M5 3.5v9l7-4.5z" />);

/** WHY's chosen option, where the text had ▸: the pointer, filled. */
export function ChosenIcon() {
  return (
    <svg {...box}>
      <path d="M5 3.5v9l7-4.5z" />
    </svg>
  );
}

/** The custody figure's dot, drawn: not the ● character (design §4.2). */
export function DotIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <circle cx="6" cy="6" r="4" />
    </svg>
  );
}
```

In `web/src/ui/Hud.tsx`:
- Import `DotIcon` beside `PauseIcon` and `PlayIcon`.
- Replace `<span className="dot">●</span> {figure.text}` with the following. The dot's margin is
  CSS, so the text has no leading space.
```tsx
            <span className="dot">
              <DotIcon />
            </span>
            {figure.text}
```

In `web/src/ui/DronePanel.tsx`:
- Import `{ ChosenEarlierIcon, ChosenIcon } from './icons'`.
- Replace `{row.chosen ? (choice.current ? '▸' : '▹') : ''}` with
  `{row.chosen ? choice.current ? <ChosenIcon /> : <ChosenEarlierIcon /> : null}`.
- In the comment below it, "the ▸ is hidden from it" becomes "the icon is hidden from it".
- Replace both `<h2>D{id}</h2>` with `<h2 className="mono">D{id}</h2>`.

In `web/src/ui/TrackPanel.tsx`, replace both `<h2>{name}</h2>` with `<h2 className="mono">{name}</h2>`.

In `web/src/ui/labels.ts`:
- In `LabelText`, after `rampS?: number;`, add:
```ts
  /** Line 1 is an identifier, set in Plex Mono (design §4.2, F8): a drone, track, ghost or the station. */
  mono?: boolean;
```
- In `trackLabel` (four returns) and `droneLabel` (two returns), each literal that starts
  `{ line1, ` becomes `{ line1, mono: true, `.
- In `ghostLabel`, the return becomes:
```ts
  return { line1: `V${vehicle + 1}`, mono: true, line2: '', tone: 'truth', priority: PRIORITY.ghost };
```

In `web/src/ui/LabelLayer.tsx`:
- `measure: (text: string) => number;` and `newLabelState`'s parameter take `(text: string, mono: boolean) => number`.
- `station: { line1: 'GS', …` becomes `station: { line1: 'GS', mono: true, …`.
- In `add`, replace `st.measure(text.line1)` with `st.measure(text.line1, text.mono === true)` and
  `st.measure(text.line2)` with `st.measure(text.line2, false)`.
- In `show`, after the block that writes `p.l1.textContent`, add:
```ts
  const l1Class = text.mono ? 'l1 mono' : 'l1';
  if (p.l1.className !== l1Class) p.l1.className = l1Class;
```
- In `LabelLayer`:
  - Add `const probeMono = useRef<HTMLSpanElement>(null);` after `probe`.
  - In the effect, add `const rulerMono = probeMono.current;`, and `!rulerMono` to the early return.
  - Render `<span ref={probeMono} className="label-probe mono" aria-hidden="true" />` after the
    `probe` span.
  - Replace the `measure` closure with the one below, and add
    `document.fonts.removeEventListener('loadingdone', remeasure);` as the cleanup's first line.
```tsx
    // Widths in the labels' own faces, measured again once a face loads: a width taken in the
    // metric-matched fallback never outlives it (build notes §6).
    const measure = (text: string, mono: boolean): number => {
      const key = mono ? `\u0001${text}` : text;
      let w = widths.get(key);
      if (w === undefined) {
        if (widths.size >= MAX_WIDTHS) widths.clear();
        const t0 = performance.now();
        const r = mono ? rulerMono : ruler;
        r.textContent = text;
        w = Math.ceil(r.getBoundingClientRect().width);
        labelCost.measureMs += performance.now() - t0;
        labelCost.measured++;
        widths.set(key, w);
      }
      return w;
    };
    const remeasure = () => widths.clear();
    document.fonts.addEventListener('loadingdone', remeasure);
    void document.fonts.ready.then(remeasure);
```

In `web/src/ui/DrawTool.tsx`, import `nameProblem` from `./glyphs`, then:
- In `place`, after `e.preventDefault();`, add `if (nameProblem(name) !== null) return;`.
- Before `const last = points[points.length - 1];`, add `const problem = nameProblem(name);`.
- On the name `<input>`, add
  `aria-invalid={problem !== null} aria-describedby={problem ? 'name-problem' : undefined}`.
- Between it and the submit button, insert
  `{problem && <span id="name-problem" className="field-problem" role="status">{problem}</span>}`.
- The button becomes `<button type="submit" disabled={problem !== null}>Place</button>`.

- [ ] **Step 5: Measure the fallbacks, and run the tests until they pass**

1. Run `cd web && npx vitest run src/ui/glyphs.test.ts src/fontCoverage.test.ts src/budgets.test.ts src/readability.test.ts src/ui/labels.test.ts src/ui/LabelLayer.test.ts`.
   Everything passes except, possibly, the fallback test, which prints the overrides Plex's `hhea`
   asks for.
2. Run `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "fallback faces keep"`.
   It fails first, printing each fallback face's ratio and its `size-adjust ×` factor.
3. For each of the four fallback faces:
   - set `size-adjust` to 100 % × the factor, to two decimals;
   - rerun the vitest file, which prints the three overrides for that `size-adjust`, and write them
     into the face;
   - repeat until both tests pass.
4. Run `cd web && npm test && npx playwright test e2e/smoke.spec.ts`. Expected: PASS, and each new
   test runs under 15 s here.
5. Run `grep -o 'rel="preload" href="[^"]*"' dist/index.html && ls dist/assets/*.woff2`. Each preload
   must name a fingerprinted file in `dist/assets/`.

If the hrefs still read `/src/fonts/` at the end of item 5, fall back to a plugin:
- remove the three preloads from `index.html`;
- in `web/vite.config.ts`, add `import type { Plugin } from 'vite';`, change `plugins` to
  `[react(), preloadFonts()]`, and add:
```ts
/** The three faces of the first paint, preloaded under their fingerprinted names (design §4.2). */
function preloadFonts(): Plugin {
  return {
    name: 'skein-preload-fonts',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        return Object.keys(ctx.bundle ?? {})
          .filter((f) => /IBMPlex(Sans-(Regular|SemiBold)|Mono-Regular)-Latin1-[\w-]+\.woff2$/.test(f))
          .map((f) => ({ tag: 'link', attrs: { rel: 'preload', href: `/${f}`, as: 'font', type: 'font/woff2', crossorigin: '' }, injectTo: 'head' as const }));
      },
    },
  };
}
```

- [ ] **Step 6: Capture**

Run the captures. Expected: `a-five-seconds-1600` shows M1d's screen, set in Plex, with the drawn dot.

- [ ] **Step 7: Commit**

```bash
git add .gitattributes web/src/fonts web/index.html web/src/ui/app.css web/src/ui/glyphs.ts web/src/ui/glyphs.test.ts web/src/fontCoverage.test.ts web/src/budgets.test.ts web/src/readability.test.ts web/src/ui/icons.tsx web/src/scene/lineWidths.ts web/src/ui/Hud.tsx web/src/ui/DronePanel.tsx web/src/ui/TrackPanel.tsx web/src/ui/DrawTool.tsx web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): IBM Plex self-hosted, with its coverage test, metric-matched fallbacks and every text glyph as an icon"
```
Add `web/vite.config.ts` if Step 5 needed the plugin.

---

### Task 2: The frame: banners, the tool rail, one canvas under docked panels, the visible stage

**Files:**
- Create: `web/src/ui/layout.ts` and `layout.test.ts`, `web/src/ui/Banner.tsx`, `web/src/ui/ToolRail.tsx`.
- Modify:
  - `web/src/App.tsx`, `main.tsx`;
  - `web/src/ui/Panel.tsx`, `StageChrome.tsx`, `Hud.tsx`, `Timeline.tsx`, `app.css`;
  - `web/src/ui/labelSolver.ts` and `labelSolver.test.ts`, `LabelLayer.tsx`, `DrawTool.tsx`;
  - `web/src/scene/Scene.tsx`, `cameraMath.ts` and `cameraMath.test.ts`, `CameraRig.tsx`;
  - `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `CloseIcon` and `DrawIcon` (Task 1), `runEnded`, `MAP_MARGIN_PX`, `solveLabels`.
- Produces:
  - `ui/layout.ts`:
    - `FRAME`, and `StageRect { left; top; right; bottom }`;
    - `FrameLayout { compact; short; timelinePx; canvasW; canvasH; card: 'right' | 'slot' | null; slotPx; visible: StageRect }`;
    - `frameLayout(width, height, open: { list; card })` and `frameVars(l)`;
    - `stageBounds` (a `StageRect` plus `epoch`) and `publishStage(v)`;
    - `useViewport()` and `useCompact()`.
  - `Banner({ edge })`, `ToolRail()`, and `Panel({ slot })` (`data-testid="panel"`, `data-slot`;
    hidden with no selection).
  - `Scene({ session, layout })`, a `<main class="stage">` with `--vs-left` and `--vs-right`.
  - `FIT_INSET` and `fitPose(center, tileM, canvasW, canvasH, visible, maxMpp?)`.
  - `solveLabels(b, w, h, cover?, bounds?)`, and `collectLabels(…, inside?)` and
    `placeLabels(st, w, h, inside?)`.
  - `window.__skeinStage`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/ui/layout.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { type FrameLayout, frameLayout } from './layout';

const width = (l: FrameLayout) => l.visible.right - l.visible.left;

describe('the frame layout (design §3)', () => {
  test('at 1600 × 900 the visible stage is 960 × 744 with the list and the card, 1,280 with the list, 1,552 with neither', () => {
    const both = frameLayout(1600, 900, { list: true, card: true });
    expect(both).toMatchObject({ compact: false, short: false, timelinePx: 72, canvasW: 1552, canvasH: 744, card: 'right' });
    expect(both.visible).toEqual({ left: 272, top: 0, right: 1232, bottom: 744 });
    expect(width(both) / 1600).toBeGreaterThanOrEqual(0.6);
    expect([true, false].flatMap((list) => [true, false].map((card) => width(frameLayout(1600, 900, { list, card }))))).toEqual([960, 1280, 1232, 1552]);
  });

  test('below 1500 px the card takes the list slot at 320 px: 1,046 px with the list, 998 with the card, at 1366 × 768', () => {
    const list = frameLayout(1366, 768, { list: true, card: false });
    expect([list.compact, list.card, width(list), list.canvasH]).toEqual([true, null, 1046, 612]);
    const card = frameLayout(1366, 768, { list: true, card: true });
    expect([card.card, card.slotPx, card.visible.left, width(card)]).toEqual(['slot', 320, 320, 998]);
    expect([frameLayout(1500, 900, { list: false, card: true }).card, frameLayout(1499, 900, { list: false, card: true }).card]).toEqual(['right', 'slot']);
  });

  test('below 720 px tall the timeline shrinks to 56 px: 1366 × 630 keeps a 490 px stage', () => {
    expect(frameLayout(1366, 630, { list: false, card: true })).toMatchObject({ short: true, timelinePx: 56, canvasH: 490 });
    expect([frameLayout(1366, 720, { list: false, card: false }).timelinePx, frameLayout(1366, 719, { list: false, card: false }).timelinePx]).toEqual([72, 56]);
  });

  test('a panel never resizes the canvas (F2)', () => {
    for (const [w, h] of [[1600, 900], [1366, 768], [1366, 630], [1920, 1080]]) {
      const sizes = new Set([false, true].flatMap((list) => [false, true].map((card) => { const l = frameLayout(w, h, { list, card }); return `${l.canvasW}×${l.canvasH}`; })));
      expect(sizes.size, `${w}×${h}`).toBe(1);
    }
  });
});
```

In `web/src/scene/cameraMath.test.ts`, import `FIT_INSET` and `fitPose`, and append:
```ts
test("the fit keeps to the visible stage, clear of the lens bar's row, and centres the tile there (design §3.1)", () => {
  const full = fitPose({ e: 5115, n: 5115 }, 10230, 1552, 744, { left: 0, top: 0, right: 1552, bottom: 744 });
  expect(full.mpp).toBeCloseTo(10230 / (744 - FIT_INSET.top - FIT_INSET.bottom), 9);
  // The rect it keeps is centred 16 px below the canvas's centre: the tile's centre shows there.
  expect([full.e, full.n]).toEqual([5115, 5115 + 16 * full.mpp]);
  // The card in the list slot at 1366 × 768: the tile centres 160 px right of the canvas's centre.
  const card = fitPose({ e: 5115, n: 5115 }, 10230, 1318, 612, { left: 320, top: 0, right: 1318, bottom: 612 });
  expect(card.e).toBeCloseTo(5115 - 160 * card.mpp, 9);
  expect(fitPose({ e: 0, n: 0 }, 10230, 1552, 744, { left: 0, top: 0, right: 1552, bottom: 744 }, 5).mpp).toBe(5);
});
```

In `web/src/ui/labelSolver.test.ts`, append (importing `labelBuffers` and `solveLabels`):
```ts
test('labels stay inside the visible stage: one with no room there hides, one with room takes it (design §3.1)', () => {
  const b = labelBuffers();
  Object.assign(b, { count: 1, obstacles: 0, chrome: 0 });
  b.ax[0] = 100;
  b.ay[0] = 100;
  b.ref.set([96, 96, 104, 104], 0);
  [b.w[0], b.h[0], b.priority[0], b.own[0], b.prev[0]] = [60, 18, 4, -1, -1];
  solveLabels(b, 800, 600);
  expect(b.slot[0]).toBe(0);
  // A panel over the canvas's left 150 px: every slot of a label anchored at x = 100 lies under it.
  solveLabels(b, 800, 600, true, { left: 150, top: 0, right: 800, bottom: 600 });
  expect(b.slot[0]).toBe(-1);
  // A panel from x = 150 on: the left slot is still free.
  solveLabels(b, 800, 600, true, { left: 0, top: 0, right: 150, bottom: 600 });
  expect([b.slot[0], b.x[0] + b.w[0] <= 150]).toEqual([1, true]);
});
```

In `web/e2e/smoke.spec.ts`:
1. In `declare global { interface Window {`, add
   `__skeinStage: { left: number; top: number; right: number; bottom: number; epoch: number };`.
2. After `platformFonts`, add:
```ts
/** Every shown label outside the visible stage or over the stage furniture (design §3.1): none should be. */
async function labelsOutside(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = window.__skeinStage;
    const chrome = [...document.querySelectorAll('[data-chrome]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    return [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      const inside = r.left >= stage.left + v.left && r.right <= stage.left + v.right && r.top >= stage.top + v.top && r.bottom <= stage.top + v.bottom;
      const under = chrome.some((c) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top);
      return inside && !under ? [] : [`${el.dataset.key} "${el.textContent}"${inside ? ' under the furniture' : ' outside'}`];
    });
  });
}

/** A drone's mark on the stage, px; and open ground in the visible stage, no mark within 40 px. */
async function droneAt(page: Page, id: number): Promise<{ x: number; y: number }> {
  return page.evaluate((d) => {
    const m = window.__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.a[i] === d) return { x: m.x[i], y: m.y[i] };
    return { x: NaN, y: NaN };
  }, id);
}
async function openGround(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(() => {
    const [m, v] = [window.__skeinMarks, window.__skeinStage];
    for (let y = v.top + 120; y <= v.bottom - 120; y += 20) {
      for (let x = v.left + 120; x <= v.right - 120; x += 20) {
        let clear = true;
        for (let i = 0; i < m.count && clear; i++) clear = Math.hypot(m.x[i] - x, m.y[i] - y) > 40;
        if (clear) return { x, y };
      }
    }
    return null;
  });
}
```
3. In `symbols are drawn for the fleet and the picture, and a click selects a drone`, the card now
   covers part of the canvas. Replace the whole `const empty = await page.evaluate( … );` statement
   (it searches `120 … width − 120`) with `const empty = await openGround(page);`.
4. In `opens on the tactical map framing the whole tile, …`, replace the comment and the
   `const fit = …` line with:
```ts
  // The 10,230 m tile fits the visible stage clear of the lens bar's 56 px row and 24 px elsewhere (design §3.1).
  const fit = 10230 / Math.min(stage.width - 48, stage.height - 80);
```
5. Append:
```ts
test('the classification banner at both edges: its words and green, 20 px, over everything, with its tooltip (OD10)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  for (const edge of ['top', 'bottom']) {
    const b = page.getByTestId(`banner-${edge}`);
    await expect(b).toHaveText('UNCLASSIFIED // EXERCISE — SIMULATED DATA');
    await expect(b).toHaveAttribute('title', 'Simulation on public data · no classified information · independent project');
    await expect(b).toHaveCSS('background-color', 'rgb(0, 122, 51)');
    await expect(b).toHaveCSS('color', 'rgb(255, 255, 255)');
    await expect(b).toHaveCSS('font-weight', '600');
    expect((await b.boundingBox())!.height).toBe(20);
  }
  const bottom = (await page.getByTestId('banner-bottom').boundingBox())!;
  expect([(await page.getByTestId('banner-top').boundingBox())!.y, bottom.y + bottom.height]).toEqual([0, 630]);
  const covered = () =>
    page.evaluate(() =>
      ['top', 'bottom'].flatMap((edge) => {
        const r = document.querySelector(`[data-testid="banner-${edge}"]`)!.getBoundingClientRect();
        const out: string[] = [];
        for (let x = r.left + 2; x < r.right; x += 40) {
          const hit = document.elementFromPoint(x, r.top + r.height / 2);
          if (!hit?.closest(`[data-testid="banner-${edge}"]`)) out.push(`${edge} at x ${Math.round(x)}: ${hit?.tagName}`);
        }
        return out;
      }),
    );
  expect(await covered()).toEqual([]);
  await page.keyboard.press('?');
  await expect(page.getByTestId('keys')).toBeVisible();
  expect(await covered()).toEqual([]);
  await page.keyboard.press('?');
  await page.evaluate(() => window.__skeinStore.getState().showToast('A notice'));
  expect(await covered()).toEqual([]);
});

test('the map under the docked card: a click in it keeps the selection, a drag across it pans and selects nothing, the wheel over it leaves the zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const target = await page.evaluate(({ w, h }) => {
    const m = window.__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1 && m.visible[i] && m.x[i] > w / 3 && m.x[i] < w / 2 && m.y[i] > h / 3 && m.y[i] < (2 * h) / 3) return { id: m.a[i], x: m.x[i], y: m.y[i] };
    return null;
  }, { w: stage.width, h: stage.height });
  await page.mouse.click(stage.x + target!.x, stage.y + target!.y);
  const selected = await page.evaluate(() => window.__skeinStore.getState().selection);
  expect(selected?.kind).toBe('drone');
  // The card stands over the canvas, which keeps its size.
  const card = (await page.getByTestId('panel').boundingBox())!;
  expect([card.x, (await page.getByTestId('stage').boundingBox())!.width]).toEqual([1600 - 320, stage.width]);
  await page.mouse.click(card.x + card.width / 2, card.y + card.height - 40);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(selected);
  const mpp = async () => Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'));
  const before = await mpp();
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.wheel(0, -600);
  await page.waitForTimeout(200);
  expect(await mpp()).toBe(before);
  // A drag from the map into the card: the map pans with the pointer, and nothing new is selected.
  const from = await droneAt(page, target!.id);
  await page.mouse.move(card.x - 200, stage.y + stage.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + 100, stage.y + stage.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toEqual(selected);
  expect((await droneAt(page, target!.id)).x - from.x).toBeGreaterThan(250);
  const open = (await openGround(page))!;
  await page.mouse.click(stage.x + open.x, stage.y + open.y);
  expect(await page.evaluate(() => window.__skeinStore.getState().selection)).toBeNull();
});

test('a resize across 1500 px and 720 px moves the card and the timeline; a panel never resizes the canvas; labels stay inside the visible stage', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) >= 30);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const stage = await box('stage');
  await page.evaluate(() => {
    const m = window.__skeinMarks;
    for (let i = 0; i < m.count; i++) if (m.kind[i] === 1) return window.__skeinStore.getState().select({ kind: 'drone', id: m.a[i] });
  });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'right');
  expect(await box('stage')).toEqual(stage);
  const bounds = () => page.evaluate(() => ({ ...window.__skeinStage }));
  expect(await bounds()).toMatchObject({ left: 0, right: 1232, bottom: 744 });
  await page.waitForTimeout(700);
  expect(await labelsOutside(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  const card = await box('panel');
  expect([card.x, card.width]).toEqual([48, 320]);
  expect(await bounds()).toMatchObject({ left: 320, right: 1318, bottom: 612 });
  await page.waitForTimeout(700);
  expect(await labelsOutside(page)).toEqual([]);
  await page.setViewportSize({ width: 1366, height: 630 });
  await expect.poll(async () => (await box('timeline')).height).toBe(56);
  expect((await box('stage')).height).toBe(490);
  await page.waitForTimeout(700);
  expect(await labelsOutside(page)).toEqual([]);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd web && npx vitest run src/ui/layout.test.ts src/scene/cameraMath.test.ts src/ui/labelSolver.test.ts`
Expected: FAIL. `./layout` does not resolve, `fitPose` is not exported, and the solver ignores its
bounds, so `slot` is 0, not −1.

- [ ] **Step 3: Implement**

Create `web/src/ui/layout.ts`:
```ts
import { useSyncExternalStore } from 'react';

/**
 * The frame's fixed sizes, px (design §3.1, §3.2): the one place they are written. `.app` takes them as custom properties
 * (`frameVars`), so the stylesheet and the code that fits the camera and places labels agree.
 */
export const FRAME = { bannerPx: 20, stripPx: 44, railPx: 48, listPx: 272, cardPx: 320, timelinePx: 72, timelineShortPx: 56, compactBelowPx: 1500, shortBelowPx: 720 } as const;

/** A rectangle in the canvas, px from its top left. */
export interface StageRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface FrameLayout {
  /** Below 1500 px wide: the card takes the list slot (F3). */
  compact: boolean;
  /** Below 720 px tall: the timeline at 56 px. */
  short: boolean;
  timelinePx: number;
  /** The canvas, px: under the list slot and the inspector, so opening either never resizes it (F2). */
  canvasW: number;
  canvasH: number;
  /** Where the card stands: the inspector at the right, the list slot below 1500 px, or nowhere. */
  card: 'right' | 'slot' | null;
  /** The list slot's width while it shows something, px: the list's, or the card's when it takes the slot. */
  slotPx: number;
  /** The visible stage: the canvas less the panels over it. */
  visible: StageRect;
}

/** The frame at a `width × height` window with the list and the card open or not (design §3). */
export function frameLayout(width: number, height: number, open: { list: boolean; card: boolean }): FrameLayout {
  const compact = width < FRAME.compactBelowPx;
  const short = height < FRAME.shortBelowPx;
  const timelinePx = short ? FRAME.timelineShortPx : FRAME.timelinePx;
  const canvasW = Math.max(0, width - FRAME.railPx);
  const canvasH = Math.max(0, height - 2 * FRAME.bannerPx - FRAME.stripPx - timelinePx);
  const card: FrameLayout['card'] = !open.card ? null : compact ? 'slot' : 'right';
  const slotPx = card === 'slot' ? FRAME.cardPx : FRAME.listPx;
  const right = canvasW - (card === 'right' ? FRAME.cardPx : 0);
  const left = open.list || card === 'slot' ? slotPx : 0;
  return { compact, short, timelinePx, canvasW, canvasH, card, slotPx, visible: { left: Math.min(left, right), top: 0, right, bottom: canvasH } };
}

/** The layout as `.app`'s custom properties (app.css): the sizes are written here, never twice. */
export function frameVars(l: FrameLayout): Record<string, string> {
  return {
    '--banner-h': `${FRAME.bannerPx}px`,
    '--strip-h': `${FRAME.stripPx}px`,
    '--rail-w': `${FRAME.railPx}px`,
    '--slot-w': `${l.slotPx}px`,
    '--card-w': `${FRAME.cardPx}px`,
    '--timeline-h': `${l.timelinePx}px`,
  };
}

/**
 * The visible stage now, px in the canvas, for code outside React: the camera's fit, the label solver, the draw popover.
 * `epoch` counts changes, so the label layer reads the moved furniture at once. Never React state.
 */
export const stageBounds = { left: 0, top: 0, right: 0, bottom: 0, epoch: 0 };

export function publishStage(v: StageRect): void {
  if (v.left === stageBounds.left && v.top === stageBounds.top && v.right === stageBounds.right && v.bottom === stageBounds.bottom) return;
  Object.assign(stageBounds, { left: v.left, top: v.top, right: v.right, bottom: v.bottom, epoch: stageBounds.epoch + 1 });
}

const hasWindow = typeof window !== 'undefined';
let size = { width: hasWindow ? window.innerWidth : 0, height: hasWindow ? window.innerHeight : 0 };
const listeners = new Set<() => void>();

function onResize(): void {
  size = { width: window.innerWidth, height: window.innerHeight };
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener('resize', onResize);
    onResize();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener('resize', onResize);
  };
}

/** The window's size, followed through every resize (the frame's layout follows it). */
export function useViewport(): { width: number; height: number } {
  return useSyncExternalStore(subscribe, () => size);
}

/** Below 1500 px wide: the compact layout (design §3.2). */
export function useCompact(): boolean {
  return useViewport().width < FRAME.compactBelowPx;
}
```

Create `web/src/ui/Banner.tsx`:
```tsx
/** The classification marking (OD10): both edges of the screen, never covered. */
export const BANNER_TEXT = 'UNCLASSIFIED // EXERCISE — SIMULATED DATA';
/** A convention of the genre, not a claim of status: its tooltip says so (F46). */
export const BANNER_TITLE = 'Simulation on public data · no classified information · independent project';

export function Banner({ edge }: { edge: 'top' | 'bottom' }) {
  return (
    <div className={`banner ${edge}`} data-testid={`banner-${edge}`} title={BANNER_TITLE}>
      {BANNER_TEXT}
    </div>
  );
}
```

Create `web/src/ui/ToolRail.tsx`:
```tsx
import { runEnded, useStore } from '../state/store';
import { DrawIcon } from './icons';

/**
 * The tool rail (design §3.1): panel and tool icons, 20 px, each button carrying its name and key. M1.5a holds the one tool
 * that exists, Draw (`W`); M1.5b adds Tracks, Drones and Areas above it, M1.5c Alerts, Orders and Layers. At the run's
 * last tick nothing drawn could be applied (`runEnded`): Draw is off, and says why.
 */
export function ToolRail() {
  const drawing = useStore((s) => s.drawing);
  const setDrawing = useStore((s) => s.setDrawing);
  const ended = useStore(runEnded);
  return (
    <nav className="tool-rail" aria-label="Tools">
      <button
        type="button"
        className="rail-button"
        aria-label="Watch area"
        aria-pressed={drawing}
        disabled={ended && !drawing}
        onClick={() => setDrawing(!drawing)}
        title={ended && !drawing ? 'The run has ended: nothing more can be applied' : 'Draw a priority watch area (W)'}
      >
        <DrawIcon size={20} />
      </button>
    </nav>
  );
}
```

In `web/src/ui/Panel.tsx`, import `CloseIcon`, and replace `Panel` and its doc comment with:
```tsx
/**
 * The inspector (design §3.1; main §7.4): the selection's card, docked over the canvas at the right, or in the list slot
 * below 1500 px (F3), with a close control (M1.5b makes it the back control to the list). Hidden with no selection.
 * `data-selected` names what it shows: `none`, `drone:12` or `track:12.3`; outside the operator picture a caption says
 * whose knowledge it shows (`panelCaption`). The card's own design (design §4.7) is M1.5b's.
 */
export function Panel({ slot }: { slot: 'right' | 'slot' | null }) {
  const selection = useStore((s) => s.selection);
  const lens = useStore((s) => s.lens);
  const select = useStore((s) => s.select);
  useSelectionQuery();
  if (!selection) return <aside className="panel inspector" data-testid="panel" data-selected="none" hidden />;
  const key = selection.kind === 'drone' ? `drone:${selection.id}` : `track:${selection.origin}.${selection.seq}`;
  const caption = panelCaption(selection, lens);
  return (
    <aside className="panel inspector" data-testid="panel" data-selected={key} data-slot={slot ?? 'right'}>
      <div className="inspector-head">
        {caption ? <p className="panel-lens" data-testid="panel-lens">{caption}</p> : <span />}
        <button type="button" className="icon-button" aria-label="Close" title="Close (Esc)" onClick={() => select(null)}>
          <CloseIcon />
        </button>
      </div>
      {/* Keyed by what is shown, so a new selection starts from its own figures. */}
      {selection.kind === 'drone' && <DronePanel key={key} id={selection.id} />}
      {selection.kind === 'track' && <TrackPanel key={key} origin={selection.origin} seq={selection.seq} />}
    </aside>
  );
}
```

In `web/src/App.tsx`:
- Change the `react` import to `import { type CSSProperties, Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react';`.
- Add these imports:
  - `import { Banner } from './ui/Banner';`
  - `import { ToolRail } from './ui/ToolRail';`
  - `import { frameLayout, frameVars, publishStage, useViewport } from './ui/layout';`
- After `const [probe] = useState(…);`, insert:
```tsx
  const selected = useStore((s) => s.selection !== null);
  const { width, height } = useViewport();
  // The frame (design §3): the list slot opens with M1.5b's lists; the card with a selection.
  const layout = frameLayout(width, height, { list: false, card: selected });
  const v = layout.visible;
  useLayoutEffect(() => publishStage({ left: v.left, top: v.top, right: v.right, bottom: v.bottom }), [v.left, v.top, v.right, v.bottom]);
  const vars = frameVars(layout) as CSSProperties;
```
- Replace everything from `  if (error) {` to the end of `App` with:
```tsx
  if (error || !session) {
    return (
      <div className="shell" style={vars}>
        <Banner edge="top" />
        {error ? (
          <div className="error" role="alert">
            Could not start the simulation: {error}
          </div>
        ) : (
          <Loading stage={stage} />
        )}
        <Banner edge="bottom" />
      </div>
    );
  }
  return (
    <div className="app" style={vars}>
      <Banner edge="top" />
      <Hud />
      <ToolRail />
      <Scene session={session} layout={layout} />
      <Panel slot={layout.card} />
      <Timeline />
      <Banner edge="bottom" />
      <Toast />
      <KeysOverlay />
      {probe !== null && (
        <Suspense fallback={null}>
          <ProbePanel mode={probe} />
        </Suspense>
      )}
    </div>
  );
}
```

In `web/src/main.tsx`, import `stageBounds` from `./ui/layout`, and add
`(window as unknown as { __skeinStage: typeof stageBounds }).__skeinStage = stageBounds;` after the
`__skeinLabelSwitches` line.

In `web/src/scene/Scene.tsx`:
- Add `type CSSProperties` to the `react` import, and `import type { FrameLayout } from '../ui/layout';`.
- The signature becomes `Scene({ session, layout }: { session: SessionInfo; layout: FrameLayout })`.
- The root `<div className="stage"` becomes `<main className="stage"`, with its closing `</main>`,
  and gains this attribute:
```tsx
      style={{ '--vs-left': `${layout.visible.left}px`, '--vs-right': `${layout.canvasW - layout.visible.right}px` } as CSSProperties}
```

In `web/src/ui/StageChrome.tsx`:
- Delete the `Watch area` button and its now-unused `drawing`, `setDrawing` and `ended` (and
  `runEnded` from the store import).
- The returned fragment `<>…</>` becomes `<div className="visible-stage" data-testid="visible-stage">…</div>`.
  Its absolutely placed pieces now stand in the visible stage; Task 3 arranges them.

In `web/src/ui/Hud.tsx`:
- `<header className="hud">` becomes `<header className="status-strip">`.
- `<span className="muted">{session.scenario.name}</span>` becomes
  `<span className="exercise">{session.scenario.name}</span>`.

In `web/src/ui/Timeline.tsx`, `<footer className="timeline">` becomes
`<footer className="timeline" data-testid="timeline">`.

In `web/src/ui/labelSolver.ts`:
- Replace `isFree` with the following. `place` drops its `width` and `height` parameters and calls
  `isFree(b, at[0], at[1], x1, y1, b.own[i], skip)`.
```ts
/** The part of the viewport labels may take this solve (x0, y0, x1, y1): the visible stage. */
const inside = new Float64Array(4);

/** Whether the box lies inside the visible stage and clears every stored box from `skip` on but `own`. */
function isFree(b: LabelBuffers, x0: number, y0: number, x1: number, y1: number, own: number, skip: number): boolean {
  // Written so that a NaN coordinate fails too.
  return x0 >= inside[0] && y0 >= inside[1] && x1 <= inside[2] && y1 <= inside[3] && clears(b, x0, y0, x1, y1, own, skip);
}
```
- `solveLabels` takes one more parameter and sets `inside` first. Its doc comment gains "within
  `bounds`, the visible stage (design §3.1), when given".
```ts
export function solveLabels(b: LabelBuffers, width: number, height: number, cover = true, bounds?: Readonly<{ left: number; top: number; right: number; bottom: number }>): void {
  inside[0] = Math.max(0, bounds?.left ?? 0);
  inside[1] = Math.max(0, bounds?.top ?? 0);
  inside[2] = Math.min(width, bounds?.right ?? width);
  inside[3] = Math.min(height, bounds?.bottom ?? height);
```
- Its last loop calls `place(b, i, 0)` and `place(b, i, symbols)`.

In `web/src/ui/LabelLayer.tsx`, import `{ type StageRect, stageBounds } from './layout'`, then:
- Before `collectLabels`, add:
```ts
/** A symbol whose centre lies within this of the visible stage still shows in part: it stays an obstacle. */
const EDGE_PX = 16;
const EVERYWHERE: StageRect = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
```
- `collectLabels` gains a last parameter `inside: StageRect = EVERYWHERE`, and a doc sentence: "Symbols
  under a docked panel, outside `inside`, are out of sight: neither obstacles nor labelled."
- In its loop, after `const y = m.y[k];`, add:
```ts
    if (x < inside.left - EDGE_PX || x > inside.right + EDGE_PX || y < inside.top - EDGE_PX || y > inside.bottom + EDGE_PX) continue;
```
- `placeLabels(st, width, height)` gains `inside?: StageRect`, passed as `solveLabels`'s fifth
  argument.
- In the effect:
  - After `let chromeAt = -Infinity;`, add
    `let chromeEpoch = -1; // a panel opening moves the furniture: read it again at once`.
  - The chrome read's condition becomes
    `stage && (now - chromeAt >= FIGURE_MS || chromeEpoch !== stageBounds.epoch)`, with
    `chromeEpoch = stageBounds.epoch;` beside `chromeAt = now;`.
  - The `collectLabels` and `placeLabels` calls pass `stageBounds` last.

In `web/src/ui/DrawTool.tsx`, import `stageBounds` from `./layout`. The popover now keeps inside the
visible stage: `popoverAt`'s body becomes the following, and its comment says "the visible stage".
Drop the `view` import if nothing else uses it.
```ts
  const v = stageBounds;
  const left = Math.max(v.left + POPOVER_MARGIN_PX, Math.min(at[0] + POPOVER_OFFSET_PX, v.right - w - POPOVER_MARGIN_PX));
  const top = Math.max(v.top + POPOVER_MARGIN_PX, Math.min(at[1] - h / 2, v.bottom - h - POPOVER_MARGIN_PX));
  return [left, top];
```

In `web/src/scene/cameraMath.ts`, after `fitZoom`, add:
```ts
/** What the fit keeps clear of the visible stage's edges, px (design §3.1: the furniture is an obstacle): the lens bar's row, the margin elsewhere. */
export const FIT_INSET = { top: 56, right: MAP_MARGIN_PX, bottom: MAP_MARGIN_PX, left: MAP_MARGIN_PX } as const;

/**
 * The map's first framing: the `tileM` square centred on `center` (ENU m) fitted into the visible stage less `FIT_INSET`,
 * on a `canvasW × canvasH` canvas, north up, at most `maxMpp` m per px. Returns the camera's target (the ground point drawn
 * at the canvas's centre) that puts the tile's centre at the middle of the fitted rect: the camera draws the whole canvas
 * and only its target moves, so opening a panel later never moves the map.
 */
export function fitPose(center: { e: number; n: number }, tileM: number, canvasW: number, canvasH: number, visible: { left: number; top: number; right: number; bottom: number }, maxMpp = Infinity): { e: number; n: number; mpp: number } {
  const [x0, x1] = [visible.left + FIT_INSET.left, visible.right - FIT_INSET.right];
  const [y0, y1] = [visible.top + FIT_INSET.top, visible.bottom - FIT_INSET.bottom];
  const mpp = Math.min(maxMpp, tileM / Math.max(1e-6, Math.min(x1 - x0, y1 - y0)));
  return { e: center.e - ((x0 + x1) / 2 - canvasW / 2) * mpp, n: center.n + ((y0 + y1) / 2 - canvasH / 2) * mpp, mpp };
}
```

In `web/src/scene/CameraRig.tsx`, import `fitPose` in place of `fitZoom`, and `stageBounds` from
`../ui/layout`. Replace the first frame's framing:
```ts
      // First frame: the whole tile, north up.
      pose.target[0] = tile.center[0];
      pose.target[1] = tile.center[1];
      pose.target[2] = tile.center[2];
```
with:
```ts
      // First frame: the whole tile, north up, fitted to the visible stage clear of the lens bar's row (design §3.1).
      const fit = fitPose({ e: tile.center[0], n: -tile.center[2] }, tile.size, width, height, stageBounds);
      pose.target[0] = fit.e;
      pose.target[1] = tile.ground.height(fit.e, fit.n);
      pose.target[2] = -fit.n;
```
Then replace `map.target.set(...tile.center);` with `map.target.set(pose.target[0], pose.target[1], pose.target[2]);`,
and `placeMap(ortho, pose, 1 / fitZoom(tile.size, width, height));` with `placeMap(ortho, pose, fit.mpp);`.

In `web/src/ui/app.css`:
- Replace the six rules from `.app { display: grid; grid-template-rows: 44px …` through
  `.hud .spacer { flex: 1; }` with:
```css
/*
 * The C2 frame (design §3): the banner at both edges, the status strip, the tool rail, one canvas under the list slot and
 * the inspector, and the timeline band. Sizes come from ui/layout.ts as custom properties, so CSS and code agree.
 */
.app, .shell { display: grid; height: 100%; grid-template-rows: var(--banner-h) var(--strip-h) minmax(0, 1fr) var(--timeline-h) var(--banner-h); }
.app { grid-template-columns: var(--rail-w) minmax(0, var(--slot-w)) minmax(0, 1fr) minmax(0, var(--card-w)); }
.shell { grid-template-rows: var(--banner-h) minmax(0, 1fr) var(--banner-h); }
/* The classification marking (OD10): above everything, so nothing ever covers it. */
.banner { grid-column: 1 / -1; position: relative; z-index: 40; display: grid; place-items: center; overflow: hidden; background: var(--banner); color: var(--banner-ink); font-size: 12px; line-height: 16px; font-weight: 600; white-space: nowrap; }
.banner.top { grid-row: 1; }
.banner.bottom { grid-row: -2; }
.status-strip { grid-column: 1 / -1; grid-row: 2; display: flex; gap: 24px; align-items: center; padding: 0 16px; background: var(--panel); border-bottom: var(--line-rule) solid var(--line); white-space: nowrap; }
.brand { letter-spacing: 0.18em; font-weight: 600; }
.status-strip .exercise { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--muted); }
.status-strip .clock { font-size: 15px; line-height: 20px; }
.status-strip .spacer { flex: 1; }
/* The tool rail (design §3.1): 20 px icons in 40 px buttons, quiet until pressed. */
.tool-rail { grid-column: 1; grid-row: 3; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 8px 0; background: var(--panel); border-right: var(--line-rule) solid var(--line); }
.rail-button, .icon-button { display: grid; place-items: center; padding: 0; border: none; border-radius: 4px; background: none; color: var(--muted); cursor: pointer; }
.rail-button { width: 40px; height: 40px; }
.icon-button { width: 28px; height: 28px; }
.rail-button:hover, .icon-button:hover { background: var(--panel-raised); color: var(--text); }
.rail-button[aria-pressed='true'] { background: var(--line); color: var(--text); }
.rail-button:disabled { opacity: 0.5; cursor: default; }
```
- Replace the comment and three rules from `/* The stage and, beside it, the selection panel …`
  through `.panel { min-height: 0; overflow-y: auto; padding: 16px; background: var(--panel); }` with:
```css
/* One canvas under the list slot and the inspector (F2): the docked panels cover `--vs-left` and `--vs-right` of it. */
.stage { grid-column: 2 / 5; grid-row: 3; position: relative; min-height: 0; overflow: hidden; background: linear-gradient(var(--bg), var(--stage-bottom)); }
.visible-stage { position: absolute; top: 0; bottom: 0; left: var(--vs-left); right: var(--vs-right); pointer-events: none; }
.visible-stage button, .visible-stage [role='group'], .visible-stage [role='dialog'] { pointer-events: auto; }
.panel { min-height: 0; overflow-y: auto; padding: 12px; background: var(--panel); }
/* The inspector (design §3.1): docked at the right, or in the list slot below 1500 px (F3). */
.inspector { grid-row: 3; z-index: 2; }
.inspector[data-slot='right'] { grid-column: 4; border-left: var(--line-rule) solid var(--line); }
.inspector[data-slot='slot'] { grid-column: 2; border-right: var(--line-rule) solid var(--line); }
.inspector-head { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin: -4px 0 4px; }
```
- Delete the two `.panel .empty` rules and the two `.draw-button` rules.
- In `.timeline { … }`, add `grid-column: 1 / -1; grid-row: 4;` at the start and
  `border-top: var(--line-rule) solid var(--line);` at the end.
- In `.keys-overlay { … }`, add `max-height: calc(100vh - 2 * var(--banner-h) - 16px); overflow-y: auto;`.

In `web/e2e/capture-m1-5.spec.ts`, after `shot`, add the following function, and append the two
captures after it:
```ts
/** The first custodian at this frame, selected: the card opens (its own design is M1.5b's). */
async function selectCustodian(page: Page): Promise<void> {
  await page.evaluate(() => {
    const s = (window as unknown as Win).__skeinStore.getState();
    const drone = s.curr?.links[0];
    if (drone !== undefined) s.select({ kind: 'drone', id: drone });
  });
  await page.waitForTimeout(1200);
}
```
```ts
for (const [name, height] of [['a-five-seconds-1366', 768], ['a-five-seconds-1366x630', 630]] as const) {
  test(`@capture ${name}: the laptop layout at 1366 × ${height}, a custodian's card in the list slot`, async ({ page }) => {
    test.setTimeout(120_000);
    await openAt(page, 1366, height, 3100);
    await selectCustodian(page);
    await shot(page, name);
  });
}
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS. The three new tests each take under 15 s here.

Any other existing smoke test that picks a map point anywhere on the canvas while a card is open
can now hit the card. Restrict that search to the visible stage (`openGround`, or
`window.__skeinStage`), and list each fix in the report.

- [ ] **Step 5: Capture**

Expected captures:
- `a-five-seconds-1600`: both banners, the strip, the rail with Draw, and the map full width.
- `a-five-seconds-1366`: the card in the list slot, with its close control.
- `a-five-seconds-1366x630`: the same, with a 56 px timeline.

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/layout.ts web/src/ui/layout.test.ts web/src/ui/Banner.tsx web/src/ui/ToolRail.tsx web/src/App.tsx web/src/main.tsx web/src/ui/Panel.tsx web/src/scene/Scene.tsx web/src/ui/StageChrome.tsx web/src/ui/Hud.tsx web/src/ui/Timeline.tsx web/src/ui/app.css web/src/ui/labelSolver.ts web/src/ui/labelSolver.test.ts web/src/ui/LabelLayer.tsx web/src/ui/DrawTool.tsx web/src/scene/cameraMath.ts web/src/scene/cameraMath.test.ts web/src/scene/CameraRig.tsx web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the C2 frame: banners, the tool rail, one canvas under docked panels, labels and the fit in the visible stage"
```

---

### Task 3: The stage furniture: the lens bar, the instruments, the neutral notice

**Files:**
- Modify:
  - `web/src/ui/StageChrome.tsx`, `LensSwitch.tsx`, `Overlays.tsx`, `app.css`;
  - `web/src/probe/ProbePanel.tsx`, `web/src/App.tsx`;
  - `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `.visible-stage` and `stageBounds` (Task 2); `LensSwitch`, `lensTag`, `coverageLegend`
  and `Toast`.
- Produces:
  - `data-testid="lens-bar"`;
  - `.instruments` (compass and scale; M1.5b adds zoom there, R12) and `.stage-bottom`;
  - the neutral notice and the probe's pill inside the visible stage.

- [ ] **Step 1: Write the failing tests**

In `web/e2e/smoke.spec.ts`, import `LINK` beside `TRACK` from `../src/transport/frame`. After
`openGround`, add the helper, then append the two tests:
```ts
/** Stage furniture outside the visible stage, or two pieces over each other (design §3.1): none should be. */
async function furnitureProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = window.__skeinStage;
    const pieces = [...document.querySelectorAll<HTMLElement>('.visible-stage [data-chrome]')]
      .map((el) => ({ name: el.dataset.testid ?? el.className, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const out = pieces.filter(({ r }) => r.left < stage.left + v.left || r.right > stage.left + v.right || r.top < stage.top + v.top || r.bottom > stage.top + v.bottom).map(({ name }) => `${name} outside`);
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const [a, b] = [pieces[i].r, pieces[j].r];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) out.push(`${pieces[i].name} over ${pieces[j].name}`);
      }
    }
    return out;
  });
}
```
```ts
test("the lens bar stands at the visible stage's top left, beside the card; 1, 2 and 3 still switch; the furniture never overlaps (F11)", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const bar = page.getByTestId('lens-bar');
  const tag = bar.getByTestId('lens-tag');
  const stage = (await page.getByTestId('stage').boundingBox())!;
  expect(await bar.boundingBox()).toMatchObject({ x: stage.x + 16, y: stage.y + 16 });
  await expect(tag).toHaveText('OPERATOR PICTURE');
  expect(await furnitureProblems(page)).toEqual([]);
  // A custodian selected: its card takes the list slot, and the bar stands beside it.
  const id = await page.evaluate((drone) => {
    const s = window.__skeinStore.getState();
    const d = s.curr!.links[drone];
    s.select({ kind: 'drone', id: d });
    return d;
  }, LINK.drone);
  await expect(page.getByTestId('panel')).toHaveAttribute('data-slot', 'slot');
  await expect.poll(async () => (await bar.boundingBox())!.x).toBe(stage.x + 320 + 16);
  await page.keyboard.press('2');
  await expect(tag).toHaveAttribute('data-lens', 'truth');
  await page.keyboard.press('3');
  await expect(tag).toHaveText(`VIEW AS D${id} · LOCAL KNOWLEDGE`);
  // The widest the bar gets, with View as's legend under it: still clear of Map · 3D and the rest.
  await expect(page.getByTestId('coverage-legend')).toBeVisible();
  expect(await furnitureProblems(page)).toEqual([]);
  await bar.getByRole('button', { name: 'Picture' }).click();
  await expect(tag).toHaveAttribute('data-lens', 'picture');
});

test("a neutral notice stands at the visible stage's top centre, in the raised neutral, under a drawing's banner (F45)", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.links.length ?? 0) > 0);
  await page.evaluate((drone) => {
    const s = window.__skeinStore.getState();
    s.pause();
    s.select({ kind: 'drone', id: s.curr!.links[drone] });
    s.showToast('View as needs a selected drone: select one first');
  }, LINK.drone);
  const toast = page.getByTestId('toast');
  await expect(toast).toHaveCSS('background-color', 'rgb(24, 34, 48)');
  const [stage, v, t] = [(await page.getByTestId('stage').boundingBox())!, await page.evaluate(() => ({ ...window.__skeinStage })), (await toast.boundingBox())!];
  expect(Math.abs(t.x + t.width / 2 - (stage.x + (v.left + v.right) / 2))).toBeLessThanOrEqual(1);
  expect(t.y).toBe(stage.y + 16);
  await page.keyboard.press('w');
  const banner = (await page.locator('.draw-banner').boundingBox())!;
  expect((await toast.boundingBox())!.y).toBeGreaterThanOrEqual(banner.y + banner.height + 4);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd web && npm run build && npx playwright test e2e/smoke.spec.ts -g "lens bar|neutral notice"`
Expected: FAIL. There is no `lens-bar`, and the notice is centred in the window, not in the visible
stage.

- [ ] **Step 3: Implement**

In `web/src/ui/StageChrome.tsx`:
- Replace the `react` import with `import { Suspense, lazy, useEffect, useRef, useState } from 'react';`.
- Add `import { probeRequested } from '../probe/observe';` and `import { Toast } from './Overlays';`,
  and after the imports:
```tsx
/** The §8.2 probe, loaded only when the URL asks for it (`?probe=1`): its pill is stage furniture. */
const ProbePanel = lazy(() => import('../probe/ProbePanel'));
```
- In `StageChrome`, after `viewDrone`, add
  `const [probe] = useState(() => probeRequested(window.location.search));`.
- Replace its doc comment and its returned `<div className="visible-stage" …>…</div>`. The compass
  and scale bar effect stays.
```tsx
/**
 * The stage furniture (design §3.1, F11), in the visible stage, each piece `data-chrome` so labels keep clear of it:
 * - top left, the lens bar, the lens switch merged with the lens tag; under View as, the legend of its coverage shading
 *   (`coverageLegend`) until the Layers panel takes it (M1.5c). The two lenses that are not the operator picture frame
 *   the visible stage in their colour;
 * - top right, Map · 3D;
 * - bottom right, a compass that turns with the view and a scale bar (exact on the map, at the focus in perspective),
 *   written to the DOM by the camera's loop, never through React; M1.5b's zoom buttons join them;
 * - bottom centre, a long seek's status, with the probe's pill above it;
 * - top centre, a neutral notice (`Toast`, F45), under a drawing's banner.
 */
```
```tsx
  return (
    <div className="visible-stage" data-testid="visible-stage">
      {lens !== 'picture' && <div className={`lens-frame ${lens}`} aria-hidden="true" />}
      <div className="lens-bar" data-testid="lens-bar" data-chrome>
        <LensSwitch />
        <span className={`lens-tag ${lens}`} data-testid="lens-tag" data-lens={lens}>
          {lensTag(lens, viewDrone)}
        </span>
      </div>
      {lens === 'view' && (
        <div className="coverage-legend" data-testid="coverage-legend" data-chrome>
          {coverageLegend(viewDrone)}
        </div>
      )}
      <div className="segmented mode-switch" role="group" aria-label="View" data-chrome>
        <button type="button" aria-pressed={mode === 'map'} onClick={() => setViewMode('map')} title="Tactical map (M)">
          Map
        </button>
        <button type="button" aria-pressed={mode === '3d'} onClick={() => setViewMode('3d')} title="3D perspective (P)">
          3D
        </button>
      </div>
      <div className="instruments">
        <div className="compass" role="img" aria-label="North" data-chrome>
          <div ref={north} className="north">
            N
          </div>
        </div>
        <div className="scalebar" data-chrome>
          <div ref={bar} className="bar" data-testid="scale-bar" />
          <span ref={barLabel} data-testid="scale-label" />
        </div>
      </div>
      <div className="stage-bottom">
        {probe !== null && (
          <Suspense fallback={null}>
            <ProbePanel mode={probe} />
          </Suspense>
        )}
        <SettleStatus />
      </div>
      <Toast />
    </div>
  );
```

Make these small edits:
- `web/src/ui/LensSwitch.tsx`: drop `data-chrome` from its root `<div className="segmented lens-switch" …>`.
  The lens bar is the chrome.
- `web/src/ui/Overlays.tsx`: add `data-chrome` to the toast's `<div className="toast" …>`. Its doc
  comment opens "A neutral notice at the top centre of the visible stage (F45): an input refused, a
  lens's precondition, the worker's notices."
- `web/src/probe/ProbePanel.tsx`: add `data-chrome` to `<div className="probe running" …>`.
- `web/src/App.tsx`: delete `<Toast />`, the `{probe !== null && …}` block, the `ProbePanel`
  constant, the `probe` state, and the now-unused `Suspense`, `lazy`, `probeRequested` and `Toast`
  imports.

In `web/src/ui/app.css`, replace these rules:

| Rule | New rule |
|---|---|
| `.compass { position: absolute; right: 16px; bottom: 56px; …}` | `.compass { position: relative; width: 32px; height: 32px; border-radius: 50%; border: var(--line-rule) solid var(--line); background: var(--pill); pointer-events: none; }` |
| `.scalebar { position: absolute; right: 16px; bottom: 16px; …}` | `.scalebar { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; padding: 4px 8px; border-radius: 4px; background: var(--pill); font-size: 12px; pointer-events: none; }` |
| `.draw-frame { … }` | `.draw-frame { position: absolute; top: 4px; bottom: 4px; left: calc(var(--vs-left) + 4px); right: calc(var(--vs-right) + 4px); border: var(--line-rule) solid var(--intent); }` |
| `.draw-banner { … }` | `.draw-banner { position: absolute; top: 16px; left: calc(var(--vs-left) + (100% - var(--vs-left) - var(--vs-right)) / 2); transform: translateX(-50%); padding: 4px 8px; border-radius: 4px; background: var(--pill); font-size: 12px; color: var(--intent); white-space: nowrap; }` |
| `.settle-status { … }` (and its comment) | `/* A long seek's status: neutral text, bottom centre of the visible stage. */ .settle-status { padding: 4px 8px; border-radius: 4px; background: var(--pill); font-size: 12px; white-space: nowrap; }` |
| `.probe`, `.probe.running`, `.probe.done` | `.probe { z-index: 20; background: var(--panel); border: var(--line-rule) solid var(--line); border-radius: 4px; pointer-events: auto; }` · `.probe.running { padding: 6px 12px; }` · `.probe.done { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(720px, 92vw); padding: 12px 16px; }` |
| `.toast { position: fixed; … }` | `/* A neutral notice (F45): feedback that is no alert, top centre, under a drawing's banner. */ .toast { position: absolute; top: 16px; left: 50%; z-index: 3; transform: translateX(-50%); max-width: calc(100% - 32px); padding: 8px 12px; border-radius: 4px; background: var(--panel-raised); color: var(--text); }` and `.stage:has(.draw-banner) .toast { top: 52px; }` |

Also in `web/src/ui/app.css`:
- Replace the lens comment and five rules (`.lens-switch …` through `.lens-tag.view …`) with:
```css
/* The lens bar (design §4.3, F11): switch and tag in one pill; the two lenses that are not the picture frame the visible stage in their colour. */
.lens-bar { position: absolute; top: 16px; left: 16px; display: flex; gap: 8px; align-items: center; padding-right: 8px; border-radius: 4px; background: var(--pill); }
.lens-bar .segmented { background: none; }
.lens-switch button:disabled { cursor: default; opacity: 0.6; }
.lens-tag { font-size: 12px; line-height: 16px; letter-spacing: 0.08em; color: var(--muted); white-space: nowrap; }
.lens-tag.truth { color: var(--truth); }
.lens-tag.view { color: var(--friendly); }
```
- In `.coverage-legend`, change `top: 48px` to `top: 52px`; its comment says "under the lens bar, until
  the Layers panel takes it (M1.5c)".
- After `.mode-switch { … }`, add:
```css
/* The furniture (design §3.1): bottom right the compass and scale (M1.5b adds zoom); bottom centre a seek's status, the probe's pill above it. */
.instruments { position: absolute; right: 16px; bottom: 16px; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
.stage-bottom { position: absolute; left: 0; right: 0; bottom: 16px; display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
```

In `web/e2e/capture-m1-5.spec.ts`, append:
```ts
test('@capture a-truth-3d: the Truth lens in 3D in the frame, its lens bar and frame round the visible stage', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  await page.keyboard.press('p');
  await page.waitForTimeout(1200);
  await shot(page, 'a-truth-3d');
});
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS.

- [ ] **Step 5: Capture**

Expected captures:
- `a-truth-3d`: the Truth lens bar top left, the grey frame round the visible stage, and the compass
  and scale bottom right.
- The 1366 captures: the lens bar beside the card.

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/StageChrome.tsx web/src/ui/LensSwitch.tsx web/src/ui/Overlays.tsx web/src/probe/ProbePanel.tsx web/src/App.tsx web/src/ui/app.css web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the stage furniture in the visible stage: the lens bar, compass and scale, the neutral notice, the probe's pill"
```

---

### Task 4: The status strip: mission time, the time chip, the laptop's strip

**Files:**
- Modify: `web/src/ui/format.ts` and `format.test.ts`, `hudMath.ts` and `hudMath.test.ts`, `Hud.tsx`,
  `Timeline.tsx`, `app.css`, and `web/e2e/capture-m1-5.spec.ts`.
- For the time format only: `web/src/ui/keys.test.ts`, `timelineMath.test.ts`, `clock.test.ts`,
  `web/src/state/store.test.ts`, and `web/e2e/smoke.spec.ts`, `a11y.spec.ts`, `capture-m1d.spec.ts`.

**Interfaces:**
- Consumes: `useCompact` (Task 2); `KeysIcon` and `ChevronRightIcon` (Task 1); `CLOCK_HZ`,
  `useSampled`, `timelineTick` and `outsideFace`.
- Produces:
  - `formatClock(tick, hz)`, now `T+mm:ss`: a moment of the run;
  - `formatSpan(ticks, hz)`, `mm:ss`: a length;
  - in `hudMath.ts`: `TimeState = { kind: 'head' } | { kind: 'replay'; head: number } | { kind: 'complete' }`,
    `timeState(tick, horizon, duration)`, `sameTimeState(a, b)`, `timeStateText(s, hz)` and
    `exerciseName(scenario, place, compact): { text; title }`;
  - `data-testid="time-chip"` and `data-testid="head-mark"`.

- [ ] **Step 1: Write the failing tests**

Replace `web/src/ui/format.test.ts` with:
```ts
import { expect, test } from 'vitest';
import { formatClock, formatSpan } from './format';
import { outsideFace } from './glyphs';

test('a moment of the run reads as mission time, T+mm:ss (TR2); a length as mm:ss; both in Plex Mono', () => {
  expect([formatClock(0, 10), formatClock(605, 10), formatClock(12000, 10), formatSpan(12000, 10)]).toEqual(['T+00:00', 'T+01:00', 'T+20:00', '20:00']);
  expect(outsideFace(`${formatClock(11999, 10)} / ${formatSpan(12000, 10)}`, 'mono')).toEqual([]);
});
```

In `web/src/ui/hudMath.test.ts`, import `exerciseName`, `timeState` and `timeStateText`, and append:
```ts
test('the time chip: at the head, behind it, at the end of the run (design §4.3, F9)', () => {
  // A seek ahead of the head, while it settles: the head moves with it.
  expect([timeState(3000, 3000, 12000), timeState(3200, 3000, 12000)]).toEqual([{ kind: 'head' }, { kind: 'head' }]);
  expect(timeState(1800, 3100, 12000)).toEqual({ kind: 'replay', head: 3100 });
  expect(timeState(12000, 12000, 12000)).toEqual({ kind: 'complete' });
  expect([{ kind: 'head' } as const, { kind: 'replay', head: 4600 } as const, { kind: 'complete' } as const].map((s) => timeStateText(s, 10))).toEqual([
    'AT HEAD',
    'REPLAY · head T+07:40',
    'RUN COMPLETE',
  ]);
});

test('the exercise in the strip: scenario and place; below 1500 px the scenario alone, the whole in its tooltip (design §4.3, §3.2)', () => {
  const full = 'Valley Watch · Valley of Fire, NV';
  expect(exerciseName('Valley Watch — Valley of Fire, NV', 'Valley of Fire, NV', false)).toEqual({ text: full, title: full });
  expect(exerciseName('Valley Watch — Valley of Fire, NV', 'Valley of Fire, NV', true)).toEqual({ text: 'Valley Watch', title: full });
  expect(exerciseName('Test Ridges', 'Test Ridges', false).text).toBe('Test Ridges');
});
```

Every moment of the run the tests expect gains `T+`:
- `web/src/ui/keys.test.ts` and `timelineMath.test.ts`: the `'Jumped to 00:40 …'`,
  `'Jumped to 01:30 …'` and `'Jumped to 01:10'` expectations; and the comment's `` `00:40 · …` ``.
- `web/src/state/store.test.ts`:
  - the two `'Timeline branched at 02:30|01:40; …'` expectations (not the literals passed to
    `showToast`);
  - the four `'Simulating to …'` expectations.
- `web/src/ui/clock.test.ts`: the two `'Simulating to 08:20 · at …'` expectations.
- `web/e2e/smoke.spec.ts`:
  - `.not.toHaveText('00:00', within)` becomes `'T+00:00'`;
  - both `/^Jumped to \d\d:\d\d · …/` become `/^Jumped to T\+\d\d:\d\d · …/`;
  - `'Timeline branched at 01:40; …'` becomes `'…at T+01:40; …'`;
  - the aria-valuetext `/^\d\d:\d\d$/` becomes `/^T\+\d\d:\d\d$/`;
  - `` · at \\d\\d:\\d\\d$`` becomes `` · at T\\+\\d\\d:\\d\\d$``.
- `web/e2e/a11y.spec.ts` and `capture-m1d.spec.ts`: `/^Jumped to \d\d:\d\d · /` becomes
  `/^Jumped to T\+\d\d:\d\d · /`.

Then `grep -rnE "[^+0-9][0-9]{2}:[0-9]{2}" web/src --include=*.test.ts web/e2e` finds any left. A
run's length, `20:00`, stays.

In `web/e2e/smoke.spec.ts`, append:
```ts
test('the time chip: AT HEAD at the head; REPLAY · head T+… behind it, the head marked, a click back there; RUN COMPLETE at the end (F9)', async ({ page }) => {
  await page.goto('/?scenario=/test-ridges.json&seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = window.__skeinStore.getState();
    s.pause();
    await s.seek(3000);
  });
  const chip = page.getByTestId('time-chip');
  await expect(chip).toHaveText('AT HEAD');
  await expect(page.getByTestId('head-mark')).toHaveCount(0);
  await page.evaluate(() => window.__skeinStore.getState().seek(1000));
  await expect(chip).toHaveText('REPLAY · head T+05:00');
  await expect(page.getByTestId('head-mark')).toHaveCount(1);
  await chip.click();
  await expect(chip).toHaveText('AT HEAD');
  await expect(page.getByTestId('clock')).toHaveText('T+05:00');
  await page.evaluate(() => window.__skeinStore.getState().seek(window.__skeinStore.getState().session!.durationTicks));
  await expect(chip).toHaveText('RUN COMPLETE');
  await expect(page.getByRole('button', { name: 'Watch area' })).toBeDisabled();
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd web && npx vitest run src/ui/format.test.ts src/ui/hudMath.test.ts src/ui/keys.test.ts src/ui/timelineMath.test.ts src/state/store.test.ts src/ui/clock.test.ts`
Expected: FAIL. `formatSpan`, `timeState` and `exerciseName` are missing, and times read `05:10`.

- [ ] **Step 3: Implement**

Replace `web/src/ui/format.ts` with:
```ts
/** A length of mission time, `mm:ss`: how long something lasts, such as the run. */
export function formatSpan(ticks: number, hz: number): string {
  const s = Math.floor(ticks / hz);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** A moment of the run as mission-elapsed time, `T+05:10` (TR2): every time the view shows, in Plex Mono; no Zulu date (F10). */
export function formatClock(tick: number, hz: number): string {
  return `T+${formatSpan(tick, hz)}`;
}
```

In `web/src/ui/hudMath.ts`, import `formatClock` from `./format`, and append:
```ts
/** Where the playhead stands against the run (design §4.3, F9): at the head (the latest tick played), behind it, or at the run's end. */
export type TimeState = { kind: 'head' } | { kind: 'replay'; head: number } | { kind: 'complete' };

export function timeState(tick: number, horizon: number, duration: number): TimeState {
  if (tick >= duration) return { kind: 'complete' };
  return tick < horizon ? { kind: 'replay', head: horizon } : { kind: 'head' };
}

/** Whether two time states show the same chip. */
export function sameTimeState(a: TimeState, b: TimeState): boolean {
  return a.kind === b.kind && (a.kind !== 'replay' || (b.kind === 'replay' && a.head === b.head));
}

/** The chip's words: `AT HEAD`, `REPLAY · head T+07:40` or `RUN COMPLETE`. */
export function timeStateText(s: TimeState, hz: number): string {
  return s.kind === 'complete' ? 'RUN COMPLETE' : s.kind === 'replay' ? `REPLAY · head ${formatClock(s.head, hz)}` : 'AT HEAD';
}

/** The exercise in the strip (design §4.3, §3.2): `Valley Watch · Valley of Fire, NV`; below 1500 px the scenario alone, the whole kept for the tooltip. */
export function exerciseName(scenario: string, place: string, compact: boolean): { text: string; title: string } {
  const name = scenario.split(' — ')[0];
  const full = name === place ? name : `${name} · ${place}`;
  return { text: compact ? name : full, title: full };
}
```

In `web/src/ui/Hud.tsx`:
- Imports:
  - `import { timelineTick, useStore } from '../state/store';`
  - `import { ChevronRightIcon, DotIcon, KeysIcon, PauseIcon, PlayIcon } from './icons';`
  - `import { CLOCK_HZ, FIGURE_HZ } from './rates';`
  - `import { useCompact } from './layout';`
  - add `exerciseName, sameTimeState, timeState, timeStateText` to the `./hudMath` list.
- `FleetBar` takes `rate?: string`. Its signature and its span's title become:
```tsx
function FleetBar({ counts, total, rate }: { counts: FleetCounts; total: number; rate?: string }) {
```
```tsx
    <span className="fleet" title={rate ? `${title} · ${rate}` : title}>
```
- Before `Hud`'s doc comment, add `TimeChip`:
```tsx
/**
 * The time chip (design §4.3, F9): `AT HEAD` while the playhead is at the head, the latest tick played; `REPLAY · head
 * T+07:40` behind it, a click returning there; `RUN COMPLETE` at the end. The playhead and the head are read in one
 * sample at the clock's rate, so the chip never flickers to REPLAY while playback runs at the head.
 */
function TimeChip() {
  const hz = useStore((s) => s.session?.tickHz ?? 10);
  const landings = useStore((s) => s.seeks);
  const state = useSampled(
    () => {
      const s = useStore.getState();
      return timeState(timelineTick(s), s.horizon, s.session?.durationTicks ?? Infinity);
    },
    CLOCK_HZ,
    sameTimeState,
    landings,
  );
  const text = timeStateText(state, hz);
  if (state.kind !== 'replay') return <span className={`time-chip ${state.kind}`} data-testid="time-chip">{text}</span>;
  const head = state.head;
  return (
    <button type="button" className="time-chip replay" data-testid="time-chip" title="Back to the head, the latest tick played" onClick={() => void useStore.getState().seek(head)}>
      {text}
      <ChevronRightIcon />
    </button>
  );
}
```
- `Hud`'s doc comment opens: "The status strip (design §4.3; main §7.6): the wordmark and exercise,
  the mission clock with its play state, rate and time chip, the custody summary, the fleet, the
  message rate and the keys."
- After `const rate = useStore((s) => s.rate);`, add `const compact = useCompact();`.
- After `const inert = …;`, add:
```tsx
  const exercise = exerciseName(session.scenario.name, session.terrain.header.name, compact);
  const [rateText, rateTitle] = [messageRateText(f.perDrone), messageRateTitle(f.perDrone)];
  const toggleKeys = () => useStore.getState().setKeysOpen(!useStore.getState().keysOpen);
```
- Replace the JSX from `<span className="exercise">{session.scenario.name}</span>` through the
  `rate-chip` span's close with:
```tsx
      <span className="exercise" title={exercise.title}>
        {exercise.text}
      </span>
      <span className="mission-time">
        <span className="clock mono" data-testid="clock">
          {formatClock(tick, session.tickHz)}
        </span>
        <span className="rate-chip" title={playing ? 'Playing' : 'Paused'}>
          {playing ? <PlayIcon /> : <PauseIcon />}
          {rate / session.tickHz}×
        </span>
        <TimeChip />
      </span>
```
- Replace `<FleetBar counts={f} total={session.drones} />` and the `message-rate` span after it with:
```tsx
      {/* M2a's `Mesh 46/50 · 1 group out` and M3's authority take their slots here (design §6). */}
      <FleetBar counts={f} total={session.drones} rate={compact ? `${rateText}: ${rateTitle}` : undefined} />
      {/* Below 1500 px the rate moves into the fleet bar's tooltip (design §3.2); it is still read out. */}
      <span className={compact ? 'message-rate visually-hidden' : 'message-rate'} data-testid="message-rate" title={rateTitle}>
        {rateText}
      </span>
      {/* M1.5c's alerts bell stands here. */}
      <button type="button" className="icon-button" aria-label="Keys" title="Keyboard shortcuts (?)" onClick={toggleKeys}>
        <KeysIcon />
      </button>
```

In `web/src/ui/Timeline.tsx`:
- Import `formatSpan` beside `formatClock`.
- The clock span becomes:
```tsx
      <span className="clock mono" data-testid="timeline-clock">
        {formatClock(tick, session.tickHz)} / {formatSpan(session.durationTicks, session.tickHz)}
      </span>
```
- After the slider's `<input … />`, add the head mark:
```tsx
        {tick < t.horizon && (
          <span className="head-mark" data-testid="head-mark" style={{ '--head': Math.min(1, t.horizon / session.durationTicks).toFixed(4) } as CSSProperties} aria-hidden="true" />
        )}
```

In `web/src/ui/app.css`, after `.status-strip .spacer { flex: 1; }`, add:
```css
/* The mission clock (TR2) with its play state and rate, and the time chip (F9): one group. */
.status-strip .mission-time { display: inline-flex; gap: 12px; align-items: center; }
.time-chip { display: inline-flex; gap: 4px; align-items: center; padding: 0 6px; border: none; border-radius: 2px; background: var(--panel-raised); color: var(--muted); font-size: 12px; line-height: 20px; letter-spacing: 0.08em; }
.time-chip.replay { color: var(--text); cursor: pointer; }
.time-chip.replay:hover { background: var(--line); }
```
and after the `::-moz-range-thumb` rule:
```css
/* In replay, the head on the slider (build notes §4.1): a 2 px mark where the latest tick played stands. */
.scrub .head-mark { position: absolute; top: 14px; width: 2px; height: var(--thumb); left: calc(var(--thumb) / 2 + (100% - var(--thumb)) * var(--head) - 1px); background: var(--control); pointer-events: none; }
```

In `web/e2e/capture-m1-5.spec.ts`, append:
```ts
test('@capture a-replay: behind the head, the time chip says so and the slider marks the head', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(1800));
  await page.waitForTimeout(900);
  await shot(page, 'a-replay');
});
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS. Test Ridges seeks fast, so the chip test takes under 15 s.

- [ ] **Step 5: Capture**

Expected captures:
- `a-replay`: the strip reads `T+03:00` and `REPLAY · head T+05:10` with a chevron, and the slider
  shows the head mark.
- `a-five-seconds-1366`: the short exercise name, with no rate beside the fleet.

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/format.ts web/src/ui/format.test.ts web/src/ui/hudMath.ts web/src/ui/hudMath.test.ts web/src/ui/Hud.tsx web/src/ui/Timeline.tsx web/src/ui/app.css web/src/ui/keys.test.ts web/src/ui/timelineMath.test.ts web/src/state/store.test.ts web/src/ui/clock.test.ts web/e2e/smoke.spec.ts web/e2e/a11y.spec.ts web/e2e/capture-m1d.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the status strip: T+ mission time in Plex Mono, the time chip and the head mark, the laptop's strip"
```

---

### Task 5: The timeline band, the notice line and the keys

**Files:**
- Modify:
  - `web/src/ui/Timeline.tsx`, `EventStrip.tsx`, `timelineMath.ts` and `timelineMath.test.ts`;
  - `web/src/state/store.ts` and `store.test.ts`;
  - `web/src/ui/keys.ts` and `keys.test.ts`, `app.css`;
  - `web/e2e/smoke.spec.ts`.

**Interfaces:**
- Consumes: `useCompact`, `RATES`, `shortcuts()`.
- Produces:
  - `tipLeft(markX, tipW, stripW)`;
  - `KEY_PLAN: Readonly<Record<string, string>>` and `shortcutFor(key, keysOpen): Shortcut | undefined`;
  - `applyBranch` now writes the notice line (`showJump`);
  - below 1500 px, `select.rate-menu` (`aria-label="Playback speed"`).

- [ ] **Step 1: Write the failing tests**

In `web/src/ui/timelineMath.test.ts`, import `tipLeft`, and append:
```ts
test("the strip's hover tip stays on the strip: centred on its mark, held in at the ends (design §4.3)", () => {
  expect([tipLeft(300, 120, 800), tipLeft(20, 120, 800), tipLeft(790, 120, 800), tipLeft(50, 900, 800)]).toEqual([240, 0, 680, 0]);
});
```

In `web/src/state/store.test.ts`, the branch notice moves to the notice line:
- The branch test and the test before it (the one ending on `'Timeline branched at T+02:30; …'`)
  read `useStore.getState().jumpNote` in place of `.toast` in their branch expectations.
- If the file's `beforeEach` resets `toast`, reset `jumpNote: null` too.

In `web/src/ui/keys.test.ts`, add the `node:fs`, `node:path` and `node:url` imports and `KEY_PLAN`
and `shortcutFor` from `./keys`, and append:
```ts
describe('every key means one thing (design §5, F36)', () => {
  test('each key is bound once, and none is one a later slice or milestone has claimed', () => {
    const keys = shortcuts().map((s) => s.key);
    expect(keys.length).toBe(new Set(keys).size);
    expect(keys.filter((k) => k in KEY_PLAN)).toEqual([]);
    for (const k of ['c', 'x', 'a', 'd']) expect(KEY_PLAN[k], k).toMatch(/^M[23]: /);
  });

  test("every key a control's title names is bound", () => {
    const src = fileURLToPath(new URL('..', import.meta.url));
    const named = new Set<string>();
    for (const dir of ['ui', 'scene']) {
      for (const file of readdirSync(join(src, dir)).filter((f) => f.endsWith('.tsx'))) {
        // A key named at the end of a title, `(W)'`, or before its next part, `(,) · …`: never a call's `(e) =>`.
        for (const [, k] of readFileSync(join(src, dir, file), 'utf8').matchAll(/\((Space|Esc|[^\s()])\)(?=['"]| · )/g)) named.add(k === 'Space' ? ' ' : k === 'Esc' ? 'escape' : k.toLowerCase());
      }
    }
    expect(named.size).toBeGreaterThan(8);
    const bound = new Set(shortcuts().map((s) => s.key));
    expect([...named].filter((k) => !bound.has(k))).toEqual([]);
  });

  test('with the keys list open only ? and Esc act: it is a modal dialog', () => {
    expect([shortcutFor('m', true), shortcutFor(' ', true)]).toEqual([undefined, undefined]);
    expect([shortcutFor('?', true)?.key, shortcutFor('Escape', true)?.key, shortcutFor('M', false)?.key]).toEqual(['?', 'escape', 'm']);
  });
});
```

In `web/e2e/smoke.spec.ts`:
1. `TestStore.getState()` gains `jumpNote: string | null;` and `rate: number;`.
2. In the branch-notice test:
   - `…getState().toast)).toBeNull();` becomes `…getState().jumpNote)).toBeNull();`;
   - the `toast` expectation for `'Timeline branched at T+01:40; …'` becomes:
```ts
  await expect(page.getByTestId('jump-notice')).toHaveText('Timeline branched at T+01:40; the earlier future is discarded');
  expect(await page.getByTestId('toast').count(), 'the branch notice is chrome, not a notice over the stage').toBe(0);
```
3. In `the HUD sums up custody and the timeline marks and steps through events`, before its
   `page.goto`, add `await page.setViewportSize({ width: 1600, height: 900 }); // the rates as buttons (design §3.2)`.
4. Append:
```ts
test('below 1500 px the rates fold into one menu, which , and . still step, and the strip fits (design §3.2)', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().session !== null);
  await expect(page.getByRole('group', { name: 'Playback speed' })).toHaveCount(0);
  const menu = page.getByRole('combobox', { name: 'Playback speed' });
  await menu.selectOption({ label: '8×' });
  expect(await page.evaluate(() => window.__skeinStore.getState().rate)).toBe(80);
  await menu.blur();
  await page.keyboard.press('.');
  await expect(menu).toHaveValue('160');
  // The laptop's strip: the scenario's name alone, the message rate in the fleet bar's tooltip.
  await expect(page.locator('.status-strip .exercise')).toHaveText('Valley Watch');
  await expect(page.locator('.fleet')).toHaveAttribute('title', /msg\/s·drone/);
  expect(await page.evaluate(() => document.querySelector('header')!.scrollWidth - document.querySelector('header')!.clientWidth)).toBe(0);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd web && npx vitest run src/ui/timelineMath.test.ts src/state/store.test.ts src/ui/keys.test.ts`
Expected: FAIL. `tipLeft`, `KEY_PLAN` and `shortcutFor` are missing, and `jumpNote` stays null.

- [ ] **Step 3: Implement**

In `web/src/ui/timelineMath.ts`, after `THUMB_PX`, add:
```ts
/** Where the strip's hover tip starts, px: centred on its mark, held inside the strip, so it never reaches under the event buttons (design §4.3; the M1 re-audit). */
export function tipLeft(markX: number, tipW: number, stripW: number): number {
  return Math.round(Math.min(Math.max(markX - tipW / 2, 0), Math.max(0, stripW - tipW)));
}
```

In `web/src/ui/EventStrip.tsx`, import `useLayoutEffect` and `useRef` from `react`, and `tipLeft`.
After the `tip` state, add:
```tsx
  const tipEl = useRef<HTMLSpanElement>(null);
  // Centred on its mark and held inside the strip: never under the event buttons.
  useLayoutEffect(() => {
    const el = tipEl.current;
    if (el && tip && el.parentElement) el.style.left = `${tipLeft(tip.x, el.offsetWidth, el.parentElement.clientWidth)}px`;
  }, [tip]);
```
and replace `<span className="strip-tip" role="tooltip" style={{ left: tip.x }}>` with
`<span ref={tipEl} className="strip-tip" role="tooltip">`.

In `web/src/ui/app.css`, delete `transform: translateX(-50%); ` from `.strip-tip`, and after it add:
```css
/* Below 1500 px the rates fold into one menu (design §3.2). */
.rate-menu { padding: 2px 4px; border: var(--line-rule) solid var(--line); border-radius: 4px; background: var(--bg); font-size: 12px; }
```

In `web/src/ui/Timeline.tsx`:
- Import `useCompact` from `./layout`, and add `const compact = useCompact();` after `rate`.
- Replace the rates' `<div className="segmented" role="group" aria-label="Playback speed">…</div>`
  with:
```tsx
      {compact ? (
        <select className="rate-menu" aria-label="Playback speed" title="Slower (,) · faster (.)" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
          {RATES.map((r) => (
            <option key={r} value={r}>
              {r / session.tickHz}×
            </option>
          ))}
        </select>
      ) : (
        <div className="segmented" role="group" aria-label="Playback speed">
          {RATES.map((r) => (
            <button key={r} type="button" aria-pressed={rate === r} onClick={() => setRate(r)} title="Slower (,) · faster (.)">
              {r / session.tickHz}×
            </button>
          ))}
        </div>
      )}
```
- `Timeline`'s doc comment opens: "The timeline band (spec §7.5; design §4.3): play and pause,
  previous and next event, the event strip over the scrubber, the notice line under it, the clock,
  and the rates from 1× to 16×, folded into one menu below 1500 px."
- `JumpNote`'s doc comment opens: "The notice line (design §4.3): one text at a time, for
  `NOTICE_MS`. That is what a jump to an event says, why there was none, or that the timeline
  branched; the strip's hover tip takes the same line (D1)."

In `web/src/state/store.ts`, `applyBranch` calls `s.showJump(…)` in place of `s.showToast(…)`, with
the same words. Its comment's "a notice says" becomes "the notice line says (design §4.3: the
branch notice is chrome)".

In `web/src/ui/keys.ts`, before the `NO_TEXT` comment, add the following. In `useShortcuts`, the
lookup becomes `const hit = shortcutFor(e.key, useStore.getState().keysOpen);`.
```ts
/** Keys a later slice or milestone has claimed (design §5, F36): none is bound before its time, so no key means two things. */
export const KEY_PLAN: Readonly<Record<string, string>> = {
  f: 'M1.5b: fly to the selection, or fit the exercise area',
  '/': 'M1.5b: search the open list',
  l: 'M1.5c: the Layers panel',
  n: 'M1.5c: the Alerts panel',
  o: 'M1.5c: the Orders panel',
  b: 'M1.5d: Relief or Imagery',
  c: 'M2: the Comms layer',
  x: 'M2: exercise control',
  a: 'M3: answer a decision',
  d: 'M3: answer a decision',
};

/** While the keys list is open only these act: it is a modal dialog (design §5; M1's carried item). */
const WHILE_KEYS_OPEN = new Set(['?', 'escape']);

/** The shortcut `key` (`KeyboardEvent.key`) runs now, if any. */
export function shortcutFor(key: string, keysOpen: boolean): Shortcut | undefined {
  const k = key.toLowerCase();
  return keysOpen && !WHILE_KEYS_OPEN.has(k) ? undefined : shortcuts().find((s) => s.key === k);
}
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS.

- [ ] **Step 5: Capture**

Expected captures:
- `a-five-seconds-1366` and `-1366x630`: the rates as one menu.
- `a-replay`: the notice line under the slider.

- [ ] **Step 6: Commit**

```bash
git add web/src/ui/Timeline.tsx web/src/ui/EventStrip.tsx web/src/ui/timelineMath.ts web/src/ui/timelineMath.test.ts web/src/state/store.ts web/src/state/store.test.ts web/src/ui/keys.ts web/src/ui/keys.test.ts web/src/ui/app.css web/e2e/smoke.spec.ts
git commit -m "feat(web): the timeline band: the branch notice on the notice line, the tip held on the strip, the laptop's rates menu, one meaning per key"
```

---

### Task 6: Grid references and the cursor readout

**Files:**
- Create:
  - `web/src/ui/mgrs.ts` and `mgrs.test.ts`;
  - `web/src/ui/fixtures/utm-reference.json` (generated);
  - `web/src/ui/CursorReadout.tsx`, `web/src/scene/pointer.ts`.
- Modify:
  - `tools/terrain/build_tile.py` and `test_build_tile.py`;
  - `web/src/transport/types.ts`, `scene/coords.ts`, `state/store.ts`, `scene/Scene.tsx`;
  - `web/src/ui/Timeline.tsx`, `app.css`;
  - `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `groundAt`, `heightAt`, `view`, `outsideFace`.
- Produces:
  - `TileProvenance`, and `TerrainHeader.provenance?`; `onTile(h, e, n)`;
  - `pointer: { x; y; on }`;
  - `ui/mgrs.ts`: `CoordFormat = 'mgrs' | 'latlon'`, `UtmFrame`, `utmZone(epsg)`,
    `utmToLatLon(easting, northing, zone)`, `mgrs(easting, northing, zone, lat)`,
    `latLonText(lat, lon)`, `gridText(e, n, frame, format)` and
    `readoutText(e, n, heightM, frame, format)`;
  - the store's `coordFormat` and `toggleCoordFormat()`;
  - `CursorReadout({ session })` (`data-testid="cursor-readout"`);
  - `build_tile.py`: `CONTEXT_CELL_M`, `CONTEXT_SIZE`, `ring_half_m(tile)`, `reference_points(tile)`,
    and `--reference-points TILE_JSON --out FILE`.

- [ ] **Step 1: Write the failing tests**

In `tools/terrain/test_build_tile.py`, append:
```python
VALLEY = {"cols": 1024, "rows": 1024, "cell_m": 10.0, "provenance": {"epsg": 32611, "origin_easting": 717195.0, "origin_northing": 4029385.0}}


class ReferencePointsTest(unittest.TestCase):
    def test_the_ring_spans_three_tiles_between_its_outermost_samples(self):
        self.assertEqual(bt.ring_half_m(VALLEY), 15340.0)

    def test_points_cover_the_ring_and_lie_near_the_tile(self):
        points = bt.reference_points(VALLEY)
        self.assertEqual((len(points), min(p["e"] for p in points), max(p["n"] for p in points)), (25, -10225.0, 20455.0))
        for p in points:
            self.assertAlmostEqual(p["lat"], 36.43, delta=0.2)
            self.assertAlmostEqual(p["lon"], -114.52, delta=0.2)
```

Create `web/src/ui/mgrs.test.ts`:
```ts
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { outsideFace } from './glyphs';
import { gridText, readoutText, utmToLatLon } from './mgrs';

/** Valley of Fire's frame (`scenarios/tiles/valley-of-fire/tile.json`). */
const FRAME = { epsg: 32611, origin_easting: 717195, origin_northing: 4029385 };

describe('grid references (design §4.3 F12, TR2; build notes §5)', () => {
  test('the ground station at (5115, 5115) reads 11S QA 2231 3450, digits truncated to 10 m, never rounded', () => {
    expect([gridText(5115, 5115, FRAME, 'mgrs'), gridText(5124.9, 5114.9, FRAME, 'mgrs')]).toEqual(['11S QA 2231 3450', '11S QA 2231 3449']);
  });

  test('the whole context ring lies in zone 11, band S, square QA', () => {
    for (const [e, n] of [[-10225, -10225], [20455, -10225], [20455, 20455], [-10225, 20455]]) expect(gridText(e, n, FRAME, 'mgrs')).toMatch(/^11S QA \d{4} \d{4}$/);
  });

  test("the inverse transverse Mercator matches GDAL's within 1e-6 degrees over the ring", () => {
    const ref = JSON.parse(readFileSync(new URL('./fixtures/utm-reference.json', import.meta.url), 'utf8')) as { epsg: number; points: { e: number; n: number; lat: number; lon: number }[] };
    expect([ref.epsg, ref.points.length]).toEqual([32611, 25]);
    for (const p of ref.points) {
      const got = utmToLatLon(FRAME.origin_easting + p.e, FRAME.origin_northing + p.n, 11);
      expect(Math.abs(got.lat - p.lat), `lat at ${p.e}, ${p.n}`).toBeLessThan(1e-6);
      expect(Math.abs(got.lon - p.lon), `lon at ${p.e}, ${p.n}`).toBeLessThan(1e-6);
    }
  });

  test('the readout adds the elevation; latitude and longitude read to 1 m; off the map, a dash; all in Plex Mono', () => {
    const [mgrs, latlon] = [readoutText(5115, 5115, 612.4, FRAME, 'mgrs'), readoutText(5115, 5115, 612.4, FRAME, 'latlon')];
    expect(mgrs).toBe('11S QA 2231 3450 · 612 m');
    expect(latlon).toMatch(/^36\.\d{5}° N 114\.\d{5}° W · 612 m$/);
    expect(readoutText(0, 0, Number.NaN, FRAME, 'mgrs')).toBe('—');
    for (const text of [mgrs, latlon, '—']) expect(outsideFace(text, 'mono'), text).toEqual([]);
  });
});
```

In `web/e2e/smoke.spec.ts`, append:
```ts
test('the cursor readout: MGRS to 10 m and the elevation under the pointer; a click switches to latitude and longitude; off the map, a dash (F12)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  await page.evaluate(() => window.__skeinStore.getState().pause());
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const station = async () => {
    const at = (await page.evaluate((kind) => {
      const m = window.__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind) return { x: m.x[i], y: m.y[i] };
      return null;
    }, MARK.station))!;
    await page.mouse.move(stage.x + at.x, stage.y + at.y);
  };
  // Zoom about the ground station until a pixel is under 2 m.
  await station();
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
  await page.waitForTimeout(300);
  expect(Number(await page.getByTestId('scale-bar').getAttribute('data-mpp'))).toBeLessThan(2);
  await station();
  const readout = page.getByTestId('cursor-readout');
  await expect(readout).toHaveText(/^11S QA \d{4} \d{4} · \d+ m$/);
  const [, e, n] = /^11S QA (\d{4}) (\d{4})/.exec((await readout.textContent())!)!;
  // The station stands at (5115, 5115), 11S QA 2231 3450, exactly on 10 m lines: a pixel off reads one less.
  expect([Math.abs(Number(e) - 2231) <= 1, Math.abs(Number(n) - 3450) <= 1]).toEqual([true, true]);
  await readout.click();
  await station();
  await expect(readout).toHaveText(/^36\.\d{5}° N 114\.\d{5}° W · \d+ m$/);
  await readout.click();
  await page.mouse.move(24, stage.y + 200); // over the tool rail: off the map
  await expect(readout).toHaveText('—');
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd tools/terrain && python -m unittest test_build_tile -v`
Expected: FAIL, since there is no `ring_half_m`.

Run: `cd web && npx vitest run src/ui/mgrs.test.ts`
Expected: FAIL, since `./mgrs` does not resolve.

- [ ] **Step 3: Implement**

In `tools/terrain/build_tile.py`:
- After `USER_AGENT = …`, add:
  - `CONTEXT_CELL_M = 40.0`
  - `CONTEXT_SIZE = 768  # 30.72 km of 40 m cells: three tiles wide (M1.5 design §4.4, TR6)`
- Before `def build(`, add:
```python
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
```
- In `main`:
  - `--out` loses `required=True`;
  - after the `--lon` argument, add
```python
    parser.add_argument("--reference-points", type=Path, metavar="TILE_JSON",
                        help="write GDAL's latitude and longitude of points over the tile's context ring to --out (a JSON file)")
```
  - after `args = parser.parse_args(argv)`, add
```python
    if args.reference_points:
        if args.out is None:
            parser.error("--reference-points needs --out FILE")
        tile = json.loads(args.reference_points.read_text(encoding="utf-8"))
        doc = {"epsg": tile["provenance"]["epsg"], "source": "rasterio.warp.transform (GDAL), tools/terrain/build_tile.py --reference-points",
               "points": reference_points(tile)}
        args.out.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
        return 0
    if args.out is None:
        parser.error("give --out")
```
- The module docstring gains the usage line
  `python tools/terrain/build_tile.py --reference-points scenarios/tiles/valley-of-fire/tile.json --out web/src/ui/fixtures/utm-reference.json`.

Generate the fixture by running that line.

In `web/src/transport/types.ts`, before `TerrainHeader`, add the interface below; in `TerrainHeader`,
after `heights: string;`, add `/** The tile's UTM frame; absent from the synthetic test tiles. */ provenance?: TileProvenance;`.
```ts
/** Where a tile sits on the earth (`tools/terrain/build_tile.py`): its UTM frame and its sources. */
export interface TileProvenance {
  elevation: string;
  roads: string;
  /** The UTM zone's EPSG code: 326zz, north. */
  epsg: number;
  /** UTM easting and northing of sample (0, 0), m: ENU (e, n) is (easting − this, northing − this). */
  origin_easting: number;
  origin_northing: number;
  center_lat: number;
  center_lon: number;
}
```

In `web/src/scene/coords.ts`, after `heightAt`, add:
```ts
/** Whether (e, n) lies on the tile. */
export function onTile(h: TerrainHeader, e: number, n: number): boolean {
  return e >= 0 && e <= (h.cols - 1) * h.cell_m && n >= 0 && n <= (h.rows - 1) * h.cell_m;
}
```

Create `web/src/ui/mgrs.ts`:
```ts
import type { TileProvenance } from '../transport/types';

/*
 * Grid references for the cursor readout and every coordinate the view shows (design §4.3 F12, TR2; build notes §5): MGRS
 * to 10 m, or latitude and longitude. No library: ENU is the UTM grid offset by the tile's origin, and the inverse
 * transverse Mercator is Snyder's series (USGS Professional Paper 1395, pp. 63–64), tested against GDAL.
 */

export type CoordFormat = 'mgrs' | 'latlon';
export type UtmFrame = Pick<TileProvenance, 'epsg' | 'origin_easting' | 'origin_northing'>;

/** WGS 84, and UTM's scale on the central meridian. */
const [A, F, K0] = [6378137, 1 / 298.257223563, 0.9996];
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const DEG = 180 / Math.PI;

/** The zone of a northern UTM EPSG code (326zz). */
export function utmZone(epsg: number): number {
  if (epsg < 32601 || epsg > 32660) throw new Error(`not a northern UTM zone: EPSG ${epsg}`);
  return epsg - 32600;
}

/** Latitude and longitude, degrees, of a UTM easting and northing in `zone`, north. */
export function utmToLatLon(easting: number, northing: number, zone: number): { lat: number; lon: number } {
  const mu = northing / K0 / (A * (1 - E2 / 4 - (3 * E2 ** 2) / 64 - (5 * E2 ** 3) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const [sin1, cos1, tan1] = [Math.sin(phi1), Math.cos(phi1), Math.tan(phi1)];
  const [c1, t1] = [EP2 * cos1 * cos1, tan1 * tan1];
  const n1 = A / Math.sqrt(1 - E2 * sin1 * sin1);
  const r1 = (A * (1 - E2)) / (1 - E2 * sin1 * sin1) ** 1.5;
  const d = (easting - 500000) / (n1 * K0);
  const lat = phi1 - ((n1 * tan1) / r1) * ((d * d) / 2 - ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * EP2) * d ** 4) / 24 + ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * EP2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon = (d - ((1 + 2 * t1 + c1) * d ** 3) / 6 + ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * EP2 + 24 * t1 * t1) * d ** 5) / 120) / cos1;
  return { lat: lat * DEG, lon: -183 + 6 * zone + lon * DEG };
}

const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLUMNS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';

/** MGRS to 10 m, `11S QA 2231 3450`, from a UTM position in `zone` at latitude `lat`: digits truncated, never rounded. */
export function mgrs(easting: number, northing: number, zone: number, lat: number): string {
  const band = BANDS[Math.min(BANDS.length - 1, Math.max(0, Math.floor((lat + 80) / 8)))];
  const column = COLUMNS[(zone - 1) % 3][Math.floor(easting / 100000) - 1];
  // Odd zones letter their rows from A at the equator; even zones from F.
  const row = ROWS[(Math.floor(northing / 100000) + (zone % 2 === 0 ? 5 : 0)) % 20];
  const digits = (v: number) => String(Math.floor(v / 10) % 10000).padStart(4, '0');
  return `${zone}${band} ${column}${row} ${digits(easting)} ${digits(northing)}`;
}

/** Latitude and longitude, degrees to five places (about 1 m): `36.43012° N 114.52011° W`. */
export function latLonText(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(5)}° ${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(5)}° ${lon >= 0 ? 'E' : 'W'}`;
}

/** A ground point (ENU m) as the view writes a coordinate (TR2). */
export function gridText(e: number, n: number, frame: UtmFrame, format: CoordFormat): string {
  const zone = utmZone(frame.epsg);
  const [easting, northing] = [frame.origin_easting + e, frame.origin_northing + n];
  const { lat, lon } = utmToLatLon(easting, northing, zone);
  return format === 'latlon' ? latLonText(lat, lon) : mgrs(easting, northing, zone, lat);
}

/** The cursor readout's words (F12): the ground and its elevation above sea level, or a dash off the map. */
export function readoutText(e: number, n: number, heightM: number, frame: UtmFrame, format: CoordFormat): string {
  return Number.isNaN(heightM) ? '—' : `${gridText(e, n, frame, format)} · ${Math.round(heightM)} m`;
}
```

Create `web/src/scene/pointer.ts`:
```ts
/**
 * Where the pointer stands over the map, px in the canvas, published by the stage (`Scene`) as it moves; `on` is false off
 * the canvas, over a panel or over the furniture. The cursor readout reads it every display frame. Never React state.
 */
export const pointer = { x: 0, y: 0, on: false };
```

In `web/src/scene/Scene.tsx`, import `pointer`. In `onPointerMove`, after `clicks.move(x, y);`, add
`pointer.x = x; pointer.y = y; pointer.on = e.target instanceof HTMLCanvasElement;`. On `<main className="stage">`,
add `onPointerLeave={() => { pointer.on = false; }}`.

In `web/src/state/store.ts`, import `type CoordFormat` from `../ui/mgrs`. Then add to `SkeinState`,
after `toggleFootprint(): void;`:
```ts
  /** How every coordinate the view shows reads: MGRS by default, latitude and longitude on a click of the readout (TR2). */
  coordFormat: CoordFormat;
  toggleCoordFormat(): void;
```
and to the store, after `toggleFootprint: …,`:
```ts
  coordFormat: 'mgrs',
  toggleCoordFormat: () => set({ coordFormat: get().coordFormat === 'mgrs' ? 'latlon' : 'mgrs' }),
```

Create `web/src/ui/CursorReadout.tsx`:
```tsx
import { useEffect, useRef } from 'react';
import { view } from '../scene/CameraRig';
import { heightAt, onTile } from '../scene/coords';
import { groundAt } from '../scene/groundPick';
import { pointer } from '../scene/pointer';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { readoutText } from './mgrs';

/**
 * The cursor readout (design §4.3, F12; TR2): the ground under the pointer as MGRS to 10 m, or as latitude and longitude
 * after a click, with its elevation above sea level, `11S QA 2231 3450 · 612 m`; off the map, a dash. It follows the
 * pointer each display frame, writing the DOM only when the words change. It changes only as the operator moves the
 * pointer or the camera, so it is no figure that jitters (spec §9 rule 7). A tile with no UTM frame has none.
 */
export function CursorReadout({ session }: { session: SessionInfo }) {
  const format = useStore((s) => s.coordFormat);
  const toggle = useStore((s) => s.toggleCoordFormat);
  const out = useRef<HTMLSpanElement>(null);
  const frame = session.terrain.header.provenance;
  useEffect(() => {
    if (!frame) return;
    const { header, heights } = session.terrain;
    const ground = (e: number, n: number) => heightAt(header, heights, e, n);
    let [raf, shown] = [0, ''];
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const g = pointer.on && view.camera ? groundAt(view.camera, pointer.x, pointer.y, view.width, view.height, ground) : null;
      const text = g ? readoutText(g.e, g.n, onTile(header, g.e, g.n) ? heightAt(header, heights, g.e, g.n) : Number.NaN, frame, format) : '—';
      if (text !== shown && out.current) out.current.textContent = shown = text;
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [session, frame, format]);
  if (!frame) return null;
  const title =
    format === 'mgrs'
      ? 'Grid reference (MGRS, to 10 m) and elevation above sea level under the pointer · click for latitude and longitude'
      : 'Latitude and longitude, degrees, and elevation above sea level under the pointer · click for the grid reference';
  return (
    <button type="button" className="cursor-readout mono" data-testid="cursor-readout" title={title} onClick={toggle}>
      <span ref={out} />
    </button>
  );
}
```

In `web/src/ui/Timeline.tsx`, import `CursorReadout`, and after the rates' `{compact ? … : …}`, add
`<CursorReadout session={session} />`.

In `web/src/ui/app.css`, after `.rate-menu`, add:
```css
/* The cursor readout (F12): at the timeline's right, as wide as its longest words, so a click moves nothing. */
.cursor-readout { flex: none; min-width: 264px; padding: 2px 6px; border: none; border-radius: 4px; background: none; color: var(--text); font-size: 12px; line-height: 16px; text-align: right; cursor: pointer; }
.cursor-readout:hover { background: var(--panel-raised); }
```

In `web/e2e/capture-m1-5.spec.ts`:
- The `node:fs` import gains `writeFileSync`, and add `import { MARK } from '../src/scene/marks';`.
- Append:
```ts
/** `png` scaled up `k` times, nearest neighbour, so small type can be inspected (as capture.spec.ts does). */
async function magnify(page: Page, png: Buffer, k: number): Promise<Buffer> {
  const big = await page.evaluate(
    async ({ data, k }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${data}`;
      await img.decode();
      const canvas = Object.assign(document.createElement('canvas'), { width: img.width * k, height: img.height * k });
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png').split(',')[1];
    },
    { data: png.toString('base64'), k },
  );
  return Buffer.from(big, 'base64');
}

test('@capture a-cursor-2x: the cursor readout over the ground station, at twice its size', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  const station = async () => {
    const at = await page.evaluate((kind) => {
      const m = (window as unknown as { __skeinMarks: { count: number; kind: Uint8Array; x: Float32Array; y: Float32Array } }).__skeinMarks;
      for (let i = 0; i < m.count; i++) if (m.kind[i] === kind) return { x: m.x[i], y: m.y[i] };
      return { x: 0, y: 0 };
    }, MARK.station);
    await page.mouse.move(stage.x + at.x, stage.y + at.y);
  };
  await station();
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -600);
  await page.waitForTimeout(600);
  await station();
  await page.waitForTimeout(300);
  const box = (await page.getByTestId('cursor-readout').boundingBox())!;
  const png = await page.screenshot({ clip: { x: box.x - 8, y: box.y - 8, width: box.width + 16, height: box.height + 16 } });
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'a-cursor-2x.png'), await magnify(page, png, 2));
});
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `(cd tools/terrain && python -m unittest test_build_tile -v) && cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS.

- [ ] **Step 5: Capture**

Expected: `a-cursor-2x` reads `11S QA 2231 3450 · <elevation> m` in Plex Mono, or one digit less, per
the smoke test's note.

- [ ] **Step 6: Commit**

```bash
git add tools/terrain/build_tile.py tools/terrain/test_build_tile.py web/src/ui/fixtures/utm-reference.json web/src/ui/mgrs.ts web/src/ui/mgrs.test.ts web/src/ui/CursorReadout.tsx web/src/scene/pointer.ts web/src/transport/types.ts web/src/scene/coords.ts web/src/state/store.ts web/src/scene/Scene.tsx web/src/ui/Timeline.tsx web/src/ui/app.css web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the cursor readout: MGRS to 10 m or latitude and longitude, with the elevation, and no library"
```

---

### Task 7: The exercise boundary and its label

**Files:**
- Create: `web/src/scene/boundary.ts` and `boundary.test.ts`, `web/src/scene/Boundary.tsx`.
- Delete: `web/src/scene/TileEdge.tsx`.
- Modify:
  - `web/src/scene/Scene.tsx`, `palette.ts`, `lineWidths.ts`;
  - `web/src/ui/labelKeys.ts`, `labels.ts` and `labels.test.ts`, `LabelLayer.tsx`;
  - `web/src/readability.test.ts`, `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `drapedLoop`, `staticWideLines`, `showWideLines`, `disposeWideLines`, `heightAt`, and
  `add` (`LabelLayer.tsx`).
- Produces:
  - `scene/boundary.ts`: `TICK_M`, `LIFT_M` and `STEP_M`;
    `boundaryPaths(h): { loop: Vec2[]; ticks: [Vec2, Vec2][] }`; `boundarySegments(h, ground)`; and
    `boundaryLabel(h)`.
  - `Boundary({ session })`.
  - `COLORS.boundary = '#8593a1'`; `LINE_PX.boundary = 2`, replacing `tileEdge`; `KEY.boundary`;
    `PRIORITY.boundary = 0`.
  - `BoundaryAnchor` and `addBoundaryLabel(st, anchor, camera, width, height)`.

- [ ] **Step 1: Write the failing tests**

Create `web/src/scene/boundary.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { TICK_M, boundaryLabel, boundaryPaths, boundarySegments } from './boundary';

const TILE: TerrainHeader = { format: 'skein-terrain-v1', name: 'Valley of Fire, NV', cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 471, heights: 'height.u16' };

describe('the exercise boundary (design §4.4 F15)', () => {
  test("is the tile's edge, labelled with the tile's side as built", () => {
    expect(boundaryLabel(TILE)).toBe('EXERCISE AREA · 10.24 KM');
    expect(boundaryPaths(TILE).loop).toEqual([{ e: 0, n: 0 }, { e: 10230, n: 0 }, { e: 10230, n: 10230 }, { e: 0, n: 10230 }]);
  });

  test('carries each edge on past each corner, outward, 400 m', () => {
    const { ticks } = boundaryPaths(TILE);
    expect(ticks).toHaveLength(8);
    for (const [a, b] of ticks) {
      expect(Math.hypot(b.e - a.e, b.n - a.n)).toBe(TICK_M);
      expect(Math.hypot(b.e - 5115, b.n - 5115)).toBeGreaterThan(Math.hypot(a.e - 5115, a.n - 5115));
    }
  });

  test('drapes on the ground, each tick once: the loop in 100 m pieces, 103 an edge, each tick in 4', () => {
    const segs = boundarySegments(TILE, () => 600);
    expect(segs.length / 6).toBe(4 * 103 + 8 * 4);
    for (let i = 1; i < segs.length; i += 3) expect(segs[i]).toBe(608);
  });
});
```

In `web/src/ui/labels.test.ts`, append:
```ts
test("the exercise boundary's label ranks below every other, so it hides first (F15)", () => {
  for (const [kind, p] of Object.entries(PRIORITY)) if (kind !== 'boundary') expect(p, kind).toBeGreaterThan(PRIORITY.boundary);
});
```

In `web/src/readability.test.ts`:
- Add `['muted', 'boundary'],` to the token pairs.
- Add `boundary: hex('boundary'),` to `mapGrounds`, so label text is checked over it.
- After the mission-area outline test, add:
```ts
  test('the exercise boundary reads against the lit terrain and the valley floor, solid, 2 px, in the muted ink (WCAG 1.4.11; F15)', () => {
    for (const ground of [lit, floor]) expect(contrast(hex('boundary'), ground)).toBeGreaterThanOrEqual(3);
    expect(LINE_PX.boundary).toBe(2);
  });
```

In `web/e2e/smoke.spec.ts`, import `PRIORITY` from `../src/ui/labels`, and append:
```ts
test('the exercise boundary is labelled at the lowest priority: EXERCISE AREA · 10.24 KM on the default map (F15)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window.__skeinStore.getState().curr?.tick ?? 0) > 0);
  const label = page.locator(`.label:not([hidden])[data-key^="${keyPrefix('boundary')}"]`);
  await expect(label).toHaveText('EXERCISE AREA · 10.24 KM');
  await expect(label).toHaveAttribute('data-priority', String(PRIORITY.boundary));
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `cd web && npx vitest run src/scene/boundary.test.ts src/ui/labels.test.ts src/readability.test.ts`
Expected: FAIL. `./boundary`, `PRIORITY.boundary`, `COLORS.boundary` and `LINE_PX.boundary` are all
missing.

- [ ] **Step 3: Implement**

Create `web/src/scene/boundary.ts`:
```ts
import type { TerrainHeader, Vec2 } from '../transport/types';
import { drapedLoop } from './areaLines';

/** The corner ticks carry each edge on past its corner by this much, m (design §4.4 F15). */
export const TICK_M = 400;
/** The boundary floats this far above the ground under it, m, as roads and area outlines do. */
export const LIFT_M = 8;
/** Longest piece of the draped boundary, m, so it follows the ground. */
export const STEP_M = 100;

/**
 * The exercise boundary (design §4.4 F15): the tile's edge, where the simulated world ends, as a closed loop, and at each
 * corner two ticks carrying its edges on outward, so a corner reads where the line meets the context terrain.
 */
export function boundaryPaths(h: TerrainHeader): { loop: Vec2[]; ticks: [Vec2, Vec2][] } {
  const [w, d] = [(h.cols - 1) * h.cell_m, (h.rows - 1) * h.cell_m];
  const loop = [{ e: 0, n: 0 }, { e: w, n: 0 }, { e: w, n: d }, { e: 0, n: d }];
  const ticks = loop.flatMap((c): [Vec2, Vec2][] => [
    [c, { e: c.e + (c.e === 0 ? -TICK_M : TICK_M), n: c.n }],
    [c, { e: c.e, n: c.n + (c.n === 0 ? -TICK_M : TICK_M) }],
  ]);
  return { loop, ticks };
}

/** The boundary as line segments draped on `ground` (three.js axes, six floats each): the loop, then the ticks. */
export function boundarySegments(h: TerrainHeader, ground: (e: number, n: number) => number): Float32Array {
  const { loop, ticks } = boundaryPaths(h);
  // A two-point loop runs there and back: its first half is the tick.
  const parts = [drapedLoop(loop, STEP_M, LIFT_M, ground), ...ticks.map(([a, b]) => drapedLoop([a, b], STEP_M, LIFT_M, ground)).map((s) => s.subarray(0, s.length / 2))];
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The boundary's label (design §4.4 F15): the tile's side as built, 1,024 cells of 10 m (`build_tile.py`). */
export function boundaryLabel(h: TerrainHeader): string {
  return `EXERCISE AREA · ${((h.cols * h.cell_m) / 1000).toFixed(2)} KM`;
}
```

Create `web/src/scene/Boundary.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import type { SessionInfo } from '../transport/types';
import { boundarySegments } from './boundary';
import { heightAt } from './coords';
import { LINE_PX } from './lineWidths';
import { COLORS } from './palette';
import { type WideLineStyle, disposeWideLines, showWideLines, staticWideLines } from './wideLines';

/** Solid, because it is present (design §4.4 F15): 2 px in the muted ink, depth-tested, drawn with the roads. */
const BOUNDARY_STYLE: WideLineStyle = { color: COLORS.boundary, widthPx: LINE_PX.boundary, opacity: 1, renderOrder: 2, depthTest: true };

/** The exercise boundary and its corner ticks, draped on the ground. */
export function Boundary({ session }: { session: SessionInfo }) {
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    return staticWideLines(boundarySegments(header, (e, n) => heightAt(header, heights, e, n)), BOUNDARY_STYLE);
  }, [session]);
  useEffect(() => () => disposeWideLines(lines), [lines]);
  useFrame((state) => showWideLines(lines, lines.capacity, state.size.width, state.size.height));
  return <primitive object={lines.line} />;
}
```

Then:
- `git rm web/src/scene/TileEdge.tsx`. In `Scene.tsx`, import `Boundary` in its place, and render
  `<Boundary session={session} />` where `<TileEdge … />` was.
- `web/src/scene/palette.ts`:
  - `edge`'s comment becomes `/** Quiet structure: the stage chrome's rules and the panels' borders (--line). */`;
  - after `edge: '#243140',`, add:
```ts
  /** The exercise boundary (design §4.4 F15): the muted ink (`--muted`), a structure that is present. */
  boundary: '#8593a1',
```
- `web/src/scene/lineWidths.ts`: `tileEdge: 1.5,` becomes
  `/** The exercise boundary and its corner ticks (design §4.4 F15). */ boundary: 2,`.
- `web/src/ui/labelKeys.ts`: after `ghost: 6 * KEY_SPAN,`, add `boundary: 7 * KEY_SPAN,`.
- `web/src/ui/labels.ts`: in `PRIORITY`, after `ghost: 1,`, add
  `/** The exercise boundary's label: the lowest, so it hides first (design §4.4 F15). */ boundary: 0,`.

In `web/src/ui/LabelLayer.tsx`, import `{ LIFT_M, boundaryLabel } from '../scene/boundary'` (and
`heightAt` from `../scene/coords` if not imported). After `addAreaLabels`, add:
```ts
/** The exercise boundary's label and where it stands, three.js axes: over the tile's north-west corner. */
export interface BoundaryAnchor {
  label: LabelText;
  x: number;
  y: number;
  z: number;
}

/** Add the exercise boundary's label (design §4.4 F15) at its north-west corner as `camera` sees it: the lowest priority, so it hides first. */
export function addBoundaryLabel(st: LabelState, anchor: BoundaryAnchor, camera: THREE.Camera, width: number, height: number): void {
  const v = st.v.set(anchor.x, anchor.y, anchor.z).project(camera);
  if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || Math.abs(v.z) > 1) return;
  const [x, y] = [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height];
  add(st, KEY.boundary, anchor.label, anchor.label.priority, x, y, x, y, x, y, -1);
}
```
In `LabelLayer`'s effect, after `const st = newLabelState(measure);`, add the following, and in
`driver.update`, after `addAreaLabels(…)`, add `addBoundaryLabel(st, boundary, camera, width, height);`.
```tsx
    const { header, heights } = session.terrain;
    const north = (header.rows - 1) * header.cell_m;
    const boundary: BoundaryAnchor = { label: { line1: boundaryLabel(header), line2: '', tone: 'plain', priority: PRIORITY.boundary }, x: 0, y: heightAt(header, heights, 0, north) + LIFT_M, z: -north };
```

In `web/e2e/capture-m1-5.spec.ts`, append:
```ts
test('@capture a-boundary-truth: the boundary against the truth grey and the contours, zoomed on its north-west corner', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.keyboard.press('2');
  const box = (await page.locator('.label:not([hidden])', { hasText: 'EXERCISE AREA' }).boundingBox())!;
  await page.mouse.move(box.x, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -400);
  await page.waitForTimeout(1200);
  await shot(page, 'a-boundary-truth');
});
```

- [ ] **Step 4: Run the tests and watch them pass**

Run: `cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS.

- [ ] **Step 5: Capture**

Expected captures:
- `a-boundary-truth`: the solid muted line, its ticks and its label, still reading as a boundary
  beside the grey ghosts and the contours, the check design §4.4 names.
- `a-five-seconds-1600`: the label at the north-west corner.

- [ ] **Step 6: Commit**

```bash
git add web/src/scene/boundary.ts web/src/scene/boundary.test.ts web/src/scene/Boundary.tsx web/src/scene/TileEdge.tsx web/src/scene/Scene.tsx web/src/scene/palette.ts web/src/scene/lineWidths.ts web/src/ui/labelKeys.ts web/src/ui/labels.ts web/src/ui/labels.test.ts web/src/ui/LabelLayer.tsx web/src/readability.test.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): the exercise boundary, solid with corner ticks, labelled at the lowest priority"
```

---

### Task 8: Context terrain beyond the boundary

**Files:**
- Create:
  - `web/src/startParams.ts`;
  - `web/src/scene/contextTerrain.ts` and `contextTerrain.test.ts`, `ContextTerrain.tsx`;
  - `scenarios/tiles/valley-of-fire/context.{json,u16}` (generated).
- Modify:
  - `tools/terrain/build_tile.py` and `test_build_tile.py`;
  - `web/src/App.tsx`, `main.tsx`, `state/store.ts`;
  - `web/src/scene/Scene.tsx`, `CameraRig.tsx`, `terrainMaterial.ts`, `palette.ts`, `Boundary.tsx`;
  - `web/src/ui/CursorReadout.tsx`;
  - `web/src/budgets.test.ts`, `readability.test.ts`;
  - `web/e2e/smoke.spec.ts`, `capture-m1-5.spec.ts`.

**Interfaces:**
- Consumes: `CONTEXT_CELL_M`, `CONTEXT_SIZE`, `quantize` and `fetch_dem`; `stageBounds` and
  `fitPose`; `onTile`, `heightAt` and `view`; `placeMap`, `frameStage`, `stageCameras`, `newPose`,
  `MAP_HEIGHT_M` and `TOP_DOWN`.
- Produces:
  - `build_tile.py`: `context_frame(tile)`, `build_context(tile_json)`, `--context TILE_JSON`, and
    `fetch_dem(frame, size=SIZE)`.
  - `scene/contextTerrain.ts`:
    - the constants `CONTEXT_CELL_M`, `RING_TILES`, `MAX_RING_VERTICES`, `RING_FADE_M` and
      `SKIRT_M`;
    - the types `ContextHeader`, `ContextTerrain` and `Square`;
    - `ringSquare(tile)`, `contextProblem(c, bytes, tile)`, `loadContext(tileUrl, tile, fetchFn?)`
      and `groundHeight(tile, tileHeights, ctx, e, n)`;
    - `ringLines(origin, cols, cell, side)`, `ringGeometry(tile, tileHeights, ctx)` and
      `contextNormals(ctx)`;
    - `ringMaxMpp(ring, w, h)`, `footprintInto(camera, level, out)` and
      `ringClamp(fp, targetE, targetN, ring, out)`.
  - `contextMaterial(normals, ring, grid)`, and `CONTEXT_LUMINANCE = 0.5`.
  - The store's `context` and `setContext`; `view.footprint`; `startParams(search?)` and
    `DEFAULT_SCENARIO`.
  - `performance.mark('skein-first-frame')` and `window.__skeinView`.

- [ ] **Step 1: Write the failing tests**

In `tools/terrain/test_build_tile.py`, append:
```python
class ContextFrameTest(unittest.TestCase):
    def test_three_tiles_wide_centred_on_the_tile_in_40_m_cells(self):
        f = bt.context_frame(VALLEY)
        self.assertEqual(f["x1"] - f["x0"], bt.CONTEXT_SIZE * bt.CONTEXT_CELL_M)
        self.assertEqual(f["x1"] - f["x0"], 30720.0)
        # Centred on the tile's pixel frame, whose south-west edge is 5 m before sample (0, 0).
        self.assertEqual((f["x0"] + f["x1"]) / 2.0, 717195.0 - 5.0 + 5120.0)
        # Sample (0, 0) lies at ENU -10,225 m: the ring's outermost samples, as the web expects.
        self.assertEqual((f["x0"] + 20.0 - 717195.0, f["y0"] + 20.0 - 4029385.0), (-10225.0, -10225.0))
```

Create `web/src/scene/contextTerrain.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import type { TerrainHeader } from '../transport/types';
import { MAP_HEIGHT_M, TOP_DOWN, frameStage, newPose, placeMap, stageCameras } from './cameraMath';
import { heightAt } from './coords';
import { type ContextTerrain, MAX_RING_VERTICES, contextNormals, contextProblem, footprintInto, groundHeight, ringClamp, ringGeometry, ringMaxMpp, ringSquare } from './contextTerrain';

const TILE: TerrainHeader = { format: 'skein-terrain-v1', name: 'Valley of Fire, NV', cols: 1024, rows: 1024, cell_m: 10, height_scale_m: 0.1, height_offset_m: 500, heights: 'height.u16' };
/** The tile rises 0.1 m a column eastward; the ring stands at 800 m, so the seam shows whose heights it took. */
const TILE_HEIGHTS = Uint16Array.from({ length: 1024 * 1024 }, (_, i) => i % 1024);
const RING = ringSquare(TILE);

function context(cols = 768, fill = 3000): ContextTerrain {
  return {
    header: { format: 'skein-context-v1', cols, rows: cols, cell_m: 40, height_scale_m: 0.1, height_offset_m: 500, heights: 'context.u16', origin_e: RING.e0, origin_n: RING.n0 },
    heights: new Uint16Array(cols * cols).fill(fill),
  };
}

describe('the context ring (design §4.4 TR6, F13)', () => {
  test("spans three tiles round the tile's centre, between its outermost samples, and refuses a ring that does not fit", () => {
    expect(RING).toEqual({ e0: -10225, n0: -10225, e1: 20455, n1: 20455 });
    const good = context().header;
    const bytes = 768 * 768 * 2;
    expect(contextProblem(good, bytes, TILE)).toBeNull();
    expect(contextProblem({ ...good, origin_e: -10245 }, bytes, TILE)).toMatch(/^spans /);
    expect(contextProblem({ ...good, cell_m: 30 }, bytes, TILE)).toMatch(/^cells of 30 m/);
    expect(contextProblem(good, 1000, TILE)).toMatch(/^1000 bytes of heights/);
    expect(contextProblem({ ...good, format: 'x' }, bytes, TILE)).toMatch(/^unknown format/);
  });

  test("the ground's height: the tile's on it, the ring's beyond, nothing past the ring", () => {
    const ctx = context();
    expect(groundHeight(TILE, TILE_HEIGHTS, ctx, 5115, 5115)).toBe(heightAt(TILE, TILE_HEIGHTS, 5115, 5115));
    expect(groundHeight(TILE, TILE_HEIGHTS, ctx, -5000, 5115)).toBeCloseTo(800, 9);
    expect([groundHeight(TILE, TILE_HEIGHTS, ctx, -20000, 5115), groundHeight(TILE, TILE_HEIGHTS, null, -5000, 5115)]).toEqual([NaN, NaN]);
  });

  test("is one mesh under 150,000 vertices, the exercise area cut out, its seam on the tile's own heights", () => {
    const g = ringGeometry(TILE, TILE_HEIGHTS, context());
    const pos = g.getAttribute('position');
    expect(pos.count).toBe(386 * 386 + 516);
    expect(pos.count).toBeLessThanOrEqual(MAX_RING_VERTICES);
    const index = g.getIndex()!;
    let inside = 0;
    for (let t = 0; t < index.count - 516 * 6; t += 3) {
      const [e, n] = [0, 1, 2].reduce(([se, sn], k) => [se + pos.getX(index.getX(t + k)) / 3, sn - pos.getZ(index.getX(t + k)) / 3], [0, 0]);
      if (e > 0 && e < 10230 && n > 0 && n < 10230) inside++;
    }
    expect(inside).toBe(0);
    let seam = 0;
    for (let v = 0; v < 386 * 386; v++) {
      const [e, n] = [pos.getX(v), -pos.getZ(v)];
      if ((e === 0 || e === 10230) && n >= 0 && n <= 10230) {
        seam++;
        expect(pos.getY(v)).toBeCloseTo(heightAt(TILE, TILE_HEIGHTS, e, n), 3);
      }
    }
    expect(seam).toBe(2 * 130);
  });

  test("lights from each sample's normal: flat is straight up, a slope rising east leans west", () => {
    expect([...contextNormals(context(4)).subarray(0, 4)]).toEqual([128, 255, 128, 255]);
    const slope = context(4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) slope.heights[r * 4 + c] = c * 10; // 1 m up per 40 m east
    expect(contextNormals(slope)[4]).toBeLessThan(128);
  });

  test('keeps the canvas inside the ring: its longer side spans the ring at the farthest zoom-out', () => {
    expect(ringMaxMpp(RING, 1552, 744)).toBeCloseTo(30680 / 1552, 9);
    const out = { scale: 0, de: 0, dn: 0 };
    // A footprint 40 km wide about the tile's centre: zoom in by 40,000 / 30,680, and nothing to move.
    ringClamp(Float64Array.of(-14885, -9000, 25115, -9000, 25115, 19230, -14885, 19230), 5115, 5115, RING, out);
    expect([out.scale, out.de, out.dn].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([Math.round((40000 / 30680) * 1e6) / 1e6, 0, 0]);
    ringClamp(Float64Array.of(0, 0, 10000, 0, 10000, 5000, 0, 5000), 5000, 2500, RING, out);
    expect(out).toEqual({ scale: 1, de: 0, dn: 0 });
    // 1 km past the east edge: back by 1 km.
    ringClamp(Float64Array.of(11455, 0, 21455, 0, 21455, 5000, 11455, 5000), 16455, 2500, RING, out);
    expect(out).toEqual({ scale: 1, de: -1000, dn: 0 });
  });

  test("the canvas's footprint on the map is the ground its four corners show", () => {
    const { ortho, persp } = stageCameras();
    frameStage(ortho, persp, 1000, 600);
    const pose = newPose();
    Object.assign(pose, { target: [5115, 0, -5115], distance: MAP_HEIGHT_M, polar: TOP_DOWN, azimuth: 0 });
    placeMap(ortho, pose, 10);
    const fp = footprintInto(ortho, 0, new Float64Array(8));
    [115, 2115, 10115, 2115, 10115, 8115, 115, 8115].forEach((v, k) => expect(fp[k], `value ${k}`).toBeCloseTo(v, 0));
  });
});
```

In `web/src/budgets.test.ts`, import `readFileSync` too, and add inside the `describe`:
```ts
  test('the context ring takes at most 1.2 MB, and tile.json never names it', () => {
    const tile = join(SRC, '../../scenarios/tiles/valley-of-fire');
    const bytes = statSync(join(tile, 'context.u16')).size;
    console.log(`context: ${bytes} B`);
    expect([bytes, bytes <= 1_200_000]).toEqual([768 * 768 * 2, true]);
    expect(readFileSync(join(tile, 'tile.json'), 'utf8')).not.toMatch(/context/);
  });
```

In `web/src/readability.test.ts`, import `luminance` and `CONTEXT_LUMINANCE`, and after the boundary
test add:
```ts
  test("the context ring reads as ground at half the tile's luminance, and the boundary reads against it (F13, F15)", () => {
    const ring = (name: 'terrainLit' | 'terrainBase'): Rgb => {
      const c = new THREE.Color(COLORS[name]).multiplyScalar(CONTEXT_LUMINANCE).convertLinearToSRGB();
      return { r: c.r, g: c.g, b: c.b };
    };
    expect(CONTEXT_LUMINANCE).toBe(0.5);
    expect(luminance(ring('terrainLit')) / luminance(lit)).toBeCloseTo(0.5, 2);
    expect(luminance(ring('terrainLit'))).toBeGreaterThan(luminance(bg));
    for (const ground of [ring('terrainLit'), ring('terrainBase')]) expect(contrast(hex('boundary'), ground)).toBeGreaterThanOrEqual(3);
  });
```

In `web/e2e/smoke.spec.ts`:
- `TestStore.getState()` gains `context: object | null;`, and `Window` gains
  `__skeinView: { footprint: Float64Array };`.
- Append:
```ts
test('the context ring loads once, after the first frame; at the farthest zoom-out it covers the canvas, and still does in a larger window (TR6)', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => window.__skeinStore.getState().context !== null);
  const timing = await page.evaluate(() => {
    const fetched = performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/context.u16'));
    return { first: performance.getEntriesByName('skein-first-frame')[0]?.startTime ?? NaN, count: fetched.length, start: fetched[0]?.startTime ?? NaN };
  });
  expect(timing.count).toBe(1);
  expect(timing.start).toBeGreaterThanOrEqual(timing.first);
  const stage = (await page.getByTestId('stage').boundingBox())!;
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
  for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 800);
  await page.waitForTimeout(300);
  // The ring's outermost samples, ENU m: `ringSquare` of the Valley of Fire tile (contextTerrain.test.ts).
  const outside = () =>
    page.evaluate(() => {
      const f = window.__skeinView.footprint;
      return [0, 2, 4, 6].filter((k) => f[k] < -10225.5 || f[k] > 20455.5 || f[k + 1] < -10225.5 || f[k + 1] > 20455.5).map((k) => [f[k], f[k + 1]]);
    });
  expect(await page.evaluate(() => window.__skeinView.footprint.some((v) => v !== 0))).toBe(true);
  expect(await outside()).toEqual([]);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(300);
  expect(await outside()).toEqual([]);
});
```

- [ ] **Step 2: Run the tests and watch them fail**

Run: `(cd tools/terrain && python -m unittest test_build_tile -v); cd web && npx vitest run src/scene/contextTerrain.test.ts src/budgets.test.ts src/readability.test.ts`
Expected: FAIL. `context_frame`, `./contextTerrain`, `context.u16` and `CONTEXT_LUMINANCE` are all
missing.

- [ ] **Step 3: Build the asset**

In `tools/terrain/build_tile.py`:
- `fetch_dem(frame)` becomes `fetch_dem(frame, size=SIZE)`, using `size` in its request's `"size"`,
  its shape check and its message. Its docstring reads "shape (size, size)".
- Before `def build(`, add:
```python
def context_frame(tile: dict) -> dict:
    """The context ring's frame (M1.5 design §4.4, TR6): 768 cells of 40 m, three tiles wide, centred on the tile."""
    prov, side = tile["provenance"], tile["cols"] * tile["cell_m"]
    x0 = prov["origin_easting"] - tile["cell_m"] / 2.0 - side
    y0 = prov["origin_northing"] - tile["cell_m"] / 2.0 - side
    return {"epsg": prov["epsg"], "x0": x0, "y0": y0, "x1": x0 + 3.0 * side, "y1": y0 + 3.0 * side}


def build_context(tile_json: Path) -> dict:
    """Write context.u16 and context.json beside tile.json: display-only terrain the engine never reads."""
    tile = json.loads(tile_json.read_text(encoding="utf-8"))
    frame, prov = context_frame(tile), tile["provenance"]
    heights = fetch_dem(frame, CONTEXT_SIZE)
    offset, blob = quantize(heights)
    header = {
        "format": "skein-context-v1", "cols": CONTEXT_SIZE, "rows": CONTEXT_SIZE, "cell_m": CONTEXT_CELL_M,
        "height_scale_m": HEIGHT_SCALE_M, "height_offset_m": offset, "heights": "context.u16",
        "origin_e": frame["x0"] + CONTEXT_CELL_M / 2.0 - prov["origin_easting"],
        "origin_n": frame["y0"] + CONTEXT_CELL_M / 2.0 - prov["origin_northing"],
        "provenance": {"elevation": "USGS 3DEP 1/3 arc-second via 3DEPElevation ImageServer, resampled to 40 m (public domain)", "epsg": frame["epsg"]},
    }
    (tile_json.parent / "context.u16").write_bytes(blob)
    (tile_json.parent / "context.json").write_text(json.dumps(header, indent=2) + "\n", encoding="utf-8")
    return {"bytes": len(blob), "min_m": round(float(heights.min()), 1), "max_m": round(float(heights.max()), 1)}
```
- In `main`, add the argument
  `parser.add_argument("--context", type=Path, metavar="TILE_JSON", help="write the display-only context ring beside TILE_JSON")`.
  Before `if args.out is None:`, add
  `if args.context:` / `    print(json.dumps(build_context(args.context)), flush=True)` / `    return 0`.
  The docstring gains `python tools/terrain/build_tile.py --context scenarios/tiles/valley-of-fire/tile.json`.

Run: `python tools/terrain/build_tile.py --context scenarios/tiles/valley-of-fire/tile.json`
(it needs the network, for the 3DEP service).
Expected: `{"bytes": 1179648, …}`, and `context.json` with `"origin_e": -10225.0` and
`"origin_n": -10225.0`.
- Keep the line for the release note.
- On a 3DEP error or nodata, rerun once. If it fails again, stop and report.

- [ ] **Step 4: Implement the ring**

Create `web/src/startParams.ts`:
```ts
/** The scenario the app opens without `?scenario=`. */
export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The scenario and seed the URL asks for (`?scenario=…&seed=…`). */
export function startParams(search: string = window.location.search): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}
```
In `web/src/App.tsx`:
- Delete `DEFAULT_SCENARIO` and `startParams`, and import `{ startParams } from './startParams'`.
- In the transport effect, mark the first frame, which the ring waits for and the smoke test times:
```tsx
    let firstFrame = true;
    const offFrame = transport.onFrame((f) => {
      useStore.getState().receiveFrame(f, performance.now());
      noteFirstFrame();
      if (firstFrame) {
        firstFrame = false;
        performance.mark('skein-first-frame');
      }
    });
```

Create `web/src/scene/contextTerrain.ts`:
```ts
import * as THREE from 'three';
import type { TerrainHeader } from '../transport/types';
import { heightAt, onTile } from './coords';

/*
 * The context ring (design §4.4 TR6, F13; build notes §6): display-only terrain round the exercise area, a 30.72 km square
 * of 40 m heights, drawn at half luminance with no contours, roads or labels. It loads after the first frame from beside
 * the tile (`context.json`, which tile.json never names), and never reaches the engine.
 */

/** The ring's cell, m, and its span in tiles: 30.72 km of 40 m cells round the 10.24 km tile. */
export const CONTEXT_CELL_M = 40;
export const RING_TILES = 3;
/** The ring's one mesh stays under this many vertices (build notes §6). */
export const MAX_RING_VERTICES = 150_000;
/** In 3D the ring fades to the stage's ground over its outer edge, m, so the horizon never shows its edge. */
export const RING_FADE_M = 2000;
/** The skirt hangs this far below the seam, m, backing it in 3D, so no crack between the ring's cells and the tile's shows. */
export const SKIRT_M = 120;

/** The ring's header, `context.json` (`tools/terrain/build_tile.py --context`). */
export interface ContextHeader {
  format: string;
  cols: number;
  rows: number;
  cell_m: number;
  height_scale_m: number;
  height_offset_m: number;
  heights: string;
  /** Sample (0, 0) in the tile's ENU frame, m: the ring's south-west sample. */
  origin_e: number;
  origin_n: number;
}

export interface ContextTerrain {
  header: ContextHeader;
  heights: Uint16Array;
}

/** A square of the ground, ENU m. */
export interface Square {
  e0: number;
  n0: number;
  e1: number;
  n1: number;
}

/** The ring's outermost samples, ENU m: three tiles wide, centred on the tile. The map never shows past it. */
export function ringSquare(tile: TerrainHeader): Square {
  const half = (RING_TILES * tile.cols * tile.cell_m) / 2 - CONTEXT_CELL_M / 2;
  const [ce, cn] = [((tile.cols - 1) * tile.cell_m) / 2, ((tile.rows - 1) * tile.cell_m) / 2];
  return { e0: ce - half, n0: cn - half, e1: ce + half, n1: cn + half };
}

/** Why `c`, with `bytes` of heights, is not the ring `tile` expects; null when it is. */
export function contextProblem(c: ContextHeader, bytes: number, tile: TerrainHeader): string | null {
  if (c.format !== 'skein-context-v1') return `unknown format ${c.format}`;
  if (c.cell_m !== CONTEXT_CELL_M) return `cells of ${c.cell_m} m, not ${CONTEXT_CELL_M}`;
  const ring = ringSquare(tile);
  const [e1, n1] = [c.origin_e + (c.cols - 1) * c.cell_m, c.origin_n + (c.rows - 1) * c.cell_m];
  if (c.origin_e !== ring.e0 || c.origin_n !== ring.n0 || e1 !== ring.e1 || n1 !== ring.n1) return `spans ${c.origin_e}..${e1} × ${c.origin_n}..${n1} m, not the ring ${ring.e0}..${ring.e1} m`;
  return bytes === c.cols * c.rows * 2 ? null : `${bytes} bytes of heights, not ${c.cols * c.rows * 2}`;
}

type FetchLike = (url: string) => Promise<{ ok: boolean; headers: { get(name: string): string | null }; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

/** The ring beside `tileUrl`, or null when the tile has none (the server answers with the app's page); a ring that does not fit is refused, with a warning. */
export async function loadContext(tileUrl: string, tile: TerrainHeader, fetchFn: FetchLike = (u) => fetch(u)): Promise<ContextTerrain | null> {
  const headerAt = new URL('context.json', tileUrl).href;
  const r = await fetchFn(headerAt);
  if (!r.ok || r.headers.get('content-type')?.toLowerCase().startsWith('text/html')) return null;
  const header = (await r.json()) as ContextHeader;
  const h = await fetchFn(new URL(header.heights, headerAt).href);
  if (!h.ok) return null;
  const buffer = await h.arrayBuffer();
  const problem = contextProblem(header, buffer.byteLength, tile);
  if (problem) console.warn(`context terrain refused: ${problem}`);
  return problem ? null : { header, heights: new Uint16Array(buffer) };
}

/** The ground's height at (e, n), m: the tile's on the tile, the ring's (bilinear) beyond it, NaN past the ring. */
export function groundHeight(tile: TerrainHeader, tileHeights: Uint16Array, ctx: ContextTerrain | null, e: number, n: number): number {
  if (onTile(tile, e, n)) return heightAt(tile, tileHeights, e, n);
  if (!ctx) return Number.NaN;
  const c = ctx.header;
  const [fx, fy] = [(e - c.origin_e) / c.cell_m, (n - c.origin_n) / c.cell_m];
  if (!(fx >= 0 && fx <= c.cols - 1 && fy >= 0 && fy <= c.rows - 1)) return Number.NaN;
  const [c0, r0] = [Math.min(Math.floor(fx), c.cols - 2), Math.min(Math.floor(fy), c.rows - 2)];
  const [tx, ty, h] = [fx - c0, fy - r0, ctx.heights];
  const south = h[r0 * c.cols + c0] + (h[r0 * c.cols + c0 + 1] - h[r0 * c.cols + c0]) * tx;
  const north = h[(r0 + 1) * c.cols + c0] + (h[(r0 + 1) * c.cols + c0 + 1] - h[(r0 + 1) * c.cols + c0]) * tx;
  return c.height_offset_m + (south + (north - south) * ty) * c.height_scale_m;
}

/** The mesh's grid lines along one axis, m (R6): every other ring sample, then the last, with the tile's edges 0 and `side` inserted, so no cell straddles the seam. */
export function ringLines(origin: number, cols: number, cell: number, side: number): Float64Array {
  const lines: number[] = [];
  for (let i = 0; i < cols - 2; i += 2) lines.push(origin + i * cell);
  lines.push(origin + (cols - 1) * cell, 0, side);
  lines.sort((a, b) => a - b);
  return Float64Array.from(lines.filter((v, i) => i === 0 || v !== lines[i - 1]));
}

/**
 * The ring as one mesh (build notes §6): a grid on `ringLines` with the exercise area cut out. Its seam vertices take the
 * tile's own edge heights, so the ring never steps against the tile, and a skirt hangs `SKIRT_M` below the seam to back
 * it in 3D. Three.js axes; the shader reads each point's ground (e, n) from its position.
 */
export function ringGeometry(tile: TerrainHeader, tileHeights: Uint16Array, ctx: ContextTerrain): THREE.BufferGeometry {
  const c = ctx.header;
  const [w, d] = [(tile.cols - 1) * tile.cell_m, (tile.rows - 1) * tile.cell_m];
  const [xs, ys] = [ringLines(c.origin_e, c.cols, c.cell_m, w), ringLines(c.origin_n, c.rows, c.cell_m, d)];
  const [nx, ny] = [xs.length, ys.length];
  const at = (i: number, j: number) => j * nx + i;
  // The seam: the grid's vertices on the tile's edge, once round.
  const [i0, i1, j0, j1] = [xs.indexOf(0), xs.indexOf(w), ys.indexOf(0), ys.indexOf(d)];
  const seam: number[] = [];
  for (let i = i0; i < i1; i++) seam.push(at(i, j0));
  for (let j = j0; j < j1; j++) seam.push(at(i1, j));
  for (let i = i1; i > i0; i--) seam.push(at(i, j1));
  for (let j = j1; j > j0; j--) seam.push(at(i0, j));
  const grid = nx * ny;
  const positions = new Float32Array((grid + seam.length) * 3);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) positions.set([xs[i], groundHeight(tile, tileHeights, ctx, xs[i], ys[j]), -ys[j]], at(i, j) * 3);
  seam.forEach((s, k) => positions.set([positions[s * 3], positions[s * 3 + 1] - SKIRT_M, positions[s * 3 + 2]], (grid + k) * 3));
  const index: number[] = [];
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      // The exercise area is the tile's to draw.
      if (onTile(tile, (xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2)) continue;
      const a = at(i, j);
      // Counter-clockwise seen from above, as the tile's (`buildTerrainGeometry`).
      index.push(a, a + 1, a + nx, a + 1, a + nx + 1, a + nx);
    }
  }
  seam.forEach((s, k) => {
    const next = (k + 1) % seam.length;
    index.push(s, seam[next], grid + k, seam[next], grid + next, grid + k);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/** Each ring sample's surface normal in three.js axes, packed into RGBA8, from central differences of the 40 m heights: the shader lights the ring per pixel from these, filtered. */
export function contextNormals(ctx: ContextTerrain): Uint8Array {
  const c = ctx.header;
  const out = new Uint8Array(c.cols * c.rows * 4);
  const h = (col: number, row: number) => ctx.heights[Math.min(c.rows - 1, Math.max(0, row)) * c.cols + Math.min(c.cols - 1, Math.max(0, col))] * c.height_scale_m;
  for (let r = 0; r < c.rows; r++) {
    for (let k = 0; k < c.cols; k++) {
      const he = (h(k + 1, r) - h(k - 1, r)) / (2 * c.cell_m);
      const hn = (h(k, r + 1) - h(k, r - 1)) / (2 * c.cell_m);
      // The surface y = h(x, −z): its normal is (−∂h/∂e, 1, ∂h/∂n), normalised.
      const len = Math.hypot(he, 1, hn);
      out.set([Math.round(((1 - he / len) / 2) * 255), Math.round(((1 + 1 / len) / 2) * 255), Math.round(((1 + hn / len) / 2) * 255), 255], (r * c.cols + k) * 4);
    }
  }
  return out;
}

/** The farthest zoom-out, m per px: the canvas's longer side spans the ring (R5). */
export function ringMaxMpp(ring: Square, width: number, height: number): number {
  return (ring.e1 - ring.e0) / Math.max(1, width, height);
}

const [near, far] = [new THREE.Vector3(), new THREE.Vector3()];

/**
 * The ground under the canvas's four corners at the level `level`, m, into `out` (e0, n0, …, e3, n3: bottom left, bottom
 * right, top right, top left): the canvas's footprint on the map, whose orthographic camera, straight down or tilted, looks
 * along parallel rays. `camera`'s matrices must be current. Allocates nothing.
 */
export function footprintInto(camera: THREE.Camera, level: number, out: Float64Array): Float64Array {
  for (let k = 0; k < 4; k++) {
    const [x, y] = [k === 1 || k === 2 ? 1 : -1, k >= 2 ? 1 : -1];
    near.set(x, y, -1).unproject(camera);
    far.set(x, y, 1).unproject(camera);
    const t = (level - near.y) / (far.y - near.y);
    out[k * 2] = near.x + (far.x - near.x) * t;
    out[k * 2 + 1] = -(near.z + (far.z - near.z) * t);
  }
  return out;
}

/**
 * How to keep the canvas inside the ring (R5), into `out`: `scale` ≥ 1 zooms in about the target (the ground drawn at the
 * canvas's centre) until the footprint `fp` fits, then (de, dn), m, moves the target so that it lies inside.
 */
export function ringClamp(fp: ArrayLike<number>, targetE: number, targetN: number, ring: Square, out: { scale: number; de: number; dn: number }): { scale: number; de: number; dn: number } {
  let [e0, e1, n0, n1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let k = 0; k < 8; k += 2) [e0, e1, n0, n1] = [Math.min(e0, fp[k]), Math.max(e1, fp[k]), Math.min(n0, fp[k + 1]), Math.max(n1, fp[k + 1])];
  const need = Math.max((e1 - e0) / (ring.e1 - ring.e0), (n1 - n0) / (ring.n1 - ring.n0));
  const scale = need > 1 + 1e-9 ? need : 1;
  const [s0, s1] = [targetE + (e0 - targetE) / scale, targetE + (e1 - targetE) / scale];
  const [t0, t1] = [targetN + (n0 - targetN) / scale, targetN + (n1 - targetN) / scale];
  out.scale = scale;
  out.de = s0 < ring.e0 ? ring.e0 - s0 : s1 > ring.e1 ? ring.e1 - s1 : 0;
  out.dn = t0 < ring.n0 ? ring.n0 - t0 : t1 > ring.n1 ? ring.n1 - t1 : 0;
  return out;
}
```

In `web/src/scene/palette.ts`, after `CONTOUR_ALPHA`, add:
```ts
/** The context ring beyond the exercise area is drawn at this share of the tile's luminance, same shade (design §4.4 F13): half. */
export const CONTEXT_LUMINANCE = 0.5;
```

In `web/src/scene/terrainMaterial.ts`:
- Import `CONTEXT_LUMINANCE` beside `CONTOUR_ALPHA`, and `import { RING_FADE_M } from './contextTerrain';`.
- After `COVERAGE_FADE_S`, add
  `/** The terrain's light, shared by the tile and the context ring, so both shade alike. */ const LIGHT = new THREE.Vector3(-0.5, 0.8, 0.35).normalize();`.
- `terrainMaterial`'s `uLight` becomes `{ value: LIGHT.clone() }`.
- After `terrainMaterial`, add:
```ts
/**
 * The context ring's material (design §4.4 TR6, F13): the tile's hillshade from the ring's own normals (`uNormals`, one
 * texel per 40 m sample, filtered), at `CONTEXT_LUMINANCE` of the tile's luminance, with no contours. Under `uFade` (3D)
 * it fades out over its outer `RING_FADE_M`.
 */
export function contextMaterial(normals: THREE.Texture, ring: { e0: number; n0: number; e1: number; n1: number }, grid: { origin_e: number; origin_n: number; cols: number; rows: number; cell_m: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uLight: { value: LIGHT.clone() },
      uBase: { value: new THREE.Color(COLORS.terrainBase) },
      uLit: { value: new THREE.Color(COLORS.terrainLit) },
      uLuminance: { value: CONTEXT_LUMINANCE },
      uNormals: { value: normals },
      uOrigin: { value: new THREE.Vector2(grid.origin_e, grid.origin_n) },
      uCell: { value: grid.cell_m },
      uExtent: { value: new THREE.Vector2(grid.cols * grid.cell_m, grid.rows * grid.cell_m) },
      uRing: { value: new THREE.Vector4(ring.e0, ring.n0, ring.e1, ring.n1) },
      uFade: { value: 0 },
      uFadeM: { value: RING_FADE_M },
    },
    transparent: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vGround;
      void main() {
        vGround = vec2(position.x, -position.z);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight;
      uniform vec3 uBase;
      uniform vec3 uLit;
      uniform float uLuminance;
      uniform sampler2D uNormals;
      uniform vec2 uOrigin;
      uniform float uCell;
      uniform vec2 uExtent;
      uniform vec4 uRing;
      uniform float uFade;
      uniform float uFadeM;
      varying vec2 vGround;
      void main() {
        // Sample (0, 0) sits half a cell in from the texture's corner.
        vec3 n = normalize(texture2D(uNormals, (vGround - uOrigin + 0.5 * uCell) / uExtent).xyz * 2.0 - 1.0);
        vec3 color = mix(uBase, uLit, clamp(dot(n, uLight), 0.0, 1.0)) * uLuminance;
        float edge = min(min(vGround.x - uRing.x, uRing.z - vGround.x), min(vGround.y - uRing.y, uRing.w - vGround.y));
        gl_FragColor = vec4(color, mix(1.0, smoothstep(0.0, uFadeM, edge), uFade));
        #include <colorspace_fragment>
      }`,
  });
}
```

Create `web/src/scene/ContextTerrain.tsx`:
```tsx
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useStore } from '../state/store';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { contextNormals, ringGeometry, ringSquare } from './contextTerrain';
import { contextMaterial } from './terrainMaterial';

/** The context ring (design §4.4 TR6, F13), once loaded: one mesh, lit per pixel from its own normals, fading out in 3D. */
export function ContextTerrain({ session }: { session: SessionInfo }) {
  const ctx = useStore((s) => s.context);
  const built = useMemo(() => {
    if (!ctx) return null;
    const { header, heights } = session.terrain;
    const normals = new THREE.DataTexture(contextNormals(ctx), ctx.header.cols, ctx.header.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    [normals.magFilter, normals.minFilter, normals.needsUpdate] = [THREE.LinearFilter, THREE.LinearFilter, true];
    return { geometry: ringGeometry(header, heights, ctx), normals, material: contextMaterial(normals, ringSquare(header), ctx.header) };
  }, [ctx, session]);
  useEffect(() => () => [built?.geometry, built?.normals, built?.material].forEach((x) => x?.dispose()), [built]);
  useFrame(() => {
    if (built) built.material.uniforms.uFade.value = view.mode === '3d' ? 1 : 0;
  });
  return built ? <mesh geometry={built.geometry} material={built.material} renderOrder={-1} /> : null;
}
```

In `web/src/state/store.ts`:
- Import `type ContextTerrain` from `../scene/contextTerrain`.
- After `toggleCoordFormat(): void;` in `SkeinState`, add
  `/** The display-only context ring, loaded after the first frame (design §4.4 TR6); null for a tile with none. */ context: ContextTerrain | null; setContext(context: ContextTerrain | null): void;`.
- In the store, add `context: null, setContext: (context) => set({ context }),`.
- `setSession`'s `set({ … })` gains `context: null`.

In `web/src/scene/Scene.tsx`, add `useEffect` to the `react` import, and import `startParams`,
`ContextTerrain` and `loadContext`. After `const [clicks] = …;`, add:
```tsx
  // The context ring, fetched once the first frame is drawn (design §4.4 TR6: after the first frame).
  useEffect(() => {
    let [live, started] = [true, false];
    const load = () => {
      if (started) return;
      started = true;
      const tileUrl = new URL(session.scenario.terrain, new URL(startParams().scenario, window.location.href)).href;
      requestAnimationFrame(() =>
        setTimeout(() =>
          loadContext(tileUrl, session.terrain.header)
            .then((c) => live && useStore.getState().setContext(c))
            .catch((e: unknown) => console.warn(`context terrain not loaded: ${e instanceof Error ? e.message : String(e)}`)),
        ),
      );
    };
    if (useStore.getState().curr) load();
    const off = useStore.subscribe((s) => s.curr && load());
    return () => {
      live = false;
      off();
    };
  }, [session]);
```
and in the `<Canvas>`, before `<Terrain session={session} />`, add `<ContextTerrain session={session} />`.

In `web/src/scene/CameraRig.tsx`:
- Import `{ type Square, footprintInto, ringClamp, ringMaxMpp, ringSquare } from './contextTerrain'`.
- In `view`, add
  `/** On the map, the ground under the canvas's four corners, kept inside the context ring. */ footprint: new Float64Array(8),`.
- In `rig`, add
  `/** The context ring's square: the map never shows past it (R5). */ ring: null as Square | null, maxMpp: Infinity, clamp: { scale: 1, de: 0, dn: 0 },`.
- In the controls effect, after `rig.tile = tile;`, add `rig.ring = ringSquare(session.terrain.header);`.
- Replace `orbit.maxDistance = distanceForMpp(tile.maxMpp, height);` with:
```ts
      // The farthest zoom-out: the canvas's longer side spans the context ring (R5).
      rig.maxMpp = rig.ring ? ringMaxMpp(rig.ring, width, height) : tile.maxMpp;
      map.minZoom = 1 / rig.maxMpp;
      orbit.maxDistance = distanceForMpp(rig.maxMpp, height);
```
- The first frame's `fitPose(…, stageBounds)` becomes `fitPose(…, stageBounds, rig.maxMpp)`.
- After `if (!tr.running) settleControls(rig.shown === 'map' ? map : orbit);`, add:
```ts
    if (!tr.running && rig.shown === 'map' && rig.ring) {
      // The canvas never shows past the context ring (R5): zoom in, then move back, as far as it must.
      ortho.updateMatrixWorld();
      const c = ringClamp(footprintInto(ortho, tile.ground.min, view.footprint), map.target.x, -map.target.z, rig.ring, rig.clamp);
      if (c.scale > 1 || c.de !== 0 || c.dn !== 0) {
        ortho.zoom *= c.scale;
        ortho.updateProjectionMatrix();
        map.target.x += c.de;
        map.target.z -= c.dn;
        ortho.position.x += c.de;
        ortho.position.z -= c.dn;
        ortho.updateMatrixWorld();
        footprintInto(ortho, tile.ground.min, view.footprint);
      }
    }
```

In `web/src/main.tsx`, import `view` from `./scene/CameraRig`, and add
`(window as unknown as { __skeinView: typeof view }).__skeinView = view;`.

In `web/src/scene/Boundary.tsx`, the ticks lie on the ring once it has loaded:
- Import `useStore` and `groundHeight`.
- The `useMemo` becomes:
```tsx
  const ctx = useStore((s) => s.context);
  const lines = useMemo(() => {
    const { header, heights } = session.terrain;
    const ground = (e: number, n: number) => {
      const h = groundHeight(header, heights, ctx, e, n);
      return Number.isNaN(h) ? heightAt(header, heights, e, n) : h;
    };
    return staticWideLines(boundarySegments(header, ground), BOUNDARY_STYLE);
  }, [session, ctx]);
```

In `web/src/ui/CursorReadout.tsx`, the readout reads the ring's heights:
- Import `groundHeight` in place of `onTile`.
- The height argument becomes `groundHeight(header, heights, useStore.getState().context, g.e, g.n)`.
- The doc comment's "off the map" becomes "past the context ring".

In `web/e2e/capture-m1-5.spec.ts`, `Store.getState()` gains `context: object | null;`. Append:
```ts
test('@capture a-3d-context: 3D at the fit, the exercise area among the terrain round it', async ({ page }) => {
  test.setTimeout(120_000);
  await openAt(page, 1600, 900, 3100);
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().context !== null);
  await page.keyboard.press('p');
  await page.waitForTimeout(1200);
  await shot(page, 'a-3d-context');
});
```

- [ ] **Step 5: Run the tests and watch them pass**

Run: `(cd tools/terrain && python -m unittest test_build_tile -v) && cd web && npm test && npm run build && npx playwright test e2e/smoke.spec.ts`
Expected: PASS. The framing test still passes, since the ring's limit does not bind at 1280 × 720.

- [ ] **Step 6: Capture**

Expected captures:
- `a-3d-context`: the exercise area among darker terrain that fades toward the horizon, with no
  crack at the seam.
- The `a-five-seconds-*` captures: the ring round the boundary, with the ticks lying on it.

- [ ] **Step 7: Commit**

```bash
git add tools/terrain/build_tile.py tools/terrain/test_build_tile.py scenarios/tiles/valley-of-fire/context.json scenarios/tiles/valley-of-fire/context.u16 web/src/startParams.ts web/src/App.tsx web/src/main.tsx web/src/state/store.ts web/src/scene/contextTerrain.ts web/src/scene/contextTerrain.test.ts web/src/scene/ContextTerrain.tsx web/src/scene/terrainMaterial.ts web/src/scene/palette.ts web/src/scene/Scene.tsx web/src/scene/CameraRig.tsx web/src/scene/Boundary.tsx web/src/ui/CursorReadout.tsx web/src/budgets.test.ts web/src/readability.test.ts web/e2e/smoke.spec.ts web/e2e/capture-m1-5.spec.ts
git commit -m "feat(web): context terrain beyond the boundary: a 30.72 km ring at half luminance, loaded after the first frame, the map kept inside it"
```

---

### Task 9: The spec amendments M1.5a owns

**Files:**
- Modify: `docs/specs/2026-09-24-skein-design.md`, `docs/specs/2026-09-28-m2-contested-design.md`.

**Interfaces:**
- Consumes: the amendment texts in notes §12, which design §10 lists.
- Produces: the two specs as M1.5a leaves them.

This task applies the texts for what M1.5a builds, and the decision-level texts that bind every later
slice (R14).

**The later slices own the rest:**
- **M1.5b:**
  - main §4.3 (station numbers and trails);
  - main §7.2 (trails, the footprint outline), §7.3 (lenses drive the lists), §7.4 (the card) and
    §7.5 (event jumps);
  - main §9 rule 8 (the 400 ms fly-to);
  - M2 §11 (`SNAPSHOT_FORMAT` 6, and the numbers kept through M2b), and M2 §10's poison tests for
    trails and list rows.
- **M1.5c:**
  - main §4.3 (transition events, the last measured position);
  - main §7.2 (the lost mark) and §7.5 (lanes, order chips);
  - main §8.1 (the slot-map and restore-invariance checks) and §9's slot-map validation;
  - M2 §9's placements, alert rows and coverage row, §8 (the white-cell panel), §4.2 (the receipt
    chips), §10's alert poison tests and §14 (the slot-map test).
- **M1.5d:**
  - main §7.2 (the two basemaps), §8.1 (the imagery-header check), §8.2's remaining rows and §10
    (NAIP);
  - M2 §12 (the budgets as met).

The roadmap's three items in notes §12 are already there, landed by M1d's Task 6c:
- the tint as M2's;
- the font decided;
- `RUN COMPLETE` moved to M1.5.

`CLAUDE.md`'s capture command is Task 10's.

- [ ] **Step 1: Check what is already applied**

Run: `grep -n "A bundled font\|RUN COMPLETE\|coverage tint" docs/roadmap.md`
Expected: three hits, in lines 98, 189 and 190. Nothing to change there.

Run: `grep -n "dashed stays\|Dashed stays\|One type family, tabular\|### 7.6 HUD" docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-28-m2-contested-design.md`
Expected: five hits, the texts Steps 2 and 3 replace: three in the main spec (§7.2's M2 bullet,
§7.6's heading, rule 7) and two in the M2 spec (§9's drone-contact row, D15).

- [ ] **Step 2: Amend the main spec** (`docs/specs/2026-09-24-skein-design.md`)

**§2, principle 6.** After `…it does not copy the reference console's appearance, branding or names.`, append
` A professional C2 presentation at the reference console's bar is the main goal (OD8).` (and rewrap).

**§5.6.** After the `- Terrain queries: …` bullet, add:
```
- Display-only context terrain and imagery sit beside the tile; the engine never reads them (M1.5
  design §4.4).
```

**§7.1.**
- In the diagram, replace `│   staleness heat map (subtle tint)           │   hold T-03  0.38 │` with
  `│   search coverage by age: M2                 │   hold T-03  0.38 │`.
- After the diagram's closing fence, add:
```
This is M1's screen. From M1.5 the screen is the C2 frame (M1.5 design §3): the classification
banner at both edges, the status strip, a tool rail, one full-bleed map under a docked list and
inspector, and the timeline band.
```

**§7.2.**
- After the bullet that ends `the ground station uses the friendly installation frame. Glyphs are
  hand-built.`, add:
```
- From M1.5 a frame's stroke keeps its 2525 meaning: solid is present, dashed is planned or
  proposed. No symbol is dashed; drones, tracks and Truth ghosts use the slot maps of M1.5 design
  §4.5 (built in M1.5c). Only previews and pending order geometry are dashed.
```
- After `- Custody links connect custodians to tracks; during make-before-break both links show.`,
  add:
```
- From M1.5 (design §4.4): the exercise boundary is a solid 2 px `--muted` line with corner ticks,
  labeled `EXERCISE AREA · 10.24 KM` at the lowest label priority. Beyond it lies display-only
  context terrain: a 30.72 km square of 40 m heights at half luminance, with no contours, roads or
  labels, loaded after the first frame. The map never shows past it.
```
- In the M2 bullet, replace `and dashed stays handover.` with
  `and handover is the north-west role modifier (M1.5 design §4.5).` (rewrap).

**§7.3.** After the `**View as Dnn**` bullet, add:
```
- From M1.5 the lens switch and the lens tag are one lens bar at the visible stage's top left,
  `[Picture | Truth | View as D6] VIEW AS D6 · LOCAL KNOWLEDGE` (M1.5 design §4.3, F11); the lens
  frames stay round the visible stage.
```

**§7.5.** After the paragraph that ends
```
(two custody slots). Both pass through the ground station as recorded `OperatorInput`s.
```
add:
```

From M1.5 (design §4.3, F9, F45):
- Every moment the view shows is mission time, `T+05:10`, in Plex Mono.
- A time chip says `AT HEAD`, `REPLAY · head T+07:40` (a click returns to the head, which the slider
  marks) or `RUN COMPLETE`.
- One notice line under the slider holds one text at a time: the jump notice, the strip's hover tip
  and the branch notice.
- Other operator feedback is a neutral notice at the top of the stage.
```

**§7.6.** Rename the heading `### 7.6 HUD` to `### 7.6 Status strip`, and after its paragraph add:
```

From M1.5 the HUD is the status strip, under the classification banner (M1.5 design §4.3). It
holds:
- the wordmark and the exercise;
- the mission clock with its play state, rate and time chip;
- the custody figure;
- the fleet and the message rate;
- the keys.

M1.5c adds the alerts bell; M2 and M3 fill their reserved slots.
```

**§8.1.**
- The `Web unit (vitest)` row gains: ` From M1.5, font coverage: each committed IBM Plex file's character table against the characters the view shows`.
- The `Web smoke (Playwright)` row gains: ` From M1.5, the classification banner at both edges, never covered, and every label inside the visible stage, clear of the stage furniture`.

**§8.2.** Before `| Scale probe (headless, 200 and 500 drones) | Reported, not gated |`, add:
```
| Layout at a laptop's size (from M1.5) | Gated by emulated captures at 1366 × 768 and at 1366 × 630, a 1366 × 768 screen less its taskbar and browser chrome (M1.5 design §3.2). The laptop's performance is reported only if the owner runs the probe (OD5) |
| Fonts; context terrain (from M1.5) | ≤ 250 KB of IBM Plex files committed; ≤ 1.2 MB of context heights, loaded after the first frame (M1.5 design §7) |
```

**§9.**
- Rule 1, after `One staleness ramp everywhere.`, append
  `Imagery is luminance only; the banner's green is a marking, not a state; controls use the neutral --control.`
  (with `--control` in code, rewrapped).
- Rule 7 becomes:
```
7. One type family, IBM Plex: Sans, with Mono for identifiers, clocks and coordinates; tabular
   figures; ≥12 px; WCAG AA contrast; non-letter marks are icons, not text. Changing values update
   at a limited rate so they do not jitter.
```
- In the validation paragraph, replace
  `how many vehicles are held and which one is in trouble, and from M2 which drones are out of contact`
  with
  `how many vehicles are held, which one is in trouble and, from M1.5, where the swarm is working, and from M2 which drones are out of contact`
  (rewrap).

**§10.** After `Data: USGS 3DEP elevation and US Census TIGER/Line roads (public domain).`, insert
` Type: IBM Plex Sans and Plex Mono, self-hosted font files under the SIL Open Font License (OD11).`
(rewrap).

- [ ] **Step 3: Amend the M2 spec** (`docs/specs/2026-09-28-m2-contested-design.md`)

Each edit below replaces the first line of a pair with the second. Table rows stay on one line.

**§9, drone contact:**
```
Dashed stays M1c's handover (*proposed*, D15).
Handover is the north-west role modifier (M1.5 TR1), and dashed marks no symbol (D15).
```
**§9, Comms layer**, three edits:
```
where packet error is non-zero) dashed;
where packet error is non-zero) dotted, else solid;
```
```
one-way links dotted and bridges at 3 px, plus
a one-way link with a chevron, a weak one-way link dotted with its chevron, and bridges at 3 px, else 1.5 px (M1.5 F41), plus
```
```
Neutral 1.5 px lines; at the far zoom tier
Station-known links in the neutral `--link` (6.3:1 on lit terrain), never drawn with Truth's true links; at the far zoom tier
```
**§9, Truth lens:**
```
true links (two-way solid, one-way dotted, weak dashed, bridges heavier; same filter as Picture)
true links in `--truth` (3.3:1), with the Comms layer's three cues (weak dotted, one-way with a chevron, bridges at 3 px; same filter as Picture), never drawn with Picture's station-known links (M1.5 F41)
```
**§16, D15** (the row's end):
```
a no-contact modifier; dashed stays handover (replaces the brief's "dashed after 5 s") | Confirmed |
a no-contact modifier; handover is the north-west role modifier, and dashed marks no symbol (M1.5 TR1; replaces the brief's "dashed after 5 s") | Confirmed; refined |
```
**§16, D25** (the row's end):
```
is below 19 dB | Confirmed |
is below 19 dB. Three independent cues (M1.5 F41): the pattern shows weakness (dotted, else solid), a chevron shows a one-way link, and the width shows a bridge (3 px, else 1.5 px); a weak one-way link is dotted with its chevron. Picture draws station-known links in `--link` (6.3:1 on lit terrain), Truth draws true links in `--truth` (3.3:1), never both at once | Confirmed; refined |
```
**§17, item 7:**
```
`C` and `X` are free today; each plan fixes the
`C` and `X` are reserved for M2 (M1.5 design §5; `web/src/ui/keys.ts`'s `KEY_PLAN`, held by its test); each plan fixes the
```
(then rewrap the item).

- [ ] **Step 4: Check the amendments**

Run: `grep -n "dashed stays\|Dashed stays\|free today" docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-28-m2-contested-design.md; grep -c "Confirmed; refined" docs/specs/2026-09-28-m2-contested-design.md`
Expected: no hits from the first command, and `2` from the second.

- [ ] **Step 5: Commit**

```bash
git add docs/specs/2026-09-24-skein-design.md docs/specs/2026-09-28-m2-contested-design.md
git commit -m "docs(spec): the M1.5 amendments M1.5a owns: the C2 frame, IBM Plex, the boundary and context terrain, the lens bar and time chip, D15 and D25 refined"
```

---

### Task 10: M1.5a close-out: the readability suite, captures, axe, budgets, traits and the release note

**Files:**
- Modify: `web/e2e/readability.spec.ts`, `web/e2e/a11y.spec.ts`, `.claude/agents/readability-auditor.md`,
  `CLAUDE.md`, `docs/roadmap.md`.
- Create: `docs/releases/m1-5a.md`, `docs/perf/m1-5/a-desktop.json`.

**Interfaces:**
- Consumes: everything above, `window.__skeinStage`, and the `@perf` probe.
- Produces: the readability checks behind notes §10's M1.5a exit criteria; the recorded desktop
  budgets; and the release note.

- [ ] **Step 1: Extend the readability suite and axe**

In `web/e2e/readability.spec.ts`:
1. Add `{ width: 1366, height: 768 }, { width: 1366, height: 630 },` to `VIEWPORTS`. The header comment
   says "five viewports (1366 × 768 and 1366 × 630: a laptop, design §3.2)".
2. The reference scenes' `test.setTimeout(1_200_000)` becomes `2_000_000`: an opt-in suite, five
   viewports.
3. `Scene` gains `outside: number; underChrome: number;`, labels outside the visible stage and labels
   over the furniture.
4. In `labelFacts`, before `return {`, add the following, and add `outside, underChrome` to the
   returned object:
```ts
    const stage = document.querySelector('[data-testid="stage"]')!.getBoundingClientRect();
    const v = (window as unknown as { __skeinStage: { left: number; top: number; right: number; bottom: number } }).__skeinStage;
    const chrome = [...document.querySelectorAll('[data-chrome]')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
    const outside = boxes.filter((r) => r.left < stage.left + v.left || r.right > stage.left + v.right || r.top < stage.top + v.top || r.bottom > stage.top + v.bottom).length;
    const underChrome = boxes.filter((r) => chrome.some((c) => r.left < c.right && r.right > c.left && r.top < c.bottom && r.bottom > c.top)).length;
```
5. After the `hiddenHigh` expectation, add:
```ts
  // Every label inside the visible stage and clear of the stage furniture (design §3.1; build notes §9, item 4).
  expect(scenes.filter((s) => s.outside + s.underChrome > 0).map((s) => `${sceneName(s)}: ${s.outside} outside, ${s.underChrome} under the furniture`)).toEqual([]);
```
6. Append:
```ts
test('@readability the banner at both edges, never covered, and every text drawn in IBM Plex (OD10; design §4.2)', async ({ page }) => {
  // About 30 s here: two viewports, three states each, a CDP call per text node.
  test.setTimeout(300_000);
  const results: Record<string, Record<string, { banner: string[]; nodes: number; outside: string[] }>> = {};
  for (const vp of [{ width: 1600, height: 900 }, { width: 1366, height: 630 }]) {
    await open(page, vp.width, vp.height);
    await seek(page, 3100);
    await page.waitForTimeout(SETTLE_MS);
    const check = async () => {
      const banner = await page.evaluate(() =>
        ['top', 'bottom'].flatMap((edge) => {
          const el = document.querySelector<HTMLElement>(`[data-testid="banner-${edge}"]`)!;
          const [r, style] = [el.getBoundingClientRect(), getComputedStyle(el)];
          const faults = el.textContent === 'UNCLASSIFIED // EXERCISE — SIMULATED DATA' ? [] : [`${edge}: text`];
          if (style.backgroundColor !== 'rgb(0, 122, 51)' || style.color !== 'rgb(255, 255, 255)' || r.height !== 20) faults.push(`${edge}: style`);
          for (let x = r.left + 2; x < r.right; x += 40) if (!document.elementFromPoint(x, r.top + r.height / 2)?.closest(`[data-testid="banner-${edge}"]`)) faults.push(`${edge}: covered at ${Math.round(x)}`);
          return faults;
        }),
      );
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      type DomNode = { nodeId: number; nodeType: number; nodeValue?: string; children?: DomNode[] };
      const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
      const parents = new Set<number>();
      const walk = (n: DomNode, parent: number): void => {
        if (n.nodeType === 3 && (n.nodeValue ?? '').trim() !== '') parents.add(parent);
        for (const c of n.children ?? []) walk(c, n.nodeId);
      };
      walk(root as DomNode, root.nodeId);
      const outside: string[] = [];
      for (const nodeId of parents) for (const f of (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts) if (!f.familyName.startsWith('IBM Plex')) outside.push(`${nodeId}: ${f.familyName}`);
      await cdp.detach();
      return { banner, nodes: parents.size, outside };
    };
    const states: Record<string, { banner: string[]; nodes: number; outside: string[] }> = { map: await check() };
    await page.evaluate(() => {
      const s = (window as unknown as { __skeinStore: { getState(): { curr: { links: Float32Array } | null; select(x: { kind: 'drone'; id: number }): void } } }).__skeinStore.getState();
      if (s.curr) s.select({ kind: 'drone', id: s.curr.links[0] });
    });
    await page.waitForTimeout(SETTLE_MS);
    states.card = await check();
    await page.keyboard.press('?');
    states.keys = await check();
    await page.keyboard.press('?');
    results[`${vp.width}x${vp.height}`] = states;
  }
  // The font bytes the session fetched, a card and the keys list shown (design §7: about 120 KB, est.; ≤ 250 KB).
  const fetched = await page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('.woff2')).reduce((n, r) => n + (r as PerformanceResourceTiming).transferSize, 0));
  record({ bannerAndFonts: results, fontsFetchedBytes: fetched });
  console.log(JSON.stringify({ fontsFetchedBytes: fetched }));
  for (const [vp, states] of Object.entries(results)) {
    for (const [state, r] of Object.entries(states)) expect({ banner: r.banner, outside: r.outside, read: r.nodes > 20 }, `${vp} ${state}`).toEqual({ banner: [], outside: [], read: true });
  }
  expect(fetched > 0 && fetched <= 250_000).toBe(true);
});
```

In `web/e2e/a11y.spec.ts`:
- Add two scenes after `keys list`:
```ts
    {
      // Behind the head: the time chip reads REPLAY (design §4.3, F9), checked within the strip.
      name: 'replay chip',
      floor: 5,
      within: '.status-strip',
      reads: 'time-chip',
      show: async () => {
        await page.keyboard.press('?');
        await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().seek(1800));
        await expect(page.getByTestId('time-chip')).toHaveText(/^REPLAY · head T\+/);
      },
    },
    {
      // The laptop's layout (design §3.2): a custodian's card in the list slot, the short strip, the rates as one menu.
      name: 'laptop, card in the list slot',
      floor: 31,
      show: async () => {
        await page.setViewportSize({ width: 1366, height: 768 });
        const id = await page.evaluate((drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          const d = s.curr!.links[drone];
          s.select({ kind: 'drone', id: d });
          return d;
        }, LINK.drone);
        await expect(panel).toHaveAttribute('data-selected', `drone:${id}`);
        await expect(panel).toHaveAttribute('data-slot', 'slot');
        await expect(page.getByTestId('reason')).toBeVisible();
      },
    },
```
- The test's title gains `, the replay chip, the laptop layout`.
- On the first run, where a new scene's logged `checked` exceeds its floor by more than ten, raise
  the floor to `checked − 10`, as the file's comment on `floor` asks.

- [ ] **Step 2: Run the standing gates and the suites**

Start with the load check at the top of `docs/perf/m1/measurements.md`: the owner's machine
sometimes runs games. Then, from the repository root:
```bash
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
python tools/check_boundary.py && bash tools/parity/parity.sh && bash tools/metrics/summaries.sh --check
cargo build --release -p skein-cli && ./target/release/skein check-custody --scenario scenarios/valley-watch.json --seeds 20 --min 0.80
node tools/perf/wasm-tick.mjs scenarios/valley-watch.json
(cd tools/terrain && python -m unittest test_build_tile -v)
cd web && npm run wasm && npm run lint && npm run typecheck && npm test && npm run build && npm run smoke
READABILITY=1 npx playwright test --grep @readability
npx playwright test e2e/a11y.spec.ts --no-deps
```
Expected:
- everything passes;
- nothing under `docs/metrics/` changes;
- the mean WASM tick is ≤ 3 ms.

Keep:
- `npm test`'s `fonts:` and `context:` lines;
- `fontsFetchedBytes`;
- the a11y log;
- the smoke report's timings. A new test over 15 s gets its per-test timeout with its reason, and
  the suite is rerun.

- [ ] **Step 3: Measure the budgets on the desktop**

```bash
cd web && for f in dist/assets/index-*.js dist/assets/index-*.css; do printf '%s ' "$f"; gzip -c "$f" | wc -c; done
PERF=1 npx playwright test --grep @perf --headed
mkdir -p ../docs/perf/m1-5 && cp captures/perf/probe-desktop.json ../docs/perf/m1-5/a-desktop.json
node ../tools/perf/probe-table.mjs ../docs/perf/m1-5/a-desktop.json
```
Expected:
- JS + CSS gzipped ≤ 405,932 B;
- time to interactive ≤ 3 s, LCP ≤ 2.5 s and layout shift ≤ 0.1.

A miss is reported to the controller before the note is written.

Also record the zoom-out ratio R5 predicts at 1600 × 900: `(30680 / 1552) / (10230 / 664)`.

- [ ] **Step 4: Capture, and score the traits this slice claims**

Run: `cd web && CAPTURE=1 npx playwright test --grep @capture`. That runs every capture spec, as the
readability auditor does; fix any M1c or M1d capture the frame broke with the smallest test-only
edit, such as a selector.

Open all eight captures in `web/captures/m1-5/`, and score each trait against its capture:

| Trait (design Appendix A) | M1.5a's claim | Capture |
|---|---|---|
| L1 The map is the full-bleed canvas; everything else is chrome at its edges | Met | `a-five-seconds-1600`, `a-five-seconds-1366` |
| L2 A real geographic basemap, with switchable styles | Partial: real terrain to 30.72 km; Imagery is M1.5d's | `a-3d-context` |
| L8 Time is a first-class control, the live edge always visible | Partial: `T+`, the time chip, the head mark; per-entity history is M7's | `a-replay` |
| L13 The map is instrumented: compass, scale, zoom, coordinates, off-screen cues | Partial: compass, scale, the cursor readout. Zoom and the chevrons are M1.5b's, measure is M3's, Follow is M7's | `a-cursor-2x`, `a-five-seconds-1600` |
| L14 Dense, calm, dark chrome, hue only for status, and a classification marking | Met | `a-five-seconds-1600`, `a-truth-3d`, `a-boundary-truth` |

Check design §4.13 against the captures: nothing is the reference console's, whether palette, icons or microcopy. A
capture that shows a trait short of its claim is a finding for the report, never a reason to edit the
claim.

- [ ] **Step 5: Write the release note**

Create `docs/releases/m1-5a.md`. Every number is copied from Steps 2–4's output, truncated and never
rounded up, as the M1 note does. Its sections:
1. **Headline.** Design §8's M1.5a sentence, and that this is the first of M1.5's four slices.
2. **What changed.** The frame (design §3), type and marks (§4.1–§4.2), the chrome (§4.3) and the
   ground (§4.4), one short paragraph each. The engine is unchanged: no digest moved, and parity
   holds.
3. **Budgets on the desktop.** A table of target and measured values:
   - fonts committed ≤ 250 KB (the `fonts:` line);
   - fonts a session fetches, about 120 KB est. (`fontsFetchedBytes`);
   - context ≤ 1.2 MB (the `context:` line);
   - main bundle ≤ 405,932 B (Step 3);
   - TTI, LCP and layout shift (the probe table), linking `../perf/m1-5/a-desktop.json`;
   - the zoom-out ratio against "about 1.4× (est.)".

   The laptop and phone are not measured (OD5); the laptop's layout is gated by the 1366 captures.
4. **Checks.** Step 2's commands, each with its result.
5. **Design traits.** Step 4's table, with each capture's path.
6. **Honest limits.**
   - The fallbacks are metric-matched to Arial and Courier New, or Liberation, Arimo and Cousine on
     Linux. A machine with none of them falls back further; labels are measured again once a face
     loads.
   - Tilted or turned at the farthest zoom-out, the map is pulled in to keep the canvas inside the
     ring.
   - Bearings are grid bearings (notes §5); none is shown yet.
   - The ring is scenery, and the engine never reads it.
7. **Carried to M1.5b–d.**
   - M1.5b: the lists with the back control and ↑/↓; the card; station numbers and trails; `F`,
     fly-to, zoom and the chevrons.
   - M1.5c: alerts and the bell, orders, Layers (taking the View-as legend), slot maps and lanes.
   - M1.5d: Imagery, the grid, the full budgets, the audit, the cold visitor and the design review.

- [ ] **Step 6: Point the tools and the docs at M1.5a**

- `CLAUDE.md`: `` — screenshots in `web/captures/m1c/`, `m1d/` `` becomes
  `` — screenshots in `web/captures/m1c/`, `m1d/`, `m1-5/` ``.
- `.claude/agents/readability-auditor.md`:
  - in `## Run` step 3, the viewport list becomes "1280 × 720, 1366 × 768, 1366 × 630, 1600 × 900
    and 1920 × 1080";
  - after "`results.json` and `rates.json`", add "(labels outside the visible stage or under the
    furniture, the banner, every text's font)";
  - step 4's capture folders gain `web/captures/m1-5/`.
- `docs/roadmap.md`:
  - the M1.5 row's status becomes
    `In progress: M1.5a Canvas and chrome done ([release note](releases/m1-5a.md)); M1.5b next`;
  - the Links list's M1.5 line gains
    `· M1.5a: [plan](plans/2026-09-29-m1-5a-canvas-and-chrome.md) · [release note](releases/m1-5a.md)`.

- [ ] **Step 7: Commit**

```bash
git add web/e2e/readability.spec.ts web/e2e/a11y.spec.ts docs/releases/m1-5a.md docs/perf/m1-5/a-desktop.json CLAUDE.md .claude/agents/readability-auditor.md docs/roadmap.md
git commit -m "docs(release): M1.5a Canvas and chrome: the frame's readability checks, the desktop budgets, the traits it claims"
```
Add any capture spec Step 4 fixed.

## Exit criteria (notes §10, M1.5a)

| Criterion | Where |
|---|---|
| The banner, font-coverage, label-bounds and coordinate tests pass | Tasks 1, 2 and 6; Task 10's readability suite |
| The fonts and the context are within budget | `budgets.test.ts` (Tasks 1 and 8); Task 10, Steps 2–3 |
| TTI, LCP and CLS are within budget on the desktop | Task 10, Step 3 |
| The 1366 × 768 and 1366 × 630 captures show the layout rules held | Tasks 2–5; Task 10, Step 4 |
| Design §8's captures exist, `a-truth-3d` and `a-boundary-truth` included | Tasks 1–8; Task 10, Step 4 |
| The standing gates pass: custody ≥ 0.80, parity, the WASM tick, cargo test and clippy, `check_boundary.py`, web tests and smoke, the metrics check, the readability checks | Task 10, Step 2 |

## Self-review

**Coverage** (design §8's M1.5a row; notes §10):

| Item | Task |
|---|---|
| Tokens | 1 |
| Plex: files, roles, ramp, preloads, fallbacks, the coverage test | 1 |
| Icons, and glyphs as icons | 1 |
| The tool rail, the banner | 2 |
| One canvas, the visible stage, the fit and labels in it | 2 |
| The laptop layout | 2, 4, 5 |
| The lens bar (F11), the neutral notice (F45), the probe's pill | 3 |
| The strip, `T+` (TR2, F10), the time chip (F9), the head mark | 4 |
| The notice line (D1), every key once (F36) | 5 |
| The cursor readout (F12) | 6 |
| The boundary (F15) | 7 |
| Context terrain (TR6, F13) | 8 |
| The amendments | 9 |
| The readability checks, 1366 scenes, axe, captures, traits, budgets | 10 |

The zoom buttons (F16) move to M1.5b (R12).

**The M1.5 roadmap items this slice closes:**
- the font;
- `RUN COMPLETE`;
- the branch notice as chrome;
- the empty left fifth and the map not full-bleed (#14);
- labels outside the tile frame;
- the probe's pill as chrome;
- the control accent kept (D2);
- the compass over a symbol;
- the strip's hover tip under the event buttons;
- shortcuts acting under the keys list.

Station numbers (#2), the legend (C11), event jumps (#7), `F`, Truth salience (#6) and the coverage
slot (#1) are M1.5b's and M1.5c's.

**Placeholder scan.** Three kinds of value are measurements, and each names its source step:
- the four fallback faces' `size-adjust` and overrides (Task 1, Step 5);
- the font release tags and hashes (Task 1, Step 1);
- the release note's numbers (Task 10, Steps 2–4).

No step says "similar to Task N".

**Type consistency.** Each name is spelled the same in every task that uses it:
- the frame: `StageRect`, `stageBounds` (with `epoch`), `FrameLayout.card: 'right' | 'slot' | null`,
  `Panel({ slot })` and `Scene({ session, layout })`;
- the camera: `fitPose(…, visible, maxMpp?)`;
- the labels: `solveLabels(…, cover?, bounds?)`;
- time and keys: `formatClock` (`T+`) and `formatSpan`, `TimeState`, `KEY_PLAN` and `shortcutFor`;
- coordinates: `CoordFormat`, `coordFormat` and `toggleCoordFormat`, and `pointer`;
- the ring: `Square`, `ringSquare`, `groundHeight(tile, tileHeights, ctx, e, n)`,
  `footprintInto(camera, level, out)`, `ringClamp(fp, targetE, targetN, ring, out)`, `view.footprint`,
  and `context` and `setContext`;
- tokens and keys: `CONTEXT_LUMINANCE`, `COLORS.boundary`, `LINE_PX.boundary` and `.icon`,
  `KEY.boundary` and `PRIORITY.boundary`.

The test ids are `banner-top` and `banner-bottom`, `stage`, `visible-stage`, `panel` (with
`data-slot`), `timeline`, `lens-bar`, `lens-tag`, `time-chip`, `head-mark`, `cursor-readout`, `toast`,
`jump-notice` and `scale-bar`. Each exists before the first test that reads it.

**Departures, each argued above:**
- R1: the fonts' folder;
- R3: a close control until the lists exist;
- R4: the lens bar's row in the fit;
- R5: a zoom-out of about 1.28×;
- R8: `—` in the Mono list;
- R12: zoom deferred.
