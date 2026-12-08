import { describe, it, expect } from "bun:test";
import { classifyError, isRetryableError, type AppErrorKind } from "./status.ts";

describe("classifyError", () => {
  const cases: [string, AppErrorKind][] = [
    ["Terrain coverage is incomplete. Retry.", "incomplete-terrain"],
    ["Map-feature requests are temporarily rate-limited.", "rate-limited"],
    ["Map features could not be downloaded.", "network"],
    ["This selection exceeds the detailed map download limits.", "area-too-large"],
    ["All terrain tiles failed to load", "all-tiles-failed"],
    ["Tile load timeout: https://example.com/1/2/3.png", "network"],
    ["Tile fetch failed (500): https://example.com/1/2/3.png", "network"],
    ["Network error while fetching OSM features: connection refused", "network"],
    ["OSM fetch failed after retries.", "network"],
    ["Overpass API rate limit reached. Please wait a minute before trying again.", "rate-limited"],
    [
      "Overpass API is too busy right now. This is a public server with rate limits. Please wait a few seconds and try again.",
      "rate-limited",
    ],
    ["Bounding box is too large (> 25 km²). Please zoom in.", "area-too-large"],
    ["Selected area is too large for OSM queries. Please zoom in (max ~25 km²).", "area-too-large"],
    ["Aborted", "aborted"],
    ["OSM fetch was cancelled.", "aborted"],
    ["Something exploded", "unknown"],
    ["Overpass API returned 400: parse error", "unknown"],
  ];

  for (const [message, kind] of cases) {
    it(`classifies "${message.slice(0, 48)}" as ${kind}`, () => {
      expect(classifyError(new Error(message))).toEqual({ kind, message });
    });
  }

  it("classifies DOMException-style AbortError by name", () => {
    const err = new Error("The operation was aborted");
    err.name = "AbortError";
    expect(classifyError(err).kind).toBe("aborted");
  });

  it("handles non-Error values", () => {
    expect(classifyError("rate limit hit")).toEqual({ kind: "rate-limited", message: "rate limit hit" });
    expect(classifyError(42)).toEqual({ kind: "unknown", message: "Unknown error" });
  });

  it("marks network, rate-limited, and all-tiles-failed as retryable", () => {
    const retryable: AppErrorKind[] = ["network", "rate-limited", "all-tiles-failed"];
    const notRetryable: AppErrorKind[] = ["area-too-large", "aborted", "unknown"];
    for (const kind of retryable) expect(isRetryableError({ kind, message: "" })).toBe(true);
    for (const kind of notRetryable) expect(isRetryableError({ kind, message: "" })).toBe(false);
  });
});

it("incomplete terrain can be retried without treating missing cells as sea level",()=>{
 expect(isRetryableError(classifyError(new Error("Terrain coverage is incomplete. Retry.")))).toBe(true);
});
