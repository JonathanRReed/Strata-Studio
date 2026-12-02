/**
 * Required credits are a colophon band set by the renderer, not a haloed
 * overlay drawn across the art afterwards. These tests replace the old
 * overlay checks (opaque ink plus a contrasting halo at the bottom-right of
 * the art): the credits now sit in their own band, in the poster's mono face,
 * never overlapping either label treatment.
 */
import { describe, expect, test } from "bun:test";
import { downloadSvgWithAttribution } from "./export";
import { COLOPHON_OPACITY, colophonTextWidth, composeColophon, type ColophonSpec } from "./colophon.ts";
import { composePosterTitle, renderSceneCanvas, sceneToSvg, type Scene } from "./scene.ts";
import { getExportDimensions, getPreviewDimensions } from "../app/aspect.ts";
import { defaultStyleParams } from "../presets/stylePresets.ts";
import { palettes } from "../presets/palettes.ts";
import type { AspectRatio, ArtworkMeta, FeatureMasks, StyleParams } from "./types.ts";

const CREDITS = [
  "MAP DATA © OPENSTREETMAP CONTRIBUTORS",
  "© OPENMAPTILES",
  "TERRAIN: TILEZEN, AWS OPEN DATA (USGS, NASA SRTM AND OTHER SOURCES)",
];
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

describe("colophon layout", () => {
  for (const aspect of ASPECTS) {
    for (const edition of [null, EDITION]) {
      test(`${aspect}${edition ? " edition" : ""}: legible at ${SMALLEST_EXPORT} px, inside the margins, below both labels`, () => {
        const { width, height } = getPreviewDimensions(aspect);
        const exportWidth = getExportDimensions(aspect, SMALLEST_EXPORT).width;
        const scale = exportWidth / width;
        const layout = composeColophon({ credits: CREDITS, edition }, width, height, scale);

        // Legible: at least 10 px type on the smallest export.
        expect(layout.fontSize * scale).toBeGreaterThanOrEqual(10);
        // Every credit is present, every line fits the measure.
        const text = layout.lines.map((line) => line.text).join(" · ");
        for (const credit of CREDITS) {
          for (const word of credit.split(" ")) expect(text).toContain(word);
        }
        if (edition) expect(text).toContain("Nº 145");
        for (const line of layout.lines) {
          const lineWidth = colophonTextWidth(line.text, layout.fontSize);
          const left = line.anchor === "start" ? line.x : line.x - lineWidth;
          expect(left).toBeGreaterThanOrEqual(0);
          expect(left + lineWidth).toBeLessThanOrEqual(width);
          expect(line.baseline).toBeGreaterThan(layout.bandTop);
          expect(line.baseline).toBeLessThan(height);
        }
        // A quiet band: no more than a sixth of the height on any aspect.
        expect(layout.bandHeight).toBeLessThan(height / 6);

        // The poster lockup (title, rule, meta line) rests above the band.
        const poster = composePosterTitle("Santorini", width, height, meta({ credits: CREDITS, edition }), scale);
        const metaDescent = poster.meta!.baseline + poster.meta!.fontSize * 0.3;
        expect(metaDescent).toBeLessThan(layout.bandTop);
        expect(poster.scrimTop + poster.scrimHeight).toBeLessThanOrEqual(layout.bandTop + 1e-9);
      });
    }
  }

  test("the edition shares one line with the credits when it fits, else gets its own", () => {
    const wide = composeColophon({ credits: ["© OPENSTREETMAP CONTRIBUTORS"], edition: EDITION }, 512, 288, 2);
    expect(wide.lines).toHaveLength(2);
    expect(new Set(wide.lines.map((line) => line.baseline)).size).toBe(1);
    expect(wide.lines.map((line) => line.anchor)).toEqual(["start", "end"]);
    const narrow = composeColophon({ credits: CREDITS, edition: EDITION }, 288, 512, 2);
    expect(narrow.lines[0].text).toBe(EDITION);
    expect(narrow.lines[0].baseline).toBeLessThan(narrow.lines[1].baseline);
  });

  test("near 1:1 outputs (animations) get a 9 px floor", () => {
    const layout = composeColophon({ credits: CREDITS }, 512, 512, 1);
    expect(layout.fontSize).toBeGreaterThanOrEqual(9);
  });
});

