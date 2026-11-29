// zopfli.ts — zopfli itself (Apache-2.0, Google; built to wasm by gfx's universal-zopfli-js) for the
// final stream: one thread, fixed pass counts, same bytes every run.
import { createRequire } from 'node:module';

const zopfli = createRequire(import.meta.url)('./vendor/zopfli/libzopfli.cjs');

/** Resolves once the wasm instance is up. */
export const ready = new Promise((resolve) => {
  if (zopfli.calledRun) resolve(undefined);
  else zopfli.onRuntimeInitialized = () => resolve(undefined);
});

/** Raw deflate of `data` after `iterations` optimal-parse passes, blocks split by zopfli. */
export function zopfliRaw(data, iterations, splitMax = 15) {
  const input = zopfli.allocate(data, 'i8', zopfli.ALLOC_NORMAL);
  const output = zopfli._createZopfliJsOutput();
  // format 2 = raw deflate; verbose off; blocksplitting on with zopfli's own 15 cap.
  zopfli._compress(input, data.length, output, 2, 0, 0, iterations, 1, splitMax);
  const at = zopfli._getBuffer(output);
  const size = zopfli._getBufferSize(output);
  const raw = zopfli.HEAPU8.slice(at, at + size);
  zopfli._deallocate(at);
  zopfli._deallocate(output);
  zopfli._deallocate(input);
  return raw;
}

/** A zlib stream around raw deflate, with the adler32 of the payload as the trailer. */
export function zlibWrap(raw, data) {
  const out = new Uint8Array(raw.length + 6);
  out[0] = 0x78;
  out[1] = 0xda;
  out.set(raw, 2);
  let s1 = 1;
  let s2 = 0;
  for (let i = 0; i < data.length; i++) {
    s1 = (s1 + data[i]) % 65521;
    s2 = (s2 + s1) % 65521;
  }
  out[out.length - 4] = s2 >>> 8;
  out[out.length - 3] = s2 & 255;
  out[out.length - 2] = s1 >>> 8;
  out[out.length - 1] = s1 & 255;
  return out;
}
