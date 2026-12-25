/**
 * Magic Erase — masked image inpainting that runs fully in the browser.
 *
 * Two real algorithms, no network or AI provider:
 *  - "smooth":  multi-scale membrane fill (coarse-to-fine Jacobi diffusion from the
 *               mask boundary). Best for objects on skies, walls, gradients, flat colour.
 *  - "texture": smooth fill, then an onion-peel exemplar pass that copies the best-matching
 *               known patch for every masked pixel. Recovers stripes, grain and simple
 *               repeating texture. It cannot invent structure that is not elsewhere in the image.
 *
 * Pixels outside the mask are never modified.
 */

export type InpaintMode = 'smooth' | 'texture';

export interface InpaintOptions {
  mode?: InpaintMode;
  /** Patch half-size for the texture pass (patch is (2r+1)^2). Default 3. */
  patchRadius?: number;
  /** Random source candidates per masked pixel in the texture pass. Default 160. */
  candidates?: number;
  /** Deterministic seed so results are reproducible. */
  seed?: number;
}

export interface InpaintResult {
  data: Uint8ClampedArray<ArrayBuffer>;
  filled: number;
  mode: InpaintMode;
}

const MAX_PIXELS = 4096 * 4096;

function rng(seed: number) {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

/** Grow a mask by `radius` pixels (square structuring element). */
export function dilateMask(mask: Uint8Array, width: number, height: number, radius: number): Uint8Array<ArrayBuffer> {
  if (radius <= 0) return new Uint8Array(mask);
  const out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!mask[y * width + x]) continue;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < width) out[yy * width + xx] = 1;
        }
      }
    }
  }
  return out;
}

function countMask(mask: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) n++;
  return n;
}

/** Float RGB planes with a known/unknown mask, used for the diffusion pyramid. */
interface Level { w: number; h: number; rgb: Float32Array; unknown: Uint8Array; }

function toLevel(data: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): Level {
  const rgb = new Float32Array(w * h * 3);
  for (let i = 0, j = 0; i < w * h; i++, j += 4) {
    rgb[i * 3] = data[j]; rgb[i * 3 + 1] = data[j + 1]; rgb[i * 3 + 2] = data[j + 2];
  }
  return { w, h, rgb, unknown: mask.slice() };
}

/** 2x box downsample; a coarse pixel is known if any of its children is known. */
function downsample(level: Level): Level {
  const w = Math.max(1, Math.ceil(level.w / 2)), h = Math.max(1, Math.ceil(level.h / 2));
  const rgb = new Float32Array(w * h * 3);
  const unknown = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const sx = x * 2 + dx, sy = y * 2 + dy;
        if (sx >= level.w || sy >= level.h) continue;
        const si = sy * level.w + sx;
        if (level.unknown[si]) continue;
        r += level.rgb[si * 3]; g += level.rgb[si * 3 + 1]; b += level.rgb[si * 3 + 2]; n++;
      }
      const i = y * w + x;
      if (n) { rgb[i * 3] = r / n; rgb[i * 3 + 1] = g / n; rgb[i * 3 + 2] = b / n; } else unknown[i] = 1;
    }
  }
  return { w, h, rgb, unknown };
}

/** Jacobi relaxation of unknown pixels towards the average of their 4-neighbours. */
function relax(level: Level, solveMask: Uint8Array, iterations: number) {
  const { w, h, rgb } = level;
  const idx: number[] = [];
  for (let i = 0; i < w * h; i++) if (solveMask[i]) idx.push(i);
  if (!idx.length) return;
  const next = new Float32Array(idx.length * 3);
  for (let it = 0; it < iterations; it++) {
    let maxDelta = 0;
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k], x = i % w, y = (i / w) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      if (x > 0) { const j = (i - 1) * 3; r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; n++; }
      if (x < w - 1) { const j = (i + 1) * 3; r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; n++; }
      if (y > 0) { const j = (i - w) * 3; r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; n++; }
      if (y < h - 1) { const j = (i + w) * 3; r += rgb[j]; g += rgb[j + 1]; b += rgb[j + 2]; n++; }
      next[k * 3] = r / n; next[k * 3 + 1] = g / n; next[k * 3 + 2] = b / n;
    }
    for (let k = 0; k < idx.length; k++) {
      const j = idx[k] * 3;
      const d = Math.abs(rgb[j] - next[k * 3]);
      if (d > maxDelta) maxDelta = d;
      rgb[j] = next[k * 3]; rgb[j + 1] = next[k * 3 + 1]; rgb[j + 2] = next[k * 3 + 2];
    }
    if (maxDelta < 0.05) break;
  }
}

