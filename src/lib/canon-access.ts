import { getUniverseById } from './storage';
import { isDbMode } from './storage-mode';
import { dbGetCanon, dbGetProject } from './db-client';
import type { ProjectCanon } from './canon-db-mapping';

/**
 * Factions, lore, timeline, arcs and the story map can be edited only for projects stored in this
 * browser (local mode). Cloud projects show the same sections read-only from the cloud canon
 * instead of silently redirecting away.
 */
export type CanonAccess =
  | { kind: 'local' }
  | { kind: 'cloud'; canon: ProjectCanon }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

export async function resolveCanonAccess(id: string): Promise<CanonAccess> {
  if (getUniverseById(id)) return { kind: 'local' };
  if (!isDbMode()) return { kind: 'missing' };
  try {
    await dbGetProject(id);
    return { kind: 'cloud', canon: await dbGetCanon(id) };
  } catch (err) {
    return { kind: 'error', message: err instanceof Error && err.message ? err.message : 'Could not load the project' };
  }
}