describe("colophon contrast", () => {
  test("credits read at 4.5:1 or better on every built-in palette", () => {
    const luminance = (hex: string) => {
      const channel = (i: number) => {
        const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
    };
    const mix = (fg: string, bg: string, alpha: number) =>
      "#" +
      [0, 1, 2]
        .map((i) => {
          const f = parseInt(fg.slice(1 + i * 2, 3 + i * 2), 16);
          const b = parseInt(bg.slice(1 + i * 2, 3 + i * 2), 16);
          return Math.round(f * alpha + b * (1 - alpha)).toString(16).padStart(2, "0");
        })
        .join("");
    const failures: string[] = [];
    for (const [name, palette] of Object.entries(palettes)) {
      const ink = luminance(mix(palette.foreground, palette.background, COLOPHON_OPACITY));
      const paper = luminance(palette.background);
      const ratio = (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05);
      if (ratio < 4.5) failures.push(`${name} ${ratio.toFixed(2)}`);
    }
    expect(failures).toEqual([]);
  });
});

describe("colophon rendering", () => {
  const params: StyleParams = { ...defaultStyleParams, label: "Santorini", labelStyle: "plain" };

  test("SVG: the art is clipped above the band; credits set in mono with no halo", () => {
    const svg = sceneToSvg(SCENE, params, palettes.monochrome, 512, 512, false, masks({ credits: CREDITS, edition: EDITION }), { width: 1024, height: 1024 });
    expect(svg).toContain('<clipPath id="strata-art-clip">');
    expect(svg).toContain('clip-path="url(#strata-art-clip)"');
    expect(svg).toContain(EDITION);
    expect(svg).toContain("MAP DATA © OPENSTREETMAP CONTRIBUTORS");
    expect(svg).toContain(`font-family='"IBM Plex Mono"`);
    expect(svg).not.toContain("paint-order");
    expect(svg).not.toMatch(/<text[^>]*stroke=/);
    // The plain label sits above the band.
    const band = composeColophon({ credits: CREDITS, edition: EDITION }, 512, 512, 2);
    const labelY = Number(/<text x="16" y="([\d.]+)"[^>]*>Santorini</.exec(svg)![1]);
    expect(labelY).toBeLessThan(band.bandTop);
  });

  test("transparent SVG keeps the band transparent (no paper rectangle)", () => {
    const svg = sceneToSvg(SCENE, params, palettes.monochrome, 512, 512, true, masks({ credits: CREDITS }), { width: 1024, height: 1024 });
    expect(svg).not.toContain(`<rect width="512" height="512" fill="${palettes.monochrome.background}"/>`);
    expect(svg).toContain("MAP DATA © OPENSTREETMAP CONTRIBUTORS");
  });

  test("canvas: clip, credits as plain fills (no strokeText halo), plain label above the band", () => {
    const calls: { method: string; args: unknown[] }[] = [];
    const record = (method: string) => (...args: unknown[]) => { calls.push({ method, args }); };
    const ctx = {
      canvas: { width: 1024, height: 1024 },
      save: record("save"), restore: record("restore"), setTransform: record("setTransform"), scale: record("scale"),
      translate: record("translate"), rotate: record("rotate"), fillRect: record("fillRect"), clearRect: record("clearRect"),
      beginPath: record("beginPath"), closePath: record("closePath"), moveTo: record("moveTo"), lineTo: record("lineTo"),
      stroke: record("stroke"), fill: record("fill"), rect: record("rect"), clip: record("clip"),
      fillText: record("fillText"), strokeText: record("strokeText"),
      measureText: (text: string) => ({ width: text.length * 5 }),
      globalAlpha: 1, globalCompositeOperation: "source-over", shadowBlur: 0, letterSpacing: "0px",
      lineWidth: 1, lineJoin: "", lineCap: "", fillStyle: "", strokeStyle: "", font: "", textAlign: "", shadowColor: "",
    };
    renderSceneCanvas(ctx as unknown as CanvasRenderingContext2D, SCENE, params, palettes.monochrome, 512, 512, false, masks({ credits: CREDITS }));
    const band = composeColophon({ credits: CREDITS }, 512, 512, 2);
    expect(calls.find((c) => c.method === "rect")?.args).toEqual([0, 0, 512, band.bandTop]);
    expect(calls.some((c) => c.method === "clip")).toBe(true);
    expect(calls.filter((c) => c.method === "strokeText")).toHaveLength(0);
    const texts = calls.filter((c) => c.method === "fillText").map((c) => c.args);
    expect(texts.some((args) => String(args[0]).startsWith("MAP DATA ©"))).toBe(true);
    const label = texts.find((args) => args[0] === "Santorini")!;
    expect(Number(label[2])).toBeLessThan(band.bandTop);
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
