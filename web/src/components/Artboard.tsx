import { forwardRef, useEffect, useRef, type CSSProperties } from "react";
import type { AspectRatio } from "../engine/types.ts";
import { ASPECT_RATIOS } from "../app/aspect.ts";

/** Backing-store cap per axis; keeps huge stages from allocating absurd bitmaps. */
const MAX_BACKING_PX = 4096;
/** Settle time before the backing store is re-cut and the artwork re-rendered. */
const RESIZE_DEBOUNCE_MS = 100;
/** Frame chrome around the canvas: 10px mat padding + 1px border per side. */
const FRAME_INSET = 2 * (10 + 1);
/**
 * Below lg the artwork's short side never drops under this (a 320px phone's
 * full content width less the frame). The stage scrolls instead.
 */
const MIN_ART_PX = 266;

/**
 * Corner registration marks. Each renders two borders so the corner reads as
 * an L-shaped survey tick, offset outside the frame so it never covers art.
 */
const REGISTRATION_CORNERS = [
  { key: "tl", className: "-left-[5px] -top-[5px] border-l border-t" },
  { key: "tr", className: "-right-[5px] -top-[5px] border-r border-t" },
  { key: "bl", className: "-bottom-[5px] -left-[5px] border-b border-l" },
  { key: "br", className: "-bottom-[5px] -right-[5px] border-b border-r" },
] as const;

type Props = {
  aspectRatio?: AspectRatio;
  /** Hide the frame visually (first-run empty state) while keeping layout for sizing. */
  visible?: boolean;
  /** Accessible description of the artwork (style + place). */
  ariaLabel: string;
  /** Called after the canvas backing store changes size (already debounced). */
  onCanvasResized?: () => void;
};

/**
 * The museum frame: a mat-and-border around the artwork canvas. The canvas
 * display size is pure CSS: it fits the container's size-query box in every
 * frame, so a viewport change can never leave a stale, oversized canvas over
 * its neighbours. The backing store (ResizeObserver, debounced) renders at
 * display-size × devicePixelRatio.
 * The render pipeline generates scenes at a logical 512 and scales via the
 * canvas transform, so a large canvas stays crisp and WYSIWYG.
 *
 * During a live resize the existing bitmap is CSS-scaled; the backing store is
 * re-cut only after RESIZE_DEBOUNCE_MS so the artwork never flashes blank
 * mid-drag.
 *
 * Below lg the container also has a floor (`--art-floor`): enough height for
 * a canvas whose short side is MIN_ART_PX, or the full content width when
 * that is narrower. The stage scrolls rather than squeeze the artwork.
 */
export const Artboard = forwardRef<HTMLCanvasElement, Props>(function Artboard(
  { aspectRatio = "square", visible = true, ariaLabel, onCanvasResized },
  ref,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onResizedRef = useRef(onCanvasResized);
  onResizedRef.current = onCanvasResized;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    // Context options are fixed by the first getContext call; request the
    // read-friendly context up front so later callers share it.
    canvas.getContext("2d", { willReadFrequently: true });

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const displaySize = (): { w: number; h: number } => {
      const availW = Math.max(1, container.clientWidth - FRAME_INSET);
      const availH = Math.max(1, container.clientHeight - FRAME_INSET);
      const ratio = ASPECT_RATIOS[aspectRatio];
      const scale = Math.min(availW / ratio.w, availH / ratio.h);
      return {
        w: Math.max(1, Math.floor(ratio.w * scale)),
        h: Math.max(1, Math.floor(ratio.h * scale)),
      };
    };

    const applyBackingStore = () => {
      const { w, h } = displaySize();
      const dpr = window.devicePixelRatio || 1;
      let backingW = Math.round(w * dpr);
      let backingH = Math.round(h * dpr);
      const cap = MAX_BACKING_PX / Math.max(backingW, backingH);
      if (cap < 1) {
        backingW = Math.floor(backingW * cap);
        backingH = Math.floor(backingH * cap);
      }
      if (canvas.width !== backingW || canvas.height !== backingH) {
        canvas.width = backingW;
        canvas.height = backingH;
        onResizedRef.current?.();
      }
    };

    // Initial pass runs synchronously so the first render paints crisp.
    applyBackingStore();

    const observer = new ResizeObserver(() => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(applyBackingStore, RESIZE_DEBOUNCE_MS);
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [aspectRatio]);

  const ratio = ASPECT_RATIOS[aspectRatio];
  const floorWidth = MIN_ART_PX * Math.max(1, ratio.w / ratio.h);
  const containerStyle = {
    // Width-limited below the floor width (cqw is the stage's content box).
    "--art-floor": `calc(min(100cqw - ${FRAME_INSET}px, ${floorWidth}px) * ${ratio.h / ratio.w} + ${FRAME_INSET}px)`,
  } as CSSProperties;
  const canvasStyle: CSSProperties = {
    width: `min(100cqw - ${FRAME_INSET}px, (100cqh - ${FRAME_INSET}px) * ${ratio.w / ratio.h})`,
    height: "auto",
    aspectRatio: `${ratio.w} / ${ratio.h}`,
  };

  return (
    <div
      ref={containerRef}
      style={containerStyle}
      className="flex min-h-0 w-full flex-1 items-center justify-center [container-type:size] max-lg:min-h-[var(--art-floor)]"
    >
      {/*
        `group` drives the registration ticks and mat response from a single
        hover target. The shadow is a defined two-layer drop rather than one
        wide diffuse blur, so the frame reads as a physical object resting on
        the wall instead of a UI card with a glow behind it.
      */}
      <div
        className={`group relative rounded-none border border-hairline-2 bg-surface-2 p-[10px] shadow-[0_2px_4px_rgba(0,0,0,0.5),0_10px_24px_rgba(0,0,0,0.45),inset_0_0_0_1px_rgba(255,255,255,0.03)] transition-colors duration-[260ms] ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-ink-muted hover:shadow-[0_4px_8px_rgba(0,0,0,0.5),0_16px_40px_rgba(0,0,0,0.5),inset_0_0_0_1px_rgba(255,255,255,0.05)] ${
          visible ? "enter-panel" : "invisible"
        }`}
      >
        {/*
          Survey registration marks: four corner ticks that extend outward on
          hover. They sit outside the mat so they never overlap the artwork,
          and they are the frame acknowledging the pointer without moving the
          artwork itself — the piece stays still, the instrument responds.
        */}
        {REGISTRATION_CORNERS.map((corner) => (
          <span
            key={corner.key}
            aria-hidden="true"
            className={`pointer-events-none absolute h-[7px] w-[7px] border-signal/0 transition-all duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:h-[11px] group-hover:w-[11px] group-hover:border-signal/60 ${corner.className}`}
          />
        ))}
        <canvas
          ref={(node) => {
            canvasRef.current = node;
            if (typeof ref === "function") ref(node);
            else if (ref) ref.current = node;
          }}
          role="img"
          aria-label={ariaLabel}
          style={canvasStyle}
          className="block max-w-none cursor-crosshair"
        />
      </div>
    </div>
  );
});
