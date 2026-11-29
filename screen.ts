// screen.ts — every lossless way this screenshot can be held, and the filter mask that codes it
// smallest. Filters are searched by a hill climb over a fixed trial count, never by the clock: the
// rows are picked by a small hash-seeded generator, so two runs walk the same path.
import { deflateSync } from 'node:zlib';
import { filterFixed, filterRow } from './png.ts';

const SCREEN_LEVEL = 4;

/** Opaque? grey? the colours while there are at most 256, counted. */
export function analyse(rgba) {
  const counts = new Map();
  let opaque = true;
  let grey = true;
  for (let d = 0; d < rgba.length; d += 4) {
    if (rgba[d + 3] !== 255) opaque = false;
    if (rgba[d] !== rgba[d + 1] || rgba[d] !== rgba[d + 2]) grey = false;
    if (counts.size > 256) continue;
    const key = ((rgba[d] << 24) | (rgba[d + 1] << 16) | (rgba[d + 2] << 8) | rgba[d + 3]) >>> 0;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const many = counts.size > 256;
  return { opaque, grey, many, counts: many ? null : counts };
}

/** The single transparent colour a tRNS can key, or -1 when alpha is richer than one key. */
function transparentKey(rgba, grey) {
  let key = -1;
  for (let d = 0; d < rgba.length; d += 4) {
    const a = rgba[d + 3];
    if (a === 255) continue;
    if (a !== 0) return -1;
    const v = grey ? rgba[d] : (rgba[d] << 16) | (rgba[d + 1] << 8) | rgba[d + 2];
    if (key === -1) key = v;
    else if (key !== v) return -1;
  }
  if (key === -1) return -1;
  for (let d = 0; d < rgba.length; d += 4) {
    if (rgba[d + 3] !== 255) continue;
    if ((grey ? rgba[d] : (rgba[d] << 16) | (rgba[d + 1] << 8) | rgba[d + 2]) === key) return -1;
  }
  return key;
}

/** Samples in colour type `type` (0, 2, 4 or 6). */
function samplesOf(rgba, type) {
  if (type === 6) return rgba;
  const channels = type === 0 ? 1 : type === 4 ? 2 : 3;
  const out = new Uint8Array((rgba.length >>> 2) * channels);
  for (let i = 0, d = 0, s = 0; d < rgba.length; i++, d += 4, s += channels) {
    if (type === 0) out[s] = rgba[d];
    else if (type === 4) { out[s] = rgba[d]; out[s + 1] = rgba[d + 3]; }
    else { out[s] = rgba[d]; out[s + 1] = rgba[d + 1]; out[s + 2] = rgba[d + 2]; }
  }
  return out;
}

const keyAt = (rgba, d) => ((rgba[d] << 24) | (rgba[d + 1] << 16) | (rgba[d + 2] << 8) | rgba[d + 3]) >>> 0;
const shade = (key) => 299 * ((key >>> 24) & 255) + 587 * ((key >>> 16) & 255) + 114 * ((key >>> 8) & 255);

/**
 * Palette order. Colours that touch each other on screen go next to each other in the table, so Sub
 * and Paeth leave small index differences instead of unrelated jumps: a greedy walk over the
 * adjacency counts, then two 2-opt passes that shorten the frequent pairs. 'back' keeps the walk
 * reversed, which codes better in the other direction; 'luminance' is the plain fallback.
 */
function paletteOrder(entries, rgba, width, height, mode) {
  const transparent = entries.filter((entry) => entry.alpha !== 255).sort((a, b) => a.alpha - b.alpha || a.key - b.key);
  const opaque = entries.filter((entry) => entry.alpha === 255);
  if (opaque.length < 3) return transparent.concat(opaque.sort((a, b) => b.count - a.count || a.key - b.key));
  if (mode === 'luminance') return transparent.concat(opaque.sort((a, b) => shade(a.key) - shade(b.key) || a.key - b.key));
  if (mode === 'count') return transparent.concat(opaque.sort((a, b) => b.count - a.count || a.key - b.key));

  opaque.sort((a, b) => b.count - a.count || a.key - b.key);
  const at = new Map();
  opaque.forEach((entry, slot) => at.set(entry.key, slot));
  const n = opaque.length;
  const weight = new Uint32Array(n * n);
  const touch = (a, b) => {
    const i = at.get(a);
    const j = at.get(b);
    if (i === undefined || j === undefined || i === j) return;
    weight[i * n + j]++;
    weight[j * n + i]++;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const d = (y * width + x) * 4;
      const mine = keyAt(rgba, d);
      if (x + 1 < width) touch(mine, keyAt(rgba, d + 4));
      if (y + 1 < height) touch(mine, keyAt(rgba, d + width * 4));
    }
  }
  const apart = (i, j) => Math.abs(((opaque[i].key >>> 24) & 255) - ((opaque[j].key >>> 24) & 255))
    + Math.abs(((opaque[i].key >>> 16) & 255) - ((opaque[j].key >>> 16) & 255))
    + Math.abs(((opaque[i].key >>> 8) & 255) - ((opaque[j].key >>> 8) & 255)) + 1;
  const left = opaque.map((_entry, i) => i).slice(1);
  const path = [0];
  while (left.length > 0) {
    const last = path[path.length - 1];
    let pick = 0;
    let score = -1;
    for (let i = 0; i < left.length; i++) {
      const value = (weight[last * n + left[i]] * 1024) / apart(last, left[i]);
      if (value > score) { score = value; pick = i; }
    }
    path.push(left[pick]);
    left.splice(pick, 1);
  }
  const slot = new Int32Array(n);
  const place = () => path.forEach((symbol, i) => { slot[symbol] = i; });
  place();
  const gain = (a, b, c, d) => weight[a * n + b] * Math.abs(slot[a] - slot[b]) + weight[c * n + d] * Math.abs(slot[c] - slot[d])
    - weight[a * n + c] * Math.abs(slot[a] - slot[c]) - weight[b * n + d] * Math.abs(slot[b] - slot[d]);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i + 2 < n; i++) {
      for (let j = i + 2; j < n - 1; j++) {
        if (gain(path[i], path[i + 1], path[j], path[j + 1]) > 0) {
          const piece = path.slice(i + 1, j + 1).reverse();
          path.splice(i + 1, piece.length, ...piece);
          place();
        }
      }
    }
  }
  const ordered = path.map((symbol) => opaque[symbol]);
  return transparent.concat(mode === 'back' ? ordered.reverse() : ordered);
}

