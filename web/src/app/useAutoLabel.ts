import { useCallback, useEffect, useRef } from "react";
import { reverseGeocodeName } from "../data/geocode.ts";
import type { ElevationGrid } from "../engine/types.ts";
import { MAX_LABEL_LENGTH } from "./stateSafety.ts";
import {
  boundsCenter,
  centerCacheKey,
  coordinateLabel,
  shouldAutoFill,
} from "./autoLabel.ts";

type ReverseGeocode = (
  lat: number,
  lng: number,
  signal?: AbortSignal,
) => Promise<string | null>;

function normalizeResolvedLabel(name: string): string {
  return name.trim().slice(0, MAX_LABEL_LENGTH);
}

/**
 * Auto-named poster labels with explicit provenance and center-key ownership.
 * Every transition aborts prior work; late completions must still match the
 * active center key, and user-authored labels are never overwritten.
 */
/**
 * A settle owns the curated name only at the curated centre itself (about
 * 5 m, room for the map's floating-point echo). An aspect change reframes
 * around that exact centre; a search result 500 m away is somewhere else.
 */
const CURATED_CENTER_TOLERANCE = 0.00005;

/** Latitude at the Mercator middle of a frame, which is where its centre was set. */
function mercatorMidLatitude(north: number, south: number): number {
  const y = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const mid = (y(north) + y(south)) / 2;
  return ((2 * Math.atan(Math.exp(mid)) - Math.PI / 2) * 180) / Math.PI;
}

export function useAutoLabel({
  grid,
  label,
  initialCuratedName,
  initialCuratedCenter,
  onAutoLabel,
  reverseGeocode = reverseGeocodeName,
}: {
  grid: ElevationGrid | null;
  label: string;
  initialCuratedName?: string | null;
  initialCuratedCenter?: [number, number] | null;
  onAutoLabel: (name: string) => void;
  /** Hook-test/runtime injection; production uses the one-shot Nominatim call. */
  reverseGeocode?: ReverseGeocode;
}) {
  const initialName = initialCuratedName
    ? normalizeResolvedLabel(initialCuratedName)
    : null;
  // App seeds a fresh curated boot with this same label, so provenance starts
  // as auto-authored rather than accidentally treating it as user text.
  const lastAutoRef = useRef<string | null>(initialName);
  const pendingCuratedRef = useRef<{ name: string; center: [number, number] } | null>(
    initialName && initialCuratedCenter
      ? { name: initialName, center: initialCuratedCenter }
      : null,
  );
  // `null` is a negative geocode result. Map.has distinguishes it from a miss.
  const cacheRef = useRef(new Map<string, string | null>());
  const abortRef = useRef<AbortController | null>(null);
  const activeCenterKeyRef = useRef<string | null>(null);
  const labelRef = useRef(label);
  labelRef.current = label;
  const onAutoLabelRef = useRef(onAutoLabel);
  onAutoLabelRef.current = onAutoLabel;

  const abortActive = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    activeCenterKeyRef.current = null;
  }, []);

  const apply = useCallback((rawName: string, expectedCenterKey?: string) => {
    if (
      expectedCenterKey &&
      activeCenterKeyRef.current !== expectedCenterKey
    ) {
      return;
    }
    const name = normalizeResolvedLabel(rawName);
    if (!name || !shouldAutoFill(labelRef.current, lastAutoRef.current)) return;
    lastAutoRef.current = name;
    onAutoLabelRef.current(name);
  }, []);

  /**
   * Curated choices are an atomic transition: cancel the old geocode, mark the
   * next terrain settle as curated-owned, and apply immediately only if label
   * provenance is still empty/auto. User-authored text remains untouched.
   */
  const applyCuratedName = useCallback(
    (rawName: string, center: [number, number]) => {
      abortActive();
      const name = normalizeResolvedLabel(rawName);
      pendingCuratedRef.current = name ? { name, center } : null;
      if (name) apply(name);
    },
    [abortActive, apply],
  );

  /**
   * An explicit search or a manual pan makes the frame the visitor's own
   * place, even when it lands near the curated centre.
   */
  const releaseCuratedName = useCallback(() => {
    pendingCuratedRef.current = null;
  }, []);

  useEffect(() => {
    // A user claiming the label makes any outstanding result irrelevant now,
    // rather than merely ignoring it after network completion.
    if (!shouldAutoFill(label, lastAutoRef.current)) abortActive();
  }, [abortActive, label]);

  useEffect(() => {
    // Abort first even on early-return paths (null grid, curated, cache hit).
    abortActive();
    if (!grid) return;

    const { lat, lng } = boundsCenter(grid.bounds);
    const key = centerCacheKey(lat, lng);
    const pendingCurated = pendingCuratedRef.current;
    // Compared by position, not by the rounded cache key: a curated centre
    // on a rounding edge (36.265, 12.335) must still match its own settle.
    // The name holds for every settle at that centre (an aspect change
    // reframes around it) until a settle lands elsewhere or the visitor
    // searches or pans (releaseCuratedName).
    if (
      pendingCurated &&
      Math.abs(pendingCurated.center[1] - mercatorMidLatitude(grid.bounds.north, grid.bounds.south)) <
        CURATED_CENTER_TOLERANCE &&
      Math.abs(pendingCurated.center[0] - lng) < CURATED_CENTER_TOLERANCE
    ) {
      apply(pendingCurated.name);
      return;
    }
    pendingCuratedRef.current = null;
    if (!shouldAutoFill(labelRef.current, lastAutoRef.current)) return;

    activeCenterKeyRef.current = key;
    const fallback = coordinateLabel(lat, lng);

    if (cacheRef.current.has(key)) {
      apply(cacheRef.current.get(key) ?? fallback, key);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    void reverseGeocode(lat, lng, controller.signal)
      .then((resolved) => {
        if (
          controller.signal.aborted ||
          activeCenterKeyRef.current !== key
        ) {
          return;
        }
        const name = resolved ? normalizeResolvedLabel(resolved) : null;
        cacheRef.current.set(key, name);
        apply(name ?? fallback, key);
      })
      .catch(() => {
        if (
          controller.signal.aborted ||
          activeCenterKeyRef.current !== key
        ) {
          return;
        }
        // Transient provider failures should show a useful fallback now without
        // becoming a permanent negative cache entry for this center.
        apply(fallback, key);
      });
  }, [abortActive, apply, grid, reverseGeocode]);

  useEffect(() => abortActive, [abortActive]);

  return { applyCuratedName, releaseCuratedName };
}
