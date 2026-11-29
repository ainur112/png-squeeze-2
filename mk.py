import io

p = 'screen.ts'
s = io.open(p, encoding='utf-8').read()
head = s.split('/** A fixed seed from the image itself')[0]

tail = r'''/** Per-row minimum sum of absolute signed bytes over the five filters: the PNG spec's own pick. */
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
    if (form.bpp === 1) {
      form.data = filterFixed(form.samples, width, height, 1, 0);
      continue;
    }
    form.data = minSumMask(form.samples, width, height, form.bpp);
    const alt = sampleWinner(form.samples, width, height, form.bpp);
    if (alt >= 0) form.alt = filterFixed(form.samples, width, height, form.bpp, alt);
  }
  return forms;
}
'''

io.open(p, 'w', encoding='utf-8', newline='\n').write(head + tail)
print('written', len(head + tail))
