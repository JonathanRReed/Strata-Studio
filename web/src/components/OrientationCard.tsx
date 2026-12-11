import { Icon } from "./Icon.tsx";

type Props = {
  place: string;
  style: string;
  edition?: string | null;
  onChoosePlace: (opener: HTMLElement) => void;
  onCustomizeArtwork: (opener: HTMLElement) => void;
  onDismiss?: () => void;
};

/** The first visit uses the same place and style shortcuts as the editor. */
export function OrientationCard({
  place, style, edition, onChoosePlace, onCustomizeArtwork, onDismiss,
}: Props) {
  const Container = onDismiss ? "aside" : "div";
  return (
    <Container
      aria-labelledby={onDismiss ? "orientation-title" : undefined}
      className="studio-selection"
    >
      {onDismiss && <h2 id="orientation-title" className="sr-only">Your Daily Strata is ready</h2>}
      <div className="min-w-0">
        {edition && <p className="edition">{edition}</p>}
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" title="Choose your place" aria-label={`Choose your place, ${place}`}
            onClick={(event) => onChoosePlace(event.currentTarget)}
            className="flex min-w-0 items-center gap-2 font-semibold hover:text-signal">
            <Icon name="pin" size={16} />
            <span className="truncate">{place}</span>
          </button>
          <span aria-hidden="true" className="text-ink-muted"> · </span>
          <button type="button" title="Customize artwork" aria-label={`Customize artwork, ${style}`}
            onClick={(event) => onCustomizeArtwork(event.currentTarget)}
            className="flex min-w-0 items-center gap-2 text-ink-muted hover:text-signal">
            <span className="truncate">{style}</span>
            <Icon name="tune" size={16} />
          </button>
        </div>
      </div>
      {onDismiss && (
        <button type="button" aria-label="Dismiss getting started guide" onClick={onDismiss}
          className="grid size-11 shrink-0 place-items-center text-ink-muted hover:text-ink">
          <Icon name="close" size={16} />
        </button>
      )}
    </Container>
  );
}
