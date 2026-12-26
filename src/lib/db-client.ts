import type { Universe as Project, Character, Scene, StoryboardPanel, WritingDocument, WritingDocumentRevision, Faction, Location, TimelineEvent, StoryArc, LoreRule, GeneratedStory } from './types';
import type { PhoenixMediaDocument, PhoenixMediaDocumentKind } from './media-composition';
import type { ProjectCanon } from './canon-db-mapping';
import type { PhoenixStudioDocument, PhoenixStudioDocumentEnvelope, PhoenixStudioDocumentKind } from './studio-document';

/** A list could not be loaded. Callers must show this — an outage must never look like an empty list. */
export class DbLoadError extends Error {
  readonly status: number;
  readonly what: string;
  constructor(what: string, status: number, detail?: string) {
    super(`Could not load ${what}${detail ? `: ${detail}` : ` (HTTP ${status})`}`);
    this.name = 'DbLoadError';
    this.status = status;
    this.what = what;
  }
}

async function loadList<T>(url: string, what: string): Promise<T[]> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store' });
  } catch (err) {
    throw new DbLoadError(what, 0, err instanceof Error ? err.message : 'network error');
  }
  let json: { ok?: boolean; data?: unknown; error?: string } = {};
  try { json = await res.json(); } catch { /* non-JSON error body: reported below */ }
  if (!res.ok || !json.ok) throw new DbLoadError(what, res.status, typeof json.error === 'string' ? json.error : undefined);
  if (json.data !== undefined && !Array.isArray(json.data)) throw new DbLoadError(what, res.status, 'unexpected response shape');
  return (json.data ?? []) as T[];
}

async function handleResponse<T>(res: Response): Promise<T> {
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Database operation failed');
  }
  return json.data as T;
}

// PROJECTS
export async function dbGetProjects(): Promise<Project[]> {
  return loadList<Project>('/api/db/projects', 'projects');
}

export async function dbCreateProject(data: Partial<Project>, idempotencyKey = crypto.randomUUID()): Promise<Project> {
  const res = await fetch('/api/db/projects', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(data),
  });
  return handleResponse<Project>(res);
}

export async function dbGetProject(id: string): Promise<Project> {
  const res = await fetch(`/api/db/projects/${id}`);
  return handleResponse<Project>(res);
}

export async function dbUpdateProject(id: string, data: Partial<Project>): Promise<Project> {
  const expectedVersion = typeof data.version === 'number' ? data.version : (await dbGetProject(id)).version ?? 1;
  const res = await fetch(`/api/db/projects/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': `"${expectedVersion}"` },
    body: JSON.stringify({ ...data, expected_version: expectedVersion }),
  });
  return handleResponse<Project>(res);
}

export async function dbDeleteProject(id: string): Promise<void> {
  const res = await fetch(`/api/db/projects/${id}`, {
    method: 'DELETE',
    headers: { 'X-Confirm-Project-Id': id },
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to delete project');
  }
}

// CHARACTERS
export async function dbGetCharacters(projectId: string): Promise<Character[]> {
  return loadList<Character>(`/api/db/projects/${encodeURIComponent(projectId)}/characters`, 'characters');
}

export async function dbSaveCharacter(projectId: string, character: Character): Promise<Character> {
  const res = await fetch(`/api/db/projects/${projectId}/characters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(character),
  });
  return handleResponse<Character>(res);
}

