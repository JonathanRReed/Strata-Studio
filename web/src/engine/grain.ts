// W3C Compositing 1 §10.1.10. Apply soft-light color without source-over
// coverage growth: transparent paper stays transparent, including soft edges.
// https://www.w3.org/TR/compositing-1/#blendingsoftlight
const dark = Float64Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return c * (1 - c);
});
const light = Float64Array.from({ length: 256 }, (_, value) => {
  const c = value / 255;
  return (c <= 0.25 ? ((16 * c - 12) * c + 4) * c : Math.sqrt(c)) - c;
});
export function applyAlphaPreservingGrain(
  pixels: Uint8ClampedArray,
  width: number,
  noise: Uint8ClampedArray,
  noiseWidth: number,
  scaleX = 1,
  scaleY = 1,
): void {
  const height = Math.floor(pixels.length / (width * 4));
  const maxIdx = noiseWidth - 1;
  const xMap = new Uint32Array(width);
  for (let col = 0; col < width; col++) {
    const x = Math.floor((((col / scaleX) % 96) * noiseWidth) / 96);
    xMap[col] = (x < maxIdx ? x : maxIdx) * 4;
  }
  const yMap = new Uint32Array(height);
  for (let row = 0; row < height; row++) {
    const y = Math.floor((((row / scaleY) % 96) * noiseWidth) / 96);
    yMap[row] = (y < maxIdx ? y : maxIdx) * noiseWidth * 4;
  }

  let i = 0;
  for (let row = 0; row < height; row++) {
    const rowNoiseBase = yMap[row];
    for (let col = 0; col < width; col++, i += 4) {
      if (pixels[i + 3] === 0) continue;
      const source = rowNoiseBase + xMap[col];
      const amount = noise[source + 3] / 255;
      const contrast = (2 * noise[source]) / 255 - 1;
      const factor = 255 * amount * contrast;
      const curve = contrast <= 0 ? dark : light;
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      pixels[i] = r + factor * curve[r];
      pixels[i + 1] = g + factor * curve[g];
      pixels[i + 2] = b + factor * curve[b];
    }
  }
}
