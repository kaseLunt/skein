import { expect, onTestFinished, test } from 'vitest';
import { flight } from '../scene/CameraRig';
import { useStore } from '../state/store';
import { followSelections } from './OffscreenChevron';

test('a new selection while a fly to the selection runs restarts it at once, before any frame; a rename, or another kind of fly, does not (review m-2)', () => {
  const stop = followSelections();
  onTestFinished(() => {
    stop();
    flight.goal = null;
    flight.asked = null;
    useStore.setState({ selection: null });
  });
  flight.goal = { kind: 'selection' };
  flight.asked = null;
  // Asked within `select` itself: the next frame begins the fly afresh from where the camera stands.
  useStore.getState().select({ kind: 'drone', id: 5 });
  expect(flight.asked).toEqual({ kind: 'selection' });
  // A zoom runs: a new selection leaves it alone (R10 skips while a fly runs, M10).
  flight.asked = null;
  flight.goal = { kind: 'zoom', factor: 2 };
  useStore.getState().select({ kind: 'drone', id: 6 });
  expect(flight.asked).toBeNull();
  // A rename moves the selection without `select`: no restart.
  flight.goal = { kind: 'selection' };
  useStore.setState({ selection: { kind: 'drone', id: 7 } });
  expect(flight.asked).toBeNull();
});
