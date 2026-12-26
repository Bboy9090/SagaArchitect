'use client';

/**
 * Visible load failure. Use it wherever data failed to load so an outage never looks like an
 * empty list. Retry reloads the page (re-runs every loader).
 */
export function loadErrorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Could not load data from the server';
}

export function LoadErrorBanner({ message, onRetry, note = 'What you see may be incomplete or out of date — nothing was deleted.' }: { message: string; onRetry?: () => void; note?: string }) {
  return (
    <div role="alert" data-testid="load-error" className="mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
      <span><b>Server problem:</b> {message}. {note}</span>
      <button type="button" onClick={onRetry ?? (() => window.location.reload())} className="rounded-lg border border-rose-300/40 px-3 py-1 text-xs font-bold hover:bg-rose-500/20">Retry</button>
    </div>
  );
}