export async function dbDeleteCharacter(characterId: string): Promise<void> {
  const res = await fetch(`/api/db/characters/${characterId}`, {
    method: 'DELETE',
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to delete character');
  }
}

// CANON (read-only bible). Throws on failure — an outage must not look like an empty canon.
export async function dbGetCanon(projectId: string): Promise<ProjectCanon> {
  const res = await fetch(`/api/db/projects/${encodeURIComponent(projectId)}/canon`, { cache: 'no-store' });
  let json: { ok?: boolean; data?: ProjectCanon; error?: string } = {};
  try { json = await res.json(); } catch { /* handled below */ }
  if (!res.ok || !json.ok || !json.data) throw new Error(json.error || `Canon request failed (HTTP ${res.status})`);
  return json.data;
}

/** Editable cloud canon sections and the entry type each one stores. */
export interface CanonEntryTypes { factions: Faction; locations: Location; timeline: TimelineEvent; arcs: StoryArc; lore: LoreRule }
export type CanonSection = keyof CanonEntryTypes;

async function canonWrite<T>(url: string, init: RequestInit, action: string): Promise<T> {
  let res: Response;
  try { res = await fetch(url, { ...init, cache: 'no-store' }); }
  catch (err) { throw new Error(`Could not ${action}: ${err instanceof Error ? err.message : 'network error'}`); }
  let json: { ok?: boolean; data?: T; error?: string } = {};
  try { json = await res.json(); } catch { /* reported below */ }
  if (!res.ok || !json.ok) throw new Error(`Could not ${action}: ${json.error || `HTTP ${res.status}`}`);
  return json.data as T;
}

/** Create or update one cloud canon entry; returns the stored entry (server id). */
export async function dbSaveCanonEntry<K extends CanonSection>(projectId: string, section: K, entry: CanonEntryTypes[K]): Promise<CanonEntryTypes[K]> {
  return canonWrite<CanonEntryTypes[K]>(`/api/db/projects/${encodeURIComponent(projectId)}/canon/${section}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry),
  }, `save ${section} entry`);
}

export async function dbDeleteCanonEntry(projectId: string, section: CanonSection, entryId: string): Promise<void> {
  await canonWrite<unknown>(`/api/db/projects/${encodeURIComponent(projectId)}/canon/${section}/${encodeURIComponent(entryId)}`, { method: 'DELETE' }, `delete ${section} entry`);
}

/**
 * Save several entries in order. Stops at the first failure and reports how many were saved,
 * so a partial save is never presented as complete.
 */
export async function dbSaveCanonEntries<K extends CanonSection>(projectId: string, section: K, entries: CanonEntryTypes[K][]): Promise<CanonEntryTypes[K][]> {
  const saved: CanonEntryTypes[K][] = [];
  for (const entry of entries) {
    try { saved.push(await dbSaveCanonEntry(projectId, section, entry)); }
    catch (err) {
      const e = new Error(`Saved ${saved.length} of ${entries.length} ${section} entries; ${err instanceof Error ? err.message : 'the rest failed'}`) as Error & { saved: CanonEntryTypes[K][] };
      e.saved = saved;
      throw e;
    }
  }
  return saved;
}

// GENERATED STORIES (AI draft generator). Loads throw on failure; saves report the server's reason.
export async function dbGetStories(projectId: string): Promise<GeneratedStory[]> {
  return loadList<GeneratedStory>(`/api/db/projects/${encodeURIComponent(projectId)}/stories`, 'saved stories');
}

export async function dbSaveStory(projectId: string, story: GeneratedStory): Promise<GeneratedStory> {
  return canonWrite<GeneratedStory>(`/api/db/projects/${encodeURIComponent(projectId)}/stories`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(story),
  }, 'save the story');
}

export async function dbDeleteStory(projectId: string, storyId: string): Promise<void> {
  await canonWrite<unknown>(`/api/db/projects/${encodeURIComponent(projectId)}/stories/${encodeURIComponent(storyId)}`, { method: 'DELETE' }, 'delete the story');
}

// SCENES
export async function dbGetScenes(projectId: string): Promise<Scene[]> {
  return loadList<Scene>(`/api/db/projects/${encodeURIComponent(projectId)}/scenes`, 'scenes');
}

export async function dbSaveScene(projectId: string, scene: Scene): Promise<Scene> {
  const res = await fetch(`/api/db/projects/${projectId}/scenes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(scene),
  });
  return handleResponse<Scene>(res);
}

