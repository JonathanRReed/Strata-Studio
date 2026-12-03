/**
 * The poster colophon: the required data credits (and, for the untouched
 * daily piece, its edition line) set as a quiet band along the bottom edge.
 *
 * The band is part of the composition, not an overlay. The artwork is
 * clipped above it, so no stroke runs under the type, and both label
 * treatments sit above it. The band is always backed by the palette's paper,
 * opaque even on a transparent export, and its ink is checked against that
 * paper, so the credits can never vanish into the page or the palette.
 *
 * The layout is in logical units only (the 512-unit frame every renderer
 * draws in), so the preview, every still export and the SVG break the lines
 * in the same places and give the band the same share of the frame. Type is
 * 0.0103 of the long side: 10.5 px on the smallest (1024 px) still, 21 px at
 * 2048.
 *
 * Animations render the frame at one pixel per unit (512 px on the long
 * side), where that type would be 5 px. They use the compact colophon
 * instead: 8 px type and a shorter credit that still names OpenStreetMap,
 * OpenMapTiles and the terrain source, so the band stays near a tenth of the
 * frame's height on every aspect.
 */

export type ColophonSpec = {
  /** Credit segments, already in display case. Joined with " · ". */
  credits: string[];
  /** Shorter segments for the compact colophon (animation frames). */
  shortCredits?: string[];
  /** "DAILY STRATA · 02 DEC 2026 · Nº 145" while the piece is the daily edition. */
  edition?: string | null;
  /** Set by animation exports: 8 px type and the short credits. */
  compact?: boolean;
};

export type ColophonLine = {
  text: string;
  x: number;
  baseline: number;
  anchor: "start" | "end";
};

export type ColophonLayout = {
  /** Top edge of the band; the artwork is clipped to [0, bandTop). */
  bandTop: number;
  bandHeight: number;
  fontSize: number;
  tracking: number;
  /** Hairline along the top of the band. */
  rule: { y: number; height: number };
  lines: ColophonLine[];
};

/** IBM Plex Mono advance is 600/1000 em for every glyph. */
const MONO_ADVANCE_EM = 0.6;
const TRACKING_EM = 0.08;
const FONT_SIZE_PER_LONG_SIDE = 0.0103;
/** 8 px on an animation frame (512 px long side, one pixel per unit). */
const COMPACT_FONT_SIZE_PER_LONG_SIDE = 8 / 512;
/** Matches the plain label's 16-unit inset on a 512 preview. */
const MARGIN_PER_LONG_SIDE = 16 / 512;
const SEPARATOR = " · ";

const STILL_METRICS = { padding: 1.45, lineHeight: 1.7 };
const COMPACT_METRICS = { padding: 0.8, lineHeight: 1.45 };

export const COLOPHON_OPACITY = 0.85;
export const COLOPHON_RULE_OPACITY = 0.22;
/** WCAG AA for small text. */
export const COLOPHON_MIN_CONTRAST = 4.5;

/** Width of `text` set in the colophon face at `fontSize` with tracking. */
export function colophonTextWidth(text: string, fontSize: number): number {
  const count = [...text].length;
  if (count === 0) return 0;
  return count * MONO_ADVANCE_EM * fontSize + (count - 1) * TRACKING_EM * fontSize;
}

