/**
 * Required credits are a colophon band set by the renderer, not a haloed
 * overlay drawn across the art afterwards. These tests replace the old
 * overlay checks (opaque ink plus a contrasting halo at the bottom-right of
 * the art): the credits now sit in their own band, in the poster's mono face,
 * never overlapping either label treatment.
 */
import { describe, expect, test } from "bun:test";
import { downloadSvgWithAttribution } from "./export";
import {
  COLOPHON_MIN_CONTRAST,
  colophonColors,
  colophonTextWidth,
  composeColophon,
  contrastOver,
  type ColophonSpec,
} from "./colophon.ts";
import { composePosterTitle, renderSceneCanvas, sceneToSvg, type Scene } from "./scene.ts";
import { getExportDimensions, getPreviewDimensions } from "../app/aspect.ts";
import { defaultStyleParams } from "../presets/stylePresets.ts";
import { palettes } from "../presets/palettes.ts";
import type { AspectRatio, ArtworkMeta, FeatureMasks, Palette, StyleParams } from "./types.ts";

const CREDITS = [
  "MAP DATA © OPENSTREETMAP CONTRIBUTORS",
  "© OPENMAPTILES",
  "TERRAIN: TILEZEN, AWS OPEN DATA (USGS, NASA SRTM AND OTHER SOURCES)",
];
const SHORT_CREDITS = ["© OPENSTREETMAP CONTRIBUTORS", "© OPENMAPTILES", "TERRAIN: TILEZEN, AWS"];
const EDITION = "DAILY STRATA · 02 DEC 2026 · Nº 145";
const ASPECTS: AspectRatio[] = ["square", "16:9", "9:16", "12:18"];
const SMALLEST_EXPORT = 1024;

function meta(colophon: ColophonSpec): ArtworkMeta {
  return {
    bounds: { west: 25.4056, east: 25.4344, north: 36.4116, south: 36.3884 },
    elevation: { min: -145, max: 223 },
    colophon,
  };
}

function masks(colophon: ColophonSpec): FeatureMasks {
  const zero = new Float32Array(1);
  return { width: 1, height: 1, building: zero, road: zero, water: zero, ocean: zero, lake: zero, river: zero, meta: meta(colophon) };
}

const SCENE: Scene = { strokes: [{ points: [{ x: 0, y: 0 }, { x: 500, y: 500 }], role: "foreground" }] };

function lineFits(layout: ReturnType<typeof composeColophon>, width: number, height: number) {
  for (const line of layout.lines) {
    const lineWidth = colophonTextWidth(line.text, layout.fontSize);
    const left = line.anchor === "start" ? line.x : line.x - lineWidth;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + lineWidth).toBeLessThanOrEqual(width);
    expect(line.baseline).toBeGreaterThan(layout.bandTop);
    expect(line.baseline).toBeLessThan(height);
  }
}

function containsEveryWord(layout: ReturnType<typeof composeColophon>, credits: string[]) {
  const text = layout.lines.map((line) => line.text).join(" · ");
  for (const credit of credits) {
    for (const word of credit.split(" ")) expect(text).toContain(word);
  }
  return text;
}

