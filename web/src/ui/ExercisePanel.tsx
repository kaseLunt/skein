import { useEffect, useState } from 'react';
import { view } from '../scene/CameraRig';
import { groundAt, pickGround } from '../scene/groundPick';
import { setTruth, useRadio } from '../state/radio';
import { useStore } from '../state/store';
import type { ExerciseInput, SessionInfo } from '../transport/types';
import { togglePanel } from './ToolRail';
import { usePolledQuery } from './useSelectionQuery';
export const exerciseClicks = { add: null as ((x: number, y: number) => void) | null };
/** The white cell's actions go directly to the exercise log; never to operator intent. */
export async function injectExercise(input: ExerciseInput): Promise<void> {
    const s = useStore.getState();
    try {
        const tick = await s.transport!.inject(input);
        s.showToast(`Exercise input scheduled for T+${(tick / (s.session?.tickHz ?? 10)).toFixed(1)} s`);
        s.setTool('select');
        setTruth(null);
    }
    catch (e) {
        s.showToast(`Exercise input refused: ${e instanceof Error ? e.message : String(e)}`);
    }
}
/** Query and map-tool lifecycle stay mounted when the slot is showing another panel. */
export function ExerciseQueries({ session }: { session: SessionInfo }) {
    const placing = useRadio((s) => s.placing);
    const tool = useStore((s) => s.tool);
    usePolledQuery('interferenceTruth', () => {
        const s = useStore.getState();
        return !s.curr?.stats.preview && (s.listPanel === 'exercise' || s.lens === 'truth') ? 0 : null;
    }, setTruth, () => [useStore.getState().seeks, useStore.getState().lens, useStore.getState().listPanel]);
    useEffect(() => {
        exerciseClicks.add = tool === 'place' && placing ? (x, y) => {
            if (!view.camera)
                return;
            const site = groundAt(view.camera, x, y, view.width, view.height, pickGround(session.terrain.header, session.terrain.heights, useStore.getState().context));
            if (site)
                void injectExercise({ PlaceJammer: { site: { e: Math.round(site.e * 100) / 100, n: Math.round(site.n * 100) / 100 }, power_w: placing } });
        } : null;
        return () => { exerciseClicks.add = null; };
    }, [placing, tool, session]);
    return null;
}

export function ExercisePanel({ session }: { session: SessionInfo }) {
    const tool = useStore((s) => s.tool);
    const power = useRadio((s) => s.placing);
    const placing = tool === 'place' ? power : null;
    const truth = useRadio((s) => s.truth);
    const lens = useStore((s) => s.lens);
    const [share, setShare] = useState('');
    const current = truth && truth.tick <= (useStore.getState().curr?.tick ?? -1) ? truth : null;
    return <aside className="list-slot exercise-panel" data-chrome data-testid="exercise-panel" data-panel="exercise" aria-label="Exercise control">
    <header className="list-head"><h2 tabIndex={-1}>Exercise control</h2><button className="btn quiet" onClick={() => togglePanel('exercise')} aria-label="Close exercise control">×</button></header>
    <p className="muted small">white cell — not an operator control</p>
    <div className="exercise-actions">{([1, 10] as const).map((power) => <button key={power} className="btn" aria-pressed={placing === power} onClick={() => { useRadio.setState({ placing: power }); useStore.getState().setTool(placing === power ? 'select' : 'place'); }}>Place {power} W</button>)}</div>
    {placing && <p role="status">Click a site on the map. Esc cancels.</p>}
    <p className="small muted">{lens === 'truth' ? 'Footprints show the affected cells at 250 m AGL.' : 'Sites and footprints appear on the map in Truth only.'}</p>
    <ul className="exercise-sources">{current?.jammers.map((j) => <li key={j.id}>
      <span>J{j.id} · {j.power_w} W · {j.active ? 'ON' : 'scheduled'}<br /><span className="muted small">E {j.site.e.toFixed(0)} · N {j.site.n.toFixed(0)} m</span></span>
      <button className="btn quiet" onClick={() => void injectExercise({ LiftJammer: { id: j.id } })}>Lift J{j.id}</button>
    </li>)}</ul>
    {current?.jammers.length === 0 && <p className="muted">No sources placed or scheduled.</p>}
    <button className="btn quiet" onClick={async () => {
            try {
                const log = await useStore.getState().transport!.query('inputLog', 0);
                const url = new URL(window.location.href);
                url.searchParams.set('inputs', JSON.stringify(log));
                url.searchParams.set('engine', session.engineVersion);
                setShare(url.href);
            }
            catch (e) {
                useStore.getState().showToast(String(e));
            }
        }}>Create replay link</button>
    {share && <label className="small">Replay link<input aria-label="Replay link" readOnly value={share} onFocus={(e) => e.currentTarget.select()}/></label>}
  </aside>;
}
