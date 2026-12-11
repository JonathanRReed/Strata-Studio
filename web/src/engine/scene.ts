import { applyAlphaPreservingGrain } from "./grain.ts";
import { composeSvgPaints, type SvgBounds, type SvgPaint } from "./svgCompositing.ts";
import type { ArtworkMeta, Palette, StyleParams, FeatureMasks } from "./types.ts";
import { hashSeed } from "./noise.ts";
import {
  COLOPHON_RULE_OPACITY,
  colophonColors,
  composeColophon,
  type ColophonLayout,
} from "./colophon.ts";

export type ScenePoint = { x: number; y: number };

export type StrokeRole =
  | "foreground"
  | "accent"
  | "background"
  | "water"
  | "ocean"
  | "lake"
  | "river";

export type Stroke = {
  points: ScenePoint[];
  role?: StrokeRole;
  width?: number;
  glow?: boolean;
  closed?: boolean;
  fill?: boolean;
  opacity?: number;
};

export type Scene = {
  strokes: Stroke[];
};

function strokeColor(stroke: Stroke, palette: Palette): string {
  const waterFallback = palette.water ?? palette.accent;
  switch (stroke.role) {
    case "accent":
      return palette.accent;
    case "background":
      return palette.background;
    case "water":
      return waterFallback;
    case "ocean":
      return palette.ocean ?? waterFallback;
    case "lake":
      return palette.lake ?? waterFallback;
    case "river":
      return palette.river ?? waterFallback;
    default:
      return palette.foreground;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return [r, g, b];
}

type WaterUnderlayCacheEntry = {
  key: string;
  canvas: HTMLCanvasElement | null;
};

const waterUnderlayCache = new WeakMap<FeatureMasks, WaterUnderlayCacheEntry>();

/**
 * Draws the water mask as a colored underlay so water areas are visually
 * distinct from land in all styles — including terrain-only styles that
 * don't render water feature lines.
 */
function drawWaterUnderlay(
  ctx: CanvasRenderingContext2D,
  masks: FeatureMasks,
  palette: Palette,
  width: number,
  height: number,
): void {
  if (typeof document === "undefined") return; // DOM-less tests
  const { width: maskW, height: maskH, ocean, lake, river } = masks;
  const total = maskW * maskH;
  if (total <= 1 && ocean[0] <= 0.01 && lake[0] <= 0.01 && river[0] <= 0.01) {
    return;
  }

  const oceanHex = palette.ocean ?? palette.water ?? palette.accent;
  const lakeHex = palette.lake ?? palette.water ?? palette.accent;
  const riverHex = palette.river ?? palette.water ?? palette.accent;
  const cacheKey = `${oceanHex}|${lakeHex}|${riverHex}`;
  const isRealDom = typeof HTMLCanvasElement !== "undefined";
  const cached = isRealDom ? waterUnderlayCache.get(masks) : undefined;
  if (cached && cached.key === cacheKey) {
    if (cached.canvas) ctx.drawImage(cached.canvas, 0, 0, width, height);
    return;
  }

  const canvas = document.createElement("canvas");
  canvas.width = maskW;
  canvas.height = maskH;
  const tempCtx = canvas.getContext("2d");
  if (!tempCtx) return;

  const oceanRgb = hexToRgb(oceanHex);
  const lakeRgb = hexToRgb(lakeHex);
  const riverRgb = hexToRgb(riverHex);
  const oR = oceanRgb[0], oG = oceanRgb[1], oB = oceanRgb[2];
  const lR = lakeRgb[0], lG = lakeRgb[1], lB = lakeRgb[2];
  const rR = riverRgb[0], rG = riverRgb[1], rB = riverRgb[2];

  const imageData = tempCtx.createImageData(maskW, maskH);
  const data = imageData.data;
  let hasWater = false;

  for (let i = 0; i < total; i++) {
    const ov = ocean[i];
    const lv = lake[i];
    const rv = river[i];
    const maxVal = ov >= lv ? (ov >= rv ? ov : rv) : (lv >= rv ? lv : rv);
    if (maxVal > 0.01) {
      hasWater = true;
      const p = i * 4;
      if (ov >= lv && ov >= rv) {
        data[p] = oR;
        data[p + 1] = oG;
        data[p + 2] = oB;
      } else if (lv >= rv) {
        data[p] = lR;
        data[p + 1] = lG;
        data[p + 2] = lB;
      } else {
        data[p] = rR;
        data[p + 1] = rG;
        data[p + 2] = rB;
      }
      data[p + 3] = Math.round(maxVal * 255);
    }
  }

  if (!hasWater) {
    if (isRealDom && canvas instanceof HTMLCanvasElement) {
      waterUnderlayCache.set(masks, { key: cacheKey, canvas: null });
    }
    return;
  }

  tempCtx.putImageData(imageData, 0, 0);
  if (isRealDom && canvas instanceof HTMLCanvasElement) {
    waterUnderlayCache.set(masks, { key: cacheKey, canvas });
  }
  ctx.drawImage(canvas, 0, 0, width, height);
}

/**
 * Encodes the water mask as a base64 PNG string for embedding in SVG output.
 * Returns an empty string if no water is present.
 */
function waterMaskToPng(masks: FeatureMasks, palette: Palette): string {
  if (typeof document === "undefined") return ""; // DOM-less tests
  const { width: maskW, height: maskH, ocean, lake, river } = masks;
  const total = maskW * maskH;
  if (total <= 1 && ocean[0] <= 0.01 && lake[0] <= 0.01 && river[0] <= 0.01) {
    return "";
  }
  const canvas = document.createElement("canvas");
  canvas.width = maskW;
  canvas.height = maskH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const oceanRgb = hexToRgb(palette.ocean ?? palette.water ?? palette.accent);
  const lakeRgb = hexToRgb(palette.lake ?? palette.water ?? palette.accent);
  const riverRgb = hexToRgb(palette.river ?? palette.water ?? palette.accent);

  const imageData = ctx.createImageData(maskW, maskH);
  const data = imageData.data;
  let hasWater = false;

  for (let i = 0; i < total; i++) {
    const ov = ocean[i];
    const lv = lake[i];
    const rv = river[i];
    const maxVal = ov >= lv ? (ov >= rv ? ov : rv) : (lv >= rv ? lv : rv);
    if (maxVal > 0.01) {
      hasWater = true;
      let rgb: [number, number, number];
      if (ov >= lv && ov >= rv) rgb = oceanRgb;
      else if (lv >= rv) rgb = lakeRgb;
      else rgb = riverRgb;
      data[i * 4] = rgb[0];
      data[i * 4 + 1] = rgb[1];
      data[i * 4 + 2] = rgb[2];
      data[i * 4 + 3] = Math.round(maxVal * 255);
    }
  }

  if (!hasWater) return "";
  ctx.putImageData(imageData, 0, 0);
  const dataUrl = canvas.toDataURL("image/png");
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

/**
 * Poster title block layout, in logical (preview) pixels. Both the canvas
 * and SVG renderers derive their geometry from this single function so the
 * two outputs stay in parity, and because everything is expressed in logical
 * units the block scales perfectly with the export transform/viewBox.
 *
 * Stack, bottom-up from the artwork's bottom edge:
 *   line 3 — coordinates + elevation range (small caps-style meta line)
 *   line 2 — a thin centered rule
 *   line 1 — the label in letterspaced uppercase
 */
export type PosterLayout = {
  /** Horizontal center of the artwork. */
  cx: number;
  titleSize: number;
  subSize: number;
  /** Extra advance between title glyphs (px, logical). */
  titleTracking: number;
  /** Extra advance between meta-line glyphs (px, logical). */
  subTracking: number;
  titleBaseline: number;
  ruleY: number;
  subBaseline: number;
  ruleHalf: number;
  ruleThickness: number;
};

export function posterLayout(
  width: number,
  height: number,
  /** Bottom edge of the artwork; the colophon band sits below it. */
  bottom = height,
): PosterLayout {
  const titleSize = Math.max(13, width * 0.042);
  const subSize = Math.max(9, width * 0.023);
  // Over a colophon band the lockup sits a little closer to the edge it rests on.
  const subBaseline = bottom - height * (bottom < height ? 0.046 : 0.058);
  const ruleY = subBaseline - subSize * 1.9;
  const titleBaseline = ruleY - titleSize * 0.9;
  return {
    cx: width / 2,
    titleSize,
    subSize,
    titleTracking: titleSize * 0.28,
    subTracking: subSize * 0.12,
    titleBaseline,
    ruleY,
    subBaseline,
    ruleHalf: width * 0.055,
    ruleThickness: Math.max(0.6, width * 0.0014),
  };
}

const POSTER_TITLE_OPACITY = 0.92;
const POSTER_RULE_OPACITY = 0.5;
const POSTER_META_OPACITY = 0.82;
/**
 * Label halos, as on a printed topographic map: the type is knocked out of
 * the strokes beneath it in the paper colour, so it reads over any density
 * without darkening the rest of the poster. Widths are full stroke widths in
 * em; the coordinate line's halos merge into one ribbon, the title's hug
 * each letter.
 */
const POSTER_TITLE_HALO_EM = 0.24;
const POSTER_META_HALO_EM = 0.7;
const POSTER_HALO_OPACITY = 0.9;
/** The scrim's ramp (offset, paper opacity), eased so its top never shows as an edge. */
const POSTER_SCRIM_STOPS: [number, number][] = [
  [0, 0],
  [0.3, 0.14],
  [0.6, 0.42],
  [1, 0.72],
];
/** A halo line takes the water's colour when at least this share of its box is water. */
const HALO_WATER_SHARE = 0.5;

/**
 * The colour a halo knocks the strokes back to: the paper, or, where the line
 * sits over the water underlay (Santorini's caldera, a fjord), the water as
 * it is drawn there, as a printed map haloes a label in the colour beneath
 * it. Returns null for paper. Read from the same masks by both renderers.
 */
export function haloWaterColor(
  masks: FeatureMasks | undefined,
  palette: Palette,
  box: { left: number; top: number; right: number; bottom: number },
  width: number,
  height: number,
  rotation: number,
): { rgb: [number, number, number]; alpha: number } | null {
  if (!masks || rotation !== 0 || masks.width < 2 || masks.height < 2) return null;
  const x0 = Math.max(0, Math.floor((box.left / width) * masks.width));
  const x1 = Math.min(masks.width - 1, Math.ceil((box.right / width) * masks.width));
  const y0 = Math.max(0, Math.floor((box.top / height) * masks.height));
  const y1 = Math.min(masks.height - 1, Math.ceil((box.bottom / height) * masks.height));
  let samples = 0, wet = 0, coverage = 0, ocean = 0, lake = 0, river = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * masks.width + x;
      const value = Math.max(masks.ocean[i], masks.lake[i], masks.river[i]);
      samples++;
      if (value <= 0.01) continue;
      wet++;
      coverage += value;
      ocean += masks.ocean[i];
      lake += masks.lake[i];
      river += masks.river[i];
    }
  }
  if (samples === 0 || wet / samples < HALO_WATER_SHARE) return null;
  const color =
    ocean >= lake && ocean >= river
      ? (palette.ocean ?? palette.water ?? palette.accent)
      : lake >= river
        ? (palette.lake ?? palette.water ?? palette.accent)
        : (palette.river ?? palette.water ?? palette.accent);
  return { rgb: hexToRgb(color), alpha: coverage / wet };
}