describe("colophon layout", () => {
  for (const aspect of ASPECTS) {
    for (const edition of [null, EDITION]) {
      test(`${aspect}${edition ? " edition" : ""}: legible at ${SMALLEST_EXPORT} px, inside the margins, below both labels`, () => {
        const { width, height } = getPreviewDimensions(aspect);
        const exportWidth = getExportDimensions(aspect, SMALLEST_EXPORT).width;
        const scale = exportWidth / width;
        const spec = { credits: CREDITS, shortCredits: SHORT_CREDITS, edition };
        const layout = composeColophon(spec, width, height);

        // Legible: at least 10 px type on the smallest still export.
        expect(layout.fontSize * scale).toBeGreaterThanOrEqual(10);
        const text = containsEveryWord(layout, CREDITS);
        if (edition) expect(text).toContain("Nº 145");
        lineFits(layout, width, height);
        // A quiet band: no more than a tenth of the height on any aspect.
        expect(layout.bandHeight).toBeLessThan(height / 10);

        // The poster lockup (title, rule, meta line) rests above the band,
        // and its scrim runs exactly to the band's top edge.
        const poster = composePosterTitle("Santorini", width, height, meta(spec));
        const metaDescent = poster.meta!.baseline + poster.meta!.fontSize * 0.3;
        expect(metaDescent).toBeLessThan(layout.bandTop);
        expect(poster.scrimTop + poster.scrimHeight).toBeCloseTo(layout.bandTop, 9);
      });

      test(`${aspect}${edition ? " edition" : ""}: the compact animation band names every source at 8 px within a tenth of the frame`, () => {
        // Animation frames render the logical frame at one pixel per unit.
        const { width, height } = getPreviewDimensions(aspect);
        const layout = composeColophon({ credits: CREDITS, shortCredits: SHORT_CREDITS, edition, compact: true }, width, height);
        expect(layout.fontSize).toBeGreaterThanOrEqual(8);
        const text = containsEveryWord(layout, SHORT_CREDITS);
        for (const source of ["OPENSTREETMAP", "OPENMAPTILES", "TILEZEN"]) expect(text).toContain(source);
        if (edition) expect(text).toContain("Nº 145");
        lineFits(layout, width, height);
        expect(layout.bandHeight / height).toBeLessThanOrEqual(0.11);
      });
    }
  }

  test("one layout at every output size: preview, PNG and SVG break the credits the same way", () => {
    // The layout is a function of the logical frame only; the renderers scale it.
    const spec = { credits: CREDITS, edition: EDITION };
    const draw = (canvasWidth: number) => {
      const rects: number[][] = [];
      const texts: string[] = [];
      const ctx = canvasMock(canvasWidth, canvasWidth, {
        rect: (...args: unknown[]) => rects.push(args as number[]),
        fillText: (...args: unknown[]) => texts.push(String(args[0])),
      });
      renderSceneCanvas(ctx, SCENE, { ...defaultStyleParams, label: "" }, palettes.monochrome, 512, 512, false, masks(spec));
      return { rects, texts };
    };
    const preview = draw(512);
    for (const size of [1024, 2048, 3000]) expect(draw(size)).toEqual(preview);
  });

  test("the edition shares one line with the credits when it fits, else gets its own", () => {
    const wide = composeColophon({ credits: ["© OPENSTREETMAP CONTRIBUTORS"], edition: EDITION }, 512, 288);
    expect(wide.lines).toHaveLength(2);
    expect(new Set(wide.lines.map((line) => line.baseline)).size).toBe(1);
    expect(wide.lines.map((line) => line.anchor)).toEqual(["start", "end"]);
    const narrow = composeColophon({ credits: CREDITS, edition: EDITION }, 288, 512);
    expect(narrow.lines[0].text).toBe(EDITION);
    expect(narrow.lines[0].baseline).toBeLessThan(narrow.lines[1].baseline);
  });
});

describe("colophon contrast", () => {
  test("credits read at 4.5:1 or better on every built-in palette", () => {
    const failures: string[] = [];
    for (const [name, palette] of Object.entries(palettes)) {
      const { paper, ink, inkOpacity } = colophonColors(palette);
      expect(paper).toBe(palette.background);
      const ratio = contrastOver(ink, paper, inkOpacity);
      if (ratio < COLOPHON_MIN_CONTRAST) failures.push(`${name} ${ratio.toFixed(2)}`);
    }
    expect(failures).toEqual([]);
  });

  test("a custom palette whose ink matches its paper, or sits too close, still gets readable credits", () => {
    for (const [foreground, background] of [
      ["#f4f1ea", "#f4f1ea"],
      ["#101010", "#101010"],
      ["#777777", "#777777"],
      ["#8a8a8a", "#6f6f6f"],
      ["#2244ff", "#ff2244"],
    ]) {
      const { paper, ink, inkOpacity } = colophonColors({ foreground, background });
      expect(paper).toBe(background);
      expect(contrastOver(ink, paper, inkOpacity)).toBeGreaterThanOrEqual(COLOPHON_MIN_CONTRAST);
    }
  });
});

