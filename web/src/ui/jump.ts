import { flyTo } from '../scene/CameraRig';
import { type Selection, useStore } from '../state/store';
import { jumpNotice, jumpTarget, viewedTarget } from './timelineMath';
import { openPanel } from './ToolRail';

/** The jumps asked for, counted: a seek that lands after a later jump was asked selects and names nothing. */
let jumps = 0;

/**
 * Jump to the marked event at `to` (F34, R13; cold visitor #7): `[`, `]`, the timeline's event buttons and a mark on the
 * strip all come here, as M1.5c's alert times will. It pauses at once and says where it lands in the notice line (C6), in
 * the lens's names; once the seek lands, it selects what the event names (`jumpTarget`) and names the drones its handoffs
 * name, which are labeled at every tier and pulse once (`named`). A selection like any other: R10 flies it into sight
 * when it lands off the visible stage, and the card it opens takes the focus as any selection's does.
 *
 * A jump to a loss opens its entry in the Alerts panel (`focusAlert`) and frames its last measured position; one to an
 * area input opens the Orders panel (`openPanel`, which never collapses it) and frames the area (C16): both once the seek
 * lands, and in the operator's lenses alone.
 *
 * Under View as only what the viewed drone knows is selected (`viewedTarget`, from its own view at the tick, asked of the
 * engine once the seek lands), and only the drone itself is named: the station's knowledge stays out of that lens. The
 * drones are named only while the jump's notice still shows, so their labels never outlive the words that explain them,
 * and a later jump, or a seek the operator made since, takes over: this one then selects nothing. A selection the operator
 * made while it settled stands: the jump then names its drones but selects nothing over it.
 */
export async function jumpTo(to: number): Promise<void> {
  const s = useStore.getState();
  const hz = s.session?.tickHz ?? 10;
  // No session, no events: the notice then names none, and the threshold goes unread.
  const staleAfterS = s.session?.stale_after_s ?? Number.NaN;
  s.pause();
  s.showJump(jumpNotice(s.events, to, hz, staleAfterS, s.lens === 'view'));
  const notice = useStore.getState().jumpSeq;
  const target = jumpTarget(s.events, to);
  const jump = ++jumps;
  // The operator's selections so far: one made while the jump settles stands (review m1).
  const selections = s.selectSeq;
  // Still this jump's, landed on its tick: otherwise a later jump or seek took over.
  const landed = () => {
    const now = useStore.getState();
    return jump === jumps && now.curr?.tick === to && !now.curr.stats.preview ? now : null;
  };
  await s.seek(to);
  let now = landed();
  if (!now) return;
  // A loss opens its entry and frames its last position; an area input opens Orders and frames the area (C16). Station
  // knowledge, so only outside View as (the Lenses constraint), where the jump selects what the drone knows and no more.
  if (now.lens !== 'view') {
    if (target.alert) now.focusAlert(target.alert);
    else if (target.frame?.kind === 'box') openPanel('orders');
    if (target.frame) flyTo(target.frame);
  }
  let select: Selection | null = target.select;
  let drones = target.drones;
  const viewed = now.lens === 'view' ? now.viewDrone : null;
  if (viewed !== null) {
    drones = drones.filter((d) => d === viewed);
    if (select !== null) {
      const answer = await now.transport?.query('view', viewed).catch(() => null);
      now = landed();
      // The answer is the lens's that asked: a switch since selects nothing.
      if (!now || now.lens !== 'view' || now.viewDrone !== viewed) return;
      select = viewedTarget(select, viewed, answer && answer.view.tick === to ? answer.view : null);
    }
  }
  if (select && now.selectSeq === selections) now.select(select);
  if (now.jumpSeq === notice) now.nameDrones(drones);
}
