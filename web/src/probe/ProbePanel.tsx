import { useEffect, useReducer, useRef, useState } from 'react';
import { BUILD_COMMIT, PROBE_VERSION, runProbe } from './probe';

/** The page's probe run: what it is measuring, then its result as JSON, and who is listening. */
interface Run {
  step: string;
  result: string | null;
  listeners: Set<() => void>;
}

/** One run per page: React's StrictMode runs effects twice in development, and two probes would drive the app at once. */
let run: Run | null = null;

function start(mode: string): Run {
  if (run) return run;
  const r: Run = { step: 'loading', result: null, listeners: new Set() };
  run = r;
  const notify = () => r.listeners.forEach((l) => l());
  runProbe(mode, (s) => {
    r.step = s;
    notify();
  }).then(
    (out) => {
      r.result = JSON.stringify(out, null, 2);
      notify();
    },
    (e: unknown) => {
      r.result = JSON.stringify({ probe: PROBE_VERSION, mode, buildCommit: BUILD_COMMIT, error: e instanceof Error ? e.message : String(e) }, null, 2);
      notify();
    },
  );
  return r;
}

/**
 * The §8.2 probe's face (`?probe=1`): a small line saying what it measures while it runs, then its
 * result as JSON, selected and ready to copy, with a Copy button. A page served over plain HTTP from
 * a LAN address has no clipboard API, so the button falls back to copying the selected text. A probe
 * that fails shows its error, with the version and build it ran.
 */
export default function ProbePanel({ mode }: { mode: string }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [copied, setCopied] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const r = start(mode);
    r.listeners.add(rerender);
    rerender();
    return () => void r.listeners.delete(rerender);
  }, [mode]);
  const step = run?.step ?? 'loading';
  const result = run?.result ?? null;
  useEffect(() => text.current?.select(), [result]);
  // Nothing on screen while the page loads: the probe's own text would count as its largest paint.
  const running = result === null && step !== 'loading';
  // Assistive technology hears each stage, then the end, politely, from a live region always on the page and empty until
  // the probe starts: a region that mounts with its words may never be read (N-1). The pill that shows them is hidden
  // from it.
  const announce = (
    <span className="visually-hidden" role="status" data-testid="probe-announce">
      {running ? `Probe running: ${step}.` : result !== null ? 'Probe finished: its result is selected, ready to copy.' : ''}
    </span>
  );
  if (result === null) {
    return (
      <>
        {announce}
        {running && (
          <div className="probe running" aria-hidden="true" data-testid="probe-status" data-chrome>
            Probe running: {step}. Leave this tab in front.
          </div>
        )}
      </>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result);
    } catch {
      text.current?.select();
      document.execCommand('copy');
    }
    setCopied(true);
  };
  return (
    <>
      {announce}
      <div className="probe done" role="dialog" aria-label="Probe result">
        <div className="probe-head">
          <strong>Probe result</strong>
          <button type="button" onClick={() => void copy()}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <textarea ref={text} readOnly value={result} data-testid="probe-result" aria-label="Probe result as JSON" />
      </div>
    </>
  );
}
