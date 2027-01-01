/**
 * POST /api/db/projects/{id}/canon/{kind} — create or update one cloud canon entry
 * (kind: factions | locations | timeline | arcs | lore) for the signed-in owner.
 * Body: the entry in app (snake_case) shape; `id` updates an existing entry of this project.
 * Validation errors → 400 with the reason; nothing is invented or silently dropped.
 */
import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { AuthError, requireOwnedProject, requireUser } from '@/lib/auth-helpers';
import { logVersion } from '@/lib/version-history';
import { CANON_KINDS, CanonEntryError, canonEntryToRow, type CanonKind } from '@/lib/canon-db-mapping';
import { CANON_TABLES } from '@/lib/canon-entry-tables';

const noStore = { 'cache-control': 'no-store' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  if (!db) return NextResponse.json({ ok: false, code: 'DATABASE_UNAVAILABLE', error: 'Database not initialized' }, { status: 503, headers: noStore });
  const database = db;
  try {
    const { id: projectId, kind: rawKind } = await params;
    if (!(CANON_KINDS as readonly string[]).includes(rawKind)) {
      return NextResponse.json({ ok: false, code: 'UNKNOWN_CANON_KIND', error: `Unknown canon section "${rawKind}"` }, { status: 404, headers: noStore });
    }
    const kind = rawKind as CanonKind;
    const userId = await requireUser();
    await requireOwnedProject(projectId, userId);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, code: 'INVALID_JSON', error: 'Request body must be JSON' }, { status: 400, headers: noStore }); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ ok: false, code: 'INVALID_ENTRY', error: 'Entry must be an object' }, { status: 400, headers: noStore });

    const { table, map, entity } = CANON_TABLES[kind];
    const entryId = typeof body.id === 'string' && UUID.test(body.id) ? body.id : crypto.randomUUID();

    const saved = await database.transaction(async (tx) => {
      const [existing] = await tx.select().from(table).where(eq(table.id, entryId)).limit(1);
      if (existing && existing.projectId !== projectId) throw new CanonEntryError('Entry belongs to another project');
      const values = canonEntryToRow(kind, body, { existingArcType: existing && 'type' in existing ? String(existing.type ?? '') : undefined });
      const row = existing
        ? (await tx.update(table).set({ ...values, version: existing.version + 1, updatedAt: new Date() } as never).where(eq(table.id, entryId)).returning())[0]
        : (await tx.insert(table).values({ ...values, id: entryId, projectId } as never).returning())[0];
      await logVersion(tx, { projectId, userId, action: existing ? 'update' : 'create', entityType: entity, entityId: entryId, changeData: values });
      return row;
    });
    return NextResponse.json({ ok: true, data: map(saved as never) }, { headers: noStore });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: error.message }, { status: error.status, headers: noStore });
    if (error instanceof CanonEntryError) return NextResponse.json({ ok: false, code: 'INVALID_ENTRY', error: error.message }, { status: 400, headers: noStore });
    console.error('Canon entry save failed:', error instanceof Error ? error.message : 'unknown');
    return NextResponse.json({ ok: false, code: 'CANON_SAVE_FAILED', error: 'Could not save the canon entry' }, { status: 500, headers: noStore });
  }
}

export const dynamic = 'force-dynamic';
