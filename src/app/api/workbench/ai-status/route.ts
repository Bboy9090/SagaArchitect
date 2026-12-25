/**
 * GET /api/workbench/ai-status — which Workbench AI tools can actually run right now.
 * Reports configuration only (no provider call, no key material). Signed-in users only.
 */
import { NextResponse } from 'next/server';
import { AuthError, requireUser } from '@/lib/auth-helpers';
import { configuredAiProviderName, hasConfiguredAiImageProvider } from '@/lib/ai-provider';

export async function GET() {
  try {
    await requireUser();
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ ok: false, code: 'UNAUTHORIZED', error: 'Sign in to use AI tools.' }, { status: 401 });
    throw error;
  }
  const provider = configuredAiProviderName();
  return NextResponse.json(
    { ok: true, provider, text: provider !== null, image: hasConfiguredAiImageProvider() },
    { headers: { 'cache-control': 'no-store' } },
  );
}
