import type { Page } from '@playwright/test';

/*
 * The jump notice and the toast each clear themselves after `NOTICE_MS` (4 s). A test that waits
 * out frames drawn in software runs about 5.5× slower on CI (see `smoke.spec.ts`), where a few round
 * trips between a notice showing and the check that reads it can outlast it: a check for a notice
 * then fails, and a check that none shows passes for the wrong reason. `holdNotices` keeps both
 * until `release`, so the checks read the same on any machine. Only a clear is ignored: a notice
 * shown while held still replaces the one kept, so a check still fails when the notice it expects
 * never shows.
 */

type Setter = (text: string | null) => void;
interface Setters {
  showJump: Setter;
  showToast: Setter;
}
type NoticeWin = {
  __skeinStore: { getState(): Setters; setState(partial: Setters): void };
  __skeinNoticeSetters?: Setters;
};

/** Keep the notices shown from now on; the function returned lets them go, and clears them. */
export async function holdNotices(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const w = window as unknown as NoticeWin;
    const { showJump, showToast } = w.__skeinStore.getState();
    w.__skeinNoticeSetters = { showJump, showToast };
    const keep =
      (show: Setter): Setter =>
      (text) => {
        if (text !== null) show(text);
      };
    w.__skeinStore.setState({ showJump: keep(showJump), showToast: keep(showToast) });
  });
  return async () => {
    await page.evaluate(() => {
      const w = window as unknown as NoticeWin;
      const setters = w.__skeinNoticeSetters!;
      w.__skeinStore.setState(setters);
      setters.showJump(null);
      setters.showToast(null);
    });
  };
}
