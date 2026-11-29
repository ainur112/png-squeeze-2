const M = 'file:///C:/Users/ainur/makefun-squeeze/';
const { squeeze } = await import(M + 'squeeze.ts');
const { ready } = await import(M + 'zopfli.ts');
await ready;
const K = 'C:/Users/ainur/AppData/Local/hermes/cache/scratch/pngsq/kit/png-squeeze-01-run-20261127-kit/practice/input';
for (const big of [false, true]) {
  const t = Date.now();
  const out = squeeze(K, 'i003', { big });
  console.log('big', big, out.length, (Date.now() - t) + 'ms');
}
