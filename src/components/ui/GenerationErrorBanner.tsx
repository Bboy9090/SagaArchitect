'use client';

/** Visible AI generation failure: says what happened and that nothing was saved. */
export function generationErrorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'AI generation failed. Nothing was saved.';
}

export function GenerationErrorBanner({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  if (!message) return null;
  return (
    <div role="alert" data-testid="generation-error" className="mx-6 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
      <span><b>AI generation:</b> {message}</span>
      <button type="button" onClick={onDismiss} className="rounded-lg border border-amber-300/40 px-3 py-1 text-xs font-bold hover:bg-amber-500/20">Dismiss</button>
    </div>
  );
}
