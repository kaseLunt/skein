import { useEffect, useState } from 'react';
import { view } from '../scene/CameraRig';
import { heightAt } from '../scene/coords';
import { groundAt } from '../scene/groundPick';
import { toggleExercise, useRadio } from '../state/radio';
import { useStore } from '../state/store';
import type { ExerciseInput, SessionInfo } from '../transport/types';
import { usePolledQuery } from './useSelectionQuery';
export const exerciseClicks = { add: null as ((x: number, y: number) => void) | null };
/** The white cell's actions go directly to the exercise log; never to operator intent. */
export async function injectExercise(input: ExerciseInput): Promise<void> {
    const s = useStore.getState();
    try {
        const tick = await s.transport!.inject(input);
        s.showToast(`Exercise input scheduled for T+${(tick / (s.session?.tickHz ?? 10)).toFixed(1)} s`);
        useRadio.setState({ placing: null, truth: null });
    }
    catch (e) {
        s.showToast(`Exercise input refused: ${e instanceof Error ? e.message : String(e)}`);
    }
}
export function ExercisePanel({ session }: {
    session: SessionInfo;
}) {
    const open = useRadio((s) => s.exerciseOpen);
    const placing = useRadio((s) => s.placing);
    const truth = useRadio((s) => s.truth);
    const lens = useStore((s) => s.lens);
    const [share, setShare] = useState('');
    usePolledQuery('interferenceTruth', () => {
        const s = useStore.getState();
        return !s.curr?.stats.preview && (useRadio.getState().exerciseOpen || s.lens === 'truth') ? 0 : null;
    }, (truth) => useRadio.setState({ truth }), () => [useStore.getState().seeks, useStore.getState().lens, useRadio.getState().exerciseOpen]);
    useEffect(() => {
        exerciseClicks.add = placing ? (x, y) => {
            if (!view.camera)
                return;
            const { header, heights } = session.terrain;
            const site = groundAt(view.camera, x, y, view.width, view.height, (e, n) => heightAt(header, heights, e, n));
            if (site)
                void injectExercise({ PlaceJammer: { site: { e: Math.round(site.e * 100) / 100, n: Math.round(site.n * 100) / 100 }, power_w: placing } });
        } : null;
        return () => { exerciseClicks.add = null; };
    }, [placing, session]);
    if (!open)
        return null;
    const current = truth && truth.tick <= (useStore.getState().curr?.tick ?? -1) ? truth : null;
    return <aside className="exercise-panel" data-chrome data-testid="exercise-panel" aria-label="Exercise control">
    <header><strong>EXERCISE CONTROL</strong><button className="btn quiet" onClick={toggleExercise} aria-label="Close exercise control">×</button></header>
    <p className="muted small">white cell — not an operator control</p>
    <div className="exercise-actions">{([1, 10] as const).map((power) => <button key={power} className="btn" aria-pressed={placing === power} onClick={() => { useStore.getState().setDrawing(false); useRadio.setState({ placing: placing === power ? null : power }); }}>Place {power} W</button>)}</div>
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
