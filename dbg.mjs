import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const M = 'file:///C:/Users/ainur/makefun-squeeze/';
const { decodePng } = await import(M + 'png.ts');
const { analyse, buildForms } = await import(M + 'screen.ts');
const K = 'C:/Users/ainur/AppData/Local/hermes/cache/scratch/pngsq/kit/png-squeeze-01-run-20261127-kit/practice/input';
for (const id of ['i004', 'i008']) {
  const img = decodePng(new Uint8Array(readFileSync(`${K}/${id}/image.png`)));
  const a = analyse(img.rgba);
  const forms = buildForms(img.rgba, img.width, img.height, a);
  console.log(id, 'many', a.many, 'grey', a.grey, 'opaque', a.opaque, forms.map((f) => `t${f.type}:L4=${deflateSync(f.data, { level: 4 }).length}:L9=${deflateSync(f.data, { level: 9 }).length}`).join(' '));
}
