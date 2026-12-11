import { expect, test } from "bun:test";
import { buildFeatureMasks } from "./maskRasterizer.ts";
import type { GeoFeature } from "./types.ts";

test("overlapping roads accumulate coverage with a separate stroke per feature", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "document");
  const strokes: number[] = [];
  let paths = 0;
  const context = {
    beginPath() { paths = 0; },
    moveTo() { paths++; },
    lineTo() {},
    stroke() { strokes.push(paths); },
    getImageData() { return { data: new Uint8ClampedArray(4 * 8 * 8) }; },
  };
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: { createElement: () => ({ getContext: () => context }) },
  });
  const road = (coordinates: [number, number][]): GeoFeature => ({
    type: "Feature",
    properties: { strataType: "road" },
    geometry: { type: "LineString", coordinates },
  });
  try {
    buildFeatureMasks(
      { type: "FeatureCollection", features: [road([[0, 0], [1, 1]]), road([[0, 1], [1, 0]])] },
      { west: 0, south: 0, east: 1, north: 1 },
      8, 8,
    );
    expect(strokes).toEqual([1, 1]);
  } finally {
    if (original) Object.defineProperty(globalThis, "document", original);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
