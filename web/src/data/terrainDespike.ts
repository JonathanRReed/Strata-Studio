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
 * samples it reads gets the same values however the frame is tiled. At the
 * window's own edge (the world's edge, for that caller) an axis is tested
 * against the neighbour that exists rather than against the sample itself.
 */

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
 * When nothing is replaced the input array itself is returned. Decisions read
 * the original samples only, so the result does not depend on scan order.
 */
export function despikeTerrainWindow(
  values: Float32Array,
  width: number,
  height: number,
): { data: Float32Array; replaced: number } {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  /**
   * Axes on which the sample is more than `depth` below its neighbours. At
   * the window's edge an axis is tested against the one neighbour that
   * exists, and an axis with none is not tested.
   */
  const pitAxes = (x: number, y: number, depth: number): { pits: number; tested: number } => {
    const value = values[y * width + x];
    let pits = 0;
    let tested = 0;
    for (const [dx, dy] of AXES) {
      let floor = Infinity;
      if (inside(x - dx, y - dy)) floor = values[(y - dy) * width + x - dx];
      if (inside(x + dx, y + dy)) floor = Math.min(floor, values[(y + dy) * width + x + dx]);
      if (floor === Infinity) continue;
      tested++;
      if (value < floor - depth) pits++;
    }
    return { pits, tested };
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
        const { pits, tested } = pitAxes(x, y, GROSS_PIT_M);
        if (tested > 0 && pits >= Math.min(SEED_AXES, tested)) seed(i);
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
          if (flagged[neighbour] || pitAxes(x, y, TAPER_PIT_M).pits < 1) continue;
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
        if (!flagged[y * width + x]) window.push(values[y * width + x]);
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
