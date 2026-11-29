# Documentation screenshots

Recreates the pictures in `docs/img/*.webp` from a neutral, fictional demo ("Lindenhafen Live":
venues "Hafenhalle Lindenhafen" and "Speicher 7", five seated shows and one admission-only club
night). Nothing here touches another installation: the runner starts its own throwaway stack.

```sh
pnpm install                      # once (Playwright, tsx, sharp come from the workspace)
npx playwright install chromium   # once
node scripts/screenshots/run.mjs              # all pictures
node scripts/screenshots/run.mjs shop-event   # only some (names = file names without .webp)
```

What `run.mjs` does:

1. Builds the image of the current checkout as `tix-shots/tix:local` (`SHOTS_SKIP_BUILD=1` reuses it).
2. Starts the deploy compose file as project `tix-shots` on port 18120 (`SHOTS_PORT`) from a temporary
   directory, with fresh secrets; PostgreSQL and Redis are published on random loopback ports for the seed.
3. Creates an admin, draws the artwork (`art.mjs`: logo, favicon, event covers – plain SVG rendered by
   the browser) and uploads it through the admin media API.
4. Seeds settings, venues, the seating plan, events, prices and info boxes (`seed-demo.mts`, run with the
   tsx of `packages/core`), creates orders with the image's `demo-orders` command, waits for the tickets,
   pairs three scanner devices and checks in part of tonight's audience, then spreads the orders over the
   last weeks for the statistics.
5. Captures the pictures (`capture.mjs`, Playwright, 2x device scale) and saves them as WebP (quality 82,
   reduced until a picture is below 300 KB).
6. Removes the stack, its volumes and the image (`SHOTS_KEEP=1` keeps them and writes a state file;
   `node scripts/screenshots/capture.mjs <state.json> [name ...]` then re-captures against it).

The ticket picture renders the PDF with pdf.js from the jsDelivr CDN (network access needed). The Android
pictures (`app-*.webp`) are not part of this run.
