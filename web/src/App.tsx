import { type CSSProperties, Suspense, lazy, useEffect, useLayoutEffect, useState } from 'react';
import { noteFirstFrame, probeRequested } from './probe/observe';
import { Scene } from './scene/Scene';
import { applyBranch, useStore } from './state/store';
import type { LoadStage } from './transport/types';
import { workerOptions } from './transport/workerOptions';
import { WorkerTransport } from './transport/workerTransport';
import { Banner } from './ui/Banner';
import { Hud } from './ui/Hud';
import { KeysOverlay, Loading, Toast } from './ui/Overlays';
import { Panel } from './ui/Panel';
import { Timeline } from './ui/Timeline';
import { ToolRail } from './ui/ToolRail';
import { useShortcuts } from './ui/keys';
import { frameLayout, frameVars, publishStage, useViewport } from './ui/layout';

export const DEFAULT_SCENARIO = '/valley-watch.json';

/** The §8.2 probe, loaded only when the URL asks for it (`?probe=1`). */
const ProbePanel = lazy(() => import('./probe/ProbePanel'));

function startParams(): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(window.location.search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

export function App() {
  const session = useStore((s) => s.session);
  const error = useStore((s) => s.error);
  const [stage, setStage] = useState<LoadStage | null>(null);
  const [probe] = useState(() => probeRequested(window.location.search));
  const selected = useStore((s) => s.selection !== null);
  const { width, height } = useViewport();
  // The frame (design §3): the list slot opens with M1.5b's lists; the card with a selection.
  const layout = frameLayout(width, height, { list: false, card: selected });
  const v = layout.visible;
  useLayoutEffect(() => publishStage({ left: v.left, top: v.top, right: v.right, bottom: v.bottom }), [v.left, v.top, v.right, v.bottom]);
  const vars = frameVars(layout) as CSSProperties;
  useShortcuts();

  useEffect(() => {
    // React StrictMode mounts effects twice in development; results from a disposed transport
    // must not reach the store.
    let active = true;
    // `?lookahead=0` and `?snapshotBudget=<MiB>`, for tests and devices (`workerOptions`).
    const transport = WorkerTransport.create(workerOptions(window.location.search));
    const offFrame = transport.onFrame((f) => {
      useStore.getState().receiveFrame(f, performance.now());
      noteFirstFrame();
    });
    const offReset = transport.onEventsReset(applyBranch);
    const offError = transport.onError((m) => useStore.getState().setError(m));
    const offNotice = transport.onNotice((m) => useStore.getState().showToast(m));
    // The worker's look-ahead waits while the page is hidden, a tab opened in the background included.
    const onVisibility = () => transport.setHidden(document.visibilityState === 'hidden');
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    try {
      const { scenario, seed } = startParams();
      transport
        .start(scenario, seed, (st) => {
          if (active) setStage(st);
        })
        .then((s) => {
          if (!active) return;
          useStore.getState().setSession(transport, s);
          useStore.getState().play();
        })
        .catch((e: Error) => {
          if (active) useStore.getState().setError(e.message);
        });
    } catch (e) {
      useStore.getState().setError(e instanceof Error ? e.message : String(e));
    }
    return () => {
      active = false;
      offFrame();
      offReset();
      offError();
      offNotice();
      document.removeEventListener('visibilitychange', onVisibility);
      transport.dispose();
    };
  }, []);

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