/**
 * Splits a tracked line, set centred on `cx`, into runs of glyphs that sit
 * over water or over paper, so a label that crosses a coast is haloed in the
 * colour beneath each glyph. Glyph advances are estimated (exactly, for the
 * monospaced coordinate line); the renderers draw the runs at the real ones.
 */
function haloRuns(
  text: string,
  cx: number,
  baseline: number,
  fontSize: number,
  tracking: number,
  advanceEm: (character: string) => number,
  water: (box: { left: number; top: number; right: number; bottom: number }) => ReturnType<typeof haloWaterColor>,
): HaloRun[] {
  const characters = [...text];
  const advances = characters.map((character) => advanceEm(character) * fontSize);
  const total = advances.reduce((a, b) => a + b, 0) + Math.max(0, characters.length - 1) * tracking;
  const top = baseline - fontSize * 0.8;
  const bottom = baseline + fontSize * 0.25;
  const runs: (HaloRun & { left: number; right: number })[] = [];
  let x = cx - total / 2;
  for (let i = 0; i < characters.length; i++) {
    const left = x;
    const right = x + advances[i];
    x = right + tracking;
    const wet = characters[i].trim() ? water({ left, right, top, bottom }) !== null : null;
    const last = runs[runs.length - 1];
    // Spaces join the run before them.
    if (last && (wet === null || (last.water !== null) === wet)) {
      last.text += characters[i];
      last.right = right;
    } else {
      runs.push({ text: characters[i], water: wet ? { rgb: [0, 0, 0], alpha: 0 } : null, left, right });
    }
  }
  return runs.map(({ text: runText, water: wet, left, right }) => ({
    text: runText,
    water: wet ? water({ left, right, top, bottom }) : null,
  }));
}
const POSTER_TITLE_FONT_WEIGHT = 600;

/*
 * The poster is set in the same two faces as the app chrome, on a real
 * contrast axis: a grotesque display for the place name, a monospace for the
 * coordinate readout. The previous generic `sans-serif` made the exported
 * artwork the least typographically considered surface in the product, and a
 * mono coordinate line is what a survey document would actually use.
 *
 * Both stacks keep full fallbacks: if the webfont has not loaded, the poster
 * still sets rather than failing (see ensurePosterFonts in posterFonts.ts,
 * which exports await before rasterizing).
 */
export const POSTER_TITLE_FAMILY = '"Archivo Variable", system-ui, sans-serif';
export const POSTER_META_FAMILY =
  '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

/** Fraction of the poster width the title aims to occupy (optical measure). */
const POSTER_TITLE_MEASURE = 0.58;
/** Hard ceiling for any single title line. */
const POSTER_TITLE_MAX_MEASURE = 0.88;
/** Optical sizing bounds, as multiples of the nominal titleSize. */
const POSTER_TITLE_MIN_SCALE = 0.8;
const POSTER_TITLE_MAX_SCALE = 1.55;

export type FittedLabelText = {
  fontSize: number;
  tracking: number;
  estimatedWidth: number;
};

