/** DELETE /api/db/projects/{id}/stories/{storyId} — delete one saved AI draft of the owner's project. */
import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { generatedStories } from '@/db/schema';
import { AuthError, requireOwnedProject, requireUser } from '@/lib/auth-helpers';
import { logVersion } from '@/lib/version-history';

const noStore = { 'cache-control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ ok: false, code: 'NOT_FOUND', error: 'Story not found in this project' }, { status: 404, headers: noStore });

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; storyId: string }> }) {
  if (!db) return NextResponse.json({ ok: false, code: 'DATABASE_UNAVAILABLE', error: 'Database not initialized' }, { status: 503, headers: noStore });
  const database = db;
  try {
    const { id: projectId, storyId } = await params;
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);
    if (!UUID.test(storyId)) return notFound();
    const deleted = await database.transaction(async (tx) => {
      const rows = await tx.delete(generatedStories).where(and(eq(generatedStories.id, storyId), eq(generatedStories.projectId, projectId))).returning();
      if (rows.length) await logVersion(tx, { projectId, userId, action: 'delete', entityType: 'generated_story', entityId: storyId, changeData: { title: rows[0].title } });
      return rows.length;
    });
    return deleted ? NextResponse.json({ ok: true }, { headers: noStore }) : notFound();
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    console.error('Story delete failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'STORY_DELETE_FAILED', error: 'Could not delete the story' }, { status: 500, headers: noStore });
  }
}

export const dynamic = 'force-dynamic';
