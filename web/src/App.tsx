import { type CSSProperties, useEffect, useLayoutEffect, useState } from 'react';
import { noteFirstFrame } from './probe/observe';
import { Scene } from './scene/Scene';
import { replayInputs, startParams } from './startParams';
import { applyBranch, useStore } from './state/store';
import { useRadio } from './state/radio';
import type { LoadStage } from './transport/types';
import { workerOptions } from './transport/workerOptions';
import { WorkerTransport } from './transport/workerTransport';
import { Banner } from './ui/Banner';
import { Hud } from './ui/Hud';
import { ListSlot } from './ui/ListPanel';
import { KeysOverlay, Loading } from './ui/Overlays';
import { Panel } from './ui/Panel';
import { Timeline } from './ui/Timeline';
import { ToolRail } from './ui/ToolRail';
import { useShortcuts } from './ui/keys';
import { frameLayout, frameVars, publishStage, useViewport } from './ui/layout';

export function App() {
  const session = useStore((s) => s.session);
  const error = useStore((s) => s.error);
  const [stage, setStage] = useState<LoadStage | null>(null);
  const selected = useStore((s) => s.selection !== null);
  const listPanel = useStore((s) => s.listPanel);
  const { width, height } = useViewport();
  // The frame (design §3): the list slot open on Tracks by default, the card with a selection (in the slot below 1500 px).
  const layout = frameLayout(width, height, { list: listPanel !== null, card: selected });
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
    // The first frame is marked: the context ring waits for it, and the smoke test times the ring's fetch against it.
    let firstFrame = true;
    const offFrame = transport.onFrame((f) => {
      if(f.stats.ticksStepped===0)useRadio.setState({truth:null,stationDrone:null});
      useStore.getState().receiveFrame(f, performance.now());
      noteFirstFrame();
      if (firstFrame) {
        firstFrame = false;
        performance.mark('skein-first-frame');
      }
    });
    const offReset = transport.onEventsReset(applyBranch);
    const offError = transport.onError((m) => useStore.getState().setError(m));
    const offNotice = transport.onNotice((m) => useStore.getState().showToast(m));
    const layers=()=>transport.setLayers(useRadio.getState().comms,useStore.getState().lens==='truth');
    const offLayers=useRadio.subscribe((s,p)=>{if(s.comms!==p.comms)layers();}),offLens=useStore.subscribe((s,p)=>{if(s.lens!==p.lens)layers();});
    layers();
    // The worker's look-ahead waits while the page is hidden, a tab opened in the background included.
    const onVisibility = () => transport.setHidden(document.visibilityState === 'hidden');
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    try {
      const { scenario, seed } = startParams();
      transport
        .start(scenario, seed, (st) => {
          if (active) setStage(st);
        }, replayInputs())
        .then((s) => {
          if (!active) return;
          const expected=new URLSearchParams(window.location.search).get('engine');
          if(expected&&expected!==s.engineVersion)throw new Error(`Replay engine ${expected} differs from this build (${s.engineVersion})`);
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
      offLayers();offLens();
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
      {listPanel !== null && layout.card !== 'slot' && <ListSlot key={listPanel} panel={listPanel} />}
      <Scene session={session} />
      <Panel slot={layout.card} />
      <Timeline />
      <Banner edge="bottom" />
      <KeysOverlay />
    </div>
  );
}
