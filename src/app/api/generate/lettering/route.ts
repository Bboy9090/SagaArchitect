/**
 * POST /api/generate/lettering — AI Letterer for the Creator Workbench.
 * Writes dialogue, captions and SFX for comic panels through the shared AI provider.
 * Signed-in + rate-limited. No provider: 503 AI_PROVIDER_NOT_CONFIGURED in every environment (no placeholder text).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getAiProvider, hasConfiguredAiProvider } from '@/lib/ai-provider';
import { aiProviderFailureResponse } from '@/lib/ai-generation-policy';
import { AiInputError, buildLetteringPrompt, parseLetteringOutput, parseLetteringRequest } from '@/lib/workbench/ai';
import { aiUnavailable, badRequest, guardAiRequest, readJson } from '@/lib/workbench/ai-route-guard';

export async function POST(req: NextRequest) {
  const guard = await guardAiRequest(req, 'aiLettering');
  if ('response' in guard) return guard.response;

  let request;
  try {
    request = parseLetteringRequest(await readJson(req, 64 * 1024));
  } catch (error) {
    if (error instanceof RangeError) return badRequest('Request body too large', 413);
    if (error instanceof AiInputError) return badRequest(error.message);
    return badRequest('Request body must be valid JSON');
  }

  if (!hasConfiguredAiProvider()) {
    return aiUnavailable();
  }

  try {
    const { client, model, provider } = getAiProvider();
    const completion = await client.chat.completions.create({
      model,
      messages: [{ role: 'user', content: buildLetteringPrompt(request) }],
      response_format: { type: 'json_object' },
    });
    const content = completion.choices[0]?.message?.content;
    if (!content) return aiProviderFailureResponse('empty_response');
    let lettering;
    try {
      lettering = parseLetteringOutput(content, request.panels.length);
    } catch {
      return aiProviderFailureResponse('malformed_response');
    }
    return NextResponse.json({ lettering, provider, model }, { headers: { 'cache-control': 'no-store', 'x-phoenix-generation-mode': 'live' } });
  } catch (error) {
    console.error('Lettering generation error:', error instanceof Error ? error.message : 'unknown');
    return aiProviderFailureResponse('provider_error');
  }
}