/** The palette form: index bytes, PLTE, and the tRNS run for the transparent entries. */
function paletteForm(rgba, counts, width, height, mode) {
  const entries = [];
  for (const [key, count] of counts) {
    entries.push({ key, count, r: (key >>> 24) & 255, g: (key >>> 16) & 255, b: (key >>> 8) & 255, alpha: key & 255 });
  }
  const ordered = paletteOrder(entries, rgba, width, height, mode);
  const index = new Uint8Array(rgba.length >>> 2);
  const at = new Map();
  ordered.forEach((entry, slot) => at.set(entry.key, slot));
  for (let i = 0, d = 0; d < rgba.length; i++, d += 4) index[i] = at.get(keyAt(rgba, d));
  const plte = new Uint8Array(ordered.length * 3);
  ordered.forEach((entry, slot) => { plte[slot * 3] = entry.r; plte[slot * 3 + 1] = entry.g; plte[slot * 3 + 2] = entry.b; });
  let trns = new Uint8Array(0);
  const lastTransparent = ordered.reduce((slot, entry, i) => (entry.alpha !== 255 ? i : slot), -1);
  if (lastTransparent >= 0) {
    trns = new Uint8Array(lastTransparent + 1).fill(255);
    ordered.forEach((entry, slot) => { if (entry.alpha !== 255) trns[slot] = entry.alpha; });
  }
  return { index, plte, trns };
}

