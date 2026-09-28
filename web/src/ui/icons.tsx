/*
 * The timeline's and the HUD's glyphs, as filled shapes in the text colour: the media-control
 * characters (⏮ ⏭ ▶) may draw as colour emoji on some systems, and colour is kept for meaning
 * (spec §9 rule 1).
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
