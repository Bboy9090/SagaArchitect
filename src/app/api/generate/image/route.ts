/**
 * POST /api/generate/image — AI Image for the Creator Workbench (text-to-image).
 * Uses the selected provider's images endpoint (OpenAI or Gemini). Signed-in + rate-limited.
 * No image-capable provider: labelled MOCK placeholder in development, 503 in production-like.
 * Provider errors and unverifiable output return 502 AI_PROVIDER_FAILED — never a substitute image.
 */
import { NextRequest, NextResponse } from 'next/server';
import { configuredAiProviderName, getAiImageProvider } from '@/lib/ai-provider';
import { aiProviderFailureResponse, isProductionLikeGenerationEnvironment, mockGenerationResponse } from '@/lib/ai-generation-policy';
import { AiInputError, buildImagePrompt, mockImageDataUrl, parseImageRequest, verifyImageBase64 } from '@/lib/workbench/ai';
import { badRequest, guardAiRequest, readJson } from '@/lib/workbench/ai-route-guard';

export async function POST(req: NextRequest) {
  const guard = await guardAiRequest(req, 'aiImage');
  if ('response' in guard) return guard.response;

  let request;
  try {
    request = parseImageRequest(await readJson(req, 16 * 1024));
  } catch (error) {
    if (error instanceof RangeError) return badRequest('Request body too large', 413);
    if (error instanceof AiInputError) return badRequest(error.message);
    return badRequest('Request body must be valid JSON');
  }

  const image = getAiImageProvider();
  if (!image) {
    const textOnly = configuredAiProviderName();
    if (textOnly && isProductionLikeGenerationEnvironment()) {
      return NextResponse.json({ ok: false, code: 'AI_IMAGE_UNSUPPORTED', error: `The configured AI provider (${textOnly}) has no image generation. Configure OpenAI or Gemini for AI Image.` }, { status: 501, headers: { 'cache-control': 'no-store' } });
    }
    return mockGenerationResponse({ image: mockImageDataUrl(request), size: request.size, note: textOnly ? `${textOnly} has no image endpoint` : 'no AI provider configured' });
  }

  try {
    const result = await image.client.images.generate({
      model: image.model,
      prompt: buildImagePrompt(request),
      size: request.size,
      n: 1,
      ...(image.returnsBase64ByDefault ? {} : { response_format: 'b64_json' as const }),
    });
    const first = result.data?.[0];
    let verified;
    try {
      verified = verifyImageBase64(first?.b64_json);
    } catch {
      return aiProviderFailureResponse('malformed_response');
    }
    return NextResponse.json(
      { image: `data:${verified.mime};base64,${first!.b64_json!.replace(/\s/g, '')}`, size: request.size, bytes: verified.bytes, provider: image.provider, model: image.model, revised_prompt: first?.revised_prompt ?? null },
      { headers: { 'cache-control': 'no-store', 'x-phoenix-generation-mode': 'live' } },
    );
  } catch (error) {
    console.error('Image generation error:', error instanceof Error ? error.message : 'unknown');
    return aiProviderFailureResponse('provider_error');
  }
}