/** Multi-scale membrane fill. Returns float RGB for the full-resolution level. */
function smoothFill(data: Uint8ClampedArray, mask: Uint8Array, w: number, h: number): Float32Array {
  const pyramid: Level[] = [toLevel(data, mask, w, h)];
  while (pyramid[pyramid.length - 1].w > 16 && pyramid[pyramid.length - 1].h > 16) {
    const lv = downsample(pyramid[pyramid.length - 1]);
    pyramid.push(lv);
    if (countMask(lv.unknown) === 0) break;
  }
  // Coarsest: seed unknowns with the mean of known pixels so relaxation converges fast.
  const top = pyramid[pyramid.length - 1];
  let mr = 0, mg = 0, mb = 0, mn = 0;
  for (let i = 0; i < top.w * top.h; i++) if (!top.unknown[i]) { mr += top.rgb[i * 3]; mg += top.rgb[i * 3 + 1]; mb += top.rgb[i * 3 + 2]; mn++; }
  if (mn === 0) { mr = mg = mb = 128; mn = 1; }
  for (let i = 0; i < top.w * top.h; i++) if (top.unknown[i]) { top.rgb[i * 3] = mr / mn; top.rgb[i * 3 + 1] = mg / mn; top.rgb[i * 3 + 2] = mb / mn; }
  relax(top, top.unknown, 2000);
  for (let l = pyramid.length - 2; l >= 0; l--) {
    const fine = pyramid[l], coarse = pyramid[l + 1];
    for (let y = 0; y < fine.h; y++) for (let x = 0; x < fine.w; x++) {
      const i = y * fine.w + x;
      if (!fine.unknown[i]) continue;
      const ci = Math.min(coarse.h - 1, y >> 1) * coarse.w + Math.min(coarse.w - 1, x >> 1);
      fine.rgb[i * 3] = coarse.rgb[ci * 3]; fine.rgb[i * 3 + 1] = coarse.rgb[ci * 3 + 1]; fine.rgb[i * 3 + 2] = coarse.rgb[ci * 3 + 2];
    }
    relax(fine, fine.unknown, l === 0 ? 400 : 200);
  }
  return pyramid[0].rgb;
}

