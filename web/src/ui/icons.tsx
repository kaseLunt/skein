import type { ReactNode } from 'react';
import { LINE_PX } from '../scene/lineWidths';

/*
 * The hand-built icon set (design §4.12, TR4): every non-letter mark the view shows, on a 16 px grid drawn at 16 px, or
 * 20 px in the tool rail, in the text colour. Filled shapes for the transport (⏮ ⏭ ▶ may draw as colour emoji), 1.5 px
 * strokes for the rest. Each icon's button carries its name and key; the icon is hidden from assistive technology.
 */

const box = { width: 16, height: 16, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true } as const;

export function PlayIcon() {
  return (
    <svg {...box}>
      <path d="M4 2.5v11l9-5.5z" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg {...box}>
      <rect x="3.5" y="2.5" width="3" height="11" />
      <rect x="9.5" y="2.5" width="3" height="11" />
    </svg>
  );
}

/** Previous event: a bar, then a triangle pointing back. */
export function PrevIcon() {
  return (
    <svg {...box}>
      <rect x="2.5" y="3" width="2" height="10" />
      <path d="M13.5 3v10l-8-5z" />
    </svg>
  );
}

/** Next event: a triangle pointing on, then a bar. */
export function NextIcon() {
  return (
    <svg {...box}>
      <path d="M2.5 3v10l8-5z" />
      <rect x="11.5" y="3" width="2" height="10" />
    </svg>
  );
}

/** A stroked icon of the set, from its shapes on the 16 px grid. */
function stroked(shapes: ReactNode) {
  return function Icon({ size = 16 }: { size?: 16 | 20 }) {
    return (
      <svg className="icon" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={LINE_PX.icon} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {shapes}
      </svg>
    );
  };
}

/** Draw a watch area: an outline with its first point. */
export const DrawIcon = stroked(<><path d="M2.5 12.5 5 3.5l8.5 2.5-2 7.5z" /><circle cx="2.5" cy="12.5" r="1.25" fill="currentColor" /></>);
/** The guide (the welcome, the tour and About): an open book. */
export const GuideIcon = stroked(<path d="M8 4.5C6.5 3.4 4.5 3.1 2.5 3.4v8.6c2-.3 4 0 5.5 1.1 1.5-1.1 3.5-1.4 5.5-1.1V3.4c-2-.3-4 0-5.5 1.1zm0 0v8.6" />);
/** The keys list: a keyboard. */
export const KeysIcon = stroked(<><rect x="1.75" y="4.25" width="12.5" height="7.5" rx="1.5" /><path d="M4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01M5 9.5h6" /></>);
export const CloseIcon = stroked(<path d="m4 4 8 8m0-8-8 8" />);
export const ChevronLeftIcon = stroked(<path d="M10 3.5 5.5 8l4.5 4.5" />);
export const ChevronRightIcon = stroked(<path d="m6 3.5 4.5 4.5L6 12.5" />);
export const ZoomInIcon = stroked(<path d="M8 3.5v9M3.5 8h9" />);
export const ZoomOutIcon = stroked(<path d="M3.5 8h9" />);
/** Center on (F35's camera move): a navigation arrow, never a target box or reticle (F7, design §4.12). */
export const CenterOnIcon = stroked(<path d="M13.5 2.5 2.5 7l4.75 1.75L9 13.5z" />);
/** Tracks: the unknown ground frame, a quatrefoil. */
export const TracksIcon = stroked(<path d="M8 2.25a2.6 2.6 0 0 1 2.75 2.9 2.6 2.6 0 0 1 2.9 2.85 2.6 2.6 0 0 1-2.9 2.85A2.6 2.6 0 0 1 8 13.75a2.6 2.6 0 0 1-2.75-2.9A2.6 2.6 0 0 1 2.35 8a2.6 2.6 0 0 1 2.9-2.85A2.6 2.6 0 0 1 8 2.25z" />);
/** Drones: the friend-air frame, an arch open at its base (2525D). */
export const DronesIcon = stroked(<path d="M3.5 13.5V7a4.5 4.5 0 0 1 9 0v6.5" />);
/** Areas: a watch area's outline. */
export const AreasIcon = stroked(<path d="M2.5 5.5 7 2.5l6.5 3-1.5 7.5-8 1z" />);
/** Search: a lens. */
export const SearchIcon = stroked(<><circle cx="7" cy="7" r="4.25" /><path d="m10.25 10.25 3.25 3.25" /></>);
/** WHY's option chosen in an earlier round, where the text had ▹: the pointer, open. */
export const ChosenEarlierIcon = stroked(<path d="M5 3.5v9l7-4.5z" />);

