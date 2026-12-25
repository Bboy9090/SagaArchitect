/**
 * Fonts the Creator Workbench draws with. All are shipped with the app (npm @fontsource packages,
 * SIL Open Font License 1.1) — no reliance on fonts that may not exist on the user's system.
 * Canvas text only uses a web font once it has loaded, so the editor waits for these before drawing.
 */

export const WB_FONT_FAMILIES = ['Bangers', 'Comic Neue'] as const;

export { FONT_DIALOGUE, FONT_DISPLAY } from './presets';

const FACES = ['400 32px "Bangers"', '400 32px "Comic Neue"', '700 32px "Comic Neue"', 'italic 400 32px "Comic Neue"', 'italic 700 32px "Comic Neue"'];

declare global {
  interface Window { __workbenchFonts?: string[]; }
}

/** Load every Workbench face. Resolves with the families that actually loaded (never pretends). */
export async function ensureWorkbenchFonts(): Promise<{ loaded: string[]; missing: string[] }> {
  if (typeof document === 'undefined' || !document.fonts) return { loaded: [], missing: [...WB_FONT_FAMILIES] };
  window.__workbenchFonts = [...WB_FONT_FAMILIES];
  await Promise.allSettled(FACES.map(f => document.fonts.load(f, 'AaBb!?')));
  const loaded = WB_FONT_FAMILIES.filter(f => document.fonts.check(`32px "${f}"`, 'A'));
  return { loaded, missing: WB_FONT_FAMILIES.filter(f => !loaded.includes(f)) };
}