/** Onion-peel exemplar fill guided by the smooth estimate. Mutates `out` (RGBA). */
function textureFill(out: Uint8ClampedArray, guide: Float32Array, mask: Uint8Array, w: number, h: number, opts: Required<Pick<InpaintOptions, 'patchRadius' | 'candidates' | 'seed'>>) {
  const r = opts.patchRadius;
  const known = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) known[i] = mask[i] ? 0 : 1;
  // Source pixels: known pixels whose whole patch is inside the image and fully known.
  const sources: number[] = [];
  for (let y = r; y < h - r; y++) for (let x = r; x < w - r; x++) {
    let ok = true;
    for (let dy = -r; dy <= r && ok; dy++) for (let dx = -r; dx <= r; dx++) if (mask[(y + dy) * w + x + dx]) { ok = false; break; }
    if (ok) sources.push(y * w + x);
  }
  if (!sources.length) return;
  const rand = rng(opts.seed);
  // Bounding box of mask → local search window keeps matches near the hole.
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let i = 0; i < w * h; i++) if (mask[i]) { const x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  const pad = Math.max(24, Math.max(x1 - x0, y1 - y0) * 2);
  const local = sources.filter(i => { const x = i % w, y = (i / w) | 0; return x >= x0 - pad && x <= x1 + pad && y >= y0 - pad && y <= y1 + pad; });
  const pool = local.length >= 32 ? local : sources;

  let remaining = countMask(mask);
  let front: number[] = [];
  const isFront = (i: number) => {
    const x = i % w, y = (i / w) | 0;
    return (x > 0 && known[i - 1]) || (x < w - 1 && known[i + 1]) || (y > 0 && known[i - w]) || (y < h - 1 && known[i + w]);
  };
  while (remaining > 0) {
    front = [];
    for (let i = 0; i < w * h; i++) if (!known[i] && isFront(i)) front.push(i);
    if (!front.length) break;
    const newly: number[] = [];
    for (const t of front) {
      const tx = t % w, ty = (t / w) | 0;
      let best = -1, bestCost = Infinity;
      const tries = Math.min(opts.candidates, pool.length);
      for (let c = 0; c < tries; c++) {
        const s = pool[(rand() * pool.length) | 0];
        const sx = s % w, sy = (s / w) | 0;
        let cost = 0, n = 0;
        for (let dy = -r; dy <= r; dy++) {
          const qy = ty + dy; if (qy < 0 || qy >= h) continue;
          for (let dx = -r; dx <= r; dx++) {
            const qx = tx + dx; if (qx < 0 || qx >= w) continue;
            const q = qy * w + qx, p = ((sy + dy) * w + sx + dx) * 4;
            if (known[q]) {
              const o = q * 4;
              const dr = out[o] - out[p], dg = out[o + 1] - out[p + 1], db = out[o + 2] - out[p + 2];
              cost += dr * dr + dg * dg + db * db; n++;
            } else {
              // Unknown neighbours compare softly against the smooth guide.
              const g = q * 3;
              const dr = guide[g] - out[p], dg = guide[g + 1] - out[p + 1], db = guide[g + 2] - out[p + 2];
              cost += 0.15 * (dr * dr + dg * dg + db * db); n += 0.15;
            }
          }
          if (n && cost / n > bestCost) break;
        }
        if (n) cost /= n;
        if (cost < bestCost) { bestCost = cost; best = s; }
      }
      if (best >= 0) {
        const o = t * 4, p = best * 4;
        out[o] = out[p]; out[o + 1] = out[p + 1]; out[o + 2] = out[p + 2];
      }
      newly.push(t);
    }
    for (const t of newly) known[t] = 1;
    remaining -= newly.length;
  }
}

/**
 * Fill the masked region of an RGBA image. `mask[i] = 1` marks pixels to remove.
 * Alpha inside the mask is set to the surrounding alpha (opaque for photos).
 */
export function inpaint(data: Uint8ClampedArray, width: number, height: number, mask: Uint8Array, options: InpaintOptions = {}): InpaintResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error('Invalid image size');
  if (width * height > MAX_PIXELS) throw new Error('Image too large for Magic Erase (max 16 megapixels)');
  if (data.length !== width * height * 4) throw new Error('Pixel buffer does not match image size');
  if (mask.length !== width * height) throw new Error('Mask does not match image size');
  const mode: InpaintMode = options.mode ?? 'smooth';
  const filled = countMask(mask);
  const out = new Uint8ClampedArray(data.length);
  out.set(data);
  if (filled === 0) return { data: out, filled: 0, mode };
  if (filled === width * height) throw new Error('Mask covers the whole image; nothing to fill from');

  const guide = smoothFill(data, mask, width, height);
  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    out[i * 4] = guide[i * 3]; out[i * 4 + 1] = guide[i * 3 + 1]; out[i * 4 + 2] = guide[i * 3 + 2]; out[i * 4 + 3] = 255;
  }
  if (mode === 'texture') {
    textureFill(out, guide, mask, width, height, {
      patchRadius: Math.max(1, Math.min(6, options.patchRadius ?? 3)),
      candidates: Math.max(16, Math.min(1000, options.candidates ?? 160)),
      seed: options.seed ?? 1,
    });
  }
  return { data: out, filled, mode };
}
