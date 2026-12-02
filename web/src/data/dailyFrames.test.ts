import { describe, expect, test } from "bun:test";
import {
  mapTilesForBounds,
  MAX_MAP_TILES,
} from "../../../workers/proxy/src/mapTiles.ts";
import { parseCanonicalBbox } from "../../../workers/proxy/src/logic.ts";
import { resolveBootSelection } from "../app/bootSelection.ts";
import { dailyBootParams } from "../app/dailyBoot.ts";
import {
  CURATED_PLACES,
  dailyFraming,
  dailyPlace,
  type CuratedPlace,
} from "./places.ts";
import {
  bboxAreaKm2,
  canonicalProxyBboxParams,
  isBboxSmallEnough,
  snapBoundsForQuery,
} from "./osmOverpass.ts";

const DAY_MS = 86_400_000;
const FRESH_VISIT = { bounds: null, center: null, zoom: null };

/**
 * The same path a fresh visit takes: boot selection from the daily framing,
 * the client's 25 km² gate, the snapped /map-features query, and the Worker's
 * own bbox parser and 16-tile budget.
 */
function dailyFrameProblems(place: CuratedPlace): string[] {
  // The aspect ratio comes from the same boot params the app opens with, so
  // a preset that changes it cannot pass here and fail on arrival.
  const boot = dailyBootParams(place);
  expect(boot).not.toBeNull();
  const { bounds } = resolveBootSelection(FRESH_VISIT, dailyFraming(place), boot!.params.aspectRatio);
  const problems: string[] = [];
  if (!isBboxSmallEnough(bounds)) {
    problems.push(`opens at ${bboxAreaKm2(bounds).toFixed(2)} km²`);
    return problems;
  }
  const snapped = snapBoundsForQuery(bounds);
  if (!isBboxSmallEnough(snapped)) problems.push("snapped query exceeds the client gate");
  const parsed = parseCanonicalBbox(`?${canonicalProxyBboxParams(snapped)}`);
  if (!parsed.ok) {
    problems.push(`Worker rejects the bbox: ${parsed.error}`);
    return problems;
  }
  try {
    const tiles = mapTilesForBounds(parsed.bounds);
    if (tiles.length > MAX_MAP_TILES) problems.push(`${tiles.length} map tiles`);
  } catch (error) {
    problems.push(String(error));
  }
  return problems;
}

describe("Daily Strata frames are export-safe", () => {
  test("every curated place opens its daily piece inside the frame limits", () => {
    const failures = CURATED_PLACES.flatMap((place) =>
      dailyFrameProblems(place).map((problem) => `${place.id}: ${problem}`),
    );
    expect(failures).toEqual([]);
  });

  test("every date in a full rotation lands on an export-safe frame", () => {
    const start = Date.UTC(2026, 11, 2);
    for (let day = 0; day < CURATED_PLACES.length * 2; day++) {
      const place = dailyPlace(new Date(start + day * DAY_MS));
      expect(dailyFrameProblems(place)).toEqual([]);
    }
  });

  test("a daily preset is daily-only: the chip keeps the place's own preset", () => {
    for (const place of CURATED_PLACES.filter((p) => p.daily?.presetId)) {
      expect(dailyBootParams(place)!.preset.id).toBe(place.daily!.presetId!);
      expect(place.presetId).not.toBe(place.daily!.presetId);
    }
  });

  test("daily framing is daily-only: chips keep their own center and zoom", () => {
    const yosemite = CURATED_PLACES.find((place) => place.id === "yosemite")!;
    expect(yosemite.zoom).toBe(11);
    expect(isBboxSmallEnough(resolveBootSelection(FRESH_VISIT, yosemite).bounds)).toBe(false);
    expect(dailyFraming(yosemite).zoom).toBeGreaterThan(yosemite.zoom);
  });
});
