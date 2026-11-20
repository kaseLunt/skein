import type { ReactNode } from 'react';

/*
 * The card's parts (design §4.7; console trait L6, from summary to detail, ending on an action): a header, a summary, a
 * facts grid, sections and an action bar, which the drone card and the track card share. Its words come from `cardText.ts`.
 */

/**
 * The id of the inspector's caption (`Operator picture`, `D12's own record`; `Panel`), which describes every card's heading:
 * a screen reader hears whose knowledge the card shows when the focus is handed to it.
 */
export const CARD_CAPTION_ID = 'card-caption';

/** One fact of the grid: a 12 px label over a 13 px value (design §4.7). */
export interface Fact {
  label: string;
  value: string;
  /** In the attention token: a shortfall the operator should see (a track short of its slots). */
  warn?: boolean;
  /** The value's tooltip: what it means where a figure alone would not say (M1d's hovering note). */
  title?: string;
  /** The value's test id, kept from the part the fact replaced (H5). */
  testId?: string;
  /** Set in Plex Mono: a coordinate (design §4.2, F8). */
  mono?: boolean;
  /** Across both columns, on one line: a value too long for half the card (the track card's Filter fact; review m-3). */
  wide?: boolean;
}

/**
 * The header band, on the raised neutral: the map's symbol, the ID in Plex Mono 15 px, the chips, an eyebrow naming what it
 * is, and how fresh its figures are (left out with no record to date). The ID is the card's heading, focusable
 * (`tabIndex` −1), so the chevron and the lists can hand the focus to the card and a screen reader hears what it shows
 * (M1.5b Task 3).
 */
export function CardHead({ glyph, name, eyebrow, chips, fresh }: { glyph: ReactNode; name: string; eyebrow: string; chips?: ReactNode; fresh?: string }) {
  return (
    <header className="card-head">
      <span className="card-glyph" aria-hidden="true">
        {glyph}
      </span>
      <h2 className="mono" tabIndex={-1} aria-describedby={CARD_CAPTION_ID}>
        {name}
      </h2>
      <span className="chips">{chips}</span>
      <p className="eyebrow">{eyebrow}</p>
      {fresh !== undefined && (
        <p className="fresh" data-testid="freshness">
          {fresh}
        </p>
      )}
    </header>
  );
}

/**
 * The facts grid: a description list, each label (`dt`) over its value (`dd`), two to a row; each pair `data-fact`. Its
 * test id is `facts` unless the card names it (`testId`), so a card with two grids names each (the Radio section's).
 */
export function Facts({ facts, testId = 'facts' }: { facts: Fact[]; testId?: string }) {
  return (
    <dl className="facts-grid" data-testid={testId}>
      {facts.map((f) => (
        <div className={f.wide ? 'fact wide' : 'fact'} data-fact={f.label} key={f.label}>
          <dt>{f.label}</dt>
          {f.mono ? (
            <dd className="mono" title={f.title} data-testid={f.testId}>
              {f.value}
            </dd>
          ) : (
            <dd className={f.warn ? 'attention' : undefined} title={f.title} data-testid={f.testId}>
              {f.value}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}

/**
 * A section under its uppercase heading, with an optional quiet control at its right (WHY's Show factors). The control
 * stands beside the heading, not in it, so the heading's accessible name is its title alone.
 */
export function CardSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="card-section">
      <div className="section-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The action bar, held in view at the card's foot: quiet buttons in `--control`, a filled one only to send an operator input. */
export function CardActions({ children }: { children: ReactNode }) {
  return <footer className="card-actions">{children}</footer>;
}

/** A compact, captioned table for structured card details. */
export function CardTable({ caption, columns, rows }: { caption: string; columns: readonly string[]; rows: readonly { key: string | number; cells: readonly ReactNode[] }[] }) {
  return <table className="card-table"><caption className="visually-hidden">{caption}</caption><thead><tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.key}>{row.cells.map((cell, i) => <td key={i}>{cell}</td>)}</tr>)}</tbody></table>;
}
