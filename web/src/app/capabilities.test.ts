import { describe, expect, it } from "bun:test";
import {
  buildCapabilityMatrix,
  supportsMapWebGl,
  supportedAnimationFormats,
  supportedExportFormats,
  type CapabilityProbe,
} from "./capabilities.ts";

function probe(overrides: Partial<CapabilityProbe> = {}): CapabilityProbe {
  return {
    dialog: true,
    inert: true,
    createImageBitmap: true,
    canvasToBlob: true,
    captureStream: true,
    requestFrame: true,
    mediaRecorder: true,
    supportedMediaRecorderTypes: ["video/webm;codecs=vp9"],
    nativeShare: true,
    fileShare: true,
    clipboard: true,
    webgl: true,
    ...overrides,
  };
}

describe("capability matrix", () => {
  it("derives every optional browser capability without conflating them", () => {
    const matrix = buildCapabilityMatrix(probe({ dialog: false, inert: false, createImageBitmap: false }));
    expect(matrix.dialog).toBe(false);
    expect(matrix.inert).toBe(false);
    expect(matrix.createImageBitmap).toBe(false);
    expect(matrix.pngExport).toBe(true);
    expect(matrix.webmExport).toBe(true);
    expect(matrix.webmMimeType).toBe("video/webm;codecs=vp9");
  });

  it("hides unsupported PNG and WebM choices before export work starts", () => {
    const matrix = buildCapabilityMatrix(
      probe({
        canvasToBlob: false,
        requestFrame: false,
        supportedMediaRecorderTypes: [],
      }),
    );
    expect(supportedExportFormats(matrix)).toEqual(["svg", "animation"]);
    expect(supportedAnimationFormats(matrix)).toEqual(["gif", "apng"]);
  });
});


describe("MapLibre WebGL2 requirement", () => {
  it("does not treat a WebGL1-only device as map-capable", () => {
    const requested: string[] = [];
    const canvas = { getContext: (kind: string) => {
      requested.push(kind);
      return kind === "webgl" ? {} : null;
    } } as Pick<HTMLCanvasElement, "getContext">;
    expect(supportsMapWebGl(canvas)).toBe(false);
    expect(requested).toEqual(["webgl2"]);
  });

  it("accepts WebGL2 and handles unavailable or throwing contexts", () => {
    const supported = { getContext: () => ({}) } as unknown as Pick<HTMLCanvasElement, "getContext">;
    const unavailable = { getContext: () => null } as Pick<HTMLCanvasElement, "getContext">;
    const throwing = { getContext: () => { throw new Error("GPU unavailable"); } };
    expect(supportsMapWebGl(supported)).toBe(true);
    expect(supportsMapWebGl(unavailable)).toBe(false);
    expect(supportsMapWebGl(throwing)).toBe(false);
  });
});
