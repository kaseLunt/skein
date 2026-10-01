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
/** The keys list: a keyboard. */
export const KeysIcon = stroked(<><rect x="1.75" y="4.25" width="12.5" height="7.5" rx="1.5" /><path d="M4.5 7h.01M7 7h.01M9.5 7h.01M12 7h.01M5 9.5h6" /></>);
export const CloseIcon = stroked(<path d="m4 4 8 8m0-8-8 8" />);
export const ChevronLeftIcon = stroked(<path d="M10 3.5 5.5 8l4.5 4.5" />);
export const ChevronRightIcon = stroked(<path d="m6 3.5 4.5 4.5L6 12.5" />);
export const ZoomInIcon = stroked(<path d="M8 3.5v9M3.5 8h9" />);
export const ZoomOutIcon = stroked(<path d="M3.5 8h9" />);
/** Fly to: a navigation arrow, never a target box or reticle (F7, design §4.12). */
export const FlyToIcon = stroked(<path d="M13.5 2.5 2.5 7l4.75 1.75L9 13.5z" />);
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
