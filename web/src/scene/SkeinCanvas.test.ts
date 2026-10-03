import { type ReconcilerRoot, type RootState, _roots, createRoot, extend, useThree } from '@react-three/fiber';
import { Component, type ComponentProps, type ReactNode, Suspense, act, createElement as h, use, useLayoutEffect } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { SkeinCanvas } from './SkeinCanvas';

/*
 * The scene's own canvas (Task 7a) does around its root what r3f's `Canvas` does, less the whole-namespace catalogue. The
 * suite has no DOM, so `SkeinCanvas` is mounted where it can be: in an r3f root standing for the page, whose reconciler
 * builds `<div>` and `<canvas>` from the stand-ins below. Its own root is a real r3f root on the canvas stand-in, drawn
 * by a stand-in renderer (three's needs WebGL).
 */

/** The box a `<div>` reports when it is made (none, unless a test says). */
let boxAtMount = { width: 0, height: 0, top: 0, left: 0 };
/** A `<div>`: the box it reports, and the listeners on it (r3f's pointer events). */
class Div {
  className?: string;
  rect = { ...boxAtMount };
  listeners = new Set<string>();
  getBoundingClientRect() {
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
const outer = () => divs.find((d) => d.className === 'scene')!;
const inner = () => divs.find((d) => d.className !== 'scene')!;
/** The canvas's own root, if it has one. */
const canvasRoot = () => [..._roots].find(([key]) => key === (canvases.at(-1) as unknown))?.[1];
const state = (): RootState => canvasRoot()!.store.getState();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  divs.length = 0;
  canvases.length = 0;
  observers.length = 0;
  boxAtMount = { width: 0, height: 0, top: 0, left: 0 };
  vi.stubGlobal('ResizeObserver', Observer);
  // `frameloop="demand"` asks for a frame through it; the stand-in renderer would draw nothing anyway.
  vi.stubGlobal('requestAnimationFrame', () => 0);
});
afterEach(async () => {
  await act(async () => page.unmount());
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
    expect(canvasRoot(), 'no root while the box has no area').toBeUndefined();
    expect(seen).toEqual([]);
    // The inner box is the one measured, and the one watched.
    expect(observers.map((o) => o.watched)).toEqual([[inner()]]);
    inner().rect = { width: 800, height: 600, top: 40, left: 56 };
    await act(async () => observers[0].notify());
    expect(state().size).toEqual({ width: 800, height: 600, top: 40, left: 56 });
    expect([state().frameloop, state().flat]).toEqual(['demand', true]);
    expect(seen.at(-1)).toBe(800);
  });

  test('measures its box as it mounts: a box with an area has its root before the observer first reports (sized in the first paint)', async () => {
    boxAtMount = { width: 640, height: 480, top: 0, left: 0 };
    await mount(null);
    expect(state().size).toEqual({ width: 640, height: 480, top: 0, left: 0 });
  });

  test('follows its box: a resize sizes the root', async () => {
    await mount(null);
    inner().rect = { width: 800, height: 600, top: 40, left: 0 };
    await act(async () => observers[0].notify());
    inner().rect = { width: 1280, height: 520, top: 40, left: 0 };
    await act(async () => observers[0].notify());
    expect(state().size).toEqual({ width: 1280, height: 520, top: 40, left: 0 });
  });

  test('renders what the scene renders next into its root, after every render (a re-rendered Scene, a hot update)', async () => {
    const seen: string[] = [];
    function Child({ name }: { name: string }) {
      seen.push(name);
      return null;
    }
    await mount(h(Child, { name: 'first' }));
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
    await act(async () => page.render(tree(h(Child, { name: 'next' }))));
    // The same canvas, its root rendered again.
    expect(canvases).toHaveLength(1);
    expect(seen.at(-1)).toBe('next');
  });

  test("connects r3f's pointer events to its outer box, as r3f's Canvas does with no event source", async () => {
    await mount(null);
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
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
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
    expect(caught).toEqual([boom]);
  });

  test("raises a renderer that cannot start into the page's tree (here three's, with no WebGL)", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const caught: unknown[] = [];
    await mount(null, { gl: { antialias: true, alpha: true }, caught });
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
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
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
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
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
    expect(renders).toBe(2);
  });

  test('unmounted (when an error replaces the app, or on a hot update), it tears its root down and lets go of the box', async () => {
    await mount(null);
    inner().rect = { width: 800, height: 600, top: 0, left: 0 };
    await act(async () => observers[0].notify());
    expect(canvasRoot()).toBeDefined();
    await act(async () => page.render(null));
    expect(canvasRoot()).toBeUndefined();
    expect(outer().listeners.size).toBe(0);
    expect(observers[0].watched).toEqual([]);
  });
});
