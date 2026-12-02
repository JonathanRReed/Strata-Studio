import { describe, expect, test } from "bun:test";
import excerpt from "./fixtures/santorini-artifact-window.json";
import { DESPIKE_MARGIN, despikeTerrainWindow } from "./terrainDespike.ts";
import { fetchTerrain } from "./terrainTiles.ts";
import { pixelXToLng, pixelYToLat } from "../engine/projection.ts";

/** Real source samples: Tilezen GeoTIFF 14/9349/6411 (Santorini), x 76–115, y 0–39. */
const WIDTH = excerpt.width;
const HEIGHT = excerpt.height;
const SAMPLES = Float32Array.from(excerpt.samples.flat());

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

/** Gentle 0–20 m terrain with a little relief, so nothing in it is a pit. */
function gentle(width: number, height: number): Float32Array {
  return Float32Array.from({ length: width * height }, (_, i) => {
    const x = i % width;
    const y = Math.floor(i / width);
    return 10 + 6 * Math.sin(x / 9) + 4 * Math.cos(y / 7);
  });
}

describe("terrain artifact removal", () => {
  test("the real Santorini excerpt carries one-pixel artifact lines", () => {
    expect(range(SAMPLES).min).toBeLessThan(-2500);
  });

  test("artifact lines and their tapered ends are replaced by the surrounding terrain", () => {
    const { data, replaced } = despikeTerrainWindow(SAMPLES, WIDTH, HEIGHT);
    // Exactly the artifact samples: the runs and their tapered ends.
    expect(replaced).toBe(SAMPLES.filter((value) => value < -1.5).length);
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
    const { data, replaced } = despikeTerrainWindow(cliff, 11, 9);
    expect(replaced).toBe(0);
    expect(Array.from(data)).toEqual(Array.from(cliff));
  });

  test("an isolated gross pit is an artifact", () => {
    const flat = new Float32Array(81).fill(10);
    flat[40] = -1019; // Manhattan, GeoTIFF 14/4825/6157, beside 8 m streets.
    const { data, replaced } = despikeTerrainWindow(flat, 9, 9);
    expect(replaced).toBe(1);
    expect(data[40]).toBe(10);
  });

  test("real one-pixel relief survives: a 90 m sea stack, a 90 m pit, a 150 m shaft, a broad bowl", () => {
    for (const [value, label] of [
      [100, "sea stack"],
      [-80, "quarry pit"],
      [-140, "shaft"],
      [2000, "pinnacle"],
    ] as const) {
      const field = gentle(15, 15);
      field[7 * 15 + 7] = value;
      const { data, replaced } = despikeTerrainWindow(field, 15, 15);
      expect({ label, replaced }).toEqual({ label, replaced: 0 });
      expect(data[7 * 15 + 7]).toBe(value);
    }
    const bowl = Float32Array.from({ length: 81 }, (_, i) => {
      const x = (i % 9) - 4;
      const y = Math.floor(i / 9) - 4;
      return -25 * Math.max(0, 4 - Math.hypot(x, y));
    });
    expect(despikeTerrainWindow(bowl, 9, 9).replaced).toBe(0);
  });

  test("a moderate pit is repaired only when it touches a gross one", () => {
    const field = gentle(15, 15);
    field[7 * 15 + 3] = -120; // alone: real
    field[7 * 15 + 10] = -900; // gross core
    field[7 * 15 + 11] = -120; // its tapered end
    const { data } = despikeTerrainWindow(field, 15, 15);
    expect(data[7 * 15 + 3]).toBe(-120);
    expect(data[7 * 15 + 10]).toBeGreaterThan(0);
    expect(data[7 * 15 + 11]).toBeGreaterThan(0);
  });

  test("an artifact on the window's first row or column is removed", () => {
    // First row, first column, corner.
    for (const index of [7, 7 * 15, 0]) {
      const field = gentle(15, 15);
      field[index] = -2500;
      const { data } = despikeTerrainWindow(field, 15, 15);
      expect(data[index]).toBeGreaterThan(0);
    }
  });

  test("every sample at least DESPIKE_MARGIN inside a window matches the full window", () => {
    const full = despikeTerrainWindow(SAMPLES, WIDTH, HEIGHT).data;
    for (const [ox, oy, w, h] of [
      [0, 0, 20, 20],
      [11, 3, 17, 23],
      [14, 9, 26, 31],
      [3, 17, 37, 13],
    ]) {
      const sub = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) sub[y * w + x] = SAMPLES[(oy + y) * WIDTH + ox + x];
      }
      const { data } = despikeTerrainWindow(sub, w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const inside =
            (x >= DESPIKE_MARGIN || ox === 0) &&
            (y >= DESPIKE_MARGIN || oy === 0) &&
            (x < w - DESPIKE_MARGIN || ox + w === WIDTH) &&
            (y < h - DESPIKE_MARGIN || oy + h === HEIGHT);
          if (inside) expect(data[y * w + x]).toBe(full[(oy + y) * WIDTH + ox + x]);
        }
      }
    }
  });
});