export async function dbDeleteScene(sceneId: string): Promise<void> {
  const res = await fetch(`/api/db/scenes/${sceneId}`, {
    method: 'DELETE',
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to delete scene');
  }
}

// WRITING DOCUMENTS
export async function dbGetWritingDocuments(projectId: string): Promise<WritingDocument[]> {
  const res = await fetch(`/api/db/projects/${projectId}/writing-documents`);
  return handleResponse<WritingDocument[]>(res);
}

export async function dbSaveWritingDocument(projectId: string, document: WritingDocument): Promise<WritingDocument> {
  const res = await fetch(`/api/db/projects/${projectId}/writing-documents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(document),
  });
  return handleResponse<WritingDocument>(res);
}

export async function dbReorderWritingDocuments(projectId: string, documents: WritingDocument[]): Promise<WritingDocument[]> {
  const payload = documents.map(document => ({ id: document.id, parent_id: document.parent_id, order: document.order, version: document.version }));
  const res = await fetch(`/api/db/projects/${projectId}/writing-documents/reorder`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  return handleResponse<WritingDocument[]>(res);
}

export async function dbDeleteWritingDocument(documentId: string): Promise<void> {
  const res = await fetch(`/api/db/writing-documents/${documentId}`, { method: 'DELETE' });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to delete writing document');
}

export async function dbGetWritingDocumentRevisions(documentId: string): Promise<WritingDocumentRevision[]> {
  const res = await fetch(`/api/db/writing-documents/${documentId}/revisions`);
  return handleResponse<WritingDocumentRevision[]>(res);
}

export async function dbRestoreWritingDocument(documentId: string, revisionId: string): Promise<WritingDocument> {
  const res = await fetch(`/api/db/writing-documents/${documentId}/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision_id: revisionId }),
  });
  return handleResponse<WritingDocument>(res);
}

// STORYBOARD PANELS
export async function dbGetStoryboardPanels(sceneId: string): Promise<StoryboardPanel[]> {
  return loadList<StoryboardPanel>(`/api/db/scenes/${encodeURIComponent(sceneId)}/storyboard`, 'storyboard panels');
}

export async function dbSaveStoryboardPanel(sceneId: string, panel: StoryboardPanel): Promise<StoryboardPanel> {
  const res = await fetch(`/api/db/scenes/${sceneId}/storyboard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(panel),
  });
  return handleResponse<StoryboardPanel>(res);
}

export async function dbDeleteStoryboardPanel(panelId: string): Promise<void> {
  const res = await fetch(`/api/db/storyboard/${panelId}`, {
    method: 'DELETE',
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to delete panel');
  }
}

export async function dbAttachAssetToStoryboardPanel(panelId: string, assetId: string): Promise<void> {
  const res = await fetch(`/api/db/storyboard/${panelId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ asset_id: assetId }),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to attach asset to panel');
  }
}