type Recorder = Partial<Record<string, (...args: unknown[]) => void>>;
function canvasMock(width: number, height: number, record: Recorder = {}, log?: { method: string; args: unknown[]; op: string; style: unknown }[]) {
  const ctx: Record<string, unknown> = {
    canvas: { width, height },
    measureText: (text: string) => ({ width: text.length * 5 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    globalAlpha: 1, globalCompositeOperation: "source-over", shadowBlur: 0, letterSpacing: "0px",
    lineWidth: 1, lineJoin: "", lineCap: "", fillStyle: "", strokeStyle: "", font: "", textAlign: "", shadowColor: "",
  };
  for (const method of [
    "save", "restore", "setTransform", "scale", "translate", "rotate", "fillRect", "clearRect", "beginPath",
    "closePath", "moveTo", "lineTo", "stroke", "fill", "rect", "clip", "fillText", "strokeText",
  ]) {
    ctx[method] = (...args: unknown[]) => {
      record[method]?.(...args);
      log?.push({ method, args, op: ctx.globalCompositeOperation as string, style: method.startsWith("stroke") ? ctx.strokeStyle : ctx.fillStyle });
    };
  }
  return ctx as unknown as CanvasRenderingContext2D;
}

describe("colophon rendering", () => {
  const params: StyleParams = { ...defaultStyleParams, label: "Santorini", labelStyle: "plain" };
  const isCredit = (text: string) => text.includes("OPENSTREETMAP") || text.includes("DAILY STRATA");

  test("SVG: the art is clipped above an opaque band; credits set in mono with no halo", () => {
    const svg = sceneToSvg(SCENE, params, palettes.monochrome, 512, 512, false, masks({ credits: CREDITS, edition: EDITION }), { width: 1024, height: 1024 });
    const band = composeColophon({ credits: CREDITS, edition: EDITION }, 512, 512);
    expect(svg).toContain('<clipPath id="strata-art-clip">');
    expect(svg).toContain('clip-path="url(#strata-art-clip)"');
    expect(svg).toContain(`<rect x="0" y="${+band.bandTop.toFixed(2)}" width="512" height="${+band.bandHeight.toFixed(2)}" fill="${palettes.monochrome.background}"/>`);
    expect(svg).toContain(EDITION);
    expect(svg).toContain("MAP DATA © OPENSTREETMAP CONTRIBUTORS");
    expect(svg).toContain(`font-family='"IBM Plex Mono"`);
    const creditTexts = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].filter((m) => isCredit(m[1]));
    expect(creditTexts.length).toBeGreaterThan(0);
    for (const [element] of creditTexts) {
      expect(element).not.toContain("stroke");
      expect(element).not.toContain("paint-order");
    }
    // The plain label sits above the band.
    const labelY = Number(/<text x="16" y="([\d.]+)"[^>]*>Santorini</.exec(svg)![1]);
    expect(labelY).toBeLessThan(band.bandTop);
  });

  test("transparent SVG: no paper behind the art, but the band itself is opaque paper", () => {
    const palette = palettes.monochrome;
    const svg = sceneToSvg(SCENE, params, palette, 512, 512, true, masks({ credits: CREDITS }), { width: 1024, height: 1024 });
    const band = composeColophon({ credits: CREDITS }, 512, 512);
    expect(svg).not.toContain(`<rect width="512" height="512" fill="${palette.background}"/>`);
    expect(svg).toContain(`<rect x="0" y="${+band.bandTop.toFixed(2)}" width="512" height="${+band.bandHeight.toFixed(2)}" fill="${palette.background}"/>`);
    expect(svg).toContain("MAP DATA © OPENSTREETMAP CONTRIBUTORS");
  });

  test("canvas: clip, an opaque paper band even when transparent, credits as plain fills, plain label above", () => {
    for (const transparent of [false, true]) {
      const log: { method: string; args: unknown[]; op: string; style: unknown }[] = [];
      const ctx = canvasMock(1024, 1024, {}, log);
      renderSceneCanvas(ctx, SCENE, params, palettes.monochrome, 512, 512, transparent, masks({ credits: CREDITS }));
      const band = composeColophon({ credits: CREDITS }, 512, 512);
      expect(log.find((c) => c.method === "rect")?.args).toEqual([0, 0, 512, band.bandTop]);
      expect(log.some((c) => c.method === "clip")).toBe(true);
      const backing = log.find((c) => c.method === "fillRect" && c.args[1] === band.bandTop);
      expect(backing).toMatchObject({ args: [0, band.bandTop, 512, band.bandHeight], op: "source-over", style: palettes.monochrome.background });
      expect(log.filter((c) => c.method === "strokeText" && isCredit(String(c.args[0])))).toHaveLength(0);
      const texts = log.filter((c) => c.method === "fillText").map((c) => c.args);
      expect(texts.some((args) => String(args[0]).startsWith("MAP DATA ©"))).toBe(true);
      const label = texts.find((args) => args[0] === "Santorini")!;
      expect(Number(label[2])).toBeLessThan(band.bandTop);
    }
  });
});

describe("grain never reaches the credits", () => {
  const params: StyleParams = { ...defaultStyleParams, label: "Santorini", labelStyle: "poster", grain: 0.6 };

  test("SVG: the colophon sits outside the grain filter", () => {
    for (const transparent of [false, true]) {
      const svg = sceneToSvg(SCENE, params, palettes.monochrome, 512, 512, transparent, masks({ credits: CREDITS, edition: EDITION }));
      const grainStart = svg.indexOf('<g filter="url(#grain)">');
      expect(grainStart).toBeGreaterThan(-1);
      // The grain group closes before the band begins.
      const band = composeColophon({ credits: CREDITS, edition: EDITION }, 512, 512);
      const bandAt = svg.indexOf(`<rect x="0" y="${+band.bandTop.toFixed(2)}"`);
      expect(bandAt).toBeGreaterThan(grainStart);
      const grained = svg.slice(grainStart, bandAt);
      const opens = (grained.match(/<g[\s>]/g) ?? []).length;
      const closes = (grained.match(/<\/g>/g) ?? []).length;
      expect(closes).toBe(opens);
      expect(svg.slice(bandAt)).not.toContain("filter=");
      expect(svg.slice(bandAt)).toContain("MAP DATA © OPENSTREETMAP CONTRIBUTORS");
    }
  });

  test("canvas: the band and its credits are drawn after the grain", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    const noise = {
      width: 0,
      height: 0,
      getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
      }),
    };
    Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => noise } });
    try {
      for (const transparent of [false, true]) {
        const log: { method: string; args: unknown[]; op: string; style: unknown }[] = [];
        const ctx = canvasMock(1024, 1024, {}, log) as unknown as Record<string, unknown>;
        for (const method of ["drawImage", "putImageData"]) {
          ctx[method] = (...args: unknown[]) => log.push({ method, args, op: String(ctx.globalCompositeOperation), style: null });
        }
        ctx.getImageData = (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
        renderSceneCanvas(ctx as unknown as CanvasRenderingContext2D, SCENE, params, palettes.monochrome, 512, 512, transparent, masks({ credits: CREDITS }));
        const band = composeColophon({ credits: CREDITS }, 512, 512);
        const lastGrain = log.findLastIndex((c) => c.method === (transparent ? "putImageData" : "drawImage"));
        const backing = log.findIndex((c) => c.method === "fillRect" && c.args[1] === band.bandTop);
        const credit = log.findIndex((c) => c.method === "fillText" && String(c.args[0]).startsWith("MAP DATA ©"));
        expect(lastGrain).toBeGreaterThan(-1);
        expect(backing).toBeGreaterThan(lastGrain);
        expect(credit).toBeGreaterThan(backing);
      }
    } finally {
      if (previous) Object.defineProperty(globalThis, "document", previous);
      else Reflect.deleteProperty(globalThis, "document");
    }
  });
});

