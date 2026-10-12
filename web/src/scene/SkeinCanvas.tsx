import { type ReconcilerRoot, type RenderProps, type Renderer, createRoot, events, extend, unmountComponentAtNode } from '@react-three/fiber';
import { Component, type ReactNode, StrictMode, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Group, InstancedMesh, Mesh, type WebGLRendererParameters } from 'three';

// The three.js classes the scene writes as JSX (`<group>`, `<instancedMesh>`, `<mesh>`; `<primitive>` takes an object of
// its own), and no other. r3f's own `Canvas` registers the whole THREE namespace (`extend(THREE)`), which keeps all of
// three's core in the bundle (Task 7a: 53 KB of gzip). A tag not registered here throws when the scene mounts, in dev as
// in the built app: `threeIntrinsics.test.ts` reads this call and fails first.
extend({ Group, InstancedMesh, Mesh });

type Size = { width: number; height: number; top: number; left: number };
type Props = Pick<RenderProps<HTMLCanvasElement>, 'frameloop' | 'dpr' | 'flat'> & {
  className?: string;
  /** The renderer's parameters, or a renderer: never a factory, so the root configures at once (r3f's `Canvas` waits on an async one). */
  gl?: WebGLRendererParameters | Renderer;
  children: ReactNode;
};

/**
 * The scene's canvas: r3f 9.8.0's `Canvas` on r3f's public API, less its catalogue of all of three (above), its measuring
 * hook and its context bridge (the scene reads no React context). What it keeps, as r3f's `Canvas` does it:
 * - its root on its own `<canvas>`, made once the box it fills has an area, sized to that box and resized with it (a
 *   `ResizeObserver` on the box, where r3f's hook also tracks scrolling: nothing reads the root's `top` or `left`). The
 *   box is first measured after the page has painted with the stage in it: building the scene (the renderer and every
 *   layer) is the start's longest task, and the chrome and the first engine frame paint before it, as with r3f's hook,
 *   which waited 50 ms for the observer (Task 7a review I-2);
 * - r3f's pointer events, connected to the outer box (the map's own input is on the stage: `Scene.tsx`);
 * - the scene under `StrictMode`, as r3f's bridge carries it from the page (`main.tsx`), and in a boundary and a
 *   `Suspense`: a render error, or a loader that suspends, is raised in the page's tree, where this component throws it;
 * - its root torn down when it unmounts.
 * The two boxes and the canvas, with their inline styles, are r3f's, so `.scene` and `.scene canvas` select as before.
 */
export function SkeinCanvas({ children, className, ...config }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<ReconcilerRoot<HTMLCanvasElement> | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  // What the scene's tree raises: a promise that never settles while it suspends, and a failure (named apart from the
  // store's quiet `error`, which no scene file names: pace.test.ts).
  const [block, setBlock] = useState<Promise<never> | false>(false);
  const [failure, setFailure] = useState<unknown>(false);

  // The box, measured and watched from a task after the next paint (the frame's callback runs before it), and behind the
  // tasks that frame's callbacks queued: the probe's first-frame stamp is one (`noteFirstFrame`), and the first engine
  // frame arrives with the stage. Not in this effect, which React may run before that paint: the store mounts the stage.
  useEffect(() => {
    const el = box.current!;
    const measure = () => {
      const { width, height, top, left } = el.getBoundingClientRect();
      setSize((s) => (s && s.width === width && s.height === height && s.top === top && s.left === left ? s : { width, height, top, left }));
    };
    let observer: ResizeObserver | undefined;
    let task: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      task = setTimeout(() => {
        task = setTimeout(() => {
          measure();
          observer = new ResizeObserver(measure);
          observer.observe(el);
        });
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(task);
      observer?.disconnect();
    };
  }, []);

  // After every render, as r3f's: the settings and the size reach the root, and the scene is rendered into it.
  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c || !size || size.width === 0 || size.height === 0) return;
    const r = (root.current ??= createRoot(c));
    r.configure({ ...config, events, size, onCreated: (state) => state.events.connect?.(outer.current!) }).catch((e: unknown) => setFailure(() => e));
    if (r.ready.status === 'fulfilled')
      r.render(
        <StrictMode>
          <Caught onError={(e) => setFailure(() => e)}>
            <Suspense fallback={<Block onBlock={setBlock} />}>{children}</Suspense>
          </Caught>
        </StrictMode>,
      );
  });

  useEffect(() => {
    const c = canvas.current!;
    return () => unmountComponentAtNode(c);
  }, []);

  if (block) throw block;
  if (failure) throw failure;
  return (
    <div ref={outer} className={className} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', pointerEvents: 'auto' }}>
      <div ref={box} style={{ width: '100%', height: '100%' }}>
        <canvas ref={canvas} style={{ display: 'block' }} />
      </div>
    </div>
  );
}

/** Catches a render error in the scene's tree and hands it to the canvas, which raises it in the page's (r3f's `ErrorBoundary`). */
class Caught extends Component<{ onError: (thrown: unknown) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(thrown: unknown) {
    this.props.onError(thrown);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Shown while the scene's tree suspends: suspends the canvas in the page's tree until the scene resumes (r3f's `Block`). */
function Block({ onBlock }: { onBlock: (blocked: Promise<never> | false) => void }) {
  useLayoutEffect(() => {
    onBlock(new Promise<never>(() => {}));
    return () => onBlock(false);
  }, [onBlock]);
  return null;
}
