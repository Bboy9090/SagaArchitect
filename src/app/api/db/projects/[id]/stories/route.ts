/**
 * GET  /api/db/projects/{id}/stories — the cloud project's saved AI drafts, newest first.
 * POST /api/db/projects/{id}/stories — save one draft (create, or update by id within this project).
 * Owner-checked; errors are reported, never replaced with an empty list.
 */
import { NextResponse } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db';
import { generatedStories } from '@/db/schema';
import { AuthError, requireOwnedProject, requireUser } from '@/lib/auth-helpers';
import { logVersion } from '@/lib/version-history';
import { CanonEntryError, generatedStoryToRow, mapGeneratedStory } from '@/lib/canon-db-mapping';

const noStore = { 'cache-control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const unavailable = () => NextResponse.json({ ok: false, code: 'DATABASE_UNAVAILABLE', error: 'Database not initialized' }, { status: 503, headers: noStore });

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!db) return unavailable();
  try {
    const { id: projectId } = await params;
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);
    const rows = await db.select().from(generatedStories).where(eq(generatedStories.projectId, projectId)).orderBy(desc(generatedStories.createdAt));
    return NextResponse.json({ ok: true, data: rows.map(mapGeneratedStory) }, { headers: noStore });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    console.error('Stories read failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'STORIES_READ_FAILED', error: 'Could not read stories' }, { status: 500, headers: noStore });
  }
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!db) return unavailable();
  const database = db;
  try {
    const { id: projectId } = await params;
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, code: 'INVALID_JSON', error: 'Request body must be JSON' }, { status: 400, headers: noStore }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ ok: false, code: 'INVALID_ENTRY', error: 'Story must be an object' }, { status: 400, headers: noStore });
    const values = generatedStoryToRow(body);
    const storyId = typeof body.id === 'string' && UUID.test(body.id) ? body.id : crypto.randomUUID();
    const saved = await database.transaction(async (tx) => {
      const [existing] = await tx.select().from(generatedStories).where(eq(generatedStories.id, storyId)).limit(1);
      if (existing && existing.projectId !== projectId) throw new CanonEntryError('Story belongs to another project');
      const [row] = existing
        ? await tx.update(generatedStories).set({ ...values, updatedAt: new Date() }).where(eq(generatedStories.id, storyId)).returning()
        : await tx.insert(generatedStories).values({ ...values, id: storyId, projectId } as typeof generatedStories.$inferInsert).returning();
      await logVersion(tx, { projectId, userId, action: existing ? 'update' : 'create', entityType: 'generated_story', entityId: storyId, changeData: { title: values.title, format: values.format } });
      return row;
    });
    return NextResponse.json({ ok: true, data: mapGeneratedStory(saved) }, { headers: noStore });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    if (error instanceof CanonEntryError) return NextResponse.json({ ok: false, code: 'INVALID_ENTRY', error: error.message }, { status: 400, headers: noStore });
    console.error('Story save failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'STORY_SAVE_FAILED', error: 'Could not save the story' }, { status: 500, headers: noStore });
  }
}

export const dynamic = 'force-dynamic';
