import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { Artboard } from "./Artboard.tsx";
import type { AspectRatio, ElevationGrid, GeoBounds } from "../engine/types.ts";
import type { CuratedPlace } from "../data/places.ts";
import type {
  FlyToRequest,
  MapSelectionCause,
  MapSelectionProps,
} from "./mapSelectionTypes.ts";
import { NoMapFallback } from "./NoMapFallback.tsx";
import { MapErrorBoundary } from "./ErrorBoundaries.tsx";
import { ASPECT_RATIOS } from "../app/aspect.ts";
import { normalizeGrid, sampleMask } from "../engine/grid.ts";

type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  aspectRatio: AspectRatio;
  /** Accessible description of the artwork for the canvas role=img. */
  artworkLabel: string;
  wallColor: string;
  backgroundInert: boolean;
  hasArtwork: boolean;
  isGenerating: boolean;
  /** Loading pill text while generating ("Loading tiles", "Rendering", retry notes). */
  statusText: string | null;
  mapDataNotice?: string | null;
  onRetryMapData?: () => void;
  boundsDirty: boolean;
  onRegenerate: () => void;
  grid: ElevationGrid | null;
  onAspectChange: (aspect: AspectRatio) => void;
  terrainInfo: string | null;
  warning: string | null;
  errorMessage: string | null;
  onDismissError: () => void;
  showTerrainRetry: boolean;
  terrainRetryCount: number;
  onRetryTerrain: () => void;
  onCanvasResized: () => void;
  bounds: GeoBounds;
  mapZoom: number;
  onBoundsChange: (
    bounds: GeoBounds,
    zoom: number,
    cause: MapSelectionCause,
  ) => void;
  initialCenter: [number, number];
  initialZoom: number;
  initialBounds: GeoBounds | null;
  /** Last curated place chosen (chip strip / Surprise Me); highlights its chip. */
  activePlaceId: string | null;
  onSelectPlace: (place: CuratedPlace) => void;
  /** Viewfinder overlay state — owned by App so the mobile sheet can open it. */
  mapExpanded: boolean;
  onToggleMapExpand: (opener?: HTMLElement) => void;
  /** Imperative fly-to channel (mobile sheet place picks); null = none requested. */
  mapFlyTo: FlyToRequest | null;
};

const frames: Record<AspectRatio, string> = {
  square: "Square", "12:18": "Poster", "9:16": "Phone", "16:9": "Wide",
};