/** Per-row minimum sum of absolute signed bytes over the five filters: the PNG spec's own pick. */
function minSumMask(samples, width, height, bpp) {
  const byteWidth = width * bpp;
  const out = new Uint8Array((byteWidth + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowAt = y * byteWidth;
    const upAt = rowAt - byteWidth;
    let bestKind = 0;
    let bestSum = Infinity;
    for (let kind = 0; kind <= 4; kind++) {
      let sum = 0;
      for (let x = 0; x < byteWidth; x++) {
        const value = samples[rowAt + x];
        const left = x >= bpp ? samples[rowAt + x - bpp] : 0;
        const up = upAt >= 0 ? samples[upAt + x] : 0;
        const upLeft = upAt >= 0 && x >= bpp ? samples[upAt + x - bpp] : 0;
        let predicted = 0;
        if (kind === 1) predicted = left;
        else if (kind === 2) predicted = up;
        else if (kind === 3) predicted = (left + up) >> 1;
        else if (kind === 4) {
          const guess = left + up - upLeft;
          const dl = Math.abs(guess - left);
          const du = Math.abs(guess - up);
          const dul = Math.abs(guess - upLeft);
          predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
        }
        const signed = (value - predicted) & 255;
        sum += signed < 128 ? signed : 256 - signed;
        if (sum >= bestSum) break;
      }
      if (sum < bestSum) { bestSum = sum; bestKind = kind; }
    }
    filterRow(bestKind, samples, rowAt, upAt, byteWidth, bpp, out, y * (byteWidth + 1));
  }
  return out;
}

/**
 * Sampled detector for one global filter that could beat the row minimum: every eighth row and
 * fourth pixel, all five filters. It is worth a deflate only when it wins the sample by eight
 * percent, the gap a full pass keeps; otherwise -1.
 */
function sampleWinner(samples, width, height, bpp) {
  const sums = new Float64Array(5);
  let floor = 0;
  for (let y = 0; y < height; y += 8) {
    const rowAt = y * width * bpp;
    const upAt = rowAt - width * bpp;
    const row = new Float64Array(5);
    for (let x = 0; x < width; x += 4) {
      for (let c = 0; c < bpp; c++) {
        const at = x * bpp + c;
        const value = samples[rowAt + at];
        const left = at >= bpp ? samples[rowAt + at - bpp] : 0;
        const up = upAt >= 0 ? samples[upAt + at] : 0;
        const upLeft = upAt >= 0 && at >= bpp ? samples[upAt + at - bpp] : 0;
        const guess = left + up - upLeft;
        const dl = Math.abs(guess - left);
        const du = Math.abs(guess - up);
        const dul = Math.abs(guess - upLeft);
        const signed = (value - (dl <= du && dl <= dul ? left : du <= dul ? up : upLeft)) & 255;
        row[0] += value < 128 ? value : 256 - value;
        const sub = (value - left) & 255;
        row[1] += sub < 128 ? sub : 256 - sub;
        const upDiff = (value - up) & 255;
        row[2] += upDiff < 128 ? upDiff : 256 - upDiff;
        const avg = (value - ((left + up) >> 1)) & 255;
        row[3] += avg < 128 ? avg : 256 - avg;
        row[4] += signed < 128 ? signed : 256 - signed;
      }
    }
    let rowBest = row[0];
    for (let kind = 0; kind < 5; kind++) {
      sums[kind] += row[kind];
      if (row[kind] < rowBest) rowBest = row[kind];
    }
    floor += rowBest;
  }
  let bestKind = 0;
  for (let kind = 1; kind <= 4; kind++) if (sums[kind] < sums[bestKind]) bestKind = kind;
  return sums[bestKind] * 100 <= floor * 92 ? bestKind : -1;
}

/** The candidate forms, each with its filtered stream and, when the sample warrants it, a second. */
export function buildForms(rgba, width, height, analysis) {
  const forms = [];
  if (!analysis.many) {
    for (const mode of ['count', 'neighbour']) {
      const palette = paletteForm(rgba, analysis.counts, width, height, mode);
      forms.push({ type: 3, bpp: 1, samples: palette.index, plte: palette.plte, trns: palette.trns });
    }
  }
  const key = analysis.opaque ? -1 : transparentKey(rgba, analysis.grey);
  if (analysis.grey) {
    if (key >= 0) forms.push({ type: 0, bpp: 1, samples: samplesOf(rgba, 0), trns: Uint8Array.of(0, key) });
    else forms.push({ type: analysis.opaque ? 0 : 4, bpp: analysis.opaque ? 1 : 2, samples: samplesOf(rgba, analysis.opaque ? 0 : 4) });
  } else if (analysis.many) {
    if (key >= 0) forms.push({ type: 2, bpp: 3, samples: samplesOf(rgba, 2), trns: Uint8Array.of(key >>> 8, key & 255) });
    else forms.push({ type: analysis.opaque ? 2 : 6, bpp: analysis.opaque ? 3 : 4, samples: samplesOf(rgba, analysis.opaque ? 2 : 6) });
  }

  // Index bytes keep their runs under None; wider samples go by the row minimum, plus one global
  // filter when the sample says it would win by eight percent or more.
  for (const form of forms) {
    // Index bytes keep their runs under None. Wider samples rank the five global filters plus the
    // row minimum with a cheap deflate and keep the one that actually wins, which is not the same
    // filter for a gradient, a photo patch and a text row.
    if (form.type === 3) {
      form.data = filterFixed(form.samples, width, height, 1, 0);
      continue;
    }
    const options = [];
    for (let kind = 0; kind <= 4; kind++) options.push(filterFixed(form.samples, width, height, form.bpp, kind));
    options.push(minSumMask(form.samples, width, height, form.bpp));
    let best = options[0];
    let bestBytes = Infinity;
    for (const data of options) {
      const bytes = deflateSync(data, { level: 4 }).length;
      if (bytes < bestBytes) { bestBytes = bytes; best = data; }
    }
    form.data = best;
  }
  return forms;
}
