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
3. rank the five row filters plus a per-row minimum-sum mask with a cheap
   deflate and keep the one that wins, which differs per image (palette
   indexes stay unfiltered, grey and colour pick their own);
4. deflate that stream with zlib level 9 (two strategies, plus RLE on byte
   samples) and, when it is at most 2.8 MB, with zopfli (vendored wasm),
   keeping the smallest that decodes back to the same samples.

Every count is fixed — no clock, no randomness — so a run is deterministic; the wall stays far under the 60 s budget by keeping zopfli off the 3.7 MB streams.
Run: `node main.ts` with `/input/<id>/image.png` and `/output/<id>/image.png`.

Licence: MIT (see LICENSE). zopfli and its wasm build are Apache-2.0 (see
NOTICE and vendor/zopfli/LICENSE-gfx-zopfli.md).
