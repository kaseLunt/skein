import { useEffect, useState } from 'react';
import { Scene } from './scene/Scene';
import { useStore } from './state/store';
import type { LoadStage } from './transport/types';
import { WorkerTransport } from './transport/workerTransport';
import { formatClock } from './ui/format';
import { Hud } from './ui/Hud';
import { KeysOverlay, Loading, Toast } from './ui/Overlays';
import { Panel } from './ui/Panel';
import { Timeline } from './ui/Timeline';
import { useShortcuts } from './ui/keys';

export const DEFAULT_SCENARIO = '/valley-watch.json';

function startParams(): { scenario: string; seed: bigint } {
  const q = new URLSearchParams(window.location.search);
  return { scenario: q.get('scenario') ?? DEFAULT_SCENARIO, seed: BigInt(q.get('seed') ?? '1') };
}

export function App() {
  const session = useStore((s) => s.session);
  const error = useStore((s) => s.error);
  const [stage, setStage] = useState<LoadStage | null>(null);
  useShortcuts();

  useEffect(() => {
    // React StrictMode mounts effects twice in development; results from a disposed transport
    // must not reach the store.
    let active = true;
    const transport = WorkerTransport.create();
    const offFrame = transport.onFrame((f) => useStore.getState().receiveFrame(f, performance.now()));
    const offReset = transport.onEventsReset((events, tick) => {
      const s = useStore.getState();
      s.resetEvents(events, tick);
      const at = formatClock(tick, s.session?.tickHz ?? 10);
      s.showToast(`Timeline branched at ${at}; the earlier future is discarded`);
    });
    const offError = transport.onError((m) => useStore.getState().setError(m));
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
      transport.dispose();
    };
  }, []);

  if (error) {
    return (
      <div className="error" role="alert">
        Could not start the simulation: {error}
      </div>
    );
  }
  if (!session) return <Loading stage={stage} />;
  return (
    <div className="app">
      <Hud />
      <main className="body">
        <Scene session={session} />
        <Panel />
      </main>
      <Timeline />
      <Toast />
      <KeysOverlay />
    </div>
  );
}