function glyphWidthEm(character: string): number {
  if (/\s/u.test(character)) return 0.38;
  if (/[MW@#%&]/u.test(character)) return 1;
  if (/[Iil1|!.,:'`]/u.test(character)) return 0.4;
  if (/[A-Z0-9]/u.test(character)) return 0.75;
  if (/[a-z]/u.test(character)) return 0.68;
  // Emoji/CJK/unknown glyphs are conservatively treated as full-em.
  return 1;
}

/**
 * Deterministic label fitting shared by Canvas and SVG. The conservative
 * glyph-width model avoids relying on browser-only SVG measurement while still
 * guaranteeing both renderers choose the same font size and tracking.
 */
export function fitLabelText(
  text: string,
  targetFontSize: number,
  trackingRatio: number,
  maxWidth: number,
): FittedLabelText {
  const characters = [...text];
  const emWidth = characters.reduce((sum, character) => sum + glyphWidthEm(character), 0);
  const trackedEm = emWidth + Math.max(0, characters.length - 1) * trackingRatio;
  const targetWidth = trackedEm * targetFontSize;
  const scale = targetWidth > maxWidth && targetWidth > 0 ? maxWidth / targetWidth : 1;
  const fontSize = Math.max(1, targetFontSize * scale);
  return {
    fontSize,
    tracking: fontSize * trackingRatio,
    estimatedWidth: trackedEm * fontSize,
  };
}

/**
 * Tracking tapers as the title lengthens. A fixed 0.28em is a poster
 * convention for short names but turns a long place name into a smear, and it
 * was previously applied to every label regardless of length. Short names get
 * the widest track (they need the air, and they are optically scaled up to
 * fill the measure); long names tighten toward normal so the line stays a
 * word rather than a row of letters.
 */
export function posterTitleTrackingRatio(characterCount: number): number {
  if (characterCount <= 6) return 0.3;
  if (characterCount <= 12) return 0.24;
  if (characterCount <= 18) return 0.18;
  if (characterCount <= 26) return 0.13;
  return 0.09;
}

/**
 * Splits an over-long title across at most two lines on a word boundary,
 * choosing the break that most evenly balances the two lines. Previously a
 * long place name was shrunk by fitLabelText until it fit on one line, which
 * drove it toward illegibility; wrapping keeps the type at a readable size.
 * Single-word labels are never split — they fall back to optical shrinking.
 */
export function wrapPosterTitle(text: string, maxLines = 2): string[] {
  const words = text.split(/\s+/u).filter((word) => word.length > 0);
  if (words.length < 2 || maxLines < 2) return [text];

  let bestSplit = 1;
  let bestDelta = Number.POSITIVE_INFINITY;
  for (let split = 1; split < words.length; split++) {
    const head = words.slice(0, split).join(" ").length;
    const tail = words.slice(split).join(" ").length;
    const delta = Math.abs(head - tail);
    if (delta < bestDelta) {
      bestDelta = delta;
      bestSplit = split;
    }
  }
  return [words.slice(0, bestSplit).join(" "), words.slice(bestSplit).join(" ")];
}

export type PosterTitleLine = {
  text: string;
  fontSize: number;
  tracking: number;
  baseline: number;
};

export type PosterComposition = {
  cx: number;
  titleLines: PosterTitleLine[];
  rule: { x: number; y: number; width: number; height: number };
  meta: { text: string; fontSize: number; tracking: number; baseline: number } | null;
  /** Top edge of the legibility scrim behind the lockup. */
  scrimTop: number;
  scrimHeight: number;
};

/**
 * Resolves the complete poster lockup: optically-sized title lines, the rule,
 * the coordinate readout, and the legibility scrim behind them. Canvas and SVG
 * both consume this one function, so parity is structural rather than two
 * parallel implementations that must be kept in step by hand.
 *
 * Optical sizing is the key move: rather than a fixed font size, the title is
 * scaled so its tracked width lands on POSTER_TITLE_MEASURE. A three-letter
 * name and a fifteen-letter name therefore occupy the same optical measure,
 * which is what makes a set of these posters read as a series.
 */
export function composePosterTitle(
  label: string,
  width: number,
  height: number,
  meta?: ArtworkMeta,
): PosterComposition {
  const bottom = meta?.colophon
    ? composeColophon(meta.colophon, width, height).bandTop
    : height;
  const L = posterLayout(width, height, bottom);
  const upper = label.toUpperCase();
  const maxWidth = width * POSTER_TITLE_MAX_MEASURE;

  // Try one line; wrap only when a single line cannot hold its size.
  const singleRatio = posterTitleTrackingRatio([...upper].length);
  const single = fitOpticalTitle(upper, L.titleSize, singleRatio, width, maxWidth);
  let lineTexts = [upper];
  if (single.clipped) {
    const wrapped = wrapPosterTitle(upper);
    if (wrapped.length > 1) lineTexts = wrapped;
  }

  const fitted = lineTexts.map((text) => {
    const ratio = posterTitleTrackingRatio([...text].length);
    return fitOpticalTitle(text, L.titleSize, ratio, width, maxWidth);
  });
  // A wrapped title uses one shared size (the smallest that fits every line)
  // so the two lines read as one lockup rather than two unrelated headings.
  const sharedSize = Math.min(...fitted.map((f) => f.fontSize));

  const lineHeight = sharedSize * 1.16;
  const lastTitleBaseline = L.ruleY - sharedSize * 0.92;
  const titleLines: PosterTitleLine[] = lineTexts.map((text, index) => {
    const ratio = posterTitleTrackingRatio([...text].length);
    const offset = (lineTexts.length - 1 - index) * lineHeight;
    return {
      text,
      fontSize: sharedSize,
      tracking: sharedSize * ratio,
      baseline: lastTitleBaseline - offset,
    };
  });

  const metaBlock = meta
    ? (() => {
        const text = posterMetaLine(meta);
        const fit = fitLabelText(text, L.subSize, 0.12, maxWidth);
        return {
          text,
          fontSize: fit.fontSize,
          tracking: fit.tracking,
          baseline: L.subBaseline,
        };
      })()
    : null;

  // The scrim starts a full line-height above the topmost title so the ramp is
  // never visible as an edge, and runs to the bottom of the artwork (the top
  // of the colophon band, when there is one).
  const scrimTop = Math.max(0, titleLines[0].baseline - sharedSize * 2.1);
  return {
    cx: L.cx,
    titleLines,
    rule: {
      x: L.cx - L.ruleHalf,
      y: L.ruleY - L.ruleThickness / 2,
      width: L.ruleHalf * 2,
      height: L.ruleThickness,
    },
    meta: metaBlock,
    scrimTop,
    scrimHeight: Math.max(0, bottom - scrimTop),
  };
}

/**
 * Scales a title toward the target optical measure, clamped so it never grows
 * absurd or shrinks to illegibility. `clipped` reports that even the minimum
 * size overruns the hard maximum, which is the caller's signal to wrap.
 */
function fitOpticalTitle(
  text: string,
  nominalSize: number,
  trackingRatio: number,
  width: number,
  maxWidth: number,
): { fontSize: number; tracking: number; clipped: boolean } {
  const target = width * POSTER_TITLE_MEASURE;
  const probe = fitLabelText(text, nominalSize, trackingRatio, Number.POSITIVE_INFINITY);
  const naturalWidth = probe.estimatedWidth;
  const desired = naturalWidth > 0 ? (target / naturalWidth) * nominalSize : nominalSize;
  const bounded = Math.min(
    nominalSize * POSTER_TITLE_MAX_SCALE,
    Math.max(nominalSize * POSTER_TITLE_MIN_SCALE, desired),
  );
  const atBounded = fitLabelText(text, bounded, trackingRatio, Number.POSITIVE_INFINITY);
  if (atBounded.estimatedWidth <= maxWidth) {
    return { fontSize: bounded, tracking: bounded * trackingRatio, clipped: false };
  }
  // Overruns the hard max: shrink to fit and report it so the caller can wrap.
  const shrunk = fitLabelText(text, bounded, trackingRatio, maxWidth);
  return {
    fontSize: shrunk.fontSize,
    tracking: shrunk.tracking,
    clipped: shrunk.fontSize < nominalSize * POSTER_TITLE_MIN_SCALE,
  };
}

/** Minus sign (U+2212) reads better than a hyphen in the elevation figures. */
const MINUS = "−";

/**
 * "37.77°N 122.42°W · ELEV −110–282 M" — center coordinates of the artwork
 * bounds plus the elevation range of the rendered grid.
 */
export function posterMetaLine(meta: ArtworkMeta): string {
  const lat = (meta.bounds.north + meta.bounds.south) / 2;
  const lng = (meta.bounds.east + meta.bounds.west) / 2;
  const latStr = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? "N" : "S"}`;
  const lngStr = `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? "E" : "W"}`;
  const fmt = (m: number) => {
    const r = Math.round(m);
    return r < 0 ? `${MINUS}${Math.abs(r)}` : `${r}`;
  };
  return `${latStr} ${lngStr} · ELEV ${fmt(meta.elevation.min)}–${fmt(meta.elevation.max)} M`;
}

/**
 * Draws `text` centered at `cx` with per-glyph tracking. Prefers the native
 * ctx.letterSpacing (tracking then applies in the same logical space as the
 * font size, and the canvas transform scales both); falls back to manual
 * per-character advances via measureText where unsupported. The native path
 * offsets by tracking/2 because CSS letter-spacing trails the last glyph,
 * which would otherwise pull the centered text left by half a track.
 */
function fillTextTracked(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  tracking: number,
  mode: "fill" | "stroke" = "fill",
): void {
  const paint = (t: string, x: number) =>
    mode === "fill" ? ctx.fillText(t, x, y) : ctx.strokeText(t, x, y);
  // Runtime feature detection (letterSpacing shipped in Chrome 99 / Safari
  // 17.4); typed as optional so older engines fall through to the manual path.
  const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if (typeof spaced.letterSpacing === "string") {
    const prev = spaced.letterSpacing;
    spaced.letterSpacing = `${tracking}px`;
    ctx.textAlign = "center";
    paint(text, cx + tracking / 2);
    spaced.letterSpacing = prev;
    return;
  }
  const chars = [...text];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  ctx.textAlign = "left";
  let x = cx - total / 2;
  for (let i = 0; i < chars.length; i++) {
    paint(chars[i], x);
    x += widths[i] + tracking;
  }
}

type HaloRun = { text: string; water: ReturnType<typeof haloWaterColor> };

type PosterHalo = {
  text: string;
  /** Consecutive glyphs over paper or over water, in order; they join to `text`. */
  runs: HaloRun[];
  baseline: number;
  tracking: number;
  font: string;
  fontSize: number;
  lineWidth: number;
  family: string;
  weight?: number;
};

/** The scrim's paper opacity at `y` (the stops are linear between offsets). */
function scrimAlphaAt(C: PosterComposition, y: number): number {
  if (C.scrimHeight <= 0) return 0;
  const t = Math.min(1, Math.max(0, (y - C.scrimTop) / C.scrimHeight));
  for (let i = 1; i < POSTER_SCRIM_STOPS.length; i++) {
    const [o1, a1] = POSTER_SCRIM_STOPS[i];
    const [o0, a0] = POSTER_SCRIM_STOPS[i - 1];
    if (t <= o1) return a0 + ((t - o0) / (o1 - o0)) * (a1 - a0);
  }
  return POSTER_SCRIM_STOPS[POSTER_SCRIM_STOPS.length - 1][1];
}

/**
 * The water as it shows at a line, under the scrim: the scrim lays paper over
 * the water, which is the same as drawing less of the water.
 */
function underScrim(
  water: ReturnType<typeof haloWaterColor>,
  C: PosterComposition,
  y: number,
): ReturnType<typeof haloWaterColor> {
  return water ? { rgb: water.rgb, alpha: water.alpha * (1 - scrimAlphaAt(C, y)) } : null;
}

/**
 * The paper-filled occlusion shapes a style draws (waveforms and ridgelines
 * fill beneath each row so nearer rows hide farther ones). Where one of them
 * covers a label, the colour beneath the type is paper even if the map says
 * water there, and a water-coloured halo would show as a grey outline. Where
 * the rows are interrupted over water, no shape is drawn and the water
 * underlay still shows.
 */
export type OcclusionShape = { minX: number; minY: number; maxX: number; maxY: number; points: { x: number; y: number }[] };

export function occlusionShapes(scene: Scene): OcclusionShape[] {
  const shapes: OcclusionShape[] = [];
  for (const stroke of scene.strokes) {
    if (stroke.role !== "background" || !stroke.fill || stroke.points.length < 3) continue;
    if ((stroke.opacity ?? 1) < 0.5) continue;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const point of stroke.points) {
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
    shapes.push({ minX, minY, maxX, maxY, points: stroke.points });
  }
  return shapes;
}

function insideShape(shape: OcclusionShape, x: number, y: number): boolean {
  if (x < shape.minX || x > shape.maxX || y < shape.minY || y > shape.maxY) return false;
  const points = shape.points;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** True when occlusion shapes cover most of a glyph box (its centre and four inner points). */
export function boxIsOccluded(
  shapes: OcclusionShape[],
  box: { left: number; top: number; right: number; bottom: number },
): boolean {
  if (shapes.length === 0) return false;
  const w = box.right - box.left;
  const h = box.bottom - box.top;
  const samples: [number, number][] = [
    [box.left + w * 0.5, box.top + h * 0.5],
    [box.left + w * 0.25, box.top + h * 0.3],
    [box.left + w * 0.75, box.top + h * 0.3],
    [box.left + w * 0.25, box.top + h * 0.7],
    [box.left + w * 0.75, box.top + h * 0.7],
  ];
  let covered = 0;
  for (const [x, y] of samples) {
    if (shapes.some((shape) => insideShape(shape, x, y))) covered++;
  }
  return covered >= 3;
}

function maskHasWaterInBand(
  masks: FeatureMasks | undefined,
  top: number,
  bottom: number,
  height: number,
): boolean {
  if (!masks || masks.width < 2 || masks.height < 2) return false;
  const y0 = Math.max(0, Math.floor((top / height) * masks.height));
  const y1 = Math.min(masks.height - 1, Math.ceil((bottom / height) * masks.height));
  const start = y0 * masks.width;
  const end = (y1 + 1) * masks.width;
  const { ocean, lake, river } = masks;
  for (let i = start; i < end; i++) {
    if (ocean[i] > 0.01 || lake[i] > 0.01 || river[i] > 0.01) return true;
  }
  return false;
}

/** One halo per lockup line, with the colour it knocks back to (canvas and SVG share this). */
function posterHalos(
  C: PosterComposition,
  masks: FeatureMasks | undefined,
  palette: Palette,
  width: number,
  height: number,
  rotation: number,
  occlusion: OcclusionShape[] = [],
): PosterHalo[] {
  const firstTitle = C.titleLines[0];
  const lastTitle = C.titleLines[C.titleLines.length - 1];
  const bandTop = firstTitle ? firstTitle.baseline - firstTitle.fontSize * 0.8 : 0;
  const bandBottom = C.meta
    ? C.meta.baseline + C.meta.fontSize * 0.25
    : lastTitle
      ? lastTitle.baseline + lastTitle.fontSize * 0.25
      : height;
  const checkWater = rotation === 0 && maskHasWaterInBand(masks, bandTop, bandBottom, height);
  const bandOcclusion = checkWater
    ? occlusion.filter((shape) => shape.maxY >= bandTop && shape.minY <= bandBottom)
    : [];
  // Beneath a glyph: paper where the style has painted over the water there,
  // otherwise the water as the map has it.
  const waterUnder = (box: { left: number; top: number; right: number; bottom: number }) =>
    boxIsOccluded(bandOcclusion, box) ? null : haloWaterColor(masks, palette, box, width, height, rotation);
  const halos: PosterHalo[] = C.titleLines.map((line) => ({
    text: line.text,
    baseline: line.baseline,
    tracking: line.tracking,
    font: `${POSTER_TITLE_FONT_WEIGHT} ${line.fontSize}px ${POSTER_TITLE_FAMILY}`,
    fontSize: line.fontSize,
    lineWidth: line.fontSize * POSTER_TITLE_HALO_EM,
    family: POSTER_TITLE_FAMILY,
    weight: POSTER_TITLE_FONT_WEIGHT,
    runs: checkWater
      ? haloRuns(line.text, C.cx, line.baseline, line.fontSize, line.tracking, glyphWidthEm, (box) =>
          underScrim(waterUnder(box), C, line.baseline - line.fontSize * 0.35),
        )
      : [{ text: line.text, water: null }],
  }));
  if (C.meta) {
    halos.push({
      text: C.meta.text,
      baseline: C.meta.baseline,
      tracking: C.meta.tracking,
      font: `${C.meta.fontSize}px ${POSTER_META_FAMILY}`,
      fontSize: C.meta.fontSize,
      lineWidth: C.meta.fontSize * POSTER_META_HALO_EM,
      family: POSTER_META_FAMILY,
      runs: checkWater
        ? haloRuns(C.meta.text, C.cx, C.meta.baseline, C.meta.fontSize, C.meta.tracking, () => 0.6, (box) =>
            underScrim(waterUnder(box), C, C.meta!.baseline - C.meta!.fontSize * 0.35),
          )
        : [{ text: C.meta.text, water: null }],
    });
  }
  return halos;
}

/**
 * The poster title block: optically-sized letterspaced-caps label, a thin
 * rule, and the coordinates/elevation meta line (when ArtworkMeta is
 * available). Drawn in logical coordinates under the render transform, so
 * exports scale it exactly like the artwork. A legibility scrim is laid down
 * behind the lockup so the type stays readable over dense terrain.
 *
 * Geometry comes from composePosterTitle, which the SVG renderer also calls,
 * so the two outputs share one layout rather than two parallel
 * implementations.
 */
function drawPosterTitleBlock(
  ctx: CanvasRenderingContext2D,
  label: string,
  palette: Palette,
  width: number,
  height: number,
  masks?: FeatureMasks,
  transparent = false,
  rotation = 0,
  occlusion: OcclusionShape[] = [],
): void {
  const meta = masks?.meta;
  const C = composePosterTitle(label, width, height, meta);
  const bgRgb = hexToRgb(palette.background);
  const paper = (alpha: number) => `rgba(${bgRgb[0]},${bgRgb[1]},${bgRgb[2]},${alpha})`;
  // Legibility scrim: a soft ramp from transparent at the top to the paper
  // colour at the artwork's bottom edge. On a transparent export it erases
  // the art toward transparency instead of painting paper over it.
  const drawScrim = () => {
    const scrim = ctx.createLinearGradient(0, C.scrimTop, 0, C.scrimTop + C.scrimHeight);
    for (const [offset, alpha] of POSTER_SCRIM_STOPS) scrim.addColorStop(offset, paper(alpha));
    ctx.globalCompositeOperation = transparent ? "destination-out" : "source-over";
    ctx.globalAlpha = 1;
    ctx.fillStyle = scrim;
    ctx.fillRect(0, C.scrimTop, width, C.scrimHeight);
  };
  // Opaque: paint the halos over the scrimmed art. Transparent: the halos
  // first, then the scrim fades everything, as the SVG's masks do.
  if (!transparent) drawScrim();

  // Halos: the lockup knocked out of the strokes beneath it, back to paper
  // (erased, on a transparent export) or, over water, to the water colour.
  ctx.lineJoin = "round";
  const haloPaint = (water: HaloRun["water"]): { op: GlobalCompositeOperation; style: string } => {
    if (!water) return { op: transparent ? "destination-out" : "source-over", style: paper(1) };
    const [r, g, b] = water.rgb;
    const a = water.alpha;
    if (!transparent) {
      // The water as composited over the paper.
      const mixed = `rgb(${Math.round(r * a + bgRgb[0] * (1 - a))},${Math.round(g * a + bgRgb[1] * (1 - a))},${Math.round(b * a + bgRgb[2] * (1 - a))})`;
      return { op: "source-over", style: mixed };
    }
    // Recolour what is already drawn toward the water (source-atop): the
    // strokes are knocked back and no pixel gains or loses alpha, so the
    // water is never painted over itself.
    return { op: "source-atop", style: `rgb(${r},${g},${b})` };
  };
  const strokeHalo = (water: HaloRun["water"], draw: () => void) => {
    const { op, style } = haloPaint(water);
    ctx.globalCompositeOperation = op;
    ctx.strokeStyle = style;
    ctx.globalAlpha = POSTER_HALO_OPACITY;
    draw();
  };
  for (const halo of posterHalos(C, masks, palette, width, height, rotation, occlusion)) {
    ctx.font = halo.font;
    ctx.lineWidth = halo.lineWidth;
    if (halo.runs.length <= 1) {
      strokeHalo(halo.runs[0]?.water ?? null, () =>
        fillTextTracked(ctx, halo.text, C.cx, halo.baseline, halo.tracking, "stroke"));
      continue;
    }
    // A line that crosses a coast: glyph by glyph, each in its own colour.
    const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
    const previous = spaced.letterSpacing;
    if (typeof previous === "string") spaced.letterSpacing = "0px";
    const glyphs = halo.runs.flatMap((run) => [...run.text].map((character) => ({ character, water: run.water })));
    const widths = glyphs.map(({ character }) => ctx.measureText(character).width);
    const total = widths.reduce((a, b) => a + b, 0) + halo.tracking * (glyphs.length - 1);
    ctx.textAlign = "left";
    let x = C.cx - total / 2;
    glyphs.forEach(({ character, water }, i) => {
      const at = x;
      strokeHalo(water, () => ctx.strokeText(character, at, halo.baseline));
      x += widths[i] + halo.tracking;
    });
    if (typeof previous === "string") spaced.letterSpacing = previous;
  }
  if (transparent) drawScrim();
  ctx.globalCompositeOperation = "source-over";

  ctx.fillStyle = palette.foreground;
  ctx.globalAlpha = POSTER_TITLE_OPACITY;
  for (const line of C.titleLines) {
    ctx.font = `${POSTER_TITLE_FONT_WEIGHT} ${line.fontSize}px ${POSTER_TITLE_FAMILY}`;
    fillTextTracked(ctx, line.text, C.cx, line.baseline, line.tracking);
  }

  ctx.globalAlpha = POSTER_RULE_OPACITY;
  ctx.fillRect(C.rule.x, C.rule.y, C.rule.width, C.rule.height);

  if (C.meta) {
    ctx.globalAlpha = POSTER_META_OPACITY;
    ctx.font = `${C.meta.fontSize}px ${POSTER_META_FAMILY}`;
    fillTextTracked(ctx, C.meta.text, C.cx, C.meta.baseline, C.meta.tracking);
  }
  ctx.globalAlpha = 1;
}

/** Draws tracked text from its start or end edge (see fillTextTracked). */
function fillTextTrackedFromEdge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number,
  anchor: "start" | "end",
): void {
  const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if (typeof spaced.letterSpacing === "string") {
    const prev = spaced.letterSpacing;
    spaced.letterSpacing = `${tracking}px`;
    ctx.textAlign = anchor === "start" ? "left" : "right";
    // CSS letter-spacing trails the last glyph; an end-anchored line would
    // otherwise sit one track short of its margin.
    ctx.fillText(text, anchor === "start" ? x : x + tracking, y);
    spaced.letterSpacing = prev;
    return;
  }
  const chars = [...text];
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total = widths.reduce((a, b) => a + b, 0) + tracking * (chars.length - 1);
  ctx.textAlign = "left";
  let cursor = anchor === "start" ? x : x - total;
  for (let i = 0; i < chars.length; i++) {
    ctx.fillText(chars[i], cursor, y);
    cursor += widths[i] + tracking;
  }
}

/**
 * The colophon band: opaque paper (even on a transparent export), a hairline,
 * then the credits in the coordinate face in a contrast-checked ink.
 */
function drawColophon(
  ctx: CanvasRenderingContext2D,
  layout: ColophonLayout,
  palette: Palette,
  width: number,
): void {
  const { paper, ink, inkOpacity } = colophonColors(palette);
  ctx.globalAlpha = 1;
  ctx.fillStyle = paper;
  ctx.fillRect(0, layout.bandTop, width, layout.bandHeight);
  ctx.fillStyle = ink;
  ctx.globalAlpha = COLOPHON_RULE_OPACITY;
  ctx.fillRect(0, layout.rule.y, width, layout.rule.height);
  ctx.globalAlpha = inkOpacity;
  ctx.font = `${layout.fontSize}px ${POSTER_META_FAMILY}`;
  for (const line of layout.lines) {
    fillTextTrackedFromEdge(ctx, line.text, line.x, line.baseline, layout.tracking, line.anchor);
  }
  ctx.globalAlpha = 1;
}

function drawStrokesSlice(
  ctx: CanvasRenderingContext2D,
  strokes: Stroke[],
  startIndex: number,
  endIndex: number,
  params: StyleParams,
  palette: Palette,
  renderScale: number,
  transparent: boolean,
): void {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  let lastAlpha = -1;
  let lastShadowBlur = -1;
  let lastShadowColor = "";
  let lastStrokeStyle = "";
  let lastFillStyle = "";
  let lastLineWidth = -1;
  const defaultLineWidth = params.lineWidth;

  for (let s = startIndex; s < endIndex; s++) {
    const stroke = strokes[s];
    const pts = stroke.points;
    const len = pts.length;
    if (len === 0) continue;
    // Background-role strokes are occlusion shapes (they hide strokes behind
    // them). On a transparent export, painting them in the palette background
    // would leave opaque blobs — erase to transparency instead.
    const erase = transparent && stroke.role === "background";
    const opacity = stroke.opacity ?? 1;
    const color = strokeColor(stroke, palette);
    const strokeW = stroke.width ?? defaultLineWidth;

    // Glow strokes get a two-pass treatment: a wide soft halo (large
    // shadowBlur, reduced alpha) lays down the bloom, then the crisp stroke
    // paints on top at full alpha. This reads as luminous emission rather
    // than a flat shadow ring, and the halo's lower alpha prevents it from
    // washing out adjacent strokes.
    if (stroke.glow && !erase) {
      if (lastShadowColor !== color) {
        ctx.shadowColor = color;
        lastShadowColor = color;
      }
      const haloBlur = 14 * renderScale;
      if (lastShadowBlur !== haloBlur) {
        ctx.shadowBlur = haloBlur;
        lastShadowBlur = haloBlur;
      }
      const haloAlpha = opacity * 0.45;
      if (lastAlpha !== haloAlpha) {
        ctx.globalAlpha = haloAlpha;
        lastAlpha = haloAlpha;
      }
      if (lastStrokeStyle !== color) {
        ctx.strokeStyle = color;
        lastStrokeStyle = color;
      }
      const haloW = strokeW * 1.4;
      if (lastLineWidth !== haloW) {
        ctx.lineWidth = haloW;
        lastLineWidth = haloW;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < len; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      if (stroke.closed) ctx.closePath();
      ctx.stroke();
      // Reset for the crisp pass.
      const crispBlur = 5 * renderScale;
      ctx.shadowBlur = crispBlur;
      lastShadowBlur = crispBlur;
      ctx.globalAlpha = opacity;
      lastAlpha = opacity;
      ctx.lineWidth = strokeW;
      lastLineWidth = strokeW;
    } else {
      if (lastAlpha !== opacity) {
        ctx.globalAlpha = opacity;
        lastAlpha = opacity;
      }
      const targetBlur = stroke.glow ? 5 * renderScale : 0;
      if (lastShadowBlur !== targetBlur) {
        ctx.shadowBlur = targetBlur;
        lastShadowBlur = targetBlur;
      }
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < len; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    if (stroke.closed) ctx.closePath();

    if (erase) ctx.globalCompositeOperation = "destination-out";
    if (stroke.fill) {
      if (lastFillStyle !== color) {
        ctx.fillStyle = color;
        lastFillStyle = color;
      }
      ctx.fill();
    } else {
      if (lastStrokeStyle !== color) {
        ctx.strokeStyle = color;
        lastStrokeStyle = color;
      }
      if (lastLineWidth !== strokeW) {
        ctx.lineWidth = strokeW;
        lastLineWidth = strokeW;
      }
      ctx.stroke();
    }
    if (erase) ctx.globalCompositeOperation = "source-over";
  }
  ctx.shadowBlur = 0;
  ctx.globalAlpha = 1;
}

function drawSceneOverlay(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  params: StyleParams,
  palette: Palette,
  width: number,
  height: number,
  renderScale: number,
  transparent: boolean,
  masks: FeatureMasks | undefined,
  colophon: ColophonLayout | null,
): void {
  if (params.label) {
    if (params.labelStyle === "poster") {
      const canHaveWaterHalo = !!masks && params.rotation === 0 && masks.width >= 2 && masks.height >= 2;
      drawPosterTitleBlock(
        ctx,
        params.label,
        palette,
        width,
        height,
        masks,
        transparent,
        params.rotation,
        canHaveWaterHalo ? occlusionShapes(scene) : [],
      );
    } else {
      const fitted = fitLabelText(
        params.label,
        Math.max(12, Math.round(width / 36)),
        0,
        Math.max(1, width - 32),
      );
      ctx.font = `${fitted.fontSize}px sans-serif`;
      ctx.fillStyle = palette.foreground;
      ctx.globalAlpha = 0.6;
      ctx.textAlign = "left";
      ctx.fillText(params.label, 16, (colophon?.bandTop ?? height) - 16);
      ctx.globalAlpha = 1;
    }
  }

  if (params.grain > 0) {
    applyGrain(ctx, params, width, height, renderScale, transparent);
  }

  // After the grain, so the credits' checked contrast is what is delivered.
  if (colophon) drawColophon(ctx, colophon, palette, width);
}

/**
 * Renders a scene onto a canvas of any pixel size. The scene is ALWAYS
 * generated in logical coordinates (`width`×`height`, preview-sized); the
 * canvas transform maps logical space onto the full canvas bitmap, so the
 * same scene renders identically at preview DPR or at poster export sizes —
 * just sharper. Effects that live in device-pixel space (glow shadowBlur,
 * grain tile resolution) are multiplied by the derived scale factor so their
 * logical appearance is resolution-independent.
 */
export function renderSceneCanvas(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  params: StyleParams,
  palette: Palette,
  width: number,
  height: number,
  transparent = false,
  masks?: FeatureMasks,
): void {
  // Background is drawn before any rotation so corners are always filled.
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const scaleX = ctx.canvas.width / width;
  const scaleY = ctx.canvas.height / height;
  // Device pixels per logical pixel (axes may differ by rounding; average).
  const renderScale = (scaleX + scaleY) / 2;
  ctx.scale(scaleX, scaleY);
  if (!transparent) {
    ctx.fillStyle = palette.background;
    ctx.fillRect(0, 0, width, height);
  } else {
    ctx.clearRect(0, 0, width, height);
  }

  const colophon = masks?.meta?.colophon
    ? composeColophon(masks.meta.colophon, width, height)
    : null;

  ctx.save();
  if (colophon) {
    // The artwork stops at the colophon band; nothing runs under the credits.
    ctx.beginPath();
    ctx.rect(0, 0, width, colophon.bandTop);
    ctx.clip();
  }
  if (params.rotation !== 0) {
    ctx.translate(width / 2, height / 2);
    ctx.rotate((params.rotation * Math.PI) / 180);
    ctx.translate(-width / 2, -height / 2);
  }

  // Water underlay: fill water areas with the palette's water color so they're
  // visually distinct from land in all styles. Drawn inside the rotation
  // transform so water stays aligned with the rotated strokes.
  if (masks) {
    drawWaterUnderlay(ctx, masks, palette, width, height);
  }

  drawStrokesSlice(ctx, scene.strokes, 0, scene.strokes.length, params, palette, renderScale, transparent);
  ctx.restore(); // undo rotation; label stays unrotated

  drawSceneOverlay(ctx, scene, params, palette, width, height, renderScale, transparent, masks, colophon);

  ctx.restore();
}

/**
 * Incremental renderer for progressive stroke-by-stroke reveals. Completed
 * strokes are rasterized once onto a backing canvas instead of redrawing the
 * entire prefix on every animation frame, turning O(N²) reveal frames into O(1).
 */
export function createIncrementalRevealRenderer(
  scene: Scene,
  params: StyleParams,
  palette: Palette,
  width: number,
  height: number,
  masks?: FeatureMasks,
): (ctx: CanvasRenderingContext2D, completedCount: number, partialStrokes: Stroke[]) => void {
  const colophon = masks?.meta?.colophon
    ? composeColophon(masks.meta.colophon, width, height)
    : null;
  let backing: HTMLCanvasElement | null = null;
  let backingCtx: CanvasRenderingContext2D | null = null;
  let backingW = 0;
  let backingH = 0;
  let drawnCompleted = 0;

  const initBacking = (w: number, h: number): boolean => {
    if (typeof document === "undefined") return false;
    if (!backing) backing = document.createElement("canvas");
    backing.width = w;
    backing.height = h;
    backingCtx = backing.getContext("2d");
    if (!backingCtx) return false;
    backingW = w;
    backingH = h;
    drawnCompleted = 0;

    const scaleX = w / width;
    const scaleY = h / height;
    backingCtx.setTransform(1, 0, 0, 1, 0, 0);
    backingCtx.scale(scaleX, scaleY);
    backingCtx.fillStyle = palette.background;
    backingCtx.fillRect(0, 0, width, height);
    if (colophon) {
      backingCtx.beginPath();
      backingCtx.rect(0, 0, width, colophon.bandTop);
      backingCtx.clip();
    }
    if (params.rotation !== 0) {
      backingCtx.translate(width / 2, height / 2);
      backingCtx.rotate((params.rotation * Math.PI) / 180);
      backingCtx.translate(-width / 2, -height / 2);
    }
    if (masks) {
      drawWaterUnderlay(backingCtx, masks, palette, width, height);
    }
    return true;
  };

  return (ctx, completedCount, partialStrokes) => {
    const cw = ctx.canvas.width;
    const ch = ctx.canvas.height;
    const scaleX = cw / width;
    const scaleY = ch / height;
    const renderScale = (scaleX + scaleY) / 2;

    if (!backingCtx || backingW !== cw || backingH !== ch || completedCount < drawnCompleted) {
      if (!initBacking(cw, ch)) {
        const partialScene: Scene = {
          strokes: [...scene.strokes.slice(0, completedCount), ...partialStrokes],
        };
        renderSceneCanvas(ctx, partialScene, params, palette, width, height, false, masks);
        return;
      }
    }

    if (completedCount > drawnCompleted && backingCtx) {
      drawStrokesSlice(
        backingCtx,
        scene.strokes,
        drawnCompleted,
        completedCount,
        params,
        palette,
        renderScale,
        false,
      );
      drawnCompleted = completedCount;
    }

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(backing!, 0, 0);
    ctx.scale(scaleX, scaleY);

    if (partialStrokes.length > 0) {
      ctx.save();
      if (colophon) {
        ctx.beginPath();
        ctx.rect(0, 0, width, colophon.bandTop);
        ctx.clip();
      }
      if (params.rotation !== 0) {
        ctx.translate(width / 2, height / 2);
        ctx.rotate((params.rotation * Math.PI) / 180);
        ctx.translate(-width / 2, -height / 2);
      }
      drawStrokesSlice(ctx, partialStrokes, 0, partialStrokes.length, params, palette, renderScale, false);
      ctx.restore();
    }

    drawSceneOverlay(
      ctx,
      scene,
      params,
      palette,
      width,
      height,
      renderScale,
      false,
      masks,
      colophon,
    );
    ctx.restore();
  };
}

type GrainTileEntry = {
  canvas: HTMLCanvasElement;
  data: Uint8ClampedArray;
  deviceTile: number;
};

const GRAIN_CACHE_CAP = 8;
const grainTileCache = new Map<string, GrainTileEntry>();

function getOrCreateGrainTile(
  seed: string,
  grain: number,
  deviceTile: number,
): GrainTileEntry | null {
  const isRealDom = typeof HTMLCanvasElement !== "undefined";
  const key = `${seed}|${grain}|${deviceTile}`;
  if (isRealDom) {
    const cached = grainTileCache.get(key);
    if (cached) {
      grainTileCache.delete(key);
      grainTileCache.set(key, cached);
      return cached;
    }
  }

  const noiseCanvas = document.createElement("canvas");
  noiseCanvas.width = deviceTile;
  noiseCanvas.height = deviceTile;
  const noiseCtx = noiseCanvas.getContext("2d");
  if (!noiseCtx) return null;
  const imageData = noiseCtx.createImageData(deviceTile, deviceTile);
  const data = imageData.data;

  // Inline mulberry32 for hot per-pixel noise loop.
  let state = hashSeed(seed + ":grain");
  const alpha = Math.round(Math.min(100, grain * 75));
  const inv2p32 = 1 / 4294967296;

  // Two-octave noise: a coarse base + a fine high-frequency layer, so the
  // grain has texture rather than being uniform static. The fine layer is
  // weighted lower so it reads as sparkle, not interference.
  for (let i = 0; i < data.length; i += 4) {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r1 = ((t ^ (t >>> 14)) >>> 0) * inv2p32;

    state = (state + 0x6d2b79f5) | 0;
    t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r2 = ((t ^ (t >>> 14)) >>> 0) * inv2p32;

    const n = (r1 - 0.5) * grain * 50 + (r2 - 0.5) * grain * 30 * 0.4;
    const v = 128 + n;
    data[i] = data[i + 1] = data[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
    // Alpha tapers with grain intensity; the soft cap keeps it from
    // overwhelming the artwork at high settings.
    data[i + 3] = alpha;
  }

  noiseCtx.putImageData(imageData, 0, 0);
  const entry: GrainTileEntry = { canvas: noiseCanvas, data, deviceTile };
  if (isRealDom && noiseCanvas instanceof HTMLCanvasElement) {
    grainTileCache.set(key, entry);
    while (grainTileCache.size > GRAIN_CACHE_CAP) {
      const oldest = grainTileCache.keys().next().value;
      if (oldest !== undefined) grainTileCache.delete(oldest);
      else break;
    }
  }
  return entry;
}

function applyGrain(
  ctx: CanvasRenderingContext2D,
  params: StyleParams,
  width: number,
  height: number,
  scale = 1,
  transparent = false,
): void {
  // Tile layout stays in logical pixels (same tiling as the preview), but the
  // noise is generated at device resolution so exports get per-pixel grain
  // instead of an upscaled, blurry tile. A smaller tile (96 vs 128) gives
  // finer, more film-like grain rather than coarse digital noise.
  const tileSize = 96;
  const deviceTile = Math.max(1, Math.round(tileSize * scale));
  const tile = getOrCreateGrainTile(params.seed, params.grain, deviceTile);
  if (!tile) return;

  if (transparent) {
    const pixels = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    applyAlphaPreservingGrain(
      pixels.data,
      ctx.canvas.width,
      tile.data,
      deviceTile,
      ctx.canvas.width / width,
      ctx.canvas.height / height,
    );
    ctx.putImageData(pixels, 0, 0);
    return;
  }

  const prev = ctx.globalCompositeOperation;
  // "soft-light" is gentler than "overlay" — it reads as photographic grain
  // rather than a contrast filter, preserving midtones better.
  ctx.globalCompositeOperation = "soft-light";
  if (typeof ctx.createPattern === "function" && typeof DOMMatrix === "function") {
    const pattern = ctx.createPattern(tile.canvas, "repeat");
    if (pattern && typeof pattern.setTransform === "function") {
      const ratio = tileSize / deviceTile;
      pattern.setTransform(new DOMMatrix().scale(ratio, ratio));
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = prev;
      return;
    }
  }
  for (let y = 0; y < height; y += tileSize) {
    for (let x = 0; x < width; x += tileSize) {
      ctx.drawImage(tile.canvas, x, y, tileSize, tileSize);
    }
  }
  ctx.globalCompositeOperation = prev;
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function strokeToPath(stroke: Stroke): string {
  let d = `M ${stroke.points[0].x.toFixed(2)} ${stroke.points[0].y.toFixed(2)}`;
  for (let i = 1; i < stroke.points.length; i++) {
    d += ` L ${stroke.points[i].x.toFixed(2)} ${stroke.points[i].y.toFixed(2)}`;
  }
  if (stroke.closed) d += " Z";
  return d;
}

/**
 * SVG twin of drawPosterTitleBlock: identical layout math
 * (composePosterTitle), letter-spacing attributes for the tracking, and the
 * same trailing-space centering compensation (+tracking/2 with
 * text-anchor="middle"). The legibility scrim is a linearGradient rect.
 */
function posterTitleSvg(
  label: string,
  palette: Palette,
  width: number,
  height: number,
  masks?: FeatureMasks,
  transparent = false,
  rotation = 0,
  occlusion: OcclusionShape[] = [],
): { xml: string; artMask: string | null; scrimMask: string | null; underScrim: string } {
  const meta = masks?.meta;
  const C = composePosterTitle(label, width, height, meta);
  const fg = palette.foreground;
  const n = (v: number) => +v.toFixed(2);
  const bgRgb = hexToRgb(palette.background);
  // Opaque: the scrim and halos are paper painted over the art. Transparent:
  // the same shapes in black in a mask, so they erase the art instead.
  const paper = transparent ? "rgb(0,0,0)" : `rgb(${bgRgb[0]},${bgRgb[1]},${bgRgb[2]})`;
  const scrimId = transparent ? "strata-poster-scrim-mask" : "strata-poster-scrim";
  const stops = POSTER_SCRIM_STOPS.map(([offset, alpha]) => `<stop offset="${offset}" stop-color="${paper}" stop-opacity="${alpha}"/>`).join("");
  const gradient = `<linearGradient id="${scrimId}" x1="0" y1="${n(C.scrimTop)}" x2="0" y2="${n(C.scrimTop + C.scrimHeight)}" gradientUnits="userSpaceOnUse">${stops}</linearGradient>`;
  const scrim = `<defs>${gradient}</defs>`;
  const scrimRect = `<rect x="0" y="${n(C.scrimTop)}" width="${n(width)}" height="${n(C.scrimHeight)}" fill="url(#${scrimId})"/>`;
  // Opaque: halos painted in paper, or over water in the water colour.
  // Transparent: halos over paper erase the art through the lockup mask.
  // Halos over water follow the canvas's source-atop: the water colour is
  // painted at the halo opacity, masked by the art's own alpha, so the
  // strokes are recoloured toward the water and the water is never painted
  // over itself or erased. (Exact where the water is opaque; a partly
  // covered pixel, such as a shoreline's antialiased edge, gains a little
  // alpha.) The scrim mask then fades it all.
  const paperHalos: string[] = [];
  const waterHalos: string[] = [];
  // Transparent halos are stroked solid and take the halo opacity once, on
  // their group: an SVG text stroke is composited glyph by glyph, so a
  // per-stroke opacity would erase and paint twice where neighbouring
  // glyphs' halos overlap (the canvas strokes the line as one shape).
  const haloOpacity = transparent ? 1 : POSTER_HALO_OPACITY;
  const waterStroke = (water: NonNullable<HaloRun["water"]>) => {
    const [r, g, b] = water.rgb;
    const a = water.alpha;
    return transparent
      ? { stroke: `rgb(${r},${g},${b})`, opacity: haloOpacity }
      : { stroke: `rgb(${Math.round(r * a + bgRgb[0] * (1 - a))},${Math.round(g * a + bgRgb[1] * (1 - a))},${Math.round(b * a + bgRgb[2] * (1 - a))})`, opacity: POSTER_HALO_OPACITY };
  };
  for (const halo of posterHalos(C, masks, palette, width, height, rotation, occlusion)) {
    const weight = halo.weight ? ` font-weight="${halo.weight}"` : "";
    const open = (paint: string) =>
      `<text x="${n(C.cx + halo.tracking / 2)}" y="${n(halo.baseline)}" text-anchor="middle" font-family='${halo.family}'${weight} font-size="${n(halo.fontSize)}" letter-spacing="${n(halo.tracking)}" fill="none"${paint} stroke-width="${n(halo.lineWidth)}" stroke-linejoin="round">`;
    const paint = (stroke: string, opacity: number) => ` stroke="${stroke}" stroke-opacity="${+opacity.toFixed(3)}"`;
    if (halo.runs.length <= 1) {
      const water = halo.runs[0]?.water ?? null;
      if (water) {
        const { stroke, opacity } = waterStroke(water);
        waterHalos.push(`${open(paint(stroke, opacity))}${escapeXml(halo.text)}</text>`);
      }
      if (!water) {
        paperHalos.push(`${open(paint(paper, haloOpacity))}${escapeXml(halo.text)}</text>`);
      }
      continue;
    }
    // A line that crosses a coast: one text, a run of glyphs per colour, so
    // the halo follows the type exactly. Paper runs erase (in the mask) on a
    // transparent export, water runs are painted.
    const tspans = (side: "paper" | "water") =>
      halo.runs
        .map((run) => {
          const own = side === "water" ? !!run.water : !run.water;
          if (!own) return `<tspan stroke="none">${escapeXml(run.text)}</tspan>`;
          const { stroke, opacity } = run.water ? waterStroke(run.water) : { stroke: paper, opacity: haloOpacity };
          return `<tspan${paint(stroke, opacity)}>${escapeXml(run.text)}</tspan>`;
        })
        .join("");
    if (transparent) {
      paperHalos.push(`${open("")}${tspans("paper")}</text>`);
      waterHalos.push(`${open("")}${tspans("water")}</text>`);
    } else {
      paperHalos.push(`${open("")}${halo.runs
        .map((run) => {
          const { stroke, opacity } = run.water ? waterStroke(run.water) : { stroke: paper, opacity: POSTER_HALO_OPACITY };
          return `<tspan${paint(stroke, opacity)}>${escapeXml(run.text)}</tspan>`;
        })
        .join("")}</text>`);
    }
  }
  const parts = transparent ? [] : [scrim, scrimRect, ...paperHalos, ...waterHalos];
  const maskOf = (id: string, content: string) =>
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${n(width)}" height="${n(height)}"><rect x="0" y="0" width="${n(width)}" height="${n(height)}" fill="#fff"/>${content}</mask>`;
  const artMask = transparent ? maskOf("strata-lockup-mask", `<g opacity="${POSTER_HALO_OPACITY}">${paperHalos.join("")}</g>`) : null;
  // The art's alpha, as a luminance mask: the art drawn in white.
  const artAlpha = `<filter id="strata-alpha-white" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0"/></filter><mask id="strata-art-alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="${n(width)}" height="${n(height)}"><use href="#strata-art" filter="url(#strata-alpha-white)"/></mask>`;
  const underScrim = transparent && waterHalos.length > 0
    ? `<g mask="url(#strata-art-alpha)" opacity="${POSTER_HALO_OPACITY}">${waterHalos.join("")}</g>`
    : "";
  const scrimMaskDefs = transparent ? `${gradient}${maskOf("strata-scrim-mask", scrimRect)}${waterHalos.length > 0 ? artAlpha : ""}` : null;
  for (const line of C.titleLines) {
    parts.push(
      `<text x="${n(C.cx + line.tracking / 2)}" y="${n(line.baseline)}" text-anchor="middle" font-family='${POSTER_TITLE_FAMILY}' font-weight="${POSTER_TITLE_FONT_WEIGHT}" font-size="${n(line.fontSize)}" letter-spacing="${n(line.tracking)}" fill="${fg}" opacity="${POSTER_TITLE_OPACITY}">${escapeXml(line.text)}</text>`,
    );
  }
  parts.push(
    `<rect x="${n(C.rule.x)}" y="${n(C.rule.y)}" width="${n(C.rule.width)}" height="${n(C.rule.height)}" fill="${fg}" opacity="${POSTER_RULE_OPACITY}"/>`,
  );
  if (C.meta) {
    parts.push(
      `<text x="${n(C.cx + C.meta.tracking / 2)}" y="${n(C.meta.baseline)}" text-anchor="middle" font-family='${POSTER_META_FAMILY}' font-size="${n(C.meta.fontSize)}" letter-spacing="${n(C.meta.tracking)}" fill="${fg}" opacity="${POSTER_META_OPACITY}">${escapeXml(C.meta.text)}</text>`,
    );
  }
  return { xml: `\n  ${parts.join("\n  ")}`, artMask, scrimMask: scrimMaskDefs, underScrim };
}

/** SVG twin of drawColophon. */
function colophonSvg(layout: ColophonLayout, palette: Palette, width: number): string {
  const n = (v: number) => +v.toFixed(2);
  const { paper, ink, inkOpacity } = colophonColors(palette);
  const parts = [
    `<rect x="0" y="${n(layout.bandTop)}" width="${n(width)}" height="${n(layout.bandHeight)}" fill="${paper}"/>`,
    `<rect x="0" y="${n(layout.rule.y)}" width="${n(width)}" height="${n(layout.rule.height)}" fill="${ink}" opacity="${COLOPHON_RULE_OPACITY}"/>`,
  ];
  for (const line of layout.lines) {
    // letter-spacing trails the last glyph, so an end-anchored line shifts by one track.
    const x = line.anchor === "end" ? line.x + layout.tracking : line.x;
    parts.push(
      `<text x="${n(x)}" y="${n(line.baseline)}" text-anchor="${line.anchor}" font-family='${POSTER_META_FAMILY}' font-size="${n(layout.fontSize)}" letter-spacing="${n(layout.tracking)}" fill="${ink}" opacity="${inkOpacity}">${escapeXml(line.text)}</text>`,
    );
  }
  return `\n  ${parts.join("\n  ")}`;
}

/** Visible logical bounds, including strokes/glow and all possible rotations. */
function strokeBounds(stroke: Stroke, lineWidth: number, width: number, height: number): SvgBounds {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of stroke.points) {
    left = Math.min(left, point.x); right = Math.max(right, point.x);
    top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
  }
  const pad = (stroke.fill ? 1 : (stroke.width ?? lineWidth) / 2 + 1) + (stroke.glow ? 64 : 0);
  const radius = Math.hypot(width, height) / 2 + pad;
  left = Math.max(left - pad, width / 2 - radius);
  right = Math.min(right + pad, width / 2 + radius);
  top = Math.max(top - pad, height / 2 - radius);
  bottom = Math.min(bottom + pad, height / 2 + radius);
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * Serializes a scene to SVG. Geometry is always emitted in logical (preview)
 * coordinates via the viewBox; pass `exportSize` to set the rendered pixel
 * size — the vector content scales cleanly, so a 3000px SVG export is the
 * preview composition exactly, just sharper. Because filter effects (glow,
 * grain turbulence) are defined in viewBox user units, they scale with the
 * artwork automatically and need no per-scale correction.
 *
 * Transparent exports preserve ordered destination-out occlusion using bounded,
 * ordered SVG masks, including later ink painted over an earlier knockout.
 */
export function sceneToSvg(
  scene: Scene,
  params: StyleParams,
  palette: Palette,
  width: number,
  height: number,
  transparent = false,
  masks?: FeatureMasks,
  exportSize?: { width: number; height: number },
): string {
  const defs: string[] = [];
  const paints: SvgPaint[] = [];
  const fullBounds = { x: 0, y: 0, width, height };
  if (masks) {
    const waterPng = waterMaskToPng(masks, palette);
    if (waterPng) paints.push({
      xml: `<image width="${width}" height="${height}" href="data:image/png;base64,${waterPng}"/>`,
      bounds: fullBounds,
    });
  }
  let glowIndex = 0;
  for (const stroke of scene.strokes) {
    if (stroke.points.length === 0) continue;
    const erase = transparent && stroke.role === "background";
    const color = erase ? "black" : strokeColor(stroke, palette);
    const d = strokeToPath(stroke);
    const opacity = stroke.opacity !== undefined && stroke.opacity !== 1 ? ` opacity="${stroke.opacity.toFixed(3)}"` : "";
    const bounds = transparent || stroke.glow
      ? strokeBounds(stroke, params.lineWidth, width, height) : fullBounds;
    if (bounds.width <= 0 || bounds.height <= 0) continue;
    let glow = "";
    if (stroke.glow && !erase) {
      const id = glowIndex++ === 0 ? "glow" : `glow-${glowIndex}`;
      // User-space regions also work for perfectly horizontal/vertical paths,
      // whose geometry bounding boxes have zero height/width. Tight regions
      // avoid allocating a full-artwork filter surface for every accent.
      defs.push(`<filter id="${id}" filterUnits="userSpaceOnUse" x="${bounds.x}" y="${bounds.y}" width="${bounds.width}" height="${bounds.height}"><feGaussianBlur stdDeviation="5" result="halo"/><feGaussianBlur in="SourceGraphic" stdDeviation="2" result="bloom"/><feMerge><feMergeNode in="halo"/><feMergeNode in="bloom"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`);
      glow = ` filter="url(#${id})"`;
    }
    const xml = stroke.fill
      ? `<path d="${d}" fill="${color}" stroke="none"${opacity}${glow}/>`
      : `<path d="${d}" fill="none" stroke="${color}" stroke-width="${stroke.width ?? params.lineWidth}" stroke-linejoin="round" stroke-linecap="round"${opacity}${glow}/>`;
    paints.push({ xml, bounds, erase });
  }
  const composition = transparent ? composeSvgPaints(paints, (exportSize?.width ?? width) / width, (exportSize?.height ?? height) / height)
    : { content: paints.map(paint => paint.xml).join("\n"), defs: [] };
  const paths = composition.content;
  defs.push(...composition.defs);
  if (params.grain > 0) {
    const frequency = 0.6 + params.grain * 1.5;
    const slope = params.grain * 0.24, intercept = 0.5 - slope / 2;
    const alpha = Math.min(100, params.grain * 75) / 255;
    // Blend gray grain against straight RGB made opaque, then restore the
    // original coverage. A grain rectangle would fill transparent paper.
    defs.push(`<filter id="grain" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="${frequency}" numOctaves="2" seed="${hashSeed(params.seed + ":grain") % 1000}" result="noise"/><feColorMatrix in="noise" type="saturate" values="0" result="gray"/><feComponentTransfer in="gray" result="grainTint"><feFuncR type="linear" slope="${slope}" intercept="${intercept}"/><feFuncG type="linear" slope="${slope}" intercept="${intercept}"/><feFuncB type="linear" slope="${slope}" intercept="${intercept}"/><feFuncA type="linear" slope="0" intercept="${alpha}"/></feComponentTransfer><feComponentTransfer in="SourceGraphic" result="opaque"><feFuncA type="linear" slope="0" intercept="1"/></feComponentTransfer><feBlend in="grainTint" in2="opaque" mode="soft-light" result="colored"/><feComposite in="colored" in2="SourceGraphic" operator="in"/></filter>`);
  }
  const colophon = masks?.meta?.colophon
    ? composeColophon(masks.meta.colophon, width, height)
    : null;
  // The artwork stops at the colophon band (the canvas renderer clips the same rect).
  const clipId = "strata-art-clip";
  if (colophon) {
    defs.push(`<clipPath id="${clipId}"><rect x="0" y="0" width="${width}" height="${+colophon.bandTop.toFixed(2)}"/></clipPath>`);
  }
  const rotation = params.rotation !== 0
    ? ` transform="rotate(${params.rotation} ${width / 2} ${height / 2})"`
    : "";

  const plainLabelFit = fitLabelText(
    params.label,
    Math.max(12, Math.round(width / 36)),
    0,
    Math.max(1, width - 32),
  );
  const canHaveWaterHalo = !!masks && params.rotation === 0 && masks.width >= 2 && masks.height >= 2;
  const poster = params.label && params.labelStyle === "poster"
    ? posterTitleSvg(
        params.label,
        palette,
        width,
        height,
        masks,
        transparent,
        params.rotation,
        canHaveWaterHalo ? occlusionShapes(scene) : [],
      )
    : null;
  if (poster?.artMask) defs.push(poster.artMask);
  if (poster?.scrimMask) defs.push(poster.scrimMask);
  const label = params.label
    ? poster
      ? poster.xml
      : `\n  <text x="16" y="${+((colophon?.bandTop ?? height) - 16).toFixed(2)}" font-size="${+plainLabelFit.fontSize.toFixed(2)}" font-family="sans-serif" fill="${palette.foreground}" opacity="0.6">${escapeXml(params.label)}</text>`
    : "";

  const defsXml = defs.length > 0 ? `<defs>${defs.join("")}</defs>\n  ` : "";
  const grainOpen = params.grain > 0 ? '<g filter="url(#grain)">' : "";
  const grainClose = params.grain > 0 ? "</g>" : "";

  const bgRect = transparent
    ? ""
    : `\n  <rect width="${width}" height="${height}" fill="${palette.background}"/>`;

  const outW = exportSize?.width ?? width;
  const outH = exportSize?.height ?? height;
  // Export dims are rounded independently per axis, so allow the hairline
  // non-uniform stretch instead of letterboxing (matches the canvas path).
  const preserve = exportSize ? ' preserveAspectRatio="none"' : "";

  // Transparent poster: the lockup mask knocks the halos out of the art, the
  // water halos are added back within the art's own alpha (source-atop), and
  // the scrim mask then fades both together.
  const scrimAttr = poster?.scrimMask ? ' mask="url(#strata-scrim-mask)"' : "";
  const artOpen = colophon || scrimAttr ? `<g${colophon ? ` clip-path="url(#${clipId})"` : ""}${scrimAttr}>` : "";
  const artClose = artOpen ? "</g>" : "";
  const lockupOpen = poster?.artMask ? '<g mask="url(#strata-lockup-mask)">' : "";
  const artId = poster?.artMask ? ' id="strata-art"' : "";
  const lockupClose = lockupOpen ? `</g>${poster?.underScrim ?? ""}` : "";
  // Outside the grain filter, so the credits' checked contrast is what is delivered.
  const colophonXml = colophon ? colophonSvg(colophon, palette, width) : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${width} ${height}"${preserve}>
  ${defsXml}${grainOpen}${bgRect}
  ${artOpen}${lockupOpen}<g${artId}${rotation}>
    ${paths}
  </g>${lockupClose}${artClose}${label}${grainClose}${colophonXml}
</svg>`;
}
