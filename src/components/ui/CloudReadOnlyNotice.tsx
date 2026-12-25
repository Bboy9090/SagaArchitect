'use client';

/**
 * Cloud projects show factions, lore, timeline and arcs read-only from the cloud canon: editing,
 * deleting and generating them is only built for projects stored in this browser.
 */
export function CloudReadOnlyNotice({ section }: { section: string }) {
  return (
    <div data-testid="cloud-read-only" className="mx-6 mt-4 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-sm text-sky-100">
      <b>Read-only:</b> these {section.toLowerCase()} are loaded from this cloud project. Adding, editing, deleting and
      generating {section.toLowerCase()} isn&apos;t available for cloud projects yet.
    </div>
  );
}
