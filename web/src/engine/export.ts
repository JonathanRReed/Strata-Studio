// --- PNG pHYs (physical density) injection -------------------------------
//
// Print shops open a PNG at its declared physical size only when it carries
// a pHYs chunk (pixels per metre). Canvas.toBlob never writes one, so print
// exports splice it in at the byte level before download.

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const METERS_PER_INCH = 0.0254;

let crcTable: Uint32Array | null = null;

/** Standard PNG CRC-32 (polynomial 0xEDB88320), as an unsigned 32-bit int. */
export function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Pixels per metre a pHYs chunk declares for the given DPI. */
export function dpiToPpm(dpi: number): number {
  return Math.round(dpi / METERS_PER_INCH);
}

/**
 * A complete pHYs chunk (length + type + data + CRC) declaring `dpi` in both
 * axes: 9 data bytes — x ppm (u32be), y ppm (u32be), unit specifier 1 (metre).
 */
export function buildPhysChunk(dpi: number): Uint8Array<ArrayBuffer> {
  const ppm = dpiToPpm(dpi);
  const chunk = new Uint8Array(4 + 4 + 9 + 4);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9);
  chunk[4] = 0x70; // p
  chunk[5] = 0x48; // H
  chunk[6] = 0x59; // Y
  chunk[7] = 0x73; // s
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1;
  view.setUint32(17, crc32(chunk.subarray(4, 17)));
  return chunk;
}

/**
 * Splices a pHYs chunk into PNG bytes immediately before the first IDAT
 * (dropping any existing pHYs). Pure byte-level chunk walk — no decode.
 * Returns the input untouched when it isn't a well-formed PNG.
 */
export function insertPhysChunk(
  png: Uint8Array<ArrayBuffer>,
  dpi: number,
): Uint8Array<ArrayBuffer> {
  if (png.length < 8 || PNG_SIGNATURE.some((b, i) => png[i] !== b)) return png;
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const parts: Uint8Array<ArrayBuffer>[] = [png.subarray(0, 8)];
  let inserted = false;
  let offset = 8;
  while (offset + 12 <= png.length) {
    const dataLength = view.getUint32(offset);
    const end = offset + 12 + dataLength;
    if (end > png.length) return png; // truncated chunk — leave untouched
    const type = String.fromCharCode(
      png[offset + 4],
      png[offset + 5],
      png[offset + 6],
      png[offset + 7],
    );
    if (type === "IDAT" && !inserted) {
      parts.push(buildPhysChunk(dpi));
      inserted = true;
    }
    if (type !== "pHYs") parts.push(png.subarray(offset, end));
    offset = end;
    if (type === "IEND") break;
  }
  if (!inserted) return png;
  if (offset < png.length) parts.push(png.subarray(offset));
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** PNG blob → the same PNG with a pHYs chunk declaring `dpi`. */
export async function withPngDpi(
  blob: Blob,
  dpi: number,
  signal?: AbortSignal,
): Promise<Blob> {
  throwIfExportAborted(signal);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  throwIfExportAborted(signal);
  const spliced = insertPhysChunk(bytes, dpi);
  if (spliced === bytes) return blob;
  return new Blob([spliced], { type: "image/png" });
}

// --- Download helpers -----------------------------------------------------

function abortError(signal?: AbortSignal): DOMException {
  const reason = signal?.reason;
  if (reason instanceof DOMException && reason.name === "AbortError")
    return reason;
  return new DOMException("Export was cancelled", "AbortError");
}

export function throwIfExportAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError(signal);
}

/** Cancel the caller's wait without cancelling shared work such as font loads. */
export function awaitExportTask<T>(
  task: Promise<T>,
  signal?: AbortSignal,
  timeoutMs?: number,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(abortError(signal)));
    // Attach both handlers even if already cancelled: a late rejection of the
    // underlying operation must never become an unhandled browser rejection.
    task.then(value => finish(() => resolve(value)), error => finish(() => reject(error)));
    if (signal?.aborted) { onAbort(); return; }
    signal?.addEventListener("abort", onAbort, { once: true });
    if (timeoutMs !== undefined) {
      timer = setTimeout(() => finish(() => reject(new DOMException("Export step timed out", "TimeoutError"))), timeoutMs);
    }
  });
}

export function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  signal?: AbortSignal,
): Promise<Blob> {
  throwIfExportAborted(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      callback();
    };
    const onAbort = () => finish(() => reject(abortError(signal)));
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      canvas.toBlob((blob) => {
        finish(() => {
          if (!blob) reject(new Error("Canvas returned no PNG data"));
          else resolve(blob);
        });
      }, "image/png");
    } catch (error) {
      finish(() => reject(error));
    }
  });
}

export type DownloadReceipt = {
  filename: string;
  mimeType: string;
  dispose: () => void;
};

/** Starts a browser download and owns the object URL until disposal/auto-cleanup. */
export function startBlobDownload(
  blob: Blob,
  filename: string,
): DownloadReceipt {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  let disposed = false;
  let cleanupTimer: ReturnType<typeof setTimeout> | null = null;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (cleanupTimer) clearTimeout(cleanupTimer);
    cleanupTimer = null;
    URL.revokeObjectURL(url);
  };

  try {
    link.download = filename;
    link.href = url;
    document.body.appendChild(link);
    link.click();
  } catch (error) {
    dispose();
    throw error;
  } finally {
    link.remove();
  }
  cleanupTimer = setTimeout(dispose, 2000);
  return { filename, mimeType: blob.type, dispose };
}

export async function downloadPng(
  canvas: HTMLCanvasElement,
  filename: string,
  /** When set, a pHYs chunk declaring this density is spliced into the PNG. */
  dpi?: number,
  signal?: AbortSignal,
): Promise<DownloadReceipt> {
  let blob = await canvasToPngBlob(canvas, signal);
  if (dpi) blob = await withPngDpi(blob, dpi, signal);
  throwIfExportAborted(signal);
  return startBlobDownload(blob, filename);
}

export function downloadSvg(
  svgString: string,
  filename: string,
): DownloadReceipt {
  return startBlobDownload(
    new Blob([svgString], { type: "image/svg+xml" }),
    filename,
  );
}

export function createOffscreenCanvas(
  width: number,
  height: number,
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not create canvas context");
  }
  return { canvas, ctx };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Downloads an SVG with the full attribution text in its <metadata>. The
 * visible credits are the colophon band the renderer already set.
 */
export function downloadSvgWithAttribution(
  svgString: string,
  filename: string,
  attribution: string,
  signal?: AbortSignal,
): DownloadReceipt {
  throwIfExportAborted(signal);
  let modified = svgString;
  const openTag = svgString.match(/<svg([^>]*)>/i);
  if (openTag) {
    const openEnd = (openTag.index ?? 0) + openTag[0].length;
    modified = `${modified.slice(0, openEnd)}<metadata>${escapeXml(attribution)}</metadata>${modified.slice(openEnd)}`;
  }
  throwIfExportAborted(signal);
  return downloadSvg(modified, filename);
}
