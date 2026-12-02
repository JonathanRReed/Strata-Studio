/**
 * Removes one known source-raster defect from scalar terrain before it is
 * sampled, and nothing else.
 *
 * Some Tilezen GeoTIFF tiles carry one-pixel-wide dots and short runs of
 * bogus depth: around Santorini, samples of −600 to −3,200 m sit in land and
 * shallow water that reads 0–10 m on every side (the legacy Terrarium PNG for
 * the same pixels reads 0 m); Manhattan has a −1,019 m dot beside 8 m
 * streets. They are invisible as geometry but they set the grid's minimum,
 * so the caption read "ELEV −2694–223 M" and every contour level was spent on
 * a range that is not in the picture.
 *
 * Measured on 21 real z12–z14 tiles (Santorini, Manhattan, El Capitan, Half
 * Dome, Everest, Matterhorn, Fuji, Denali, the Mariana Trench and others):
 * - every defect is a pit, never a spike, one pixel wide (no 2×2 block of
 *   defect samples anywhere), running horizontally, vertically or in a
 *   staircase diagonal;
 * - its core is at least 600 m below the samples on both sides; real terrain
 *   never makes a one-pixel pit deeper than 150 m (Manhattan's waterfront);
 * - a run may taper into one shallower sample (−254 m, −136 m beside 3 m)
 *   that touches the core.
 *
 * So repair is hysteresis on that signature. A seed is a sample more than
 * GROSS_PIT_M below both neighbours on at least two of the four axes through
 * it. A sample that touches a seed (8-connected, at most TAPER_STEPS steps
 * away) joins it if it is more than TAPER_PIT_M below both neighbours on any
 * one axis. Nothing else is touched: an isolated 90 m pit, a sea stack, a
 * quarry, a cliff (whose pixels sit between a higher and a lower neighbour)
 * all survive. A repaired sample takes the median of the unrepaired samples
 * in its 5×5 neighbourhood.
 *
 * The thresholds are fixed metres, so the same source pixels give the same
 * result at any frame latitude. Every decision reads a bounded neighbourhood
 * (DESPIKE_MARGIN samples), so a caller that supplies that margin around the
 * samples it reads gets the same values however the frame is tiled.
 *
 * An axis counts only when both of its neighbours exist. At the window's own
 * edge (the world's edge, for the terrain loader) and beside samples the
 * caller marks missing with NaN (a neighbourhood tile that did not load), a
 * one-sided comparison would call a real edge cliff a pit, so that axis is
 * not tested and the repair it would need is skipped.
 *
 * The defect lives in detailed source data only. Surveyed at source zooms
 * 7–14 (512 px tiles) over the places above plus Xiaozhai Tiankeng, the Black
 * Canyon of the Gunnison and the Vikos Gorge, the signature fires on z13 and
 * z14 tiles (Santorini, Manhattan) and on no z10–z12 tile; at z7–z9 it fires
 * on real terrain (Himalayan gorges, submarine canyons off New York and
 * Sagami Bay), because a pixel there is 150–1,200 m wide. See
 * despikeAppliesAt for the cut-off.
 */

/**
 * The widest source pixel, in metres at the equator (its widest anywhere),
 * that the repair runs on. A seed is more than GROSS_PIT_M below the samples
 * one pixel away on both sides, so as real terrain it would be a shaft less
 * than two pixels (40 m) across and over 400 m deep, walls steeper than 87°.
 * The narrowest deep landforms are an order of magnitude wider: the Black
 * Canyon's Narrows are about 330 m rim to rim, Xiaozhai Tiankeng about
 * 500 m. At the next coarser zoom (38 m pixels) that margin halves, and no
 * artifact was found there to justify it.
 */
export const DESPIKE_MAX_PIXEL_M = 20;
/** Equatorial circumference, the width of the projected world in metres. */
const WORLD_M = 40_075_016.686;

/** Whether source samples at this zoom and tile size are fine enough to repair. */
export function despikeAppliesAt(zoom: number, tileSize: number): boolean {
  return WORLD_M / (tileSize * 2 ** zoom) <= DESPIKE_MAX_PIXEL_M;
}

