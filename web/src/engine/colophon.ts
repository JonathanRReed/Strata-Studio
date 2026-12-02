/**
 * The poster colophon: the required data credits (and, for the untouched
 * daily piece, its edition line) set as a quiet band along the bottom edge.
 *
 * The band is part of the composition, not an overlay. The artwork is
 * clipped above it, so no stroke runs under the type, and both label
 * treatments sit above it. Canvas and SVG read this one layout, so preview,
 * PNG, SVG and animation frames agree.
 *
 * Everything is in logical (preview) units and scales with the export. The
 * type size is a fixed fraction of the long side: 5.3 logical units, which is
 * 10.5 px on the smallest (1024 px) still export. Outputs drawn near 1:1
 * (animations, a preview on a low-density screen) get a 9 px floor instead,
 * so the credits stay readable there too.
 */

export type ColophonSpec = {
  /** Credit segments, already in display case. Joined with " · ". */
  credits: string[];
  /** "DAILY STRATA · 02 DEC 2026 · Nº 145" while the piece is the daily edition. */
  edition?: string | null;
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
/** Smallest colophon type, in output pixels. */
const MIN_FONT_PX = 9;
/** Matches the plain label's 16-unit inset on a 512 preview. */
const MARGIN_PER_LONG_SIDE = 16 / 512;
const SEPARATOR = " · ";

export const COLOPHON_OPACITY = 0.85;
export const COLOPHON_RULE_OPACITY = 0.22;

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

export function composeColophon(
  spec: ColophonSpec,
  width: number,
  height: number,
  /** Output pixels per logical unit. */
  pixelScale = 2,
): ColophonLayout {
  const longSide = Math.max(width, height);
  const scale = Number.isFinite(pixelScale) && pixelScale > 0 ? pixelScale : 2;
  const fontSize = Math.max(longSide * FONT_SIZE_PER_LONG_SIDE, MIN_FONT_PX / scale);
  const margin = longSide * MARGIN_PER_LONG_SIDE;
  const measure = Math.max(fontSize, width - margin * 2);
  const fits = (text: string) => colophonTextWidth(text, fontSize) <= measure;
  const credits = spec.credits.filter((segment) => segment.trim().length > 0);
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
  const lineHeight = fontSize * 1.7;
  const padding = fontSize * 1.45;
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
