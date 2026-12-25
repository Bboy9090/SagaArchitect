/**
 * GET /api/db/projects/{id}/canon — the project's full canon bible (read-only) for the signed-in owner:
 * characters, factions, locations, timeline, story arcs and lore rules, in one request.
 * Errors are reported, never replaced with empty lists.
 */
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { characters, factions, locations, loreRules, storyArcs, timelineEvents } from '@/db/schema';
import { AuthError, requireOwnedProject, requireUser } from '@/lib/auth-helpers';
import { mapCharacter, mapFaction, mapLocation, mapLoreRule, mapStoryArc, mapTimelineEvent, type ProjectCanon } from '@/lib/canon-db-mapping';

const noStore = { 'cache-control': 'no-store' };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!db) return NextResponse.json({ ok: false, code: 'DATABASE_UNAVAILABLE', error: 'Database not initialized' }, { status: 503, headers: noStore });
  try {
    const { id: projectId } = await params;
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);
    const [c, f, l, tl, a, r] = await Promise.all([
      db.select().from(characters).where(eq(characters.projectId, projectId)),
      db.select().from(factions).where(eq(factions.projectId, projectId)),
      db.select().from(locations).where(eq(locations.projectId, projectId)),
      db.select().from(timelineEvents).where(eq(timelineEvents.projectId, projectId)),
      db.select().from(storyArcs).where(eq(storyArcs.projectId, projectId)),
      db.select().from(loreRules).where(eq(loreRules.projectId, projectId)),
    ]);
    const data: ProjectCanon = {
      characters: c.map(mapCharacter), factions: f.map(mapFaction), locations: l.map(mapLocation),
      timeline: tl.map(mapTimelineEvent), story_arcs: a.map(mapStoryArc), lore_rules: r.map(mapLoreRule),
    };
    return NextResponse.json({ ok: true, data }, { headers: noStore });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    console.error('Canon read failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'CANON_READ_FAILED', error: 'Could not read project canon' }, { status: 500, headers: noStore });
  }
}
