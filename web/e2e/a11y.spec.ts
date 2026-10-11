import AxeBuilder from '@axe-core/playwright';
import { type Page, expect, test } from '@playwright/test';
import { LINK } from '../src/transport/frame';
import { watchAreaInput } from '../src/transport/inputs';
import { KEY, KEY_SPAN } from '../src/ui/labelKeys';
import { holdNotices } from './notices';

/*
 * Axe's colour-contrast rule on the running app (spec §8.1 "Accessibility"; WCAG 2.1 AA, 1.4.3):
 * the text the browser renders, in the states a visitor meets. Text over the map canvas, whose
 * background axe cannot read, comes back "incomplete" and is counted, not judged; the label pills and
 * the stage chrome are checked against the lit terrain on the tokens (`readability.test.ts`).
 */

interface Store {
  getState(): {
    session: object | null;
    curr: { links: Float32Array } | null;
    landed: number | null;
    pending: unknown[];
    listPanel: string | null;
    pause(): void;
    play(): void;
    seek(tick: number): Promise<void>;
    select(s: { kind: 'drone'; id: number } | { kind: 'track'; origin: number; seq: number } | null): void;
    setLens(lens: 'picture' | 'truth' | 'view'): void;
    sendInput(input: unknown): Promise<void>;
    showAlertToast(t: { entries: { ackKey: string; key: string; number: number; track: { origin: number; seq: number }; e: number; n: number }[]; onset: number } | null): void;
    /** The basemap asked for (design §4.4 F14): Imagery loads the drape on the first switch. */
    setBasemap(b: 'relief' | 'imagery'): void;
    /** The drape, once loaded; null before and on a terrain with none. */
    imagery: object | null;
    layers: Record<string, boolean>;
    toggleLayer(id: string): void;
  };
  setState(partial: object): void;
}
type Win = {
  __skeinStore: Store;
  __skeinShowAlertToast?: (t: unknown) => void;
  /** 1 while the terrain shader draws the drape (`sceneStats.ts`). */
  __skeinSceneStats: { imageryOn: number };
};

/**
 * The Alerts panel's scene (M1.5c Task 16): Test Ridges seed 16, 30 s after its first loss (T004, dropped at 2,604), where
 * the panel holds an active loss (the bell red), unheld entries still active, and T001's staleness cleared. Seed 1's first
 * loss plus 30 s holds no cleared row since staleness took custody's 10 s on-delay (M1.5c Task 14's fix round), and no seed
 * of Valley Watch or Cut Off holds an active loss, another active entry and a cleared one at once (the close-out's scan of
 * seeds 1 to 20): the patrol world's flood of unheld entries (a known limit) is what puts all three in one panel.
 */
const ALERTS_SCENE = { url: '/?scenario=/test-ridges.json&seed=16&lookahead=0&epoch=2026-09-30T13:59:50Z', tick: 2904 };

async function open(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 900 });
  // No look-ahead: these scenes do not need it, and it would take a core from the suite (CI has two).
  await page.goto('/?seed=1&lookahead=0');
  await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
  await page.evaluate(async () => {
    const s = (window as unknown as Win).__skeinStore.getState();
    s.pause();
    await s.seek(4200);
  });
}

/**
 * Muted text against 1472H's 6:1 (ruling 7; Task 5 review m-6), within `within` or the whole page: each visible element
 * with words of its own in the muted ink, its ground composited down from its first opaque ancestor. `--line` (5.19:1)
 * fails it, whichever rule or nesting puts muted words there; the stylesheet's own check (`readability.test.ts`) reads the
 * cascade where this reads the states visited. Over the canvas the ground stops at the page, so the stage chrome is
 * judged on the tokens there instead.
 */