export async function dbClearStoryboardPanelAsset(panelId: string): Promise<void> {
  const res = await fetch(`/api/db/storyboard/${panelId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ asset_id: null }),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to clear panel asset');
  }
}

// ASSETS
export interface ProjectAsset {
  id: string;
  project_id: string;
  name: string;
  file_size: number;
  mime_type: string;
  storage_provider: string;
  created_at: string;
  updated_at: string;
  serve_url: string;
}

export async function dbGetAssets(projectId: string): Promise<ProjectAsset[]> {
  return loadList<ProjectAsset>(`/api/db/projects/${encodeURIComponent(projectId)}/assets`, 'project assets');
}

export async function dbUploadAsset(projectId: string, file: File): Promise<ProjectAsset> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('projectId', projectId);

  const res = await fetch('/api/db/assets/upload', {
    method: 'POST',
    body: formData,
  });
  return handleResponse<ProjectAsset>(res);
}

export async function dbRenameAsset(assetId: string, name: string): Promise<ProjectAsset> {
  const res = await fetch(`/api/db/assets/${assetId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return handleResponse<ProjectAsset>(res);
}

export async function dbDeleteAsset(assetId: string): Promise<void> {
  const res = await fetch(`/api/db/assets/${assetId}`, {
    method: 'DELETE',
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Failed to delete asset');
  }
}

// PDF EXPORT
export async function dbExportProjectPdf(projectId: string): Promise<Blob> {
  const res = await fetch(`/api/db/projects/${projectId}/export/pdf`, {
    method: 'POST',
  });
  if (!res.ok) {
    let errMsg = 'PDF export failed';
    try {
      const json = await res.json();
      errMsg = json.error || errMsg;
    } catch {
      // Non-JSON body — keep generic message.
    }
    throw new Error(errMsg);
  }
  return res.blob();
}


// MEDIA DOCUMENTS
const mediaDocumentVersions = new Map<string, number>();
const mediaDocumentSaveQueues = new Map<string, Promise<PhoenixMediaDocument>>();

function mediaDocumentKey(projectId: string, kind: PhoenixMediaDocumentKind): string {
  return `${projectId}:${kind}`;
}

export async function dbGetMediaDocument(projectId: string, kind: PhoenixMediaDocumentKind): Promise<PhoenixMediaDocument | null> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents?kind=${encodeURIComponent(kind)}`);
  const document = await handleResponse<PhoenixMediaDocument | null>(res);
  if (document) mediaDocumentVersions.set(mediaDocumentKey(projectId, kind), document.version || 1);
  return document;
}

export async function dbGetComicPages(projectId: string): Promise<PhoenixMediaDocument[]> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents?prefix=comic_page`);
  const documents = await handleResponse<PhoenixMediaDocument[]>(res);
  for (const document of documents) {
    mediaDocumentVersions.set(mediaDocumentKey(projectId, document.kind), document.version || 1);
  }
  return documents;
}

export function dbSaveMediaDocument(projectId: string, document: PhoenixMediaDocument): Promise<PhoenixMediaDocument> {
  const key = mediaDocumentKey(projectId, document.kind);
  const previous = mediaDocumentSaveQueues.get(key) || Promise.resolve(document);
  const next = previous.catch(() => document).then(async () => {
    const expectedVersion = mediaDocumentVersions.get(key) ?? document.version ?? 1;
    const res = await fetch(`/api/db/projects/${projectId}/media-documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: document.kind, document: { ...document, version: expectedVersion } }),
    });
    const saved = await handleResponse<PhoenixMediaDocument>(res);
    mediaDocumentVersions.set(key, saved.version || expectedVersion);
    return saved;
  });
  mediaDocumentSaveQueues.set(key, next);
  void next.finally(() => {
    if (mediaDocumentSaveQueues.get(key) === next) mediaDocumentSaveQueues.delete(key);
  });
  return next;
}


export interface MediaDocumentRevisionSummary {
  id: string;
  action: string;
  version: number;
  label: string | null;
  reason: string | null;
  created_at: string;
}

export async function dbGetMediaDocumentHistory(
  projectId: string,
  kind: PhoenixMediaDocumentKind,
): Promise<MediaDocumentRevisionSummary[]> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents/history?kind=${encodeURIComponent(kind)}`);
  return handleResponse<MediaDocumentRevisionSummary[]>(res);
}

export async function dbCreateMediaDocumentSnapshot(
  projectId: string,
  kind: PhoenixMediaDocumentKind,
  label?: string,
): Promise<MediaDocumentRevisionSummary> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, label }),
  });
  return handleResponse<MediaDocumentRevisionSummary>(res);
}

export async function dbRestoreMediaDocument(
  projectId: string,
  kind: PhoenixMediaDocumentKind,
  historyId: string,
  expectedVersion: number,
): Promise<PhoenixMediaDocument> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, history_id: historyId, expected_version: expectedVersion }),
  });
  const restored = await handleResponse<PhoenixMediaDocument>(res);
  mediaDocumentVersions.set(mediaDocumentKey(projectId, kind), restored.version || expectedVersion + 1);
  return restored;
}

export async function dbDeleteComicPage(projectId: string, kind: PhoenixMediaDocumentKind): Promise<void> {
  const res = await fetch(`/api/db/projects/${projectId}/media-documents?kind=${encodeURIComponent(kind)}`, { method: 'DELETE' });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || 'Failed to delete comic page');
  const key = mediaDocumentKey(projectId, kind);
  mediaDocumentVersions.delete(key);
  mediaDocumentSaveQueues.delete(key);
}


