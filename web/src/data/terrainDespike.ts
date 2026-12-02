/**
 * Removes source-raster artifacts from scalar terrain before it is sampled.
 *
 * Some Tilezen GeoTIFF tiles carry one-pixel-wide lines and dots of bogus
 * depth: around Santorini, runs of about −2,500 m cut through land and
 * shallow water that reads 0–10 m on every side (the legacy Terrarium PNG
 * for the same pixels reads 0 m). They are invisible as geometry but they
 * set the grid's minimum, so the caption read "ELEV −2694–223 M" and every
 * contour level was spent on a range that is not in the picture.
 *
 * The artifacts are one pixel wide, so a sample is an artifact when it is a
 * pit or a spike across at least two axes: lower (or higher) than both
 * neighbours on opposite sides by more than the threshold. A pixel on a
 * real cliff sits between a higher and a lower neighbour and is never
 * touched, however steep (El Capitan drops 150 m per 4 m pixel). An artifact is replaced by
 * the median of its 5×5 neighbourhood, which survives artifact lines and
 * their corners (at most 9 of 25 samples).
 *
 * The lines taper at their ends (−2532, −2033, −1400, −768, −136 beside
 * 3 m), so the threshold is tight: 60 m, or six source pixels of horizontal
 * distance where pixels are larger. A real knife-edge ridge drops a few
 * metres to each side of its crest pixel at these resolutions.
 */

const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const RADIUS = 2;
const MIN_THRESHOLD_M = 60;
const THRESHOLD_PIXELS = 6;
/** Horizontal, vertical and both diagonals. */
const AXES: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];
/**
 * A dot is a pit on all four axes, a line pixel on three, a tapered line end
 * on two. A real gully or cliff edge steep enough to register at all does so
 * across one axis.
 */
const MIN_AXES = 2;

/** Largest believable departure from the local median, in metres. */
export function spikeThresholdMeters(zoom: number, latitude: number, tileSize: number): number {
  const metersPerPixel =
    (EARTH_CIRCUMFERENCE_M * Math.cos((latitude * Math.PI) / 180)) / (tileSize * 2 ** zoom);
  return Math.max(MIN_THRESHOLD_M, THRESHOLD_PIXELS * Math.abs(metersPerPixel));
}

/**
 * Returns a copy of `values` (row-major, `width`×`height`) with artifact
 * samples replaced. Decisions read the original samples only, so the result
 * does not depend on scan order.
 */
export function despikeTerrainWindow(
  values: Float32Array,
  width: number,
  height: number,
  thresholdMeters: number,
): { data: Float32Array; replaced: number } {
  const data = new Float32Array(values);
  const at = (x: number, y: number) =>
    values[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];
  const window = new Float64Array((RADIUS * 2 + 1) ** 2);
  let replaced = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = values[y * width + x];
      let axes = 0;
      for (const [dx, dy] of AXES) {
        const a = at(x - dx, y - dy);
        const b = at(x + dx, y + dy);
        if (value < Math.min(a, b) - thresholdMeters || value > Math.max(a, b) + thresholdMeters) axes++;
      }
      if (axes < MIN_AXES) continue;
      let n = 0;
      for (let dy = -RADIUS; dy <= RADIUS; dy++) {
        for (let dx = -RADIUS; dx <= RADIUS; dx++) window[n++] = at(x + dx, y + dy);
      }
      window.sort();
      const median = window[(window.length - 1) / 2];
      if (Math.abs(value - median) > thresholdMeters) {
        data[y * width + x] = median;
        replaced++;
      }
    }
  }
  return { data, replaced };
}