async function mutedText(page: Page, within?: string): Promise<{ checked: number; below: string[] }> {
  return page.evaluate((within) => {
    const root = within ? document.querySelector(within) : document.body;
    if (!root) return { checked: 0, below: [] };
    const channels = (css: string) => (css.match(/[\d.]+/g) ?? []).map(Number);
    const token = getComputedStyle(document.documentElement).getPropertyValue('--muted').trim();
    const muted = [1, 3, 5].map((i) => parseInt(token.slice(i, i + 2), 16));
    const luminance = (c: number[]) => {
      const lin = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    };
    let checked = 0;
    const below: string[] = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!(el instanceof HTMLElement) || ![...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim() !== '')) continue;
      if (channels(getComputedStyle(el).color).slice(0, 3).join() !== muted.join()) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // The grounds under the words, innermost first, down to the first opaque one; then laid over one another.
      const layers: number[][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const [r, g, b, a = 1] = channels(getComputedStyle(e).backgroundColor);
        if (a > 0) layers.push([r, g, b, a]);
        if (a >= 1) break;
      }
      const ground = layers.reverse().reduce((under, [r, g, b, a]) => [r, g, b].map((v, i) => v * a + under[i] * (1 - a)), [0, 0, 0]);
      const [hi, lo] = [luminance(muted), luminance(ground)].sort((x, y) => y - x);
      const ratio = (hi + 0.05) / (lo + 0.05);
      checked++;
      if (ratio < 6) below.push(`${el.tagName.toLowerCase()}.${el.className}: ${ratio.toFixed(2)}:1 on rgb(${ground.map(Math.round).join(', ')})`);
    }
    return { checked, below };
  }, within);
}

/** One state to check: how to reach it, waiting until the page shows it, and the least text it must check. */
interface Scene {
  name: string;
  show: () => Promise<void>;
  /**
   * Text nodes it must check, well under what it checks here (each scene logs its count), so a scene
   * whose panel or list did not render cannot pass: the map alone checks the status strip and the
   * timeline, and the scenes with the panel or the keys list about twice or three times as many. A
   * floor is a lower bound: new text in the strip or the timeline raises the counts, not the floors.
   */
  floor: number;
  /** Where to check, when not the whole page: a notice is checked within its region, fast. */
  within?: string;
  /** An element the check must read, itself or the words in it, by its test id: the state the scene is for. */
  reads?: string;
  /** What leaves the state once it is checked, before the next scene. */
  done?: () => Promise<void>;
  /**
   * Axe's structure rules to run too, within an element (M1.5b Task 6: the card's facts grid is a description list, its
   * buttons named, its pressed and expanded states valid ARIA), each of which must read at least one node there.
   */
  structure?: { within: string; rules: string[] };
}

