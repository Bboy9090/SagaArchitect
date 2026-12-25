/**
 * Creator Workbench AI helpers — pure functions shared by the API routes and the UI.
 * Prompt building, strict validation of model output, and clearly labelled mock data.
 * Nothing here calls a provider; routes do that through the shared ai-provider + policy.
 */

import type { BalloonKind } from './presets';

// ───────────────────────────── AI Letterer ─────────────────────────────

export interface LetteringPanelInput { index: number; description: string; }
export interface LetteringRequest { panels: LetteringPanelInput[]; premise: string; tone: string; canonContext?: string; }
export interface LetteringSuggestion { panel: number; kind: BalloonKind; speaker: string; text: string; }

export const LETTERING_LIMITS = { panels: 24, description: 600, premise: 2000, tone: 120, canon: 12000, text: 220, perPanel: 4 } as const;
const KINDS: BalloonKind[] = ['speech', 'thought', 'shout', 'whisper', 'caption', 'radio', 'sfx'];

export class AiInputError extends Error {}

/** Validate and normalise an incoming lettering request body. */
export function parseLetteringRequest(body: unknown): LetteringRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AiInputError('Request body must be a JSON object');
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.panels) || b.panels.length === 0) throw new AiInputError('At least one panel is required');
  if (b.panels.length > LETTERING_LIMITS.panels) throw new AiInputError(`At most ${LETTERING_LIMITS.panels} panels per request`);
  const panels = b.panels.map((p, i) => {
    const o = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
    const description = typeof o.description === 'string' ? o.description.trim().slice(0, LETTERING_LIMITS.description) : '';
    return { index: i + 1, description };
  });
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const premise = str(b.premise, LETTERING_LIMITS.premise);
  if (!premise && panels.every(p => !p.description)) throw new AiInputError('Describe the scene or at least one panel');
  return { panels, premise, tone: str(b.tone, LETTERING_LIMITS.tone), canonContext: str(b.canonContext, LETTERING_LIMITS.canon) || undefined };
}

export function buildLetteringPrompt(req: LetteringRequest): string {
  const panels = req.panels.map(p => `Panel ${p.index}: ${p.description || '(no description — infer from the scene)'}`).join('\n');
  return [
    req.canonContext ? `${req.canonContext}\n\nStay consistent with the canon above.` : '',
    'You are a professional comic letterer and dialogue writer.',
    `Scene premise: ${req.premise || '(see panels)'}`,
    req.tone ? `Tone: ${req.tone}` : '',
    'Panels in reading order:',
    panels,
    '',
    `Write lettering for every panel: at most ${LETTERING_LIMITS.perPanel} items per panel, each under ${LETTERING_LIMITS.text} characters.`,
    'Comic dialogue is short and punchy. Use captions for narration, sfx for sound effects (one or two words), thought for inner voice.',
    `Allowed kinds: ${KINDS.join(', ')}.`,
    'Return only JSON: {"lettering":[{"panel":1,"kind":"speech","speaker":"NAME","text":"..."}]}',
  ].filter(Boolean).join('\n');
}

/**
 * Strictly validate model output. Unknown kinds become speech, panels outside range are dropped,
 * text is trimmed to limits. Throws if nothing usable remains (caller returns AI_PROVIDER_FAILED).
 */
