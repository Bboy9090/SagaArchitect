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
  'src/app/api/generate/lettering/route.ts',
  'src/app/api/generate/image/route.ts',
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

  // Isolate this fixture from CI's APP_ENV=test and test-auth flag.
  // The child runs only the environment validator, not a provider or database.
  const fixtureEnv = { APP_ENV: 'development', STORAGE_PROVIDER: 'local', RATE_LIMIT_PROVIDER: 'memory' };
  if (process.platform === 'win32' && process.env.SystemRoot) fixtureEnv.SystemRoot = process.env.SystemRoot;
  const prodCheck = spawnSync(process.execPath, ['scripts/check-env.mjs', '--production'], {
    env: { ...fixtureEnv, AI_PROVIDER: 'ollama' },
    encoding: 'utf8',
  });
  assert.equal(prodCheck.status, 1);
  assert.match(prodCheck.stderr, /AI_PROVIDER=ollama is development-only/);

  const badUrlCheck = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
    env: { ...fixtureEnv, APP_ENV: 'development', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'file:///etc/passwd' },
    encoding: 'utf8',
  });
  assert.equal(badUrlCheck.status, 1);
  assert.match(badUrlCheck.stderr, /OLLAMA_BASE_URL must be a valid HTTP or HTTPS URL/);

  const devCheck = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
    env: { ...fixtureEnv, APP_ENV: 'development', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:11434/v1' },
    encoding: 'utf8',
  });
  assert.equal(devCheck.status, 0, devCheck.stderr);
  for (const APP_ENV of ['staging', 'preview']) {
    const blocked = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
      env: { ...fixtureEnv, APP_ENV, AI_PROVIDER: 'ollama' }, encoding: 'utf8',
    });
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /AI_PROVIDER=ollama is development-only/);
  }
  const authGuard = spawnSync(process.execPath, ['scripts/check-env.mjs'], {
    env: { ...fixtureEnv, AI_PROVIDER: 'ollama', ENABLE_TEST_AUTH_BYPASS: 'true' },
    encoding: 'utf8',
  });
  assert.equal(authGuard.status, 1);
  assert.match(authGuard.stderr, /ENABLE_TEST_AUTH_BYPASS may only be enabled when APP_ENV=test/);
});