/** WHY's chosen option, where the text had ▸: the pointer, filled. */
export function ChosenIcon() {
  return (
    <svg {...box}>
      <path d="M5 3.5v9l7-4.5z" />
    </svg>
  );
}

/** The custody figure's dot, drawn: not the ● character (design §4.2). */
export function DotIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
      <circle cx="6" cy="6" r="4" />
    </svg>
  );
}

/*
 * The three alert levels (design §4.9; standards ruling 6): each by its shape and its token together, the token set per
 * level by the stylesheet (`.severity.alert` and its kin), on the icon alone; an entry's words stay in the text ink. 10 px
 * shapes on the 16 px grid, 1.5 px strokes.
 */

/** The Alert level (design §4.9; ruling 6): a square, filled; hollow once acknowledged. A dropped track's, and nothing else's. */
export function AlertIcon({ hollow = false }: { hollow?: boolean }) {
  return (
    <svg className="icon severity alert" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <rect x="3" y="3" width="10" height="10" fill={hollow ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={LINE_PX.icon} />
    </svg>
  );
}

/** The Attention level: a triangle, apex up, the map's own mark; hollow once acknowledged (ruling 6: the diamond leaves the system). */
export function AttentionIcon({ hollow = false }: { hollow?: boolean }) {
  return (
    <svg className="icon severity attention" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 3 13 12H3z" fill={hollow ? 'none' : 'currentColor'} stroke="currentColor" strokeWidth={LINE_PX.icon} strokeLinejoin="round" />
    </svg>
  );
}

/** The Info level: a ring, in the muted ink. A log, never counted, so never hollowed: it stands in its kin's place, ignoring `hollow`. */
export function InfoIcon() {
  return (
    <svg className="icon severity info" width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="4.25" fill="none" stroke="currentColor" strokeWidth={LINE_PX.icon} />
    </svg>
  );
}

/**
 * The mesh (M2a; R2's icon-only Mesh readout), as the radio glyph (design batch Q8): a filled node and two open arcs on
 * each side of it, r 4 and r 7, each ±45° about the horizontal. It has no closed contour, so it reads as no severity shape
 * and no diamond, and at 1× no knot of nodes and strokes. Its count of groups out stands beside it, in the readout's ink.
 */
export const MeshIcon = stroked(
  <>
    <circle cx="8" cy="8" r="1.75" fill="currentColor" />
    <path d="M5.17 5.17A4 4 0 0 0 5.17 10.83" />
    <path d="M3.05 3.05A7 7 0 0 0 3.05 12.95" />
    <path d="M10.83 5.17A4 4 0 0 1 10.83 10.83" />
    <path d="M12.95 3.05A7 7 0 0 1 12.95 12.95" />
  </>,
);
/** Alerts: a bell (design §4.12). */
export const BellIcon = stroked(<><path d="M4 11.5V7.5a4 4 0 0 1 8 0v4l1 1H3z" /><path d="M6.75 14h2.5" /></>);
/** Acknowledge: a check. */
export const AckIcon = stroked(<path d="m3.5 8.5 3 3 6-7" />);
/** Orders: a page of lines (design §4.10; C15). */
export const OrdersIcon = stroked(<><rect x="3" y="2.5" width="10" height="11" rx="1" /><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" /></>);
/** Layers, the legend (design §4.11; F31): three sheets stacked. */
export const LayersIcon = stroked(<><path d="M8 2.5 14 5.5 8 8.5 2 5.5z" /><path d="m2 8.5 6 3 6-3M2 11.5l6 3 6-3" /></>);
/** Exercise control (white cell): an emitter mast and two upward radio arcs (no closed severity contour). */
export const ExerciseIcon = stroked(
  <>
    <circle cx="8" cy="7" r="1.5" fill="currentColor" />
    <path d="M8 8.5v5M5.5 13.5h5" />
    <path d="M5.2 4.8a4 4 0 0 1 5.6 0M3.4 3a6.5 6.5 0 0 1 9.2 0" />
  </>,
);
