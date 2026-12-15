import type { ReactNode } from 'react';
import { AUTHORIZATION } from '@/background/headers';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { nameOf } from '../utils/sheet';
import { lastAt, type PageView } from '../utils/thisPage';

interface ThisPageProps {
  view: PageView;
  /** A Refresh is on its way. */
  refreshing: boolean;
  /** Asks Chrome again. Call it from the click: Chrome exempts a call that follows one. */
  onRefresh: () => void;
  /** Opens the sheet to add a rule, from the empty state. */
  onAddRule: () => void;
}

/**
 * "This page": the rules Chrome added a header with on the active tab, from Chrome's own record. It says
 * so when there's nothing yet, after a tab switch, on Chrome's own pages, and when Chrome couldn't be read.
 */
export function ThisPage({ view, refreshing, onRefresh, onAddRule }: ThisPageProps) {
  if (view.kind === 'hidden') return null;
  const place = 'place' in view ? view.place : '';
  return (
    <section
      aria-labelledby="this-page"
      className="mx-4 mt-3 mb-1 flex flex-col gap-2.5 rounded-lg bg-surface-container p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="this-page" className="shrink-0 text-xs font-semibold text-on-surface-variant">
          This page
        </h2>
        {/* One line: a long address, such as another extension's page, is cut short. */}
        <span
          title={place}
          className="min-w-0 truncate text-right font-mono text-xs text-on-surface-variant"
        >
          {place}
        </span>
      </div>
      <div role="status" className="flex flex-col gap-2.5">
        <Body view={view} onAddRule={onAddRule} />
      </div>
      {/* No Refresh on Chrome's own pages: there's no record to read. */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-on-surface-variant">From Chrome's record of this tab</span>
        {view.kind === 'chrome' ? null : (
          <Button
            variant="link"
            className="px-4"
            onClick={onRefresh}
            disabled={refreshing || view.kind === 'loading'}
          >
            <Icon name="refresh" />
            Refresh
          </Button>
        )}
      </div>
    </section>
  );
}

function Body({ view, onAddRule }: { view: PageView; onAddRule: () => void }) {
  switch (view.kind) {
    case 'loading':
      return <Lines lead="Checking this tab…" />;
    case 'chrome':
      return (
        <Lines lead="Chrome doesn't let extensions change requests from its own pages, so no rule applies here. Your rules still work on other tabs." />
      );
    case 'unchecked':
      return (
        <Lines
          lead={<strong>Refresh to check this tab.</strong>}
          more="Chrome keeps about five minutes of matches, so Refresh soon after using the page."
        />
      );
    case 'failed':
      return <Lines lead="Couldn't read Chrome's record just now. Try Refresh in a moment." />;
    case 'empty':
      return (
        <>
          <Lines
            lead={<strong>No header added on this tab yet.</strong>}
            more="Use the page, then Refresh. If it stays empty, this site may call an API at another address: add a rule for that address."
          />
          <div>
            <Button variant="secondary" onClick={onAddRule}>
              <Icon name="add" />
              Add a rule
            </Button>
          </div>
        </>
      );
    case 'matches':
      return (
        <ul className="flex flex-col gap-2">
          {view.matches.map(({ rule, at, note }) => (
            <li key={rule.id} className="flex items-center gap-2.5 rounded-md bg-surface p-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-success-container text-on-success-container">
                <Icon name="check" size={18} />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5 break-words">
                <span className="font-semibold">{nameOf(rule)}</span>
                <span className="text-xs text-on-surface-variant">
                  Added {rule.header ?? AUTHORIZATION} on this tab, last at {lastAt(at)}
                </span>
                {note ? <span className="text-xs text-on-surface-variant">{note}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      );
    default:
      return null;
  }
}

/** A state's sentence, and what to do about it in the surface's quieter colour. */
function Lines({ lead, more }: { lead: ReactNode; more?: string }) {
  return (
    <>
      <p className="leading-normal">{lead}</p>
      {more ? <p className="leading-normal text-on-surface-variant">{more}</p> : null}
    </>
  );
}
