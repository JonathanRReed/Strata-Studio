import { test, expect } from "bun:test";
import { describeTerrain } from "./useTerrain.ts";

const bounds = { west: -121.84, south: 36.25, east: -121.78, north: 36.29 };

test("a coastline that dips just below sea level reads as 0 m, not -0 m", () => {
  const data = new Float32Array([-0.4, 12, 1052.2, 300]);
  const info = describeTerrain({ width: 2, height: 2, bounds, data }, bounds);
  expect(info).toStartWith("Elevation 0m – 1052m");
  expect(info).not.toContain("-0m");
});

test("real depths keep their sign", () => {
  const data = new Float32Array([-2.6, 18, 4, 0]);
  expect(describeTerrain({ width: 2, height: 2, bounds, data }, bounds)).toStartWith(
    "Elevation -3m – 18m",
  );
});
