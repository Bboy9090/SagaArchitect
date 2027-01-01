/**
 * Client side of the AI generation truth boundary.
 *
 * Generated canon (worlds, characters, factions, locations, timelines, arcs,
 * stories) is only accepted when the server marks it as live provider output
 * (`x-phoenix-generation-mode: live`). Built-in sample data from a server with
 * no AI provider, provider failures, and malformed responses are surfaced as
 * errors and never saved.
 */

export class GenerationError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 0, code = 'GENERATION_FAILED') {
    super(message);
    this.name = 'GenerationError';
    this.status = status;
    this.code = code;
  }
}

type Picker<T> = (data: Record<string, unknown>) => T | undefined | null;

/**
 * POST a generation request and return the picked live payload.
 * @param what plural noun for messages, e.g. "characters".
 */
export async function requestGeneration<T>(
  url: string,
  body: unknown,
  pick: Picker<T>,
  what: string,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch (err) {
    throw new GenerationError(`Could not reach the server to generate ${what}: ${err instanceof Error ? err.message : String(err)}`);
  }

  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const serverMessage = data && typeof data.error === 'string' ? data.error : '';
    const code = data && typeof data.code === 'string' ? data.code : `HTTP_${res.status}`;
    throw new GenerationError(
      `AI generation of ${what} failed (HTTP ${res.status})${serverMessage ? `: ${serverMessage}` : ''}. Nothing was saved.`,
      res.status,
      code,
    );
  }

  const mode = res.headers.get('x-phoenix-generation-mode');
  if (mode === 'mock') {
    throw new GenerationError(
      `No AI provider is configured on this server, so it returned built-in sample ${what} instead of real AI output. Nothing was saved.`,
      res.status,
      'AI_PROVIDER_NOT_CONFIGURED',
    );
  }
  if (mode !== 'live') {
    throw new GenerationError(
      `The server did not mark this response as live AI output, so nothing was saved.`,
      res.status,
      'UNVERIFIED_GENERATION',
    );
  }

  const picked = data ? pick(data) : undefined;
  if (picked === undefined || picked === null || (Array.isArray(picked) && picked.length === 0)) {
    throw new GenerationError(`The AI response did not contain any ${what}. Nothing was saved.`, res.status, 'EMPTY_GENERATION');
  }
  return picked;
}

/** Pick a non-empty array field. */
export function pickArray<T>(field: string): Picker<T[]> {
  return (data) => (Array.isArray(data[field]) ? (data[field] as T[]) : undefined);
}

/** Pick a non-null object field. */
export function pickObject<T>(field: string): Picker<T> {
  return (data) => {
    const value = data[field];
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : undefined;
  };
}

/** Generated items are added after the existing ones; nothing already saved is replaced. */
export function appendGenerated<T>(existing: readonly T[], generated: readonly T[]): T[] {
  return [...existing, ...generated];
}
