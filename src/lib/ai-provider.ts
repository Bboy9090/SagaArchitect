import OpenAI from 'openai';
import { isProductionLikeGenerationEnvironment } from '@/lib/ai-generation-policy';

export type AiProviderName = 'openai' | 'gemini' | 'groq' | 'ollama';

type ProviderConfig = {
  apiKey: string;
  baseURL?: string;
  model: string;
  defaultHeaders?: Record<string, string>;
};

const PROVIDERS: Record<AiProviderName, () => ProviderConfig | null> = {
  openai: () => {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      apiKey,
      model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    };
  },
  gemini: () => {
    const apiKey = process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      apiKey,
      baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
      defaultHeaders: {
        'x-goog-api-client': 'phoenix-creator-studio-oai/0.1.0',
      },
    };
  },
  groq: () => {
    const apiKey = process.env.GROQ_API_KEY?.trim();
    if (!apiKey) return null;
    return {
      apiKey,
      baseURL: 'https://api.groq.com/openai/v1',
      model: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b',
    };
  },
  // Local, free inference via Ollama's OpenAI-compatible endpoint. Development only:
  // it is never auto-selected and is refused in production-like environments, where
  // end users cannot reach a developer's machine.
  ollama: () => {
    if (isProductionLikeGenerationEnvironment()) return null;
    const baseURL = process.env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434/v1';
    try {
      const parsed = new URL(baseURL);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    } catch {
      return null;
    }
    return {
      apiKey: process.env.OLLAMA_API_KEY?.trim() || 'ollama',
      baseURL,
      model: process.env.OLLAMA_MODEL?.trim() || 'dolphin3:8b',
    };
  },
};

function explicitProvider(): AiProviderName | null | undefined {
  const raw = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === 'openai' || raw === 'gemini' || raw === 'groq' || raw === 'ollama') return raw;
  return null;
}

export function configuredAiProviderName(): AiProviderName | null {
  const requested = explicitProvider();
  if (requested === null) return null;
  if (requested) return PROVIDERS[requested]() ? requested : null;

  for (const provider of ['openai', 'gemini', 'groq'] as const) {
    if (PROVIDERS[provider]()) return provider;
  }
  return null;
}

export function hasConfiguredAiProvider(): boolean {
  return configuredAiProviderName() !== null;
}

export function getAiProvider(): {
  client: OpenAI;
  model: string;
  provider: AiProviderName;
} {
  const provider = configuredAiProviderName();
  if (!provider) {
    throw new Error('No supported AI provider is configured.');
  }

  const config = PROVIDERS[provider]();
  if (!config) {
    throw new Error(`AI provider "${provider}" is selected but its API key is unavailable.`);
  }

  return {
    provider,
    model: config.model,
    client: new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
      defaultHeaders: config.defaultHeaders,
    }),
  };
}

/**
 * Image generation uses the same selected provider. Only providers with an OpenAI-compatible
 * images endpoint qualify: OpenAI (gpt-image-2 by default) and Gemini (Imagen via its
 * OpenAI-compatible layer). Groq and Ollama have no image endpoint, so this returns null for them.
 */
export function getAiImageProvider(): { client: OpenAI; model: string; provider: AiProviderName; returnsBase64ByDefault: boolean; quality?: 'low' | 'medium' | 'high' | 'auto' } | null {
  const provider = configuredAiProviderName();
  if (provider !== 'openai' && provider !== 'gemini') return null;
  const config = PROVIDERS[provider]();
  if (!config) return null;
  const model = provider === 'openai'
    ? process.env.OPENAI_IMAGE_MODEL?.trim() || 'gpt-image-2'
    : process.env.GEMINI_IMAGE_MODEL?.trim() || 'imagen-3.0-generate-002';
  return {
    provider,
    model,
    // gpt-image-* always returns base64; older/other models need response_format=b64_json.
    returnsBase64ByDefault: model.startsWith('gpt-image'),
    // Cost control for gpt-image models: OPENAI_IMAGE_QUALITY=low|medium|high|auto (unset = provider default).
    quality: model.startsWith('gpt-image') ? imageQuality(process.env.OPENAI_IMAGE_QUALITY) : undefined,
    client: new OpenAI({ apiKey: config.apiKey, baseURL: config.baseURL, defaultHeaders: config.defaultHeaders }),
  };
}

export function hasConfiguredAiImageProvider(): boolean {
  const provider = configuredAiProviderName();
  return provider === 'openai' || provider === 'gemini';
}

function imageQuality(raw: string | undefined): 'low' | 'medium' | 'high' | 'auto' | undefined {
  const v = raw?.trim().toLowerCase();
  return v === 'low' || v === 'medium' || v === 'high' || v === 'auto' ? v : undefined;
}
