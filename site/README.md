# Period website

[View the site](https://puppetto.com/period) or run these commands in this directory with Node.js 24 and npm.

```sh
npm ci
npm test
npm run dev
```

After building the CLI, run `PERIOD_BIN="$PWD/../period" npm test` to compare
the browser's three example schedules against `period next`. The preview is in
UTC and executes no user commands. To serve the production build locally,
run `npm run build` and `npm run preview`. The default build serves Cloudflare Pages at the root. The canonical site
uses the same source and data under `https://puppetto.com/period`.

## Benchmarks and publishing

The interactive comparison and detailed report use `measurements.json`.
The [0.2.1 benchmark kit](https://github.com/puppetto/period/releases/download/v0.2.1/period-benchmarks.zip)
contains the source, raw trials and summary tables for that snapshot.
The headline measures one in-memory pass over distinct schedules. It excludes
job execution. Keep the page, chart checks, metadata and 1200 × 630 card
in sync when changing the reference run.

Use `npm run build:puppetto` for the same-origin Puppetto copy. Publish
`index.html`, `benchmarks.html`, `art/`, `assets/`, `mark.svg`, `notices.txt`
and the social card under `/assets/period/`. Route `/period` and
`/period/benchmarks` to the respective HTML files. Keep the built asset
paths intact. Use `npm run build` again before deploying `dist/` to the
root of the Cloudflare Pages mirror.

## Artwork

The hourglass, liquid surfaces, bubbles, falling drops and cloth folds come
from Blender 4.4 with Cycles. The included WebP renders are ready to use.
To regenerate them with Blender and the WebP command-line tools, run the
following from this directory.

```sh
stage=$(mktemp -d)
blender -b --factory-startup -P artwork/fabric.py -- "$stage" 2560 32
blender -b --factory-startup -P artwork/hourglass.py -- "$stage" 1360 48 30
cwebp -quiet -q 93 -m 6 "$stage/folds.png" -o public/art/linen.webp
for png in "$stage"/glass-0??.png; do
  frame=$(basename "$png" .png)
  frame=${frame#glass-0}
  cwebp -quiet -q 86 -m 5 "$png" -o "public/art/$frame.webp"
  cwebp -quiet -resize 0 784 -q 86 -m 5 "$png" -o "public/art/small/$frame.webp"
done
```

The 30 frames form a one-second loop. Frame 24 is the poster for reduced
motion, data saving, loading and failed animation requests. The browser
draws the weave and simulates the stain separately. `cloth.js` updates an
absorption grid using different conductivities along the warp and weft.
Scrolling feeds the stain along a fold. Tapping or dragging deposits more
pigment. The art is decorative and does not change the schedule.

The original code and artwork are covered by the repository's MIT license.
Geist and Geist Mono, Phosphor Icons and GSAP retain their own
[licenses and notices](public/notices.txt).