describe("fetchTerrain range describes the frame's real terrain", () => {
  const z = 14;
  const worldX = (px: number) => pixelXToLng(px / 2, z);
  const worldY = (py: number) => pixelYToLat(py / 2, z);
  /** Bounds whose grid samples land on the centres of world source pixels x0…x1, y0…y1. */
  const pixelBounds = (x0: number, y0: number, x1: number, y1: number) => ({
    west: worldX(x0 + 0.5),
    east: worldX(x1 + 0.5),
    north: worldY(y0 + 0.5),
    south: worldY(y1 + 0.5),
  });

  test("a frame over the real artifact excerpt reports the surrounding terrain's range", async () => {
    // Paste the real excerpt into a z14 tile of gentle 0–48 m terrain and
    // select exactly the excerpt's footprint.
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
    const bounds = pixelBounds(tx * 512 + 200, ty * 512 + 200, tx * 512 + 200 + WIDTH - 1, ty * 512 + 200 + HEIGHT - 1);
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

  test("the same source pixels read the same however the frame meets the tile seams", async () => {
    // Four z14 tiles of gentle terrain. A vertical artifact run sits on the
    // first column of the right-hand tiles and a horizontal one on the first
    // row of the lower tiles, exactly where a frame can start.
    const TX = 9000;
    const TY = 6000;
    const tiles = new Map<string, Float32Array>();
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const tile = new Float32Array(512 * 512);
      for (let y = 0; y < 512; y++) {
        for (let x = 0; x < 512; x++) {
          const wx = (TX + dx) * 512 + x;
          const wy = (TY + dy) * 512 + y;
          tile[y * 512 + x] = 10 + 6 * Math.sin(wx / 9) + 4 * Math.cos(wy / 7);
        }
      }
      if (dx === 1) for (let y = 100; y < 140; y++) tile[y * 512] = -2500;
      if (dy === 1) for (let x = 100; x < 130; x++) tile[x] = -2400;
      tiles.set(`${TX + dx}/${TY + dy}`, tile);
    }
    const requested: string[] = [];
    const loader = {
      tileSize: 512 as const,
      getTileData: async (tz: number, x: number, y: number) => {
        requested.push(`${x}/${y}`);
        const tile = tiles.get(`${x}/${y}`);
        if (tz !== z || !tile) throw new Error(`unexpected tile ${tz}/${x}/${y}`);
        return tile;
      },
    };
    const seamX = (TX + 1) * 512;
    const seamY = (TY + 1) * 512;
    // Frame A starts on the artifact column; frame B starts 20 pixels earlier.
    // Each grid has one sample per source pixel.
    const read = async (x0: number, y0: number, x1: number, y1: number) => {
      requested.length = 0;
      const grid = await fetchTerrain(pixelBounds(x0, y0, x1, y1), { width: x1 - x0 + 1, height: y1 - y0 + 1 }, undefined, { tileLoader: loader });
      return { grid, at: (x: number, y: number) => grid.data[(y - y0) * grid.width + (x - x0)], tiles: [...requested] };
    };
    const top = TY * 512;
    const a = await read(seamX, top + 90, seamX + 59, top + 149);
    expect(a.tiles).toContain(`${TX}/${TY}`);
    const b = await read(seamX - 20, top + 80, seamX + 39, top + 139);
    expect(range(a.grid.data).min).toBeGreaterThan(-1);
    expect(range(b.grid.data).min).toBeGreaterThan(-1);
    for (let y = top + 90; y <= top + 139; y++) {
      for (let x = seamX; x <= seamX + 39; x++) expect(a.at(x, y)).toBeCloseTo(b.at(x, y), 3);
    }
    // A frame whose first row is the horizontal artifact run.
    const c = await read(TX * 512 + 90, seamY, TX * 512 + 149, seamY + 40);
    expect(c.tiles).toContain(`${TX}/${TY}`);
    expect(range(c.grid.data).min).toBeGreaterThan(-1);
  });
});
