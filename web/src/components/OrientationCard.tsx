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

  // Placement follows the stage's bottom band, the strip the map locator
  // owns below lg (Stage renders the card after the caption there, so focus
  // order matches what is seen). Below lg the card is always in the stage's
  // scrolling flow, never pinned, so when the artwork keeps its minimum size
  // on a short or landscape screen the card moves down with it instead of
  // landing on it. The stage trims its band padding while the card fills it.
  // - phone: beside the locator, so the top of the card shows on the first
  //   screen and the rest scrolls up into it;
  // - md to lg: one compact row in the band beside the locator, in view on
  //   arrival when the screen is tall enough, clear of the STRATA corner mark;
  // - lg: fixed at the top left, over the controls rail.
  return (
    <aside
      aria-labelledby="orientation-title"
      className="enter-card relative z-20 ml-[124px] mt-3 max-w-[24rem] shrink-0 self-stretch rounded-sm border border-hairline-2 bg-surface p-4 shadow-[0_16px_48px_rgba(0,0,0,0.55)] md:flex md:w-[min(40rem,calc(100%-184px))] md:max-w-none md:items-center md:gap-4 md:p-3 md:pr-12 lg:fixed lg:left-4 lg:top-4 lg:m-0 lg:block lg:w-[22rem] lg:p-4 lg:pr-4"
    >
      <div className="flex items-start justify-between gap-3 md:min-w-0 md:flex-1 lg:flex-none">
        <div className="min-w-0">
          {edition && (
            <p className="instrument-label mb-1.5 text-ink-muted md:mb-1 lg:mb-1.5">{edition}</p>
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
          className="press -m-2 flex h-11 w-11 shrink-0 items-center justify-center text-ink-muted hover:text-ink md:absolute md:right-1 md:top-1 md:m-0 lg:static lg:-m-2"
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
      {/* The caption's hint line says the same just above the band at md. */}
      <p className="mt-3 text-[12px] leading-snug text-ink-muted md:hidden lg:block">
        Pan or zoom to change the exported area automatically, or tune the artwork controls.
      </p>
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2 md:mt-0 md:flex md:shrink-0 lg:mt-3 lg:grid lg:grid-cols-2">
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
