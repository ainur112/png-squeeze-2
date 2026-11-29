// main.ts — every instance of the set, one after another on this one CPU, each answer written under
// /output/<id>/image.png. Fixed work per instance: no clock is read, so two runs write the same bytes.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ready } from './zopfli.ts';
import { squeeze } from './squeeze.ts';

const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

await ready;

let failed = 0;
const state = { big: true };
for (const id of readdirSync(INPUT).sort()) {
  try {
    const answer = squeeze(INPUT, id, state);
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'image.png'), answer);
    console.log(`${id} ${answer.length}`);
  } catch (error) {
    failed++;
    console.error(`${id} failed: ${error && error.message ? error.message : error}`);
  }
}
if (failed > 0) process.exitCode = 1;
