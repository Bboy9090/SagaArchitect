import { NextResponse } from 'next/server';
import { AuthError, requireUser } from '@/lib/auth-helpers';
import { RateLimitError } from '@/lib/api-errors';
import { consumeRateLimit } from '@/lib/rate-limit/rate-limiter';
import type { RateLimitPolicyName } from '@/lib/rate-limit/policies';

const noStore = { 'cache-control': 'no-store' };

/**
 * Workbench AI routes spend provider credits, so they require a signed-in user and a per-user
 * rate limit before any provider call. Returns the user id, or a response to send instead.
 */
export async function guardAiRequest(req: Request, policy: RateLimitPolicyName): Promise<{ userId: string } | { response: NextResponse }> {
  let userId: string;
  try {
    userId = await requireUser();
  } catch (error) {
    if (error instanceof AuthError) return { response: NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: 'Sign in to use AI tools.' }, { status: 401, headers: noStore }) };
    throw error;
  }
  try {
    await consumeRateLimit(req, policy, userId);
  } catch (error) {
    if (error instanceof RateLimitError) {
      return { response: NextResponse.json({ ok: false, code: 'RATE_LIMITED', error: error.message }, { status: 429, headers: { ...noStore, 'retry-after': String(error.retryAfterSeconds) } }) };
    }
    throw error;
  }
  return { userId };
}

export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > maxBytes) throw new RangeError('Request body too large');
  const text = await req.text();
  if (text.length > maxBytes) throw new RangeError('Request body too large');
  return JSON.parse(text);
}

export function badRequest(message: string, status = 400) {
  return NextResponse.json({ ok: false, code: status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INVALID_REQUEST', error: message }, { status, headers: noStore });
}

/** No AI provider configured: the feature is unavailable. No placeholder output in any environment. */
export function aiUnavailable() {
  return NextResponse.json({ ok: false, code: 'AI_PROVIDER_NOT_CONFIGURED', error: 'AI is not set up for this workspace. An administrator must configure an AI provider (OpenAI, Gemini or Groq).' }, { status: 503, headers: noStore });
}

/** A provider is configured but cannot generate images. */
export function aiImageUnsupported(provider: string) {
  return NextResponse.json({ ok: false, code: 'AI_IMAGE_UNSUPPORTED', error: `The configured AI provider (${provider}) cannot generate images. Configure OpenAI or Gemini for AI Image.` }, { status: 501, headers: noStore });
}