export function parseLetteringOutput(content: string, panelCount: number): LetteringSuggestion[] {
  let data: unknown;
  try { data = JSON.parse(content); } catch { throw new Error('Model returned invalid JSON'); }
  const list = Array.isArray(data) ? data : (data && typeof data === 'object' ? (data as Record<string, unknown>).lettering : null);
  if (!Array.isArray(list)) throw new Error('Model output has no lettering list');
  const perPanel = new Map<number, number>();
  const out: LetteringSuggestion[] = [];
  for (const raw of list.slice(0, panelCount * LETTERING_LIMITS.perPanel * 2)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const panel = Number(r.panel);
    const text = typeof r.text === 'string' ? r.text.replace(/\s+/g, ' ').trim().slice(0, LETTERING_LIMITS.text) : '';
    if (!Number.isInteger(panel) || panel < 1 || panel > panelCount || !text) continue;
    const n = perPanel.get(panel) ?? 0;
    if (n >= LETTERING_LIMITS.perPanel) continue;
    perPanel.set(panel, n + 1);
    const kind = KINDS.includes(r.kind as BalloonKind) ? (r.kind as BalloonKind) : 'speech';
    const speaker = typeof r.speaker === 'string' ? r.speaker.trim().slice(0, 60) : '';
    out.push({ panel, kind, speaker, text });
  }
  if (!out.length) throw new Error('Model output contained no usable lettering');
  return out;
}

/** Development-only placeholder lettering. Routes label it with x-phoenix-generation-mode: mock. */
export function mockLettering(req: LetteringRequest): LetteringSuggestion[] {
  const out: LetteringSuggestion[] = [];
  for (const p of req.panels) {
    if (p.index === 1) out.push({ panel: 1, kind: 'caption', speaker: '', text: `[MOCK] ${req.premise ? req.premise.slice(0, 80) : 'Scene opens.'}` });
    out.push({ panel: p.index, kind: 'speech', speaker: 'MOCK', text: `[MOCK] Placeholder line for panel ${p.index} — no AI provider configured.` });
  }
  return out;
}

// ───────────────────────────── AI Image ─────────────────────────────

export const IMAGE_SIZES = ['1024x1024', '1536x1024', '1024x1536'] as const;
export type ImageSize = typeof IMAGE_SIZES[number];

export const IMAGE_STYLES: { id: string; label: string; suffix: string }[] = [
  { id: 'none', label: 'As written', suffix: '' },
  { id: 'comic-ink', label: 'Comic ink', suffix: 'bold comic book ink linework, flat colours, halftone shading, dynamic composition' },
  { id: 'manga', label: 'Manga', suffix: 'black and white manga style, screentone shading, expressive linework' },
  { id: 'watercolor', label: 'Watercolour', suffix: 'loose watercolour illustration, soft washes, paper texture' },
  { id: 'cinematic', label: 'Cinematic', suffix: 'cinematic film still, dramatic lighting, shallow depth of field' },
  { id: 'storybook', label: 'Storybook', suffix: "warm children's storybook illustration, gentle colours" },
  { id: 'pixel', label: 'Pixel art', suffix: '16-bit pixel art, limited palette, crisp pixels' },
  { id: 'background', label: 'Background plate', suffix: 'empty background environment, no characters, wide establishing shot' },
];

export interface ImageRequest { prompt: string; size: ImageSize; style: string; }

export function parseImageRequest(body: unknown): ImageRequest {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AiInputError('Request body must be a JSON object');
  const b = body as Record<string, unknown>;
  const prompt = typeof b.prompt === 'string' ? b.prompt.replace(/\s+/g, ' ').trim() : '';
  if (prompt.length < 3) throw new AiInputError('Describe the image (at least 3 characters)');
  if (prompt.length > 1000) throw new AiInputError('Prompt is too long (max 1000 characters)');
  const size = IMAGE_SIZES.includes(b.size as ImageSize) ? (b.size as ImageSize) : '1024x1024';
  const style = IMAGE_STYLES.some(s => s.id === b.style) ? String(b.style) : 'none';
  return { prompt, size, style };
}

export function buildImagePrompt(req: ImageRequest): string {
  const s = IMAGE_STYLES.find(x => x.id === req.style);
  return s && s.suffix ? `${req.prompt}. Style: ${s.suffix}.` : req.prompt;
}