describe("poster lockup legibility", () => {
  const params: StyleParams = { ...defaultStyleParams, label: "Erg Chebbi", labelStyle: "poster" };
  const palette: Palette = palettes.monochrome;

  test("opaque: paper scrim and paper halos under the title and coordinate line", () => {
    const svg = sceneToSvg(SCENE, params, palette, 512, 512, false, masks({ credits: CREDITS }));
    expect(svg).toContain('fill="url(#strata-poster-scrim)"');
    const halos = [...svg.matchAll(/<text[^>]*fill="none" stroke="([^"]+)"[^>]*>([^<]*)<\/text>/g)];
    expect(halos.map((m) => m[2])).toEqual(["ERG CHEBBI", expect.stringContaining("ELEV")]);
    const bg = palette.background;
    const rgb = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",");
    for (const m of halos) expect(m[1]).toBe(`rgb(${rgb})`);
    expect(svg).not.toContain("strata-lockup-mask");
  });

  test("over water the halo takes the water's colour, not a paper outline", () => {
    const n = 64 * 64;
    const ocean = new Float32Array(n).fill(1);
    const zero = new Float32Array(n);
    const wet: FeatureMasks = { width: 64, height: 64, building: zero, road: zero, water: ocean, ocean, lake: zero, river: zero, meta: meta({ credits: CREDITS }) };
    const bg = palette.background;
    const paperRgb = `rgb(${[1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",")})`;
    const strokes = (svg: string) => [...svg.matchAll(/<text[^>]*fill="none" stroke="([^"]+)"/g)].map((m) => m[1]);

    const dry = sceneToSvg(SCENE, params, palette, 512, 512, false, masks({ credits: CREDITS }));
    expect(strokes(dry)).toEqual([paperRgb, paperRgb]);
    const opaque = sceneToSvg(SCENE, params, palette, 512, 512, false, wet);
    expect(strokes(opaque)).toHaveLength(2);
    for (const stroke of strokes(opaque)) expect(stroke).not.toBe(paperRgb);
    // Transparent: over water the halo neither erases nor overpaints the
    // water: the water colour is painted within the art's own alpha
    // (source-atop), before the scrim fades both.
    const transparent = sceneToSvg(SCENE, params, palette, 512, 512, true, wet);
    const lockup = /<mask id="strata-lockup-mask"[\s\S]*?<\/mask>/.exec(transparent)![0];
    expect(lockup).not.toMatch(/<text/);
    const scrimGroup = transparent.indexOf('mask="url(#strata-scrim-mask)"');
    const lockupGroup = transparent.indexOf('<g mask="url(#strata-lockup-mask)">');
    expect(scrimGroup).toBeGreaterThan(-1);
    expect(lockupGroup).toBeGreaterThan(scrimGroup);
    const body = transparent.slice(lockupGroup);
    expect(body).toContain('<g id="strata-art"');
    const atop = /<g mask="url\(#strata-art-alpha\)" opacity="0.9">([\s\S]*?)<\/g>/.exec(body)![1];
    const painted = [...atop.matchAll(/<text[^>]*fill="none" stroke="([^"]+)" stroke-opacity="([^"]+)"/g)];
    expect(painted).toHaveLength(2);
    for (const [, stroke, opacity] of painted) {
      expect(stroke).not.toBe(paperRgb);
      expect(Number(opacity)).toBe(1);
    }
    const artAlpha = /<mask id="strata-art-alpha"[\s\S]*?<\/mask>/.exec(transparent)![0];
    expect(artAlpha).toContain('<use href="#strata-art" filter="url(#strata-alpha-white)"/>');
  });

  test("a label gets paper halos where the style paints over the water, and water halos where it does not", () => {
    // Waveform and ridgeline styles draw paper-filled occlusion shapes over
    // the water underlay, so what a viewer sees beneath the title there is
    // paper even where the map says water (Golden Gate's bay under a
    // waveform). Where the rows are interrupted over water, nothing covers
    // the underlay and the halo stays water-coloured.
    const n = 64 * 64;
    const ocean = new Float32Array(n).fill(1);
    const zero = new Float32Array(n);
    const wet: FeatureMasks = { width: 64, height: 64, building: zero, road: zero, water: ocean, ocean, lake: zero, river: zero, meta: meta({ credits: CREDITS }) };
    const band = (x0: number, x1: number): Scene["strokes"][number] => ({
      points: [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: 512 }, { x: x0, y: 512 }],
      role: "background",
      fill: true,
      closed: true,
    });
    const line: Scene["strokes"][number] = { points: [{ x: 0, y: 300 }, { x: 512, y: 300 }], role: "foreground" };
    const bg = palette.background;
    const paperRgb = `rgb(${[1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)).join(",")})`;
    const strokes = (svg: string) => [...svg.matchAll(/<(?:text|tspan)[^>]*stroke="([^"]+)"/g)].map((m) => m[1]);

    // Occlusion over the whole frame: every halo is paper.
    const covered = sceneToSvg({ strokes: [band(0, 512), line] }, params, palette, 512, 512, false, wet);
    expect(strokes(covered).length).toBeGreaterThan(0);
    for (const stroke of strokes(covered)) expect(stroke).toBe(paperRgb);

    // No occlusion: the same masks give water halos.
    const open = sceneToSvg({ strokes: [line] }, params, palette, 512, 512, false, wet);
    for (const stroke of strokes(open)) expect(stroke).not.toBe(paperRgb);

    // Occlusion only over the left half (rows interrupted over the water on
    // the right): the label is haloed in paper on the left and in the
    // water's colour on the right.
    const half = sceneToSvg({ strokes: [band(0, 256), line] }, params, palette, 512, 512, false, wet);
    const colours = new Set(strokes(half));
    expect(colours.has(paperRgb)).toBe(true);
    expect([...colours].some((c) => c !== paperRgb)).toBe(true);
  });

  test("transparent canvas: a halo over water recolours the art toward the water and adds no alpha", () => {
    const n = 64 * 64;
    const ocean = new Float32Array(n).fill(0.6);
    const zero = new Float32Array(n);
    const wet: FeatureMasks = { width: 64, height: 64, building: zero, road: zero, water: ocean, ocean, lake: zero, river: zero, meta: meta({ credits: CREDITS }) };
    const log: { method: string; args: unknown[]; op: string; style: unknown; alpha?: number }[] = [];
    const ctx = canvasMock(1024, 1024, {}, log) as unknown as Record<string, unknown>;
    const strokeText = ctx.strokeText as (...args: unknown[]) => void;
    ctx.strokeText = (...args: unknown[]) => {
      strokeText(...args);
      log[log.length - 1].alpha = ctx.globalAlpha as number;
    };
    renderSceneCanvas(ctx as unknown as CanvasRenderingContext2D, SCENE, params, palette, 512, 512, true, wet);
    const halos = log.filter((c) => c.method === "strokeText");
    expect(halos.length).toBeGreaterThan(0);
    // source-atop keeps every pixel's alpha: no erase-and-repaint seams.
    for (const halo of halos) expect(halo).toMatchObject({ op: "source-atop", alpha: 0.9, style: expect.stringMatching(/^rgb\(/) });
    // The scrim fades the art and the recoloured water together, afterwards.
    const scrim = log.findIndex((c) => c.method === "fillRect" && c.op === "destination-out");
    expect(scrim).toBeGreaterThan(log.lastIndexOf(halos[halos.length - 1]));
  });

  test("transparent: the scrim and halos erase the art instead of painting a dark bar", () => {
    const svg = sceneToSvg(SCENE, params, palette, 512, 512, true, masks({ credits: CREDITS }));
    expect(svg).toContain('<mask id="strata-lockup-mask"');
    expect(svg).toContain('mask="url(#strata-lockup-mask)"');
    expect(svg).toContain('mask="url(#strata-scrim-mask)"');
    expect(svg).not.toContain('fill="url(#strata-poster-scrim)"');
    // Only the masks carry the scrim and the halos.
    const lockup = /<mask id="strata-lockup-mask"[\s\S]*?<\/mask>/.exec(svg)![0];
    const scrimMask = /<mask id="strata-scrim-mask"[\s\S]*?<\/mask>/.exec(svg)![0];
    expect(scrimMask).toContain('fill="url(#strata-poster-scrim-mask)"');
    expect(lockup).toMatch(/<text[^>]*fill="none"/);
    expect(svg.replace(lockup, "")).not.toMatch(/<text[^>]*fill="none"/);

    const log: { method: string; args: unknown[]; op: string; style: unknown }[] = [];
    renderSceneCanvas(canvasMock(1024, 1024, {}, log), SCENE, params, palette, 512, 512, true, masks({ credits: CREDITS }));
    const scrim = log.find((c) => c.method === "fillRect" && c.op !== "source-over");
    expect(scrim?.op).toBe("destination-out");
    expect(log.filter((c) => c.method === "strokeText").every((c) => c.op === "destination-out")).toBe(true);
    expect(log.filter((c) => c.method === "fillText").every((c) => c.op === "source-over")).toBe(true);
  });
});

test("SVG download keeps the full attribution in escaped metadata", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  const original = URL.createObjectURL;
  let captured: Blob | undefined;
  URL.createObjectURL = (blob) => { if (blob instanceof Blob) captured = blob; return original(blob); };
  const anchor = { click() {}, remove() {}, href: "", download: "" };
  Object.defineProperty(globalThis, "document", { configurable: true, value: {
    createElement: () => anchor,
    body: { appendChild() {} },
  } });
  try {
    const receipt = downloadSvgWithAttribution('<svg width="2048" height="2048" viewBox="0 0 512 512"><path d="M0 0L512 512"/></svg>', "art.svg", "OSM & terrain");
    receipt.dispose();
    const svg = await captured!.text();
    expect(svg).toContain("<metadata>OSM &amp; terrain</metadata>");
    // No second, overlaid copy of the credits.
    expect(svg).not.toContain("<text");
  } finally {
    URL.createObjectURL = original;
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else Reflect.deleteProperty(globalThis, "document");
  }
});
