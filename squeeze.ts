// squeeze.ts — one screenshot: decode, screen the forms, and deep-deflate the cheapest with fixed
// work (zlib level 9 in two strategies, once with zopfli). The smallest file that decodes back to
// exactly the same samples wins.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodePng, ihdrOf, pngOf } from './png.ts';
import { analyse, buildForms } from './screen.ts';
import { zlibWrap, zopfliRaw } from './zopfli.ts';

/** zopfli passes fixed by stream size: a big stream gets one, a small one two. */
const passes = (length) => (length > 2_800_000 ? 1 : 2);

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

export function squeeze(input, id) {
  const source = new Uint8Array(readFileSync(join(input, id, 'image.png')));
  const { width, height, rgba } = decodePng(source);
  const forms = buildForms(rgba, width, height, analyse(rgba));

  let best = null;
  const keep = (file) => { if (best === null || file.length < best.length) best = file; };
  for (let at = 0; at < forms.length; at++) {
    const form = forms[at];
    keep(fileOf(form, width, height, deflateSync(form.data, { level: 9 })));
    // Byte samples are cheap to try again; a four-byte stream keeps just the plain pass.
    if (form.bpp === 1) {
      keep(fileOf(form, width, height, deflateSync(form.data, { level: 9, strategy: 1 })));
      keep(fileOf(form, width, height, deflateSync(form.data, { level: 9, strategy: 3 })));
    }
    // The optimal parser is the expensive one: the smallest form gets it, and so does a near-equal
    // runner-up when its stream is small enough to afford the passes.
    const near = at === 1 && form.bytes * 100 <= forms[0].bytes * 103 && form.data.length <= 1_200_000;
    if (at === 0 || near) keep(fileOf(form, width, height, zlibWrap(zopfliRaw(form.data, passes(form.data.length)), form.data)));
    // A form more than a tenth off the smallest already screened is not worth its deflates.
    if (form.bytes * 10 > forms[0].bytes * 11) break;
  }

  const back = best && decodePng(best);
  if (!back || !samePixels(back.rgba, rgba)) return source;
  return best;
}
