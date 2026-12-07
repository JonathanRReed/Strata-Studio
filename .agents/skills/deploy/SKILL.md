---
name: deploy
description: Deploy Strata Studio to Cloudflare in the required order (proxy Worker first, then the Pages static build).
---

# Deploy Strata Studio

1. Verify the repository (`bun run verify:launch`).
2. Deploy and health-check `workers/proxy/`.
3. Build `web/` with the deployed proxy routes and final app origin (`VITE_APP_ORIGIN`, `VITE_TERRAIN_TILE_URL`, `VITE_OVERPASS_URL`).
4. Publish `web/dist` to the existing Cloudflare Pages project `strata-studio`.
5. Check the app root, `/build-info.json`, proxy `/health`, and the evaluator journey.

The static site is the existing Cloudflare Pages project (`strata-studio`), not `web/wrangler.jsonc` or a static-assets Worker. The proxy remains a separate Worker with `cache.enabled`.
