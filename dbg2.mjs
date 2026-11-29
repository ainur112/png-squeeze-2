import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
const M = 'file:///C:/Users/ainur/makefun-squeeze/';
const { decodePng, filterFixed } = await import(M + 'png.ts');
const K = 'C:/Users/ainur/AppData/Local/hermes/cache/scratch/pngsq/kit/png-squeeze-01-run-20261127-kit/practice/input';
const img = decodePng(new Uint8Array(readFileSync(`${K}/i004/image.png`)));
const s = new Uint8Array(img.width * img.height);
for (let i = 0, d = 0; i < s.length; i++, d += 4) s[i] = img.rgba[d];
for (let k = 0; k <= 4; k++) {
  const data = filterFixed(s, img.width, img.height, 1, k);
  console.log('filter', k, 'L4', deflateSync(data, { level: 4 }).length, 'L6', deflateSync(data, { level: 6 }).length, 'L9', deflateSync(data, { level: 9 }).length);
}