/** A seed's depth below both neighbours, in metres (artifact cores: ≥ 600). */
export const GROSS_PIT_M = 400;
/** A tapered end's depth below both neighbours, in metres. */
export const TAPER_PIT_M = 60;
/** How far a taper may reach from its seed, in samples (measured: 1). */
const TAPER_STEPS = 2;
/** The replacement median reads this far, in samples. */
const MEDIAN_RADIUS = 2;
/** A seed needs this many axes (a dot trips four, a run three). */
const SEED_AXES = 2;
/**
 * Samples a decision reads around the sample it decides: the seed test (1)
 * carried TAPER_STEPS further, plus the replacement median.
 */
export const DESPIKE_MARGIN = 1 + TAPER_STEPS + MEDIAN_RADIUS;

/** Horizontal, vertical and both diagonals. */
const AXES: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];

/**
 * Returns `values` (row-major, `width`×`height`) with defect samples replaced.
 * NaN marks a sample the caller does not have; it is never a neighbour and is
 * returned as NaN. When nothing is replaced the input array itself is
 * returned. Decisions read the original samples only, so the result does not
 * depend on scan order.
 */
export function despikeTerrainWindow(
  values: Float32Array,
  width: number,
  height: number,
): { data: Float32Array; replaced: number } {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  /**
   * Axes on which the sample is more than `depth` below both neighbours. An
   * axis with a neighbour outside the window or missing (NaN) is not tested:
   * NaN fails every comparison.
   */
  const pitAxes = (x: number, y: number, depth: number): number => {
    const value = values[y * width + x];
    let pits = 0;
    for (const [dx, dy] of AXES) {
      if (!inside(x - dx, y - dy) || !inside(x + dx, y + dy)) continue;
      const floor = Math.min(values[(y - dy) * width + x - dx], values[(y + dy) * width + x + dx]);
      if (value < floor - depth) pits++;
    }
    return pits;
  };

  const flagged = new Uint8Array(width * height);
  let frontier: number[] = [];
  const seed = (index: number) => {
    flagged[index] = 1;
    frontier.push(index);
  };
  for (let y = 0; y < height; y++) {
    const edgeRow = y === 0 || y === height - 1;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (edgeRow || x === 0 || x === width - 1) {
        if (pitAxes(x, y, GROSS_PIT_M) >= SEED_AXES) seed(i);
        continue;
      }
      // Interior fast path: this pass runs over every sample of the window.
      const limit = values[i] + GROSS_PIT_M;
      let pits = 0;
      if (values[i - 1] > limit && values[i + 1] > limit) pits++;
      if (values[i - width] > limit && values[i + width] > limit) pits++;
      if (values[i - width - 1] > limit && values[i + width + 1] > limit) pits++;
      if (values[i - width + 1] > limit && values[i + width - 1] > limit) pits++;
      if (pits >= SEED_AXES) seed(i);
    }
  }
  if (frontier.length === 0) return { data: values, replaced: 0 };

  const repaired = [...frontier];
  for (let step = 0; step < TAPER_STEPS && frontier.length > 0; step++) {
    const next: number[] = [];
    for (const index of frontier) {
      const cx = index % width;
      const cy = (index - cx) / width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx, y = cy + dy;
          if (!inside(x, y)) continue;
          const neighbour = y * width + x;
          if (flagged[neighbour] || pitAxes(x, y, TAPER_PIT_M) < 1) continue;
          flagged[neighbour] = 1;
          next.push(neighbour);
        }
      }
    }
    repaired.push(...next);
    frontier = next;
  }

  const data = new Float32Array(values);
  const window: number[] = [];
  let replaced = 0;
  for (const index of repaired) {
    const cx = index % width;
    const cy = (index - cx) / width;
    window.length = 0;
    for (let y = Math.max(0, cy - MEDIAN_RADIUS); y <= Math.min(height - 1, cy + MEDIAN_RADIUS); y++) {
      for (let x = Math.max(0, cx - MEDIAN_RADIUS); x <= Math.min(width - 1, cx + MEDIAN_RADIUS); x++) {
        const value = values[y * width + x];
        if (!flagged[y * width + x] && !Number.isNaN(value)) window.push(value);
      }
    }
    if (window.length === 0) continue;
    window.sort((a, b) => a - b);
    const mid = window.length >> 1;
    data[index] = window.length % 2 ? window[mid] : (window[mid - 1] + window[mid]) / 2;
    replaced++;
  }
  return { data, replaced };
}
