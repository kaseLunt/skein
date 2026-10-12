import { flyTo } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { TRACK, TRACK_STRIDE } from '../transport/frame';
import type { AlertGo } from './alerts';
import { numberName } from './trackNames';

/**
 * An entry's or an order card's Go to (design §4.9, §4.10): a point or a box is framed; a drone is selected and centered on;
 * a track is found by its station number in the engine frame (the operator's, in every lens), selected and centered on.
 * Every one names or shows station knowledge, so under View as it returns to the operator picture first, whatever it goes
 * to, as the custody figure's click does (the Lenses constraint): a View-as camera never flies to a station-known place.
 * A number no longer in the picture says so in a neutral notice, in the operator's names.
 */
export function goTo(go: AlertGo): void {
  const s = useStore.getState();
  if (s.lens === 'view') s.setLens('picture');
  if (go.kind === 'point' || go.kind === 'box') {
    flyTo(go);
    return;
  }
  if (go.kind === 'drone') {
    s.select({ kind: 'drone', id: go.id });
    flyTo({ kind: 'selection' });
    return;
  }
  const t = s.curr?.tracks;
  let row = -1;
  for (let o = 0; t && o + TRACK_STRIDE <= t.length; o += TRACK_STRIDE) if (t[o + TRACK.number] === go.number) row = o;
  if (!t || row < 0) {
    s.showToast(`${numberName(go.number)} is no longer in the picture`);
    return;
  }
  s.select({ kind: 'track', origin: t[row + TRACK.origin], seq: t[row + TRACK.seq] });
  flyTo({ kind: 'selection' });
}
