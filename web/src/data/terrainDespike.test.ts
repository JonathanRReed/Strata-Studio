import { describe, expect, test } from "bun:test";
import excerpt from "./fixtures/santorini-artifact-window.json";
import { despikeTerrainWindow, spikeThresholdMeters } from "./terrainDespike.ts";
import { fetchTerrain } from "./terrainTiles.ts";
import { pixelXToLng, pixelYToLat } from "../engine/projection.ts";

/** Real source samples: Tilezen GeoTIFF 14/9349/6411 (Santorini), x 76–115, y 0–39. */
const WIDTH = excerpt.width;
const HEIGHT = excerpt.height;
const SAMPLES = Float32Array.from(excerpt.samples.flat());
const Z14_THRESHOLD = spikeThresholdMeters(14, 36.4, 512);

/** A real El Capitan cliff edge (GeoTIFF 14/2747/6335): 150 m per pixel, untouched. */
const EL_CAPITAN = [
  [2133, 2127, 2128, 2133, 2135, 2123, 2089, 2036, 1975, 1911, 1843],
  [2145, 2138, 2144, 2156, 2158, 2132, 2061, 1956, 1849, 1756, 1684],
  [2164, 2158, 2168, 2185, 2182, 2136, 2026, 1876, 1739, 1642, 1586],
  [2166, 2158, 2167, 2183, 2173, 2110, 1975, 1802, 1660, 1579, 1551],
  [2115, 2091, 2087, 2094, 2079, 2018, 1892, 1734, 1612, 1553, 1543],
  [2012, 1967, 1942, 1934, 1919, 1876, 1788, 1676, 1590, 1548, 1542],
  [1896, 1839, 1801, 1783, 1769, 1744, 1695, 1632, 1582, 1556, 1548],
  [1793, 1739, 1702, 1681, 1667, 1653, 1631, 1604, 1580, 1565, 1555],
  [1718, 1679, 1653, 1635, 1622, 1609, 1597, 1585, 1574, 1564, 1553],
];

function range(values: ArrayLike<number>): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    min = Math.min(min, values[i]);
    max = Math.max(max, values[i]);
  }
  return { min, max };
}

describe("terrain artifact removal", () => {
  test("the real Santorini excerpt carries one-pixel artifact lines", () => {
    expect(range(SAMPLES).min).toBeLessThan(-2500);
  });

  test("artifact lines and their tapered ends are replaced by the surrounding terrain", () => {
    const { data, replaced } = despikeTerrainWindow(SAMPLES, WIDTH, HEIGHT, Z14_THRESHOLD);
    expect(replaced).toBeGreaterThan(50);
    // The land and shallow water around the lines reads −1…48 m.
    const clean = range(data);
    expect(clean.min).toBeGreaterThanOrEqual(-1.5);
    expect(clean.max).toBe(range(SAMPLES).max);
    // Every sample that was not an artifact is untouched.
    for (let i = 0; i < SAMPLES.length; i++) {
      if (SAMPLES[i] > -1.5) expect(data[i]).toBe(SAMPLES[i]);
    }
  });

  test("a real cliff is never smoothed", () => {
    const cliff = Float32Array.from(EL_CAPITAN.flat());
    const { data, replaced } = despikeTerrainWindow(cliff, 11, 9, spikeThresholdMeters(14, 37.73, 512));
    expect(replaced).toBe(0);
    expect(Array.from(data)).toEqual(Array.from(cliff));
  });

  test("an isolated sample far off its neighbours is an artifact; a broad pit is not", () => {
    const flat = new Float32Array(81).fill(10);
    flat[40] = -1019; // Manhattan, GeoTIFF 14/4825/6157, beside 8 m streets.
    expect(despikeTerrainWindow(flat, 9, 9, 60).data[40]).toBe(10);
    const bowl = Float32Array.from({ length: 81 }, (_, i) => {
      const x = (i % 9) - 4;
      const y = Math.floor(i / 9) - 4;
      return -25 * Math.max(0, 4 - Math.hypot(x, y));
    });
    expect(despikeTerrainWindow(bowl, 9, 9, 60).replaced).toBe(0);
  });

  test("threshold grows with source pixel size", () => {
    expect(spikeThresholdMeters(14, 36.4, 512)).toBe(60);
    expect(spikeThresholdMeters(10, 28, 512)).toBeGreaterThan(300);
  });
});

describe("fetchTerrain range describes the frame's real terrain", () => {
  test("a frame over the real artifact excerpt reports the surrounding terrain's range", async () => {
    // Paste the real excerpt into a z14 tile of gentle 0–48 m terrain and
    // select exactly the excerpt's footprint.
    const z = 14;
    const tx = 9349;
    const ty = 6411;
    const tile = new Float32Array(512 * 512);
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const ex = Math.min(WIDTH - 1, Math.max(0, x - 200));
        const ey = Math.min(HEIGHT - 1, Math.max(0, y - 200));
        tile[y * 512 + x] = SAMPLES[ey * WIDTH + ex] < -1.5 ? 5 : SAMPLES[ey * WIDTH + ex];
      }
    }
    for (let y = 0; y < HEIGHT; y++) {
      for (let x = 0; x < WIDTH; x++) tile[(200 + y) * 512 + 200 + x] = SAMPLES[y * WIDTH + x];
    }
    const worldX = (px: number) => pixelXToLng((tx * 512 + px) / 2, z);
    const worldY = (py: number) => pixelYToLat((ty * 512 + py) / 2, z);
    const bounds = { west: worldX(200.5), east: worldX(200.5 + WIDTH - 1), north: worldY(200.5), south: worldY(200.5 + HEIGHT - 1) };
    const loader = {
      tileSize: 512 as const,
      getTileData: async (tz: number, x: number, y: number) => {
        if (tz !== z || x !== tx || y !== ty) throw new Error(`unexpected tile ${tz}/${x}/${y}`);
        return tile;
      },
    };
    const grid = await fetchTerrain(bounds, { width: 64, height: 64 }, undefined, { tileLoader: loader });
    const { min, max } = range(grid.data);
    expect(min).toBeGreaterThanOrEqual(-1.5);
    expect(max).toBeLessThanOrEqual(48);
  });
});
