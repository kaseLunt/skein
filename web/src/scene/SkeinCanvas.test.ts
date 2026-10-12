import { type ReconcilerRoot, type RootState, _roots, createRoot, extend, useThree } from '@react-three/fiber';
import { readFileSync } from 'node:fs';
import { Component, type ComponentProps, type ReactNode, Suspense, act, createElement as h, use, useLayoutEffect } from 'react';
import ts from 'typescript';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { SkeinCanvas } from './SkeinCanvas';

/*
 * The scene's own canvas (Task 7a) does around its root what r3f's `Canvas` does, less the whole-namespace catalogue. The
 * suite has no DOM, so `SkeinCanvas` is mounted where it can be: in an r3f root standing for the page, whose reconciler
 * builds `<div>` and `<canvas>` from the stand-ins below. Its own root is a real r3f root on the canvas stand-in, drawn
 * by a stand-in renderer (three's needs WebGL). The page's paint is played by hand: `requestAnimationFrame` queues its
 * callbacks until `paint()` runs them, and the tasks they queue are fake timers.
 *
 * What this cannot see (the review's M-5), left to the smoke suite and the §8.2 probe:
 * - react-dom's own order of commit, effects and paint (here `act` flushes them all), so when the scene is built relative
 *   to the browser's real first paint is measured by the probe, not here; this suite pins the order of the tasks;
 * - styles: the stand-ins take `style` and `className` without effect (no `display: block`, no `pointer-events`);
 * - the device pixel ratio of a real screen, and real WebGL;
 * - and an r3f upgrade could break this suite (it leans on `_roots`, and on r3f building any registered class for a
 *   lowercase tag) without breaking the app, or change r3f's own `Canvas` without this suite noticing: the version
 *   tripwire below makes an upgrade a deliberate re-check.
 */

/** The box a `<div>` reports when it is made (none, unless a test says). */
let boxAtMount = { width: 0, height: 0, top: 0, left: 0 };
/** What happened, in order: each measure of a box, and what the tests add (the probe's first-frame stamp). */
const log: string[] = [];
/** A `<div>`: the box it reports, and the listeners on it (r3f's pointer events). */
class Div {
  className?: string;
  rect = { ...boxAtMount };
  listeners = new Set<string>();
  getBoundingClientRect() {
    log.push('measure');
    return { ...this.rect, right: this.rect.left + this.rect.width, bottom: this.rect.top + this.rect.height, x: this.rect.left, y: this.rect.top };
  }
  addEventListener(name: string) {
    this.listeners.add(name);
  }
  removeEventListener(name: string) {
    this.listeners.delete(name);
  }
}
/** A `<canvas>`: the key of the canvas's root. */
class CanvasElement {}
const divs: Div[] = [];
const canvases: CanvasElement[] = [];
extend({
  Div: class extends Div {
    constructor() {
      super();
      divs.push(this);
    }
  },
  Canvas: class extends CanvasElement {
    constructor() {
      super();
      canvases.push(this);
    }
  },
});

/** The resize observers made, each with what it watches. */
const observers: { notify: () => void; watched: unknown[] }[] = [];
class Observer {
  entry: { notify: () => void; watched: unknown[] };
  constructor(notify: () => void) {
    this.entry = { notify, watched: [] };
    observers.push(this.entry);
  }
  observe(target: unknown) {
    this.entry.watched.push(target);
  }
  disconnect() {
    this.entry.watched = [];
  }
}
/** The callbacks waiting for the next frame (`requestAnimationFrame`), r3f's render loop among them once it runs. */
let frames: (FrameRequestCallback | null)[] = [];
/** Draws nothing; r3f reads `render` to tell a renderer from its parameters. */
const renderer = () => ({ render() {}, setSize() {}, setPixelRatio() {}, domElement: {} });

