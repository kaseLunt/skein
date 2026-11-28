import { type CSSProperties, useEffect, useLayoutEffect, useState } from 'react';
import { Guide } from './guide/Guide';
import { settleTourUrl } from './guide/url';
import { noteFirstFrame } from './probe/observe';
import { Scene } from './scene/Scene';
import { replayInputs, scenarioFileUrl, startFlags, startParams, tourCheckpointUrl } from './startParams';
import { setTruth } from './state/radio';
import { ExerciseQueries } from './ui/ExercisePanel';
import { applyBranch, useStore } from './state/store';
import type { LoadStage } from './transport/types';
import { workerOptions } from './transport/workerOptions';
import { WorkerTransport } from './transport/workerTransport';
import { watchAlertToasts } from './ui/AlertToast';
import { Banner } from './ui/Banner';
import { Hud } from './ui/Hud';
import { KeysOverlay, Loading } from './ui/Overlays';
import { Panel } from './ui/Panel';
import { SlotPanel } from './ui/SlotPanel';
import { Timeline } from './ui/Timeline';
import { ToolRail } from './ui/ToolRail';
import { sessionEpoch } from './ui/dtg';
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
  // The red toast rises when playback crosses a lost track (notes §3.2): a store subscription for the app's life.
  useEffect(() => watchAlertToasts(), []);

  useEffect(() => {
    // React StrictMode mounts effects twice in development; results from a disposed transport
    // must not reach the store.
    let active = true;
    // A tour step's URL names its scene (`?tour=<n>`): set right before anything reads it, so a short or edited link opens
    // the step's own scene.
    settleTourUrl();
    // `?lookahead=0` and `?snapshotBudget=<MiB>`, for tests and devices (`workerOptions`).
    const transport = WorkerTransport.create(workerOptions(window.location.search));
    // The first frame is marked: the context ring waits for it, and the smoke test times the ring's fetch against it.
    let firstFrame = true;
    const offFrame = transport.onFrame((f) => {
      if (f.stats.ticksStepped === 0) setTruth(null);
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
    // The worker's look-ahead waits while the page is hidden, a tab opened in the background included.
    const onVisibility = () => transport.setHidden(document.visibilityState === 'hidden');
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    try {
      const { scenario, seed } = startParams();
      // The file the `scenario` value names, under the app's base on this site; a value that names another place is
      // refused here, before anything is fetched, and shown as any failed load is.
      // The address's input log, read once: the worker schedules it, and its orders open the Orders panel's record.
      const replay = replayInputs();
      const checkpoint = tourCheckpointUrl(window.location.search);
      transport
        .start(scenarioFileUrl(scenario), seed, (st) => {
          if (active) setStage(st);
        }, replay, checkpoint)
        .then((s) => {
          if (!active) return;
          const expected = new URLSearchParams(window.location.search).get('engine');
          if (expected && expected !== s.engineVersion) throw new Error(`Replay engine ${expected} differs from this build (${s.engineVersion})`);
          // The session's UTC start, where the strip's DTG counts from (C11): now, or the URL's `?epoch=` for tests,
          // captures and share links; one refused is said in the DTG's tooltip.
          const epoch = sessionEpoch(window.location.search, Date.now());
          useStore.getState().setSession(transport, s, epoch.epochMs, epoch.ignored, replay);
          // The URL's start flags (U14), once, over the session's defaults: Truth, the Comms layer, and a second to seek to (a
          // seek past the end clamps), where the run stays paused until Space or Play; the probe plays from it (`startFlags`).
          const f = startFlags();
          if (f.lens === 'truth') useStore.getState().setLens('truth');
          if (f.comms) useStore.getState().toggleLayer('comms');
          if (f.at !== null) void useStore.getState().seek(Math.round(f.at * s.tickHz));
          if (f.play) useStore.getState().play();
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
      <Guide />
      {listPanel !== null && layout.card !== 'slot' && <SlotPanel key={listPanel} panel={listPanel} />}
      <ExerciseQueries session={session} />
      <Scene session={session} />
      <Panel slot={layout.card} />
      <Timeline />
      <Banner edge="bottom" />
      <KeysOverlay />
    </div>
  );
}
