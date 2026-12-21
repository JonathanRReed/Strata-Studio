# AGENTS.md

## Project

Strata Studio is a static app on Cloudflare Pages plus a separate proxy Worker. All terrain and map geometry goes through the proxy, never direct to AWS or Overpass. CI and local verification use the reserved `.example` fixture origins.

## Verification

Before completing runtime or launch work, run these and fix all errors before reporting back:

- Gate: `bun run verify:launch`
- Typecheck (the gate skips `web`): `bun run typecheck`
- Audit: `bun run audit`
- APNG bundle, after the gate builds `web/dist`: `node --test scripts/apng-bundle-regression.mjs`

## Project rules

### Packages and builds

Keep the three independent package manifests and locks (root, `web/`, `workers/proxy/`). Do not replace them with Bun workspaces.

Put `--cwd` after the Bun subcommand.

- Bad: `bun --cwd web run test`
- Good: `bun run --cwd web test`

Never add secrets or arbitrary environment dumps to `build-info.json`. `web/vite.config.ts` emits it into the public `web/dist`.

Do not bypass `web/scripts/assert-proxy-first.ts` for production.

- Bad: bare `vite build`
- Good: `bun run build`

Preserve all existing unit tests.

### Launch tests and data flow

Playwright launch tests use roles and stable accessible names, not pixel snapshots.

Network fixtures must keep scalar GeoTIFF terrain and map geometry proxy-first. They must not silently allow direct AWS/Overpass traffic (`DIRECT_DATA_HOSTS` in `tests/launch/smoke.spec.ts`).

Terrain is scalar GeoTIFF through `/terrain-geotiff`; the client adapts the configured legacy `/terrain` base. Never interpolate encoded RGB or reuse legacy PNG-derived cache entries.

OSM features come from `/map-features` snapshots first. Keep raw Overpass off the production critical path.

Missing geometry means an incomplete preview and must block artwork exports.

Geocoding uses policy-compliant one-shot Nominatim requests.

### Deployment

Do not commit, push, deploy, or modify Cloudflare resources unless the user explicitly asks.

The static site is the existing Cloudflare Pages project `strata-studio`. Do not add `web/wrangler.jsonc` or a static-assets Worker. The proxy stays a separate Worker with `cache.enabled`.

## References

Read the relevant guide:

- Deploy: `.agents/skills/deploy/SKILL.md`
- Runtime verification of the built launch flow: `.claude/skills/verify/SKILL.md`