test('text contrast meets WCAG AA on the running app: the map, a jump notice, a selected drone and track, the Tracks, Drones and Areas lists, a refused grid reference and one to go to, Truth, the Keys button at the foot of the rail, the keys list, the replay chip, the laptop layout, the View-as drone and track cards, the Layers panel in Truth, Imagery with the grid on and the Layers panel open, the Orders panel, the red toast, the Alerts panel and the laptop card in its slot; muted text at 1472H’s 6:1 on its ground in each (ruling 7)', async ({ page }) => {
  // About 28.3 s here alone at its slowest of three (27.3–28.3 s, on a machine other sessions loaded) with its eighteen
  // scenes (M1.5b Task 4 added the Tracks list's, Task 5 the Drones and Areas lists', Task 12 the View-as track card's, the
  // final review's fix round the View-as drone card's; Task 6 opens the drone card's factors and checks its structure;
  // M1.5c Task 16 the Layers panel in Truth, the Orders panel, the red toast, the Alerts panel and the laptop card in the
  // slot the Alerts panel held, 23.3 s before them), more beside the probe (the 'after' project runs both at once when it
  // has two workers); CI, one worker, runs a test that waits out frames drawn in software about 5.5× slower
  // (`smoke.spec.ts`): 28.3 s × 5.5 × 1.6 = 249 s. M1.5d Task 5's Imagery scene, the nineteenth, rides on the page the
  // scene before left, no load or seek of its own: 2.8 s at its slowest loaded run, taken before the QoS fix (the headless
  // browser freed of Windows' efficiency-core throttling), so (28.3 + 2.8) s × 5.5 × 1.6 = 274 s. The whole test loaded, the
  // QoS fix on, while another worktree's full suites ran (34–97 % CPU): 58.7, 41.2 and 33.8 s, so 58.7 s × 5.5 × 1.6 = 517 s
  // (M1.5d Task 5 fix round). Quiet, QoS fix on; for Task 11's re-time: the whole test 33.4–34.3 s in three runs, the
  // Imagery scene 2.44–2.48 s of it. M1.5d Task 6's fix round adds a refused grid reference's scene, on the Tracks list's
  // page: the whole test 51.4, 47.4 and 52.9 s over three runs loaded (a second browser of this checkout throughout, beside
  // another worktree's), 52.9 s × 5.5 × 1.6 = 466 s, inside the 517 s kept. M1.5d Task 12a adds the live Go to row's scene
  // on the same page, a fill and a hover: the whole test 34.9 s here with it (quiet, the QoS fix on; 35.1 s without it), inside
  // the 517 s kept.
  test.setTimeout(517_000);
  await open(page);
  const panel = page.getByTestId('panel');
  let release = async () => {};
  const scenes: Scene[] = [
    { name: 'map', floor: 11, show: async () => {} },
    {
      // What `[` says, in the timeline's jump line, checked within the timeline. The notice clears
      // itself after 4 s, which CI's steps to the check can outlast: held (`holdNotices`) until the
      // check is done, then let go. The timeline alone reads 7: its clock, the five rates and the notice.
      name: 'jump notice',
      floor: 6,
      within: '.timeline',
      reads: 'jump-notice',
      show: async () => {
        release = await holdNotices(page);
        await page.keyboard.press('[');
        await expect(page.getByTestId('jump-notice')).toHaveText(/^Jumped to T\+\d\d:\d\d · /);
        // The strip's marks as buttons (M1.5b Task 10, F34): a toolbar of named buttons the keyboard reaches.
        await expect(page.getByRole('toolbar', { name: 'Events' }).getByRole('button').first()).toHaveAttribute('aria-label', /, T\+\d\d:\d\d$/);
      },
      // The timeline's buttons named, the strip's marks among them; its toolbar, notice and rates in valid roles and ARIA.
      structure: { within: '.timeline', rules: ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'aria-allowed-role'] },
      done: () => release(),
    },
    {
      name: 'drone selected',
      floor: 31,
      show: async () => {
        const id = await page.evaluate((drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          const id = s.curr!.links[drone];
          s.select({ kind: 'drone', id });
          return id;
        }, LINK.drone);
        await expect(panel).toHaveAttribute('data-selected', `drone:${id}`);
        // The panel explains the drone once its query answers. Its card (M1.5b Task 6): the summary, the facts, WHY with
        // its factors shown, and the action bar, the footprint pressed.
        await expect(page.getByTestId('reason')).toBeVisible();
        await page.getByTestId('show-factors').click();
        await expect(page.getByTestId('alternatives').locator('.factors').first()).toBeVisible();
        await expect(page.getByTestId('show-footprint')).toHaveAttribute('aria-pressed', 'true');
      },
      structure: { within: '[data-testid="panel"]', rules: ['definition-list', 'dlitem', 'button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading'] },
    },
    {
      name: 'track selected',
      floor: 31,
      show: async () => {
        const key = await page.evaluate((link) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          const origin = s.curr!.links[link.origin];
          const seq = s.curr!.links[link.seq];
          s.select({ kind: 'track', origin, seq });
          return `track:${origin}.${seq}`;
        }, LINK);
        await expect(panel).toHaveAttribute('data-selected', key);
        await expect(page.getByTestId('custody-count')).toBeVisible();
        // The track card (M1.5b Task 7): its custodian's filter answered, so the Filter fact's words are the ones checked.
        await expect(page.getByTestId('track-nis')).toHaveText(/^NIS /);
      },
      // Its facts grid a description list, its sections' headings named, its filled and quiet buttons named.
      // The heading's description is the caption (`aria-describedby`), a valid reference.
      structure: { within: '[data-testid="panel"]', rules: ['definition-list', 'dlitem', 'button-name', 'aria-allowed-attr', 'aria-valid-attr-value', 'empty-heading'] },
    },
    {
      // The Tracks list (design §4.8), open by default: the selected track's row on its raised ground, another row
      // hovered, and a search with its count, checked within the list.
      name: 'Tracks list: a row selected, one hovered, a search',
      // It checked 39 when added (M1.5b Task 4): the floor is ten under, as a new scene's is.
      floor: 29,
      within: '.list-slot',
      reads: 'list-slot',
      show: async () => {
        const slot = page.getByTestId('list-slot');
        await expect(slot.locator('.list-row[aria-selected="true"]')).toHaveCount(1);
        await page.getByTestId('list-search').fill('T0');
        await expect(page.getByTestId('list-count')).toHaveText(/^\d+ of \d+$/);
        await slot.locator('.list-row[aria-selected="false"]').first().hover();
      },
      // Esc in the search clears it and gives the keys back to the view, as an operator backs out.
      done: async () => {
        await page.getByTestId('list-search').press('Escape');
        await expect(page.getByTestId('list-search')).toHaveValue('');
        await page.mouse.move(800, 890);
      },
    },
    {
      // A grid reference refused under the search (M1.5d Task 6; E8; review m-6): its why in 12 px muted words, the slot's
      // faintest text, on the list's ground; on the page the scene before left, no load of its own.
      name: 'Tracks list: a grid reference refused',
      // It checked 5 when added, the list's head and count and the refusal's words; `reads` makes sure the refusal is read.
      floor: 4,
      within: '.list-slot',
      reads: 'grid-goto',
      show: async () => {
        await page.getByTestId('list-search').fill('2231 345');
        await expect(page.getByTestId('grid-goto')).toHaveText('2231 345: a grid reference has as many easting digits as northing digits');
      },
      done: async () => {
        await page.getByTestId('list-search').press('Escape');
        await expect(page.getByTestId('list-search')).toHaveValue('');
      },
    },
    {
      // The live Go to row (M1.5d Task 12a; the readability audit's D7): a whole grid reference typed, the row a button, its
      // words in the text ink, hovered, so on the raised ground a pointer gives it; on the list's page, no load of its own.
      name: 'Tracks list: a grid reference to go to, hovered',
      // It checked 5 when added, the list's head and count and the row's words: the floor is one under, as the refused row's
      // is, and `mustRead` makes sure the button itself is read.
      floor: 4,
      within: '.list-slot',
      reads: 'grid-goto',
      show: async () => {
        await page.getByTestId('list-search').fill('2231 3450');
        const go = page.locator('button.grid-goto');
        await expect(go).toHaveText('Go to 11S QA 2231 3450');
        await go.hover();
      },
      done: async () => {
        await page.getByTestId('list-search').press('Escape');
        await expect(page.getByTestId('list-search')).toHaveValue('');
        await page.mouse.move(800, 890);
      },
    },
    {
      // The Drones list (design §4.8, F23): a custodian's row selected on its raised ground, another row hovered.
      name: 'Drones list: a row selected, one hovered',
      // It checked 73 when added (M1.5b Task 5): the floor is ten under, as a new scene's is. The rows scrolled out of the
      // list's view are those axe leaves unread.
      floor: 63,
      within: '.list-slot',
      reads: 'list-slot',
      show: async () => {
        await page.getByRole('button', { name: 'Drones', exact: true }).click();
        const slot = page.getByTestId('list-slot');
        await expect(slot).toHaveAttribute('data-panel', 'drones');
        await page.evaluate((drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.select({ kind: 'drone', id: s.curr!.links[drone] });
        }, LINK.drone);
        await expect(slot.locator('.list-row[aria-selected="true"]')).toHaveCount(1);
        await slot.locator('.list-row[aria-selected="false"]').first().hover();
      },
      done: () => page.mouse.move(800, 890),
    },
    {
      // The Areas list: each area's swatch, name, rank and the drones inside.
      name: 'Areas list',
      // It checked 20 when added (M1.5b Task 5): the floor is ten under, as a new scene's is.
      floor: 10,
      within: '.list-slot',
      reads: 'list-slot',
      show: async () => {
        await page.getByRole('button', { name: 'Areas', exact: true }).click();
        await expect(page.getByTestId('list-slot').locator('.list-row .aside').first()).toHaveText(/^\d+ inside$/);
      },
      // The Tracks list again, as the scenes after this one were written for.
      done: async () => {
        await page.getByRole('button', { name: 'Tracks', exact: true }).click();
        await expect(page.getByTestId('list-slot')).toHaveAttribute('data-panel', 'tracks');
      },
    },
    {
      name: 'truth',
      floor: 31,
      show: async () => {
        await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().setLens('truth'));
        await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
      },
    },
    {
      // The Keys button at the tool rail's foot (OD42 3), focused: an icon, so the contrast rule reads no words of its own;
      // axe's structure rules read it, its name among them.
      name: "Keys at the rail's foot",
      floor: 11,
      show: async () => {
        await page.locator('.tool-rail .rail-foot').focus();
        await expect(page.getByRole('navigation', { name: 'Tools' }).getByRole('button', { name: 'Keys', exact: true })).toBeFocused();
      },
      structure: { within: '.tool-rail .rail-foot', rules: ['button-name', 'aria-allowed-attr'] },
    },
    {
      name: 'keys list',
      floor: 56,
      show: async () => {
        await page.keyboard.press('?');
        await expect(page.getByTestId('keys')).toBeVisible();
      },
    },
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
      // It checked 42 when added (M1.5a): the floor is ten under, as a new scene's is.
      floor: 32,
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
    {
      // View as on a drone's card (design §5): its own record, its Footprint `aria-disabled` rather than disabled, so a focus
      // on it stays (the final review's I-1), still shown muted, its pressed and disabled states valid ARIA. The scene before
      // left the laptop's viewport, so this one sets its own state, checked within the card.
      name: "View as: a drone card, Footprint aria-disabled",
      // It checked 40 when added (the final review's fix round): the floor is ten under, as a new scene's is.
      floor: 30,
      within: '[data-testid="panel"]',
      reads: 'panel-lens',
      structure: { within: '[data-testid="panel"] .card-actions', rules: ['button-name', 'aria-allowed-attr', 'aria-valid-attr-value'] },
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.evaluate(async (drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          await s.seek(4200);
          s.select({ kind: 'drone', id: s.curr!.links[drone] });
          s.setLens('view');
        }, LINK.drone);
        await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view');
        await expect(panel).toHaveAttribute('data-slot', 'right');
        await expect(page.getByTestId('show-footprint')).toHaveAttribute('aria-disabled', 'true', { timeout: 20_000 });
      },
    },
    {
      // View as (design §5, F37; M1.5b Task 7): a track card is the viewed drone's own record, under its muted caption,
      // its action the quiet Operator picture button. The scene before left the laptop's viewport and a replay at 1,800, so
      // this one sets its own state (pre-flight M13), checked within the card.
      name: "View as: a track card, the drone's own record",
      // It checked 22 when added (M1.5b Task 12): the floor is ten under, as a new scene's is.
      floor: 12,
      within: '[data-testid="panel"]',
      reads: 'panel-lens',
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.evaluate(async (drone) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          await s.seek(4200);
          s.select({ kind: 'drone', id: s.curr!.links[drone] });
          s.setLens('view');
        }, LINK.drone);
        await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'view');
        // The card back at the right, the list in its slot: the Tracks list, which the rail opens if another shows (a press
        // on the open list's own button would close it).
        await expect(panel).toHaveAttribute('data-slot', 'right');
        const slot = page.getByTestId('list-slot');
        if ((await slot.count()) === 0 || (await slot.getAttribute('data-panel')) !== 'tracks') await page.getByRole('button', { name: 'Tracks', exact: true }).click();
        await expect(slot).toHaveAttribute('data-panel', 'tracks');
        const own = slot.locator('button.list-row').first();
        await expect(own).toBeVisible({ timeout: 20_000 });
        await own.click();
        await expect(page.getByTestId('panel-lens')).toHaveText(/^D\d+'s own record$/, { timeout: 20_000 });
        await expect(page.getByTestId('operator-picture')).toBeVisible();
      },
    },
    {
      // The Layers panel in Truth (design §4.11, M1.5c Task 13): the legend's rows with their swatches and captions, the
      // Truth group that only Truth shows, the glossary and the sources, checked within the panel. The scene before left
      // View as on a drone, so this one sets its own state: Truth, nothing selected, the panel opened from the rail.
      name: 'Layers panel in Truth',
      // It checked 29 when added (M1.5c Task 16): the floor is ten under, as a new scene's is.
      floor: 19,
      within: '[data-testid="layers-panel"]',
      reads: 'layers-panel',
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.evaluate(() => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.select(null);
          s.setLens('truth');
        });
        await expect(page.getByTestId('lens-tag')).toHaveAttribute('data-lens', 'truth');
        if ((await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().listPanel)) !== 'layers') await page.locator('.tool-rail button[data-panel="layers"]').click();
        await expect(page.getByTestId('layers-panel')).toHaveAttribute('data-lens', 'truth');
      },
    },
    {
      // Imagery (design §4.4 F14; notes §9 item 5): the operator picture over the drape, the MGRS grid on (D3) with its
      // figures shown, the Layers panel open with Imagery pressed and the grid's row checked, checked over the whole page:
      // the grid's figures over the canvas, out of the accessibility tree but still text on the screen, come back unread
      // (the contrast rule reads what is seen), as every label there does. It rides on the scene before,
      // Valley Watch at 1600 × 900 with the Layers panel open, at `open`'s tick: a page of its own at the captures' T+05:10
      // would add a fresh load and seek, about as long as `open`'s 8.0–8.3 s here (× 5.5 on CI), for the same strip,
      // timeline and panel.
      // `B` asks for the drape as an operator does; `B` again and the grid off after, as the scenes after were written for.
      name: 'Imagery, Layers open, the grid on',
      // It checked 44 when added (M1.5d Task 5): the floor is ten under, as a new scene's is.
      floor: 34,
      reads: 'layers-panel',
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.evaluate(() => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.setLens('picture');
          if (!s.layers.grid) s.toggleLayer('grid');
        });
        await page.keyboard.press('b');
        await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinSceneStats.imageryOn), { timeout: 20_000 }).toBe(1);
        // The grid's figures on the page for axe to meet, by their keys' exact span (a key prefix would take tracks' too).
        await expect
          .poll(
            () =>
              page.evaluate(
                ({ start, span }) => [...document.querySelectorAll<HTMLElement>('.label:not([hidden])')].filter((el) => Number(el.dataset.key) >= start && Number(el.dataset.key) < start + span).length,
                { start: KEY.grid, span: KEY_SPAN },
              ),
            { timeout: 20_000 },
          )
          .toBeGreaterThan(0);
        const layers = page.getByTestId('layers-panel');
        await expect(layers).toHaveAttribute('data-lens', 'picture');
        await expect(layers.getByRole('group', { name: 'Basemap' }).getByRole('button', { name: 'Imagery' })).toHaveAttribute('aria-pressed', 'true');
        await expect(layers.getByRole('checkbox', { name: 'Show MGRS grid' })).toBeChecked();
      },
      done: async () => {
        await page.keyboard.press('b');
        await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().toggleLayer('grid'));
        const layers = page.getByTestId('layers-panel');
        await expect(layers.getByRole('group', { name: 'Basemap' }).getByRole('button', { name: 'Relief' })).toHaveAttribute('aria-pressed', 'true');
        await expect(layers.getByRole('checkbox', { name: 'Show MGRS grid' })).not.toBeChecked();
      },
    },
    {
      // The Orders panel (design §4.10, F30; M1.5c Task 9): a watch area the station applied, AT STATION, and an input the
      // engine refused, REFUSED with its reason in the operator's words, checked within the panel. It sets its own state:
      // the operator picture, nothing selected, both inputs sent paused at T+07:00 and played until neither pends.
      name: 'Orders panel: a watch area at the station, a refused input',
      // It checked 9 when added (M1.5c Task 16), where ten under reads nothing: 5, as the replay chip's 9 has, still asks
      // for a card's words beyond the panel's head.
      floor: 5,
      within: '[data-testid="orders-panel"]',
      reads: 'orders-panel',
      show: async () => {
        const area = watchAreaInput('Station watch', [{ e: 4700, n: 5300 }, { e: 5500, n: 5300 }, { e: 5500, n: 6000 }, { e: 4700, n: 6000 }], 2);
        const line = watchAreaInput('Line', [{ e: 1000, n: 1000 }, { e: 1600, n: 1000 }], 2);
        await page.evaluate(
          async ({ area, line }) => {
            const s = (window as unknown as Win).__skeinStore.getState();
            s.setLens('picture');
            s.pause();
            await s.seek(4200);
            await s.sendInput(area);
            await s.sendInput(line);
            s.play();
          },
          { area, line },
        );
        await expect.poll(() => page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pending.length), { timeout: 20_000 }).toBe(0);
        await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().pause());
        if ((await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().listPanel)) !== 'orders') await page.locator('.tool-rail button[data-panel="orders"]').click();
        const chips = page.getByTestId('orders-panel').getByTestId('order-chip');
        await expect(chips).toHaveText(['REFUSED', 'AT STATION'], { timeout: 20_000 });
      },
    },
    {
      // The red toast (design §4.9, notes §3.2; M1.5c Task 8): a loss raised through the store as the watcher raises one,
      // its entry acknowledged by `key@onset`, held up past its 8 s while axe reads it (its closing call swallowed, as the
      // smoke tests hold it), then let go and closed. Checked within the toast.
      name: 'red toast',
      // It checked 1 when added (M1.5c Task 16): its words are its one text, its two buttons icons. Ten under would read
      // nothing, so the floor is that one (and `reads` asks for the toast itself).
      floor: 1,
      within: '[data-testid="alert-toast"]',
      reads: 'alert-toast',
      show: async () => {
        await page.evaluate(() => {
          const w = window as unknown as Win;
          const show = w.__skeinStore.getState().showAlertToast;
          w.__skeinShowAlertToast = show as (t: unknown) => void;
          w.__skeinStore.setState({ showAlertToast: (t: Parameters<typeof show>[0]) => (t === null ? undefined : show(t)) });
          show({ entries: [{ ackKey: 'lost:1:1@1', key: 'lost:1:1', number: 1, track: { origin: 1, seq: 1 }, e: 0, n: 0 }], onset: 1 });
        });
        await expect(page.getByTestId('alert-toast')).toBeVisible();
      },
      done: async () => {
        await page.evaluate(() => {
          const w = window as unknown as Win;
          w.__skeinStore.setState({ showAlertToast: w.__skeinShowAlertToast });
          w.__skeinStore.getState().showAlertToast(null);
        });
        await expect(page.getByTestId('alert-toast')).toHaveCount(0);
      },
    },
    {
      // The Alerts panel (design §4.9; M1.5c Tasks 6–8): an active loss, the bell red; an unheld entry acknowledged with
      // its own control, its icon hollow and its words muted; T001's staleness cleared; checked within the panel
      // (`ALERTS_SCENE`). A page of its own, at its tick, paused.
      name: 'Alerts panel: an active loss, an acknowledged entry, a cleared one',
      // It checked 32 when added (M1.5c Task 16): the floor is ten under, as a new scene's is.
      floor: 22,
      within: '[data-testid="alerts-panel"]',
      reads: 'alerts-panel',
      show: async () => {
        await page.setViewportSize({ width: 1600, height: 900 });
        await page.goto(ALERTS_SCENE.url);
        await page.waitForFunction(() => (window as unknown as Win).__skeinStore.getState().session !== null);
        await page.evaluate(async (tick) => {
          const s = (window as unknown as Win).__skeinStore.getState();
          s.pause();
          await s.seek(tick);
        }, ALERTS_SCENE.tick);
        await page.waitForFunction((tick) => (window as unknown as Win).__skeinStore.getState().landed === tick, ALERTS_SCENE.tick, { timeout: 20_000 });
        await page.keyboard.press('n');
        const row = (key: string) => page.getByTestId('alerts-panel').locator(`[data-testid="alert-row"][data-key="${key}"]`);
        await expect(row('lost:4:2604')).toHaveAttribute('data-state', 'active', { timeout: 20_000 });
        await expect(page.getByTestId('bell')).toHaveClass(/\balert\b/);
        await row('custody:5:2795').locator('[data-role="ack"]').click();
        await expect(row('custody:5:2795')).toHaveAttribute('data-state', 'acknowledged');
        await expect(row('stale:1:2458')).toHaveAttribute('data-state', 'cleared');
      },
    },
    {
      // The laptop's card in the slot again (design §3.2), the Alerts panel the one it replaced: below 1500 px a drone's
      // card takes the slot from the Alerts panel, with a back control naming it, checked within the card; back brings the
      // panel back.
      name: 'laptop, card in the slot the Alerts panel held',
      // It checked 34 when added (M1.5c Task 16): the floor is ten under, as a new scene's is.
      floor: 24,
      within: '[data-testid="panel"]',
      reads: 'panel',
      show: async () => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.evaluate(() => (window as unknown as Win).__skeinStore.getState().select({ kind: 'drone', id: 1 }));
        await expect(panel).toHaveAttribute('data-selected', 'drone:1');
        await expect(panel).toHaveAttribute('data-slot', 'slot');
        await expect(page.getByTestId('alerts-panel')).toHaveCount(0);
        await expect(page.getByTestId('back')).toHaveAttribute('aria-label', 'Back to Alerts');
        await expect(page.getByTestId('reason')).toBeVisible();
      },
      done: async () => {
        await page.getByTestId('back').click();
        await expect(page.getByTestId('alerts-panel')).toBeVisible();
      },
    },
  ];
  const failures: string[] = [];
  let mutedChecked = 0;
  /**
   * Elements some scene must read, which no scene's `reads` names by a test id alone: the live Go to row shares `grid-goto`
   * with the refused words (M1.5d Task 12a; the readability audit's D7, where no state read the button).
   */
  const mustRead = ['button.grid-goto'];
  const readOnce = new Set<string>();
  for (const { name, show, floor, within, reads, done, structure } of scenes) {
    await show();
    // Then the paint that shows it: axe reads the page on screen.
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve))));
    const axe = new AxeBuilder({ page }).withRules(['color-contrast']);
    const r = await (within ? axe.include(within) : axe).analyze();
    const checked = r.passes.reduce((n, p) => n + p.nodes.length, 0);
    // Axe reports the element that holds the text: the region itself, or the words' own element in it (the notice line keys
    // each notice's words, so the same words again are read again).
    const targets = r.passes.flatMap((p) => p.nodes.map((n) => String(n.target[0])));
    const reached = (selector: string) => page.evaluate(({ targets, selector }) => targets.some((t) => (document.querySelector(t)?.closest(selector) ?? null) !== null), { targets, selector });
    if (reads) expect(await reached(`[data-testid="${reads}"]`), `${name}: ${reads} checked`).toBe(true);
    for (const selector of mustRead) if (await reached(selector)) readOnce.add(selector);
    const unread = r.incomplete.reduce((n, p) => n + p.nodes.length, 0);
    const muted = await mutedText(page, within);
    mutedChecked += muted.checked;
    console.log(JSON.stringify({ scene: name, checked, unread, violations: r.violations.reduce((n, v) => n + v.nodes.length, 0), muted: muted.checked }));
    // The check reads real text in every scene: the HUD, the timeline and, when open, the panel and the keys list.
    expect(checked, name).toBeGreaterThanOrEqual(floor);
    for (const v of r.violations) for (const n of v.nodes) failures.push(`${name}: ${n.target.join(' ')}: ${n.failureSummary ?? ''}`);
    for (const b of muted.below) failures.push(`${name}: muted text under 6:1: ${b}`);
    if (structure) {
      const st = await new AxeBuilder({ page }).include(structure.within).withRules(structure.rules).analyze();
      const read = structure.rules.filter((rule) => st.passes.some((p) => p.id === rule && p.nodes.length > 0) || st.violations.some((v) => v.id === rule));
      console.log(JSON.stringify({ scene: name, structure: read, violations: st.violations.reduce((n, v) => n + v.nodes.length, 0) }));
      expect(read, `${name}: every structure rule read a node`).toEqual(structure.rules);
      for (const v of st.violations) for (const n of v.nodes) failures.push(`${name}: ${v.id}: ${n.target.join(' ')}: ${n.failureSummary ?? ''}`);
    }
    await done?.();
  }
  // The muted check read words in the scenes (the strip's exercise, DTG, rate and chip are muted in every page scene).
  expect(mutedChecked).toBeGreaterThan(scenes.length);
  expect(mustRead.filter((s) => !readOnce.has(s)), 'read in some scene').toEqual([]);
  expect(failures).toEqual([]);
});
