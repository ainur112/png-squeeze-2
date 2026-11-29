// squeeze.ts — one screenshot: decode, screen the forms with one cheap deflate, then deflate only the
// winner deeply (zlib level 9 in two strategies, RLE on byte samples, zopfli when the stream is small
// enough) and keep the smallest file that decodes back to exactly the same samples.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng, ihdrOf, pngOf } from './png.ts';
import { analyse, buildForms } from './screen.ts';
import { zlibWrap, zopfliRaw } from './zopfli.ts';

const SCREEN = 6;
/** One zopfli pass costs about 4.5 s at 2.7 MB, so a stream past this stays on zlib alone. */
const ZOPFLI_LIMIT = 2_800_000;

function samePixels(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function fileOf(form, width, height, stream) {
  const chunks = [['IHDR', ihdrOf(width, height, form.type)]];
  if (form.plte) chunks.push(['PLTE', form.plte]);
  if (form.trns) chunks.push(['tRNS', form.trns]);
  chunks.push(['IDAT', stream], ['IEND', new Uint8Array(0)]);
  return pngOf(chunks);
}

export function squeeze(input, id, state = { big: true }) {
  const source = new Uint8Array(readFileSync(join(input, id, 'image.png')));
  const { width, height, rgba } = decodePng(source);
  const forms = buildForms(rgba, width, height, analyse(rgba));

  // One cheap deflate decides which form is worth the deep passes.
  let winner = forms[0];
  if (forms.length > 1) {
    let winnerBytes = Infinity;
    for (const form of forms) {
      const bytes = deflateSync(form.data, { level: SCREEN }).length;
      if (bytes < winnerBytes) { winnerBytes = bytes; winner = form; }
    }
  }

  let best = null;
  const keep = (stream) => {
    const file = fileOf(winner, width, height, stream);
    if (best === null || file.length < best.length) best = file;
  };
  const zopfli = winner.data.length <= ZOPFLI_LIMIT || state.big;
  if (!zopfli) keep(deflateSync(winner.data, { level: 9 }));
  // zopfli beats RLE and the filtered strategy outright, so they are only paid for where it is not
  // allowed to run: the two 3.7 MB streams.
  if (winner.bpp === 1 && !zopfli) keep(deflateSync(winner.data, { level: 9, strategy: 3 }));
  if (winner.alt) keep(deflateSync(winner.alt, { level: 9 }));
  // One stream past the limit still gets zopfli, the first one in the set: the server runs this at
  // about 2.4x our clock, and two of them would put the set over its wall.
  if (zopfli) {
    keep(zlibWrap(zopfliRaw(winner.data, winner.data.length > 1_200_000 ? 2 : 1), winner.data));
    if (winner.data.length > ZOPFLI_LIMIT) state.big = false;
  }

  const back = best && decodePng(best);
  if (!back || !samePixels(back.rgba, rgba)) return source;
  return best;
}