/** The page's error boundary: what the canvas raises into the page. */
class Page extends Component<{ children?: ReactNode; caught: unknown[] }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.caught.push(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
/** The page's suspense fallback, which says while it shows. */
function Waiting({ shown }: { shown: { now: boolean } }) {
  useLayoutEffect(() => {
    shown.now = true;
    return () => void (shown.now = false);
  }, [shown]);
  return null;
}

let page: ReconcilerRoot<HTMLCanvasElement>;
type Gl = ComponentProps<typeof SkeinCanvas>['gl'];
type Options = { gl?: Gl; caught?: unknown[]; shown?: { now: boolean } };
/** The page: the canvas with Scene's settings, under a boundary (`caught` collects what reaches it) and a `Suspense`. */
const tree = (children: ReactNode, { gl = renderer() as Gl, caught = [], shown = { now: false } }: Options = {}) =>
  h(Page, { caught }, h(Suspense, { fallback: h(Waiting, { shown }) }, h(SkeinCanvas, { className: 'scene', frameloop: 'demand', dpr: [1, 2], gl, flat: true, children })));
/** Mounts the page. */
async function mount(children: ReactNode, options: Options = {}) {
  await act(async () => {
    // A key of its own each time: the last test's page may still be tearing down.
    page = createRoot({} as HTMLCanvasElement);
    await page.configure({ gl: renderer(), frameloop: 'never', size: { width: 1, height: 1, top: 0, left: 0 } });
    page.render(tree(children, options));
  });
}
/** The frame's callbacks run (the browser then paints). */
const frame = () => {
  for (const callback of frames.splice(0)) callback?.(0);
};
/** The page paints: the frame's callbacks, then every task they queued and the tasks those queued, and React's work. */
async function paint() {
  await act(async () => {
    frame();
    vi.runAllTimers();
  });
}
/** The inner box takes `rect`, and the page paints: a first paint measures it, as the observer does after. */
async function show(rect: { width: number; height: number; top: number; left: number }) {
  inner().rect = rect;
  if (observers.length === 0) await paint();
  else await act(async () => observers[0].notify());
}
const outer = () => divs.find((d) => d.className === 'scene')!;
const inner = () => divs.find((d) => d.className !== 'scene')!;
/** The canvas's own root, if it has one. */
const canvasRoot = () => [..._roots].find(([key]) => key === (canvases.at(-1) as unknown))?.[1];
const state = (): RootState => canvasRoot()!.store.getState();
const BOX = { width: 800, height: 600, top: 0, left: 0 };

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  divs.length = 0;
  canvases.length = 0;
  observers.length = 0;
  log.length = 0;
  frames = [];
  boxAtMount = { width: 0, height: 0, top: 0, left: 0 };
  vi.stubGlobal('ResizeObserver', Observer);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void (frames[id - 1] = null));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});