/** Decode and verify base64 image bytes from a provider (PNG/JPEG/WebP only, size-capped). */
export function verifyImageBase64(b64: unknown, maxBytes = 15 * 1024 * 1024): { mime: 'image/png' | 'image/jpeg' | 'image/webp'; bytes: number } {
  if (typeof b64 !== 'string' || b64.length < 32 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw new Error('Provider returned no image data');
  const head = atobSafe(b64.slice(0, 24));
  const bytes = Math.floor((b64.replace(/\s|=+$/g, '').length * 3) / 4);
  if (bytes > maxBytes) throw new Error('Provider image exceeds size limit');
  if (head.startsWith('\x89PNG')) return { mime: 'image/png', bytes };
  if (head.charCodeAt(0) === 0xff && head.charCodeAt(1) === 0xd8) return { mime: 'image/jpeg', bytes };
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return { mime: 'image/webp', bytes };
  throw new Error('Provider returned an unsupported image format');
}

function atobSafe(s: string): string {
  const clean = s.replace(/\s/g, '');
  const pad = clean.length % 4 ? clean + '='.repeat(4 - (clean.length % 4)) : clean;
  return typeof atob === 'function' ? atob(pad) : Buffer.from(pad, 'base64').toString('binary');
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Development-only placeholder, visibly marked MOCK so it can never pass as generated art. */
export function mockImageDataUrl(req: ImageRequest): string {
  const [w, h] = req.size.split('x').map(Number);
  const text = esc(req.prompt.slice(0, 90));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><pattern id="p" width="48" height="48" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="24" height="48" fill="#2b2140"/></pattern></defs><rect width="100%" height="100%" fill="#1b1530"/><rect width="100%" height="100%" fill="url(#p)"/><text x="50%" y="44%" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(w / 9)}" font-weight="900" fill="#ff4d8d">MOCK IMAGE</text><text x="50%" y="56%" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(w / 40)}" fill="#e7defa">No AI image provider configured</text><text x="50%" y="64%" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(w / 48)}" fill="#a99cc7">${text}</text></svg>`;
  return 'data:image/svg+xml;base64,' + (typeof btoa === 'function' ? btoa(Array.from(new TextEncoder().encode(svg), c => String.fromCharCode(c)).join('')) : Buffer.from(svg, 'utf8').toString('base64'));
}

// ───────────────────────────── On-device helpers ─────────────────────────────

/**
 * Magic Wand: select pixels similar in colour to the clicked pixel (RGB distance ≤ tolerance).
 * Contiguous = flood fill from the seed; otherwise selects matching pixels anywhere.
 */
export function floodSelect(data: Uint8ClampedArray, width: number, height: number, sx: number, sy: number, tolerance: number, contiguous = true): Uint8Array {
  sx = Math.floor(sx); sy = Math.floor(sy);
  const mask = new Uint8Array(width * height);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return mask;
  const t2 = Math.max(0, tolerance) ** 2 * 3;
  const si = (sy * width + sx) * 4;
  const r0 = data[si], g0 = data[si + 1], b0 = data[si + 2];
  const match = (i: number) => { const p = i * 4; const dr = data[p] - r0, dg = data[p + 1] - g0, db = data[p + 2] - b0; return dr * dr + dg * dg + db * db <= t2; };
  if (!contiguous) { for (let i = 0; i < width * height; i++) if (match(i)) mask[i] = 1; return mask; }
  const stack = [sy * width + sx];
  mask[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width, y = (i / width) | 0;
    const n = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1];
    for (const j of n) if (j >= 0 && !mask[j] && match(j)) { mask[j] = 1; stack.push(j); }
  }
  return mask;
}

/** Seconds a reader needs for a panel's lettering (≈ 3.3 words/s plus a beat), clamped. */
export function readingHold(words: number, min = 1.5, max = 8): number {
  if (!Number.isFinite(words) || words <= 0) return min;
  return Math.max(min, Math.min(max, Math.round((1.2 + words / 3.3) * 10) / 10));
}

export function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}
