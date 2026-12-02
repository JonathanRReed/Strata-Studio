# Strata Studio

Strata Studio turns a real place into poster art. Frame a spot on the map and it draws the real terrain and streets there as contours, ridgelines or waveforms, right in your browser. A new place is waiting each day.

**Live:** [stratastudio.jonathanrreed.com](https://stratastudio.jonathanrreed.com/)

![Santorini, the Daily Strata piece for 2 December 2026: contour lines climbing the caldera cliff, exported from the app at 1024 px](docs/images/santorini-daily-2026-12-02.png)

The poster above is an unedited export: the caldera floor, the cliff and the Kameni islets, with the place, coordinates and elevation range set as a title block and the data credits along the bottom edge.

## How it is built

Cloudflare Pages serves the Vite app. A separate `strata-proxy` Worker serves terrain as scalar GeoTIFF tiles, streets, buildings and water as OpenFreeMap z14 vector tile snapshots (`/map-features`), and health checks. Raw Overpass is off in production.

Root tooling, `web/`, and `workers/proxy/` are three independent Bun packages, not a workspace.

## Run locally

Requires the Bun version pinned by `packageManager` in `package.json`, the Node version in `.node-version`, and Playwright Chromium for launch tests.

```bash
bun run install:frozen
bunx playwright install chromium
bun run verify:launch
```

For development, run these in separate terminals:

```bash
bun run dev:proxy
bun run dev:web
```

The web command points terrain and map-data requests to `http://localhost:8787`. HTTP is allowed only for explicit localhost URLs outside production. The committed Worker config keeps map features off; [the proxy README](workers/proxy/README.md) has the two flags that turn them on locally.

## Data requests

The browser loads app assets and `/og.png` from Pages, terrain and map geometry through the proxy, its basemap from OpenFreeMap, and one-shot geocoding from Nominatim. The proxy fetches Tilezen scalar GeoTIFF terrain from AWS Open Data (`/terrain-geotiff`) and bundles the OpenFreeMap z14 vector tiles that cover a frame (`/map-features`). The browser decodes the geometry itself.

A frame loads map data only when it is at most 25 km², 25 km per edge and 16 z14 map tiles. Artwork exports wait for that data: a frame over the limits previews terrain but cannot export, which keeps an export from silently missing its streets and water. Every Daily Strata place opens inside the limits.

Production builds require explicit HTTPS app, terrain, and Overpass URLs. `web/scripts/assert-proxy-first.ts` checks that both proxy routes share one origin, appear in compiled JavaScript and `build-info.json`, and use the branded canonical origin `https://stratastudio.jonathanrreed.com/` in metadata.

## Build configuration

| Required variable | Value |
| --- | --- |
| `VITE_APP_ORIGIN` | Deployment origin without path, query, credentials, or hash. Canonical metadata still uses the branded origin. |
| `VITE_TERRAIN_TILE_URL` | Full proxy `/terrain` route; the client requests the sibling `/terrain-geotiff/{z}/{x}/{y}.tif` |
| `VITE_OVERPASS_URL` | Full proxy `/overpass` route; the client requests the sibling `/map-features` with snapped bounds |

Supply values through the shell or Vite mode files such as `web/.env.production.local`. An empty shell value overrides the file and fails validation.

```bash
VITE_APP_ORIGIN=https://<pages-or-custom-domain> \
VITE_TERRAIN_TILE_URL=https://<proxy-origin>/terrain \
VITE_OVERPASS_URL=https://<proxy-origin>/overpass \
VITE_BUILD_CONTEXT=production \
bun run build
```

Optional metadata includes `VITE_BUILD_CONTEXT`, `VITE_BUILD_COMMIT`, `VITE_BUILD_BRANCH`, and `SOURCE_DATE_EPOCH`. Cloudflare and GitHub commit and branch variables are read when available. Only allowlisted, sanitized public fields are emitted. Never put secrets in these values.

## Keep Overpass disabled until protection is verified

The Worker requires exact `ALLOWED_ORIGINS` and separate `TERRAIN_ENABLED` and `OVERPASS_ENABLED` switches. Committed settings keep `OVERPASS_ENABLED=false` and `OVERPASS_PROTECTION_STAGED=false`.

Both Overpass flags must be true and both managed rate-limit bindings must be present to enable the route. Stage and observe native enforcement and recovery before enabling either flag. The reviewed mechanism is Cloudflare Rate Limiting bindings, which protect the `workers.dev` endpoint directly. Limits are approximate per Cloudflare location, not strict worldwide quotas or isolate-local counters. See `workers/proxy/README.md` for the activation checklist.

`/overpass` and `/map-features` accept only `south`, `west`, `north`, and `east` in canonical four-decimal form. They check Mercator ranges, ordering, a 25 km² area cap, and 25 km edge caps; `/map-features` also caps a frame at 16 z14 tiles. `/map-features` shares the managed rate limits and needs `MAP_TILES_ENABLED` plus the protection attestation.

In production the browser asks `/map-features` once per frame and never falls back to public Overpass. See [the proxy README](workers/proxy/README.md) for the CORS, cache, error, log, and staging rules.

## Verify

```bash
bun run verify:launch
```

The gate runs frozen installs for all packages, lint, web and proxy type checks and tests, a production fixture build, proxy assertions, a Wrangler dry-run bundle, and Chromium smoke tests.

| Command | Focus |
| --- | --- |
| `bun run lint`, `bun run typecheck`, `bun run test:unit` | Static checks and unit tests |
| `bun run build:fixture` | Deterministic build configuration |
| `bun run check:wrangler` | Bundle validation, no upload |
| `bun run test:launch` | Fixture build and Chromium smoke |
| `bun run test:launch:a11y` | Axe checks against an existing build |
| `bun run test:launch:browsers` | Firefox and WebKit checks against an existing build |

Playwright starts `vite preview` and intercepts proxy, OpenFreeMap, and Nominatim requests. These fixtures do not verify public API availability. Tests reject unexpected direct AWS terrain or public Overpass requests.

Chromium runs on each change. Main-branch checks also cover Firefox, WebKit, serious WCAG A/AA findings, and contrast without token or selector deferrals. The app requires JavaScript, Canvas 2D, WebGL, IndexedDB, and modern modules; legacy embedded browsers are out of scope.

## Deploy

Use the existing Cloudflare Pages project `strata-studio`, not an assets-only Worker.

After verification, deploy the proxy first. Confirm `/health` reports the expected build and terrain state, with Overpass disabled unless its protection was separately verified. Build the web app against the final origins, then publish `web/dist` from the same reviewed commit.

Authorized manual deployment commands:

```bash
bun run --cwd workers/proxy deploy
bunx wrangler pages deploy web/dist --project-name strata-studio --branch main
```

For Git-integrated Pages builds, use the repository root, build with `bun run install:frozen && bun run build`, and publish `web/dist`. Configure all three required `VITE_*` values for production and preview.

## Check the deployed app

```bash
curl -fsS https://<proxy-origin>/health
curl -fsS https://<app-origin>/build-info.json
curl -fsSI https://<app-origin>/
```

Build information must report `dataPolicy: "proxy-first"`, the deployment `appOrigin`, branded `canonicalOrigin`, correct proxy routes, and expected commit and branch. It must contain no credentials.

Open the site and check that the daily artwork renders. Choose Manhattan and confirm proxy-backed loading. Switch from Classic Studio to Experimental Lab, change a preset, add a Composition label, and verify the caption and canvas accessible name.

Export a 1024 PNG and inspect its filename and image. Open a shared composition URL in a private window and confirm that place, style, seed, palette, and parameters restore. Check both health endpoints before signing off.

### Verify a deployed site's data configuration

Run `bun run check:deployment https://your-strata-domain.example` against the
actual URL visitors use. This read-only preflight reads public build metadata
and tests proxy health with that site's browser origin. It fails if CORS rejects
the origin or either data route is disabled, even when `/health` returns 200.
It does not change Cloudflare settings or replace live browser/export testing.
See [the deployment audit](docs/deployment-audit-2026-10-22.md) for the observed
custom-domain failure and the protection-preserving repair requirements.
