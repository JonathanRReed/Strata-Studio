/**
 * Landmark easter eggs: haversine hit detection against each entry's radius,
 * first-time-only unlock logic, and integrity of the shipped entries (unique
 * ids, custom- palette ids so the palette store persists them, valid hexes).
 */

import { describe, expect, it } from "bun:test";
import {
  detectNewEasterEgg,
  EASTER_EGGS,
  findEasterEgg,
  haversineKm,
} from "./easterEggs.ts";
import { isCustomPaletteId } from "../presets/customPalettes.ts";

const HEX_RE = /^#[0-9a-f]{6}$/;

describe("findEasterEgg hit detection", () => {
  it("hits Null Island just inside its radius and misses just outside", () => {
    // 0.5° ≈ 55.6 km — inside the 75 km radius.
    expect(findEasterEgg({ lat: 0.5, lng: 0 })?.id).toBe("null-island");
    // 1° ≈ 111 km — outside.
    expect(findEasterEgg({ lat: 1, lng: 0 })).toBeNull();
  });

  it("hits every egg at its own center", () => {
    for (const e of EASTER_EGGS) {
      expect(findEasterEgg(e.center)?.id).toBe(e.id);
    }
  });

  it("hits Challenger Deep from the curated place's map center", () => {
    // data/places.ts "mariana" entry centers the map at [142.2, 11.35].
    expect(findEasterEgg({ lat: 11.35, lng: 142.2 })?.id).toBe("challenger-deep");
  });

  it("misses everywhere ordinary", () => {
    expect(findEasterEgg({ lat: 52.37, lng: 4.9 })).toBeNull(); // Amsterdam
    expect(findEasterEgg({ lat: -33.86, lng: 151.21 })).toBeNull(); // Sydney
    expect(findEasterEgg({ lat: 37.7749, lng: -122.4194 })).toBeNull(); // SF
  });
});

describe("detectNewEasterEgg first-time-only logic", () => {
  it("returns the egg when it has not been found yet", () => {
    expect(detectNewEasterEgg({ lat: 0, lng: 0 }, new Set())?.id).toBe("null-island");
  });

  it("returns null once the egg is in the found set", () => {
    expect(detectNewEasterEgg({ lat: 0, lng: 0 }, new Set(["null-island"]))).toBeNull();
  });

  it("other found eggs do not mask a fresh discovery", () => {
    const found = new Set(["area-51", "giza-pyramids"]);
    expect(detectNewEasterEgg({ lat: 0, lng: 0 }, found)?.id).toBe("null-island");
  });

  it("returns null when no egg covers the center at all", () => {
    expect(detectNewEasterEgg({ lat: 48.85, lng: 2.35 }, new Set())).toBeNull();
  });
});

describe("shipped entries integrity", () => {
  it("has six eggs with unique ids and unique palette ids", () => {
    expect(EASTER_EGGS.length).toBe(6);
    expect(new Set(EASTER_EGGS.map((e) => e.id)).size).toBe(6);
    expect(new Set(EASTER_EGGS.map((e) => e.palette.id)).size).toBe(6);
  });

  it("palette ids carry the custom- prefix so loadCustomPalettes keeps them", () => {
    for (const e of EASTER_EGGS) {
      expect(isCustomPaletteId(e.palette.id)).toBe(true);
    }
  });

  it("palettes are fully-specified lowercase hex (store-validation safe)", () => {
    for (const e of EASTER_EGGS) {
      const p = e.palette.palette;
      for (const value of [p.background, p.foreground, p.accent, p.water, p.ocean, p.lake, p.river]) {
        expect(value).toMatch(HEX_RE);
      }
      expect(e.palette.name.trim().length).toBeGreaterThan(0);
    }
  });

  it("egg centers are covered by exactly one egg (no overlaps at centers)", () => {
    for (const e of EASTER_EGGS) {
      const hits = EASTER_EGGS.filter((other) => haversineKm(e.center, other.center) <= other.radiusKm);
      expect(hits.map((h) => h.id)).toEqual([e.id]);
    }
  });
});