// STUDIO TIMELINE DOCUMENTS
const studioDocumentVersions = new Map<string, number>();
const studioDocumentSaveQueues = new Map<string, Promise<PhoenixStudioDocument>>();
const studioDocumentFingerprints = new Map<string, string>();

function studioDocumentKey(projectId: string, kind: PhoenixStudioDocumentKind): string {
  return `${projectId}:${kind}`;
}

export async function dbGetStudioDocument<T extends PhoenixStudioDocument>(
  projectId: string,
  kind: PhoenixStudioDocumentKind,
): Promise<T | null> {
  const res = await fetch(`/api/db/projects/${projectId}/studio-documents?kind=${encodeURIComponent(kind)}`);
  const envelope = await handleResponse<PhoenixStudioDocumentEnvelope<T> | null>(res);
  const key = studioDocumentKey(projectId, kind);
  if (!envelope) {
    studioDocumentVersions.set(key, 0);
    studioDocumentFingerprints.delete(key);
    return null;
  }
  studioDocumentVersions.set(key, envelope.version);
  studioDocumentFingerprints.set(key, JSON.stringify(envelope.document));
  return envelope.document;
}

export function dbSaveStudioDocument<T extends PhoenixStudioDocument>(
  projectId: string,
  kind: PhoenixStudioDocumentKind,
  document: T,
): Promise<T> {
  const key = studioDocumentKey(projectId, kind);
  const fingerprint = JSON.stringify(document);
  if (studioDocumentFingerprints.get(key) === fingerprint) return Promise.resolve(document);
  const previous = studioDocumentSaveQueues.get(key) || Promise.resolve(document);
  const next = previous.catch(() => document).then(async () => {
    const expectedVersion = studioDocumentVersions.get(key) ?? 0;
    const res = await fetch(`/api/db/projects/${projectId}/studio-documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, document, expected_version: expectedVersion }),
    });
    const envelope = await handleResponse<PhoenixStudioDocumentEnvelope<T>>(res);
    studioDocumentVersions.set(key, envelope.version);
    studioDocumentFingerprints.set(key, fingerprint);
    return envelope.document;
  });
  studioDocumentSaveQueues.set(key, next as Promise<PhoenixStudioDocument>);
  void next.finally(() => {
    if (studioDocumentSaveQueues.get(key) === next) studioDocumentSaveQueues.delete(key);
  });
  return next;
}


export interface StudioDocumentRevisionSummary {
  id: string;
  action: string;
  version: number;
  label: string | null;
  reason: string | null;
  created_at: string;
}

export async function dbGetStudioDocumentHistory(
  projectId: string,
  kind: PhoenixStudioDocumentKind,
): Promise<StudioDocumentRevisionSummary[]> {
  const res = await fetch(`/api/db/projects/${projectId}/studio-documents/history?kind=${encodeURIComponent(kind)}`);
  return handleResponse<StudioDocumentRevisionSummary[]>(res);
}

export async function dbCreateStudioDocumentSnapshot(
  projectId: string,
  kind: PhoenixStudioDocumentKind,
  label?: string,
): Promise<StudioDocumentRevisionSummary> {
  const res = await fetch(`/api/db/projects/${projectId}/studio-documents/history`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, label }),
  });
  return handleResponse<StudioDocumentRevisionSummary>(res);
}

export async function dbRestoreStudioDocument<T extends PhoenixStudioDocument>(
  projectId: string,
  kind: PhoenixStudioDocumentKind,
  historyId: string,
): Promise<T> {
  const key = studioDocumentKey(projectId, kind);
  const expectedVersion = studioDocumentVersions.get(key);
  if (!expectedVersion || expectedVersion < 1) {
    throw new Error('Studio Cloud version is unavailable. Reload the timeline before restoring.');
  }
  const res = await fetch(`/api/db/projects/${projectId}/studio-documents/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, history_id: historyId, expected_version: expectedVersion }),
  });
  const envelope = await handleResponse<PhoenixStudioDocumentEnvelope<T>>(res);
  studioDocumentVersions.set(key, envelope.version);
  studioDocumentFingerprints.set(key, JSON.stringify(envelope.document));
  return envelope.document;
}
