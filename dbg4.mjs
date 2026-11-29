const M = 'file:///C:/Users/ainur/makefun-squeeze/';
const { squeeze } = await import(M + 'squeeze.ts');
const { ready } = await import(M + 'zopfli.ts');
await ready;
const K = 'C:/Users/ainur/AppData/Local/hermes/cache/scratch/pngsq/kit/png-squeeze-01-run-20261127-kit/practice/input';
for (const id of ['i003', 'i007']) {
  const a = squeeze(K, id, { big: false });
  const b = squeeze(K, id, { big: true });
  console.log(id, 'noBig', a.length, 'big', b.length);
}
