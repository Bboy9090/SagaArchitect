/** DELETE /api/db/projects/{id}/canon/{kind}/{entryId} — delete one cloud canon entry of the signed-in owner's project. */
import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db';
import { AuthError, requireOwnedProject, requireUser } from '@/lib/auth-helpers';
import { logVersion } from '@/lib/version-history';
import { CANON_KINDS, type CanonKind } from '@/lib/canon-db-mapping';
import { CANON_TABLES } from '@/lib/canon-entry-tables';

const noStore = { 'cache-control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; kind: string; entryId: string }> }) {
  if (!db) return NextResponse.json({ ok: false, code: 'DATABASE_UNAVAILABLE', error: 'Database not initialized' }, { status: 503, headers: noStore });
  const database = db;
  try {
    const { id: projectId, kind: rawKind, entryId } = await params;
    if (!(CANON_KINDS as readonly string[]).includes(rawKind)) {
      return NextResponse.json({ ok: false, code: 'UNKNOWN_CANON_KIND', error: `Unknown canon section "${rawKind}"` }, { status: 404, headers: noStore });
    }
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);
    if (!UUID.test(entryId)) return NextResponse.json({ ok: false, code: 'NOT_FOUND', error: 'Canon entry not found in this project' }, { status: 404, headers: noStore });
    const { table, entity } = CANON_TABLES[rawKind as CanonKind];
    const deleted = await database.transaction(async (tx) => {
      const rows = await tx.delete(table).where(and(eq(table.id, entryId), eq(table.projectId, projectId))).returning();
      if (rows.length) await logVersion(tx, { projectId, userId, action: 'delete', entityType: entity, entityId: entryId, changeData: rows[0] });
      return rows.length;
    });
    if (!deleted) return NextResponse.json({ ok: false, code: 'NOT_FOUND', error: 'Canon entry not found in this project' }, { status: 404, headers: noStore });
    return NextResponse.json({ ok: true }, { headers: noStore });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    console.error('Canon entry delete failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'CANON_DELETE_FAILED', error: 'Could not delete the canon entry' }, { status: 500, headers: noStore });
  }
}

export const dynamic = 'force-dynamic';