afterEach(async () => {
  await act(async () => page.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the scene's own canvas, around its root as r3f's Canvas (Task 7a)", () => {
  test("waits for a box with an area, then makes its root on its own canvas at the box's size, with the scene's settings", async () => {
    const seen: number[] = [];
    function Child() {
      seen.push(useThree((s) => s.size.width));
      return null;
    }
    await mount(h(Child));
    expect(canvases).toHaveLength(1);
    await paint();
    expect(canvasRoot(), 'no root while the box has no area').toBeUndefined();
    expect(seen).toEqual([]);
    // The inner box is the one measured, and the one watched.
    expect(observers.map((o) => o.watched)).toEqual([[inner()]]);
    await show({ width: 800, height: 600, top: 40, left: 56 });
    expect(state().size).toEqual({ width: 800, height: 600, top: 40, left: 56 });
    expect([state().frameloop, state().flat]).toEqual(['demand', true]);
    expect(seen.at(-1)).toBe(800);
  });

  test("builds nothing before the page has painted: it measures its box in a task after the first paint, behind the tasks that paint's frame queued, so the chrome and the first engine frame paint first and the probe's first-frame stamp runs before the build (Task 7a review I-2)", async () => {
    boxAtMount = BOX;
    await mount(null);
    // Not in the commit that mounts the stage.
    expect([canvasRoot(), log]).toEqual([undefined, []]);
    // The probe's first-frame stamp: a task queued by a callback of the same frame, after the canvas's (`noteFirstFrame`).
    requestAnimationFrame(() => setTimeout(() => log.push('stamp')));
    // Not in the frame's callbacks either, which run before the paint.
    await act(async () => frame());
    expect([canvasRoot(), log]).toEqual([undefined, []]);
    // The tasks the frame queued: the canvas's first, which only queues the next; then the stamp.
    await act(async () => vi.runOnlyPendingTimers());
    expect([canvasRoot(), log]).toEqual([undefined, ['stamp']]);
    // Then the box is measured, the root made and the scene built.
    await act(async () => vi.runOnlyPendingTimers());
    expect(log).toEqual(['stamp', 'measure']);
    expect(state().size).toEqual(BOX);
  });

  test.each([
    ['before the frame', 0],
    ['between the frame and its first task', 1],
    ['between its two tasks', 2],
  ])('unmounted %s, it measures nothing and makes no root (StrictMode’s first, discarded mount; a stage gone at once)', async (_when, steps) => {
    boxAtMount = BOX;
    await mount(null);
    if (steps >= 1) await act(async () => frame());
    if (steps >= 2) await act(async () => vi.runOnlyPendingTimers());
    await act(async () => page.render(null));
    await paint();
    expect([canvasRoot(), log, observers]).toEqual([undefined, [], []]);
  });

  test('follows its box: a resize sizes the root', async () => {
    await mount(null);
    await show({ width: 800, height: 600, top: 40, left: 0 });
    await show({ width: 1280, height: 520, top: 40, left: 0 });
    expect(state().size).toEqual({ width: 1280, height: 520, top: 40, left: 0 });
  });

  test.each([
    [2, 2],
    [3, 2],
  ])("draws at the screen's pixel ratio within Scene's [1, 2]: a ×%i screen draws at ×%i (Task 7a review M-3)", async (screen, drawn) => {
    vi.stubGlobal('window', { devicePixelRatio: screen });
    await mount(null);
    await show(BOX);
    expect(state().viewport.dpr).toBe(drawn);
  });

  test('renders what the scene renders next into its root, after every render (a re-rendered Scene, a hot update)', async () => {
    const seen: string[] = [];
    function Child({ name }: { name: string }) {
      seen.push(name);
      return null;
    }
    await mount(h(Child, { name: 'first' }));
    await show(BOX);
    await act(async () => page.render(tree(h(Child, { name: 'next' }))));
    // The same canvas, its root rendered again.
    expect(canvases).toHaveLength(1);
    expect(seen.at(-1)).toBe('next');
  });

  test("connects r3f's pointer events to its outer box, as r3f's Canvas does with no event source", async () => {
    await mount(null);
    await show(BOX);
    expect(state().events.connected).toBe(outer());
    expect([...outer().listeners]).toEqual(expect.arrayContaining(['pointerdown', 'pointermove', 'pointerup', 'click', 'wheel']));
  });

  test("raises a render error in the scene into the page's tree, as r3f's Canvas does", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const boom = new Error('a layer failed');
    function Broken(): null {
      throw boom;
    }
    const caught: unknown[] = [];
    await mount(h(Broken), { caught });
    await show(BOX);
    expect(caught).toEqual([boom]);
  });

  test("raises a renderer that cannot start into the page's tree (here three's, with no WebGL)", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const caught: unknown[] = [];
    await mount(null, { gl: { antialias: true, alpha: true }, caught });
    await show(BOX);
    expect(caught).toHaveLength(1);
    expect(caught[0]).toBeInstanceOf(Error);
  });

  test("suspends in the page's tree while a loader in the scene suspends, and shows the scene once it loads", async () => {
    let load = () => {};
    const loading = new Promise<void>((resolve) => (load = resolve));
    const seen: string[] = [];
    function Loader() {
      use(loading);
      seen.push('loaded');
      return null;
    }
    const shown = { now: false };
    await mount(h(Loader), { shown });
    await show(BOX);
    expect([shown.now, seen]).toEqual([true, []]);
    await act(async () => load());
    expect([shown.now, seen.includes('loaded')]).toEqual([false, true]);
  });

  test("runs the scene under StrictMode, as r3f's bridge carries it from the page (main.tsx): in development, each render twice", async () => {
    let renders = 0;
    function Child() {
      renders++;
      return null;
    }
    await mount(h(Child));
    await show(BOX);
    expect(renders).toBe(2);
  });

  test('unmounted (when an error replaces the app, or on a hot update), it tears its root down and lets go of the box', async () => {
    await mount(null);
    await show(BOX);
    expect(canvasRoot()).toBeDefined();
    await act(async () => page.render(null));
    expect(canvasRoot()).toBeUndefined();
    expect(outer().listeners.size).toBe(0);
    expect(observers[0].watched).toEqual([]);
  });
});

describe('what the canvas is pinned to', () => {
  test("Scene renders the canvas with the settings the picture and the pacing were measured with (frameloop, dpr, gl, flat, the .scene class the stylesheet and the tests select)", () => {
    const file = ts.createSourceFile('Scene.tsx', readFileSync(new URL('./Scene.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const tags: ts.JsxOpeningElement[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isJsxOpeningElement(n) && n.tagName.getText() === 'SkeinCanvas') tags.push(n);
      ts.forEachChild(n, visit);
    };
    visit(file);
    expect(tags).toHaveLength(1);
    const settings = Object.fromEntries(tags[0].attributes.properties.map((a) => [a.name?.getText(), ts.isJsxAttribute(a) ? (a.initializer?.getText() ?? true) : a.getText()]));
    expect(settings).toEqual({ className: '"scene"', frameloop: '"demand"', dpr: '{[1, 2]}', gl: '{{ antialias: true, alpha: true }}', flat: true });
  });

  test("r3f is a version SkeinCanvas was checked against: before an upgrade, diff its Canvas (dist/react-three-fiber.esm.js) against SkeinCanvas.tsx (9.8.1 already changed Canvas's teardown)", () => {
    const { version } = JSON.parse(readFileSync(new URL('../../node_modules/@react-three/fiber/package.json', import.meta.url), 'utf8')) as { version: string };
    expect(['9.8.0'], `@react-three/fiber ${version} is not one SkeinCanvas mirrors`).toContain(version);
  });
});
