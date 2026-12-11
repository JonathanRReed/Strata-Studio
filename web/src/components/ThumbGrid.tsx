import { Icon } from "./Icon.tsx";
import { memo, useEffect, useRef } from "react";
import { renderThumbnail, THUMBNAIL_SIZE, thumbnailKey } from "../app/thumbnails.ts";
import type { ElevationGrid, Palette, StyleParams } from "../engine/types.ts";

/** One selectable thumbnail: a style or a preset resolved to full params. */
export type ThumbGridItem = {
  id: string;
  label: string;
  styleId: string;
  params: StyleParams;
};

type Props = {
  items: ThumbGridItem[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Re-render thumbnails from the user's real terrain instead of the sample. */
  grid?: ElevationGrid;
  palette?: Palette;
  /** Number of grid columns; the consumer owns the surrounding layout. */
  columns?: number;
  /** Skip offscreen canvas rendering while the host surface is hidden/collapsed. */
  defer?: boolean;
};

/*
 * Idle render queue: thumbnail paints are staggered one per idle slice so a
 * grid of 16 styles doesn't jank the main thread on mount. Each Thumb
 * enqueues a job; the pump runs exactly one job per requestIdleCallback
 * (setTimeout fallback), then reschedules itself while work remains.
 * Unmounted thumbs cancel by removing their job from the queue.
 */
type IdleJob = () => void;
const jobQueue: IdleJob[] = [];
let pumpScheduled = false;

function scheduleIdle(run: () => void): void {
  if (typeof requestIdleCallback === "function") {
    requestIdleCallback(run, { timeout: 1500 });
  } else {
    setTimeout(run, 16);
  }
}

function pumpQueue(): void {
  pumpScheduled = false;
  const job = jobQueue.shift();
  if (job) job();
  if (jobQueue.length > 0 && !pumpScheduled) {
    pumpScheduled = true;
    scheduleIdle(pumpQueue);
  }
}

function enqueueThumbnailJob(job: IdleJob): () => void {
  jobQueue.push(job);
  if (!pumpScheduled) {
    pumpScheduled = true;
    scheduleIdle(pumpQueue);
  }
  return () => {
    const index = jobQueue.indexOf(job);
    if (index !== -1) jobQueue.splice(index, 1);
  };
}

const Thumb = memo(function Thumb({
  styleId,
  params,
  grid,
  palette,
  defer,
}: {
  styleId: string;
  params: StyleParams;
  grid?: ElevationGrid;
  palette?: Palette;
  defer?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Content key: params object identity may change every parent render;
  // only re-paint when the rendered output would actually differ.
  const key = thumbnailKey(styleId, params);

  useEffect(() => {
    if (defer) return;
    return enqueueThumbnailJob(() => {
      const source = renderThumbnail(styleId, params, THUMBNAIL_SIZE, grid, palette);
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (!source || !canvas || !ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    });
    // styleId and params are folded into `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, grid, palette, defer]);

  return (
    <canvas
      ref={canvasRef}
      width={THUMBNAIL_SIZE}
      height={THUMBNAIL_SIZE}
      className="block h-full w-full bg-ground object-cover"
      aria-hidden="true"
    />
  );
});

export const ThumbGrid = memo(function ThumbGrid({
  items,
  selectedId,
  onSelect,
  grid,
  palette,
  columns = 3,
  defer = false,
}: Props) {
  return (
    <div
      className="thumb-grid grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {items.map((item) => {
        const isSelected = item.id === selectedId;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            aria-pressed={isSelected}
            title={item.label}
            className="thumb press press-tile"
          >
            <span className="relative block aspect-[1.65] overflow-hidden rounded">
              <Thumb styleId={item.styleId} params={item.params} grid={grid} palette={palette} defer={defer} />
              {isSelected && <span className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-signal text-ground"><Icon name="check" size={12} /></span>}
            </span>
            <span className="block px-0.5 py-1.5">
              {item.label}
            </span>
          </button>
        );
      })}
    </div>
  );
});
