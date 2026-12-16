# Documentation screenshots

Recreates the pictures in `docs/img/*.webp` from a neutral, fictional demo ("Lindenhafen Live":
venues "Hafenhalle Lindenhafen" and "Speicher 7", five seated shows and one admission-only club
night). Nothing here touches another installation: the runner starts its own throwaway stack.

```sh
pnpm install                      # once (Playwright and tsx come from the workspace)
npx playwright install chromium   # once
node scripts/screenshots/run.mjs              # all pictures
node scripts/screenshots/run.mjs shop-event   # only some (names = file names without .webp)
```

What `run.mjs` does:

1. Builds the image of the current checkout as `tix-shots/tix:local` (`SHOTS_SKIP_BUILD=1` reuses it).
2. Starts the deploy compose file as project `tix-shots` on port 18120 (`SHOTS_PORT`) from a temporary
   directory, with fresh secrets; PostgreSQL and Redis are published on random loopback ports for the seed.
3. Creates an admin and runs the image's `demo-seed` command: artwork (logo, favicon, event covers –
   plain SVG rasterised with sharp), settings, venues, the seating plan, events, prices, info boxes,
   orders over the last weeks, tickets, three paired scanner devices and part of tonight's check-ins.
   The same code (`packages/core/src/demo`) fills a public demo server (docs/operations/DEMO.md).
4. Turns the waiting room on for one event right before its picture (`seed-demo.mts`, run with the
   tsx of `packages/core`).
5. Captures the pictures (`capture.mjs`, Playwright, 2x device scale) and saves them as WebP (quality 82,
   reduced until a picture is below 300 KB).
6. Removes the stack, its volumes and the image (`SHOTS_KEEP=1` keeps them and writes a state file;
   `node scripts/screenshots/capture.mjs <state.json> [name ...]` then re-captures against it).

The 3D pictures (`shop-3d-*`, `admin-view3d`) need WebGL: the runner starts Chromium with software
rendering (SwiftShader), so each takes about 15 seconds to load and draw.

The ticket picture renders the PDF with pdf.js from the jsDelivr CDN (network access needed). The Android
pictures (`app-*.webp`) are not part of this run.

`node scripts/screenshots/promo.mjs` renders the promo images `docs/img/promo-reddit.png` (1600x900) and
`docs/img/social-preview.png` (1280x640, GitHub social preview) from the existing `docs/img/*.webp` (no stack needed).
