import { describe, expect, it } from "bun:test";
import { createLruCache, thumbnailKey } from "./thumbnails.ts";
import { defaultStyleParams } from "../presets/stylePresets.ts";
import type { StyleParams } from "../engine/types.ts";

describe("thumbnailKey", () => {
  it("ignores param object key order", () => {
    const reordered = Object.fromEntries(
      Object.entries(defaultStyleParams).reverse(),
    ) as StyleParams;
    expect(thumbnailKey("ridge", reordered)).toBe(
      thumbnailKey("ridge", defaultStyleParams),
    );
  });

  it("changes when a rendered param or the style changes", () => {
    const base = thumbnailKey("ridge", defaultStyleParams);
    expect(
      thumbnailKey("ridge", { ...defaultStyleParams, amplitude: 99 }),
    ).not.toBe(base);
    expect(
      thumbnailKey("ridge", { ...defaultStyleParams, seed: "other" }),
    ).not.toBe(base);
    expect(
      thumbnailKey("ridge", { ...defaultStyleParams, palette: "neon" }),
    ).not.toBe(base);
    expect(thumbnailKey("contour", defaultStyleParams)).not.toBe(base);
  });

  it("collapses params that the overrides neutralize", () => {
    const base = thumbnailKey("ridge", defaultStyleParams);
    const noisyParams: StyleParams = {
      ...defaultStyleParams,
      grain: 0.8,
      label: "CHAMONIX",
      aspectRatio: "16:9",
      animationMode: "drift",
      phase: 0.5,
      transparent: true,
    };
    expect(thumbnailKey("ridge", noisyParams)).toBe(base);
  });
});

describe("createLruCache", () => {
  it("evicts the oldest entry past the cap", () => {
    const cache = createLruCache<string, number>(3);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    cache.set("d", 4);
    expect(cache.size).toBe(3);
    expect(cache.has("a")).toBe(false);
    expect(cache.get("b")).toBe(2);
    expect(cache.get("d")).toBe(4);
  });

  it("refreshes recency on get", () => {
    const cache = createLruCache<string, number>(3);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("c", 3);
    expect(cache.get("a")).toBe(1); // a is now most recent
    cache.set("d", 4); // evicts b, not a
    expect(cache.has("a")).toBe(true);
    expect(cache.has("b")).toBe(false);
    expect(cache.has("c")).toBe(true);
  });

  it("overwrites in place without growing and misses cleanly", () => {
    const cache = createLruCache<string, number>(2);
    cache.set("a", 1);
    cache.set("a", 10);
    expect(cache.size).toBe(1);
    expect(cache.get("a")).toBe(10);
    expect(cache.get("missing")).toBeUndefined();
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
