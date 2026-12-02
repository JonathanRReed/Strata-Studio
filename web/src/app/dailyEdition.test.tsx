import { describe, expect, test } from "bun:test";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  DAILY_STRATA_FIRST_DAY_UTC,
  dailyEditionLine,
  dailyEditionNumber,
  isUntouchedDailyPiece,
  useDailyEditionLatch,
  type DailyPiece,
} from "./dailyEdition.ts";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true;
import { dailyPlace } from "../data/places.ts";
import { applyPreset, defaultStyleParams, presets } from "../presets/stylePresets.ts";

describe("Daily Strata edition numbering", () => {
  test("edition 1 is the UTC day the rotation shipped", () => {
    expect(new Date(DAILY_STRATA_FIRST_DAY_UTC).toISOString()).toBe("2026-07-11T00:00:00.000Z");
    expect(dailyEditionNumber(new Date("2026-07-11T00:00:00Z"))).toBe(1);
    expect(dailyEditionNumber(new Date("2026-07-11T23:59:59.999Z"))).toBe(1);
  });

  test("a later day counts whole UTC days", () => {
    expect(dailyEditionNumber(new Date("2026-07-12T00:00:00Z"))).toBe(2);
    expect(dailyEditionNumber(new Date("2026-12-02T12:00:00Z"))).toBe(145);
    expect(dailyEditionLine(new Date("2026-12-02T12:00:00Z"))).toBe(
      "DAILY STRATA · 02 DEC 2026 · Nº 145",
    );
  });

  test("UTC midnight is the boundary, not local midnight", () => {
    const lastMs = new Date("2026-12-02T23:59:59.999Z");
    const nextDay = new Date("2026-12-03T00:00:00.000Z");
    expect(dailyEditionNumber(lastMs)).toBe(145);
    expect(dailyEditionNumber(nextDay)).toBe(146);
    expect(dailyEditionLine(nextDay)).toBe("DAILY STRATA · 03 DEC 2026 · Nº 146");
    // The place rotation turns over at the same instant.
    expect(dailyPlace(lastMs).id).not.toBe(dailyPlace(nextDay).id);
  });

  test("dates before the rotation have no edition", () => {
    expect(dailyEditionNumber(new Date("2026-07-10T23:59:59Z"))).toBeNull();
    expect(dailyEditionLine(new Date("2026-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("still the daily piece", () => {
  const preset = presets.find((p) => p.id === "atlas")!;
  const daily: DailyPiece = {
    placeId: "santorini",
    bounds: { west: 25.4056, east: 25.4344, north: 36.4116, south: 36.3884 },
    styleId: preset.styleId,
    params: { ...applyPreset(preset, defaultStyleParams), label: "Santorini", labelStyle: "poster" },
  };

  test("the untouched boot piece is the edition", () => {
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params } }, daily)).toBe(true);
  });

  test("a map echo within tolerance keeps it", () => {
    const bounds = { ...daily.bounds, west: daily.bounds.west + 0.00001 };
    expect(isUntouchedDailyPiece({ ...daily, bounds }, daily)).toBe(true);
  });

  test("changing the place, framing or style makes it the visitor's piece", () => {
    expect(isUntouchedDailyPiece({ ...daily, placeId: null }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, bounds: { ...daily.bounds, west: daily.bounds.west - 0.01 } }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, styleId: "ridge" }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, spacing: 9 } }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, palette: "ember" } }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, seed: "mine" } }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, aspectRatio: "16:9" } }, daily)).toBe(false);
    expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, label: "Honeymoon" } }, daily)).toBe(false);
  });

  test("presentation choices keep the edition", () => {
    for (const patch of [
      { labelStyle: "plain" as const },
      { transparent: true },
      { animationMode: "draw" as const, animationSpeed: 0.5, phase: 0.25 },
    ]) {
      expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, ...patch } }, daily)).toBe(true);
    }
  });

  test("animations that redraw or move the strata end it", () => {
    for (const animationMode of ["drift", "parallax"] as const) {
      expect(isUntouchedDailyPiece({ ...daily, params: { ...daily.params, animationMode } }, daily)).toBe(false);
    }
  });
});

describe("the edition is latched for the session", () => {
  function Probe({ untouched, seen }: { untouched: boolean; seen: boolean[] }) {
    seen.push(useDailyEditionLatch(untouched));
    return null;
  }
  const settle = (renderer: ReactTestRenderer, untouched: boolean, seen: boolean[]) =>
    act(() => renderer.update(<Probe untouched={untouched} seen={seen} />));

  test("restoring the value, or picking today's place again, does not bring it back", () => {
    const seen: boolean[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Probe untouched seen={seen} />);
    });
    expect(seen.at(-1)).toBe(true);
    settle(renderer, false, seen); // the visitor nudges a slider
    expect(seen.at(-1)).toBe(false);
    settle(renderer, true, seen); // and puts it back, or clicks today's chip
    expect(seen.at(-1)).toBe(false);
    settle(renderer, true, seen);
    expect(seen.at(-1)).toBe(false);
    act(() => renderer.unmount());
  });

  test("an untouched session keeps it", () => {
    const seen: boolean[] = [];
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<Probe untouched seen={seen} />);
    });
    settle(renderer, true, seen);
    expect(seen.every(Boolean)).toBe(true);
    act(() => renderer.unmount());
  });
});
