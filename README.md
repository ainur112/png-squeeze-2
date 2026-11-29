# png-squeeze: smallest lossless PNG per screenshot

Entry for make.fun's *Squeeze screenshots into the smallest PNG* bounty
(competition `png-squeeze-01-run-20261127`).

`main.ts` answers all eight instances of one set in a single run, on one
thread:

1. decode the screenshot and drop every channel that carries nothing
   (opaque to RGB/grey, one transparent colour keyed out with tRNS, at most
   256 colours to a palette);
2. order the palette by on-screen adjacency so neighbouring colours get
   neighbouring indices;
3. search the row filter mask by a fixed hill climb priced with zlib, seeded
   from the pixels so two runs walk the same path;
4. deflate the cheapest form with zlib level 9 and with zopfli (vendored
   wasm), keeping the smallest stream that decodes back to the same samples.

Every count is fixed — no clock, no randomness — so a run is deterministic.
Run: `node main.ts` with `/input/<id>/image.png` and `/output/<id>/image.png`.

Licence: MIT (see LICENSE). zopfli and its wasm build are Apache-2.0 (see
NOTICE and vendor/zopfli/LICENSE-gfx-zopfli.md).
