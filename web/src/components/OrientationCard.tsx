import type { MouseEvent } from "react";
import { secondaryButtonClass } from "./controls/primitives.tsx";

type Props = {
  place: string;
  style: string;
  /** "DAILY STRATA · 02 DEC 2026 · Nº 145" while the piece is untouched. */
  edition?: string | null;
  onChoosePlace: (opener: HTMLElement) => void;
  onCustomizeArtwork: (opener: HTMLElement) => void;
  onDismiss: () => void;
};

/** Non-modal first-session guide; the Daily Strata artwork remains visible. */
export function OrientationCard({
  place,
  style,
  edition,
  onChoosePlace,
  onCustomizeArtwork,
  onDismiss,
}: Props) {
  const choose = (event: MouseEvent<HTMLButtonElement>) => {
    onChoosePlace(event.currentTarget);
  };
  const customize = (event: MouseEvent<HTMLButtonElement>) => {
    onCustomizeArtwork(event.currentTarget);
  };

  // Below lg the card sits in the stage's scrolling flow, just below the
  // first screen (its top margin is the map locator's reserved band), so the
  // artwork keeps its full width and the card never covers the caption or
  // the locator. Its DOM position (first in the stage) keeps it first in
  // focus order.
  return (
    <aside
      aria-labelledby="orientation-title"
      className="enter-card relative z-20 order-last mt-[144px] w-full max-w-[24rem] shrink-0 rounded-sm border border-hairline-2 bg-surface p-4 shadow-[0_16px_48px_rgba(0,0,0,0.55)] lg:fixed lg:left-4 lg:top-4 lg:order-none lg:mt-0 lg:w-[22rem]"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          {edition && (
            <p className="instrument-label mb-1.5 text-ink-muted">{edition}</p>
          )}
          <h2 id="orientation-title" className="display text-[13px] tracking-[0.06em] text-ink">
            Your Daily Strata is ready
          </h2>
          <p className="mt-1 text-[12px] leading-snug text-ink-muted">
            {place} · {style}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss getting started guide"
          className="press -m-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink-muted hover:text-ink"
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      <p className="mt-3 text-[12px] leading-snug text-ink-muted">
        Pan or zoom to change the exported area automatically, or tune the artwork controls.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" onClick={choose} className={secondaryButtonClass}>
          Choose your place
        </button>
        <button type="button" onClick={customize} className={secondaryButtonClass}>
          Customize artwork
        </button>
      </div>
    </aside>
  );
}
