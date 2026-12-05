import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const generationRoutes = [
  'src/app/api/generate/universe/route.ts',
  'src/app/api/generate/arc/route.ts',
  'src/app/api/generate/factions/route.ts',
  'src/app/api/generate/locations/route.ts',
  'src/app/api/generate/timeline/route.ts',
  'src/app/api/generate/characters/route.ts',
  'src/app/api/generate/story/route.ts',
  'src/app/api/shared-lore-pool/generate/route.ts',
  'src/app/api/director/plan/route.ts',
];

test('production generation routes import the fail-closed AI policy', () => {
  for (const path of generationRoutes) {
    const source = readFileSync(path, 'utf8');
    assert.match(source, /ai-generation-policy/, `${path} must use the shared AI generation truth policy`);
  }
});

test('generation routes use centralized provider selection', () => {
  for (const path of generationRoutes) {
    const source = readFileSync(path, 'utf8');
    assert.match(source, /ai-provider/, `${path} must use the shared AI provider selector`);
    assert.doesNotMatch(source, /new OpenAI\(/, `${path} must not construct provider clients directly`);
  }

  const provider = readFileSync('src/lib/ai-provider.ts', 'utf8');
  assert.match(provider, /AI_PROVIDER/);
  assert.match(provider, /OPENAI_API_KEY/);
  assert.match(provider, /GEMINI_API_KEY/);
  assert.match(provider, /GROQ_API_KEY/);
  assert.match(provider, /generativelanguage\.googleapis\.com\/v1beta\/openai/);
  assert.match(provider, /api\.groq\.com\/openai\/v1/);
});

test('AI truth policy rejects production-like mock generation', () => {
  const source = readFileSync('src/lib/ai-generation-policy.ts', 'utf8');
  assert.match(source, /production.*staging.*preview/s);
  assert.match(source, /AI_PROVIDER_NOT_CONFIGURED/);
  assert.match(source, /AI_PROVIDER_FAILED/);
  assert.match(source, /x-phoenix-generation-mode/);
});

test('production readiness requires the live AI provider', () => {
  const source = readFileSync('src/app/api/health/ready/route.ts', 'utf8');
  assert.match(source, /name: 'ai-provider'/);
  assert.match(source, /required: productionLike\(\)/);
  assert.match(source, /production-like environments do not return mock generation/);
  assert.match(source, /hasConfiguredAiProvider\(\)/);
  assert.match(source, /configuredAiProviderName\(\)/);
});

test('ollama provider stays development-only, never auto-selects, and rejects non-HTTP URLs', () => {
  const provider = readFileSync('src/lib/ai-provider.ts', 'utf8');
  assert.match(provider, /ollama:\s*\(\)\s*=>\s*\{\s*if\s*\(isProductionLikeGenerationEnvironment\(\)\)\s*return null;/s);
  assert.match(provider, /for \(const provider of \['openai', 'gemini', 'groq'\] as const\)/);
  assert.match(provider, /parsed\.protocol !== 'http:' && parsed\.protocol !== 'https:'/);

  const prodCheck = spawnSync(process.execPath, ['scripts/check-env.mjs', '--production'], {
    env: { ...process.env, AI_PROVIDER: 'ollama' },
    encoding: 'utf8',
  });
  assert.equal(prodCheck.status, 1);
  assert.match(prodCheck.stderr, /AI_PROVIDER=ollama is development-only/);

  const badUrlCheck = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
    env: { ...process.env, APP_ENV: 'development', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'file:///etc/passwd' },
    encoding: 'utf8',
  });
  assert.equal(badUrlCheck.status, 1);
  assert.match(badUrlCheck.stderr, /OLLAMA_BASE_URL must be a valid HTTP or HTTPS URL/);

  const devCheck = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
    env: { ...process.env, APP_ENV: 'development', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:11434/v1' },
    encoding: 'utf8',
  });
  assert.equal(devCheck.status, 0, devCheck.stderr);
});
