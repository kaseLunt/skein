import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { useRadio } from '../state/radio';
import { useStore } from '../state/store';
import { DRONE, DRONE_STRIDE, FLEET, FLEET_STRIDE } from '../transport/frame';
import type { SessionInfo } from '../transport/types';
import { view } from './CameraRig';
import { heightAt } from './coords';
import { frameCache } from './frameCache';
import { COLORS } from './palette';
import { LINE_PX } from './lineWidths';
import { interferenceSegments, radioBadgeGroups, radioLinksFor, visibleRadioLinks } from './radio';
import { marks } from './marks';
import { tierOf } from '../ui/labels';
import { disposeWideLines, scaleDashes, showWideLines, uploadWideLines, wideLines } from './wideLines';
/** Neutral measured cells and lens-specific links. Source geometry is read only in Truth. */
export function RadioLayer({ session }: {
    session: SessionInfo;
}) {
    const on = useRadio((s) => s.comms), truth = useRadio((s) => s.truth), lens = useStore((s) => s.lens);
    const invalidate = useThree((s) => s.invalidate);
    const res = useMemo(() => ({
        measured: wideLines(6000, { color: COLORS.control, widthPx: LINE_PX.radio, opacity: 1, renderOrder: 6, depthTest: false }),
        footprint: wideLines(24000, { color: COLORS.truth, widthPx: LINE_PX.radio, opacity: 1, renderOrder: 6, depthTest: false }),
        links: wideLines(12000, { color: COLORS.control, widthPx: LINE_PX.radio, opacity: 1, renderOrder: 8, depthTest: false }),
        weak: wideLines(12000, { color: COLORS.control, widthPx: LINE_PX.radio, opacity: 1, renderOrder: 8, depthTest: false, dash: { on: 2, gap: 4 } }),
        bridges: wideLines(12000, { color: COLORS.control, widthPx: LINE_PX.radioBridge, opacity: 1, renderOrder: 8, depthTest: false }),
        weakBridges: wideLines(12000, { color: COLORS.control, widthPx: LINE_PX.radioBridge, opacity: 1, renderOrder: 8, depthTest: false, dash: { on: 2, gap: 4 } }),
        radio: null as unknown,
        truth: null as unknown,
    }), []);
    useEffect(() => () => { for (const w of [res.measured, res.footprint, res.links, res.weak, res.bridges, res.weakBridges])
        disposeWideLines(w); }, [res]);
    useEffect(() => { invalidate(); }, [on, truth, lens, invalidate]);
    useFrame(({ size }) => {
        const s = useStore.getState(), f = s.curr, lens = frameCache.lens;
        const ground = (e: number, n: number) => heightAt(session.terrain.header, session.terrain.heights, e, n);
        const measured = on && lens !== 'view' ? f?.radio : undefined;
        if (measured !== res.radio) {
            const lines = measured ? interferenceSegments(measured.raised, measured.grid, ground) : new Float32Array();
            res.measured.positions.set(lines.subarray(0, res.measured.positions.length));
            res.measured.geometry.instanceCount = Math.min(lines.length / 6, res.measured.capacity);
            uploadWideLines(res.measured, res.measured.geometry.instanceCount);
            res.radio = measured;
        }
        const currentTruth = lens === 'truth' && truth && f && truth.tick <= f.tick && !f.stats.preview ? truth : null;
        if (currentTruth !== res.truth) {
            let count = 0;
            for (const j of currentTruth?.jammers ?? [])
                if (j.active) {
                    const lines = interferenceSegments(j.footprint, currentTruth!.grid, ground);
                    const n = Math.min(lines.length, res.footprint.positions.length - count);
                    res.footprint.positions.set(lines.subarray(0, n), count);
                    count += n;
                }
            res.footprint.geometry.instanceCount = count / 6;
            uploadWideLines(res.footprint, count / 6);
            res.truth = currentTruth;
        }
        for (const w of [res.links, res.weak, res.bridges, res.weakBridges]) {
            w.geometry.instanceCount = 0;
            w.material.color.set(lens === 'truth' ? COLORS.truth : COLORS.control);
        }
        if (on && f) {
            const rows = radioLinksFor(lens, f), selected = s.selection?.kind === 'drone' ? s.selection.id : null;
            const badges = tierOf(view.mpp) === 'far' ? radioBadgeGroups(marks, size.width, size.height, selected, s.named?.drones ?? []) : null;
            const point = (id: number): [
                number,
                number,
                number
            ] | null => {
                if (id === 0) {
                    const g = session.scenario.ground_station;
                    return [g.e, ground(g.e, g.n) + (f.mesh?.[4] ?? 2), -g.n];
                }
                if (lens === 'truth') {
                    const o = (id - 1) * DRONE_STRIDE;
                    return o < f.drones.length ? [f.drones[o + DRONE.e], f.drones[o + DRONE.u], -f.drones[o + DRONE.n]] : null;
                }
                for (let o = 0; o < frameCache.fleetCount * FLEET_STRIDE; o += FLEET_STRIDE)
                    if (frameCache.fleet[o] === id)
                        return [frameCache.fleet[o + FLEET.e], frameCache.fleet[o + FLEET.u], -frameCache.fleet[o + FLEET.n]];
                return null;
            };
            for (const o of visibleRadioLinks(rows, selected)) {
                const badge = badges?.get(rows[o]);
                if (badge !== undefined && badge === badges?.get(rows[o + 1])) continue;
                const a = point(rows[o]), b = point(rows[o + 1]), flags = rows[o + 4];
                if (!a || !b)
                    continue;
                const w = (flags & 16) !== 0 ? ((flags & 4) !== 0 ? res.weakBridges : res.bridges) : (flags & 4) !== 0 ? res.weak : res.links;
                const put = (x: number[], y: number[]) => { const i = w.geometry.instanceCount; if (i < w.capacity) {
                    w.positions.set([...x, ...y], i * 6);
                    w.geometry.instanceCount = i + 1;
                } };
                put(a, b);
                if ((flags & 3) !== 3) {
                    const from = (flags & 1) !== 0 ? a : b, to = (flags & 1) !== 0 ? b : a;
                    const dx = to[0] - from[0], dz = to[2] - from[2], len = Math.hypot(dx, dz);
                    if (len > 0) {
                        const k = Math.min(len / 4, view.mpp * 8), x = from[0] + dx * .6, y = from[1] + (to[1] - from[1]) * .6, z = from[2] + dz * .6;
                        put([x - dx / len * k - dz / len * k * .5, y, z - dz / len * k + dx / len * k * .5], [x, y, z]);
                        put([x - dx / len * k + dz / len * k * .5, y, z - dz / len * k - dx / len * k * .5], [x, y, z]);
                    }
                }
            }
        }
        for (const w of [res.links, res.weak, res.bridges, res.weakBridges])
            uploadWideLines(w, w.geometry.instanceCount);
        for (const w of [res.weak, res.weakBridges]) {
            w.line.computeLineDistances();
            scaleDashes(w, view.mpp);
        }
        for (const w of [res.measured, res.footprint, res.links, res.weak, res.bridges, res.weakBridges])
            showWideLines(w, w.geometry.instanceCount, size.width, size.height);
    });
    return <group>{[res.measured, res.footprint, res.links, res.weak, res.bridges, res.weakBridges].map((w, i) => <primitive key={i} object={w.line}/>)}</group>;
}