/** Nine west to east samples of the current terrain, ordered north to south. */
function TerrainProfile({ grid }: { grid: ElevationGrid }) {
  const paths = useMemo(() => {
    const { data, width, height } = grid;
    const { min, range } = normalizeGrid(data);
    return Array.from({ length: 9 }, (_, row) =>
      Array.from({ length: 161 }, (_, x) => {
        const elevation = sampleMask(data, width, height, x / 160, row / 8);
        const y = 29 + row * 3 - (elevation - min) / range * 27;
        return `${x ? "L" : "M"}${x} ${y.toFixed(1)}`;
      }).join(" "),
    );
  }, [grid]);
  return (
    <svg viewBox="0 0 160 56" preserveAspectRatio="none" aria-hidden="true" className="terrain-profile">
      {paths.map((d, row) => <path key={row} d={d} fill="none" stroke="currentColor"
        strokeOpacity={0.36 + row * 0.08} vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

const retryButtonClass =
  "instrument-label press flex h-9 items-center rounded-sm border border-alarm/40 px-3 text-alarm hover:bg-alarm/10";

export function Stage({
  canvasRef,
  aspectRatio,
  artworkLabel,
  wallColor,
  backgroundInert,
  hasArtwork,
  isGenerating,
  statusText,
  mapDataNotice,
  onRetryMapData,
  boundsDirty,
  onRegenerate,
  grid,
  onAspectChange,
  terrainInfo,
  warning,
  errorMessage,
  onDismissError,
  showTerrainRetry,
  terrainRetryCount,
  onRetryTerrain,
  onCanvasResized,
  bounds,
  mapZoom,
  onBoundsChange,
  initialCenter,
  initialZoom,
  initialBounds,
  activePlaceId,
  onSelectPlace,
  mapExpanded,
  onToggleMapExpand,
  mapFlyTo,
}: Props) {
  const artworkVisible = hasArtwork || isGenerating;
  // Auto-regeneration owns the happy path (isGenerating covers pending
  // debounce + fetch), so the stale banner is only the fallback surface —
  // shown when regeneration failed (error banner owns the message then) or
  // was suppressed (animation export in progress).
  const showStale = boundsDirty && hasArtwork && !isGenerating && !errorMessage;
  const lat = (bounds.north + bounds.south) / 2;
  const lng = (bounds.east + bounds.west) / 2;
  const coords = `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lng).toFixed(4)}°${lng >= 0 ? "E" : "W"}`;
  const elevation = grid && terrainInfo?.match(/Elevation (-?\d+)m – (-?\d+)m/);
  const [mapAttempt, setMapAttempt] = useState(0);
  const mapDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mapExpanded) return;
    const dialog = mapDialogRef.current;
    if (!dialog) return;

    dialog.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onToggleMapExpand();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], canvas[tabindex="0"], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.closest("[inert]") && element.offsetParent !== null);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (
        event.shiftKey &&
        (active === dialog || active === first || !dialog.contains(active))
      ) {
        event.preventDefault();
        last.focus();
      } else if (
        !event.shiftKey &&
        (active === dialog || active === last || !dialog.contains(active))
      ) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", handleKeyDown);
    return () => dialog.removeEventListener("keydown", handleKeyDown);
  }, [mapExpanded, onToggleMapExpand]);

  // React.lazy caches a rejected import. Recreating the lazy component on retry
  // gives a recovered network/session a real second chunk-load attempt.
  const MapSelector = useMemo(() => {
    const retryAttempt = mapAttempt;
    return lazy(() => {
      void retryAttempt;
      return import("./MapSelector.tsx");
    });
  }, [mapAttempt]);
  const mapProps: MapSelectionProps = {
    onChange: onBoundsChange,
    initialCenter,
    initialZoom,
    initialBounds,
    aspectRatio,
    bounds,
    zoom: mapZoom,
    expanded: mapExpanded,
    onToggleExpand: onToggleMapExpand,
    activePlaceId,
    onSelectPlace,
    flyTo: mapFlyTo,
  };

  return (
    <main
      inert={backgroundInert ? true : undefined}
      className="stage"
    >
      <div className="workbench" inert={mapExpanded}
        style={{ backgroundColor: `color-mix(in srgb, ${wallColor} 7%, #e1e0d8)` }}>
        <div className="pointer-events-none absolute inset-x-0 top-4 z-10 flex flex-col items-center gap-2 px-4 lg:top-6">
          {mapDataNotice && <div role="status" className="pointer-events-auto flex max-w-xl flex-wrap items-center justify-center gap-2 rounded-sm border border-hairline bg-surface px-4 py-2 text-[12px] text-ink-muted"><span>{mapDataNotice}</span>{onRetryMapData && <button type="button" className="min-h-9 underline" onClick={onRetryMapData}>Retry map data</button>}</div>}
          {isGenerating && statusText && (
            <div className="enter-banner pointer-events-auto flex min-h-9 items-center rounded-sm border border-hairline bg-surface px-4">
              <span className="instrument-label status-live text-ink" role="status">
                {statusText}
              </span>
            </div>
          )}
          {showStale && (
            <div className="enter-banner hatched pointer-events-auto flex items-center gap-3 rounded-sm border border-amber/40 bg-surface p-1.5 pl-4">
              <span className="instrument-label text-amber">Selection moved, artwork stale</span>
              <button
                type="button"
                onClick={onRegenerate}
                className="instrument-label press flex h-8 items-center rounded-sm bg-amber px-3 text-ground hover:opacity-85"
              >
                Regenerate now
              </button>
            </div>
          )}
          {errorMessage && (
            <div
              role="alert"
              className="enter-banner pointer-events-auto flex w-full max-w-xl flex-col gap-2.5 rounded-sm border border-alarm/40 bg-surface p-3"
            >
              <p className="text-[12px] leading-snug text-alarm">{errorMessage}</p>
              <div className="flex flex-wrap items-center gap-2">
                {showTerrainRetry && (
                  <button type="button" onClick={onRetryTerrain} className={retryButtonClass}>
                    Retry{terrainRetryCount > 0 ? ` (${terrainRetryCount})` : ""}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onDismissError}
                  className="instrument-label press flex h-9 items-center rounded-sm border border-hairline-2 px-3 text-ink-muted hover:bg-surface-2"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}
          {warning && (
            <div
              role="status"
              className="enter-banner hatched pointer-events-auto flex min-h-9 max-w-xl items-center rounded-sm border border-amber/40 bg-surface px-4 py-1.5"
            >
              <span className="text-[12px] leading-snug text-amber">{warning}</span>
            </div>
          )}
        </div>
        <Artboard
          ref={canvasRef}
          aspectRatio={aspectRatio}
          visible={artworkVisible}
          ariaLabel={artworkLabel}
          onCanvasResized={onCanvasResized}
        />
      </div>
      <div className="frame-bar">
        <div
          ref={mapDialogRef}
          role={mapExpanded ? "dialog" : undefined}
          aria-modal={mapExpanded || undefined}
          aria-labelledby={mapExpanded ? "map-dialog-title" : undefined}
          aria-describedby={mapExpanded ? "map-keyboard-instructions" : undefined}
          tabIndex={mapExpanded ? -1 : undefined}
          className={mapExpanded ? "map-overlay" : "map-locator"}
          onClick={(e) => {
            if (mapExpanded && e.target === e.currentTarget) onToggleMapExpand();
          }}
        >
          <h2 id="map-dialog-title" className="sr-only">
            Choose artwork area
          </h2>
          <p id="map-keyboard-instructions" className="sr-only">
            Pan with the arrow keys and zoom with plus or minus when the map is focused.
            Changes apply automatically. The outlined frame is the exported area. Press
            Escape to close the expanded map.
          </p>
          <div
            className={
              mapExpanded
                ? "h-full w-full overflow-hidden rounded-lg border border-hairline-2 bg-surface shadow-[0_24px_80px_rgba(0,0,0,0.55)]"
                : "h-full w-full"
            }
          >
            <MapErrorBoundary
              key={mapAttempt}
              onRetry={() => setMapAttempt((attempt) => attempt + 1)}
              fallback={(error, retry) => (
                <NoMapFallback
                  {...mapProps}
                  reason={`The interactive map code could not load: ${error.message}`}
                  onRetry={retry}
                />
              )}
            >
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center bg-surface">
                    <span className="instrument-label status-live text-ink-muted">Loading map</span>
                  </div>
                }
              >
                <MapSelector {...mapProps} />
              </Suspense>
            </MapErrorBoundary>
          </div>
        </div>

        <div className="geography" inert={mapExpanded}>
          <div>
            <p className="font-mono text-[12px]">{coords}</p>
            {elevation && <p className="font-mono text-[11px] text-ink-muted">
              Elevation {elevation[1]} to {elevation[2]} m
            </p>}
            <p className="map-credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap contributors</a> · OpenFreeMap · © OpenMapTiles</p>
          </div>
          {grid && <TerrainProfile grid={grid} />}
        </div>
        <div role="group" aria-label="Print frame" className="print-frames" inert={mapExpanded}>
          {(Object.keys(frames) as AspectRatio[]).map(aspect => {
            const { w, h } = ASPECT_RATIOS[aspect];
            const factor = 18 / Math.max(w, h);
            const ratio = aspect === "square" ? "1:1" : aspect;
            return (
              <button type="button" key={aspect} aria-pressed={aspect === aspectRatio}
                aria-label={`${frames[aspect]} ${ratio}`} title={frames[aspect]}
                className="press" onClick={() => onAspectChange(aspect)}>
                <span aria-hidden="true" className="rounded-[2px] border-[1.5px]"
                  style={{ width: w * factor, height: h * factor }} />
                {ratio}
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
