/** The classification marking (OD10): both edges of the screen, never covered. */
export const BANNER_TEXT = 'UNCLASSIFIED // EXERCISE — SIMULATED DATA';
/** A convention of the genre, not a claim of status: its tooltip says so (F46). */
export const BANNER_TITLE = 'Simulation on public data · no classified information · independent project';

export function Banner({ edge }: { edge: 'top' | 'bottom' }) {
  return (
    <div className={`banner ${edge}`} data-testid={`banner-${edge}`} title={BANNER_TITLE}>
      {BANNER_TEXT}
    </div>
  );
}