function wrapWords(text: string, fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const candidate = line ? `${line} ${word}` : word;
    if (!line || fits(candidate)) line = candidate;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Greedy wrap on segment boundaries; a segment wider than a line wraps on spaces. */
function wrapCredits(segments: string[], fits: (line: string) => boolean): string[] {
  const lines: string[] = [];
  let line = "";
  for (const segment of segments) {
    const candidate = line ? `${line}${SEPARATOR}${segment}` : segment;
    if (fits(candidate)) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    if (fits(segment)) line = segment;
    else {
      const pieces = wrapWords(segment, fits);
      line = pieces.pop() ?? "";
      lines.push(...pieces);
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function composeColophon(spec: ColophonSpec, width: number, height: number): ColophonLayout {
  const longSide = Math.max(width, height);
  const compact = !!spec.compact;
  const metrics = compact ? COMPACT_METRICS : STILL_METRICS;
  const fontSize =
    longSide * (compact ? COMPACT_FONT_SIZE_PER_LONG_SIDE : FONT_SIZE_PER_LONG_SIDE);
  const margin = longSide * MARGIN_PER_LONG_SIDE;
  const measure = Math.max(fontSize, width - margin * 2);
  const fits = (text: string) => colophonTextWidth(text, fontSize) <= measure;
  const source = compact && spec.shortCredits?.length ? spec.shortCredits : spec.credits;
  const credits = source.filter((segment) => segment.trim().length > 0);
  const edition = spec.edition?.trim() || null;
  const creditLine = credits.join(SEPARATOR);
  const gap = fontSize * 3;

  // One line when it all fits: edition at the left margin, credits at the right.
  type Row = { text: string; anchor: "start" | "end" }[];
  let rows: Row[];
  if (
    edition &&
    colophonTextWidth(edition, fontSize) + gap + colophonTextWidth(creditLine, fontSize) <= measure
  ) {
    rows = [[{ text: edition, anchor: "start" }, { text: creditLine, anchor: "end" }]];
  } else {
    rows = [
      ...(edition ? wrapWords(edition, fits) : []),
      ...wrapCredits(credits, fits),
    ].map((text) => [{ text, anchor: "start" as const }]);
  }

  const capHeight = fontSize * 0.7;
  const lineHeight = fontSize * metrics.lineHeight;
  const padding = fontSize * metrics.padding;
  const bandHeight = padding * 2 + capHeight + Math.max(0, rows.length - 1) * lineHeight;
  const bandTop = height - bandHeight;
  const firstBaseline = bandTop + padding + capHeight;
  const lines: ColophonLine[] = rows.flatMap((row, index) =>
    row.map(({ text, anchor }) => ({
      text,
      anchor,
      x: anchor === "start" ? margin : width - margin,
      baseline: firstBaseline + index * lineHeight,
    })),
  );
  const ruleHeight = Math.max(0.6, width * 0.0014);
  return {
    bandTop,
    bandHeight,
    fontSize,
    tracking: fontSize * TRACKING_EM,
    rule: { y: bandTop, height: ruleHeight },
    lines,
  };
}

function channels(hex: string): [number, number, number] {
  const value = /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#000000";
  return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as [number, number, number];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const linear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio of `ink` drawn at `opacity` over opaque `paper`. */
export function contrastOver(ink: string, paper: string, opacity = 1): number {
  const a = channels(ink);
  const b = channels(paper);
  const mixed = [0, 1, 2].map((i) => a[i] * opacity + b[i] * (1 - opacity)) as [number, number, number];
  const l1 = relativeLuminance(mixed);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/**
 * The colophon's paper and ink. Paper is the palette background, always
 * opaque. Ink is the palette foreground at the quiet colophon opacity when
 * that reads at 4.5:1, else at full strength, else black or white, whichever
 * reads better (one of them always clears 4.5:1 on any opaque colour).
 */
export function colophonColors(palette: { foreground: string; background: string }): {
  paper: string;
  ink: string;
  inkOpacity: number;
} {
  const paper = /^#[0-9a-f]{6}$/i.test(palette.background) ? palette.background : "#000000";
  if (contrastOver(palette.foreground, paper, COLOPHON_OPACITY) >= COLOPHON_MIN_CONTRAST) {
    return { paper, ink: palette.foreground, inkOpacity: COLOPHON_OPACITY };
  }
  if (contrastOver(palette.foreground, paper) >= COLOPHON_MIN_CONTRAST) {
    return { paper, ink: palette.foreground, inkOpacity: 1 };
  }
  const ink = contrastOver("#ffffff", paper) >= contrastOver("#000000", paper) ? "#ffffff" : "#000000";
  return { paper, ink, inkOpacity: 1 };
}
