/**
 * Real project material for the Workbench: character cards filled from the production's own canon,
 * and the canon context sent to the AI Letterer. Pure functions — no I/O.
 */
import type { Character, Faction } from '../types';

export interface CardFill { headline: string; subtitle: string; body: string; stats: string; }

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Text for a character card, built only from fields the creator actually filled in.
 * Empty fields are omitted — nothing is invented to fill space.
 */
export function characterCardFill(c: Character, factions: Faction[] = []): CardFill {
  const faction = c.faction_id ? factions.find(f => f.id === c.faction_id)?.name ?? '' : '';
  const lines: string[] = [];
  const role = clean(c.role, 140);
  if (role) lines.push(role);
  if (faction) lines.push(`Faction: ${clean(faction, 80)}`);
  const motivation = clean(c.motivations, 180);
  if (motivation) lines.push(`Wants: ${motivation}`);
  const fear = clean(c.fears, 140);
  if (fear) lines.push(`Fears: ${fear}`);
  const stats = [clean(c.powers, 60) && `Power: ${clean(c.powers, 60)}`, clean(c.weaknesses, 60) && `Weakness: ${clean(c.weaknesses, 60)}`].filter(Boolean).join('  ·  ');
  return {
    headline: clean(c.name, 60) || 'Unnamed character',
    subtitle: clean(c.title, 80),
    body: lines.join('\n'),
    stats,
  };
}

/** Keep canon context within the Letterer's server-side limit, cutting at a line boundary. */
export function fitCanonContext(text: string, max = 12000): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const nl = cut.lastIndexOf('\n');
  return (nl > max * 0.6 ? cut.slice(0, nl) : cut) + '\n[Canon truncated to fit the request limit.]';
}
