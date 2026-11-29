import { readFileSync } from 'node:fs';
const M = 'file:///C:/Users/ainur/makefun-squeeze/';
const { decodePng } = await import(M + 'png.ts');
const { analyse, buildForms } = await import(M + 'screen.ts');
const { deflateSync } = await import('node:zlib');
const K = 'C:/Users/ainur/AppData/Local/hermes/cache/scratch/pngsq/kit/png-squeeze-01-run-20261127-kit/practice/input';
for (const id of ['i002', 'i003', 'i006', 'i007']) {
  const img = decodePng(new Uint8Array(readFileSync(`${K}/${id}/image.png`)));
  const forms = buildForms(img.rgba, img.width, img.height, analyse(img.rgba));
  const sizes = forms.map((f) => `${f.type}:${f.data.length}`);
  const best = forms.map((f) => deflateSync(f.data, { level: 6 }).length).sort((a, b) => a - b)[0];
  console.log(id, sizes.join(' '), 'bestL6', best);
}
