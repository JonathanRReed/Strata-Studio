import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { AnimationFormat } from "../engine/animationExport.ts";
import type { AnimationExportStatus, ExportStatus } from "../app/status.ts";
import type { CapabilityMatrix } from "../app/capabilities.ts";
import {
  supportedAnimationFormats,
  supportedExportFormats,
} from "../app/capabilities.ts";
import type { CompositionImportStatus } from "../app/composition.ts";
import type { ShareStatus } from "../app/useShare.ts";
import { renderStyleCanvas } from "../studios/registry.ts";
import type { ArtworkInput, Palette, StyleParams } from "../engine/types.ts";
import { getExportDimensions, getPreviewDimensions } from "../app/aspect.ts";
import { primaryButtonClass } from "./controls/primitives.tsx";
import { Icon } from "./Icon.tsx";
import { ModalSurface } from "./ModalSurface.tsx";

type ExportFormat = "png" | "svg" | "animation";
type ExportSize = 1024 | 2048 | 3000;

type Props = {
  open: boolean;
  params: StyleParams;
  styleId: string;
  allPalettes: Record<string, Palette>;
  previewInput: ArtworkInput | null;
  artworkLabel: string;
  onClose: () => void;
  onExportPng: (size: number, dpi?: number) => Promise<void>;
  onExportSvg: (size: number) => Promise<void>;
  onExportAnimation: (format: AnimationFormat) => Promise<void>;
  onExportJson: () => Promise<void>;
  onImportComposition: (file: File) => Promise<void>;
  importStatus: CompositionImportStatus;
  onDismissImportStatus: () => void;
  onCopyUrl: () => Promise<boolean>;
  copiedUrl: boolean;
  onShare: () => Promise<void>;
  shareSupported: boolean;
  shareStatus: ShareStatus;
  exportStatus: ExportStatus;
  animationStatus: AnimationExportStatus;
  isExporting: boolean;
  isExportingAnimation: boolean;
  isSharing: boolean;
  animationAvailable: boolean;
  mapDataReady?: boolean;
  capabilities: CapabilityMatrix;
  onCancel: () => void;
  onDismissErrors: () => void;
};

const FORMAT_LABELS: Record<ExportFormat, string> = {
  png: "PNG",
  svg: "SVG",
  animation: "Animation",
};

const PNG_SIZES: { value: ExportSize; dpi?: number }[] = [
  { value: 1024 },
  { value: 2048, dpi: 300 },
  { value: 3000, dpi: 250 },
];

function inches(pixels: number, dpi: number) {
  return Number((pixels / dpi).toFixed(1));
}

const ANIM_FORMATS: { value: AnimationFormat; label: string; desc: string }[] = [
  { value: "gif", label: "GIF", desc: "24 frames · universal short loop" },
  { value: "apng", label: "APNG", desc: "24 frames · high-quality short loop" },
  { value: "webm", label: "WEBM", desc: "Real-time video · keep tab active" },
];

const optionRowClass =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-sm border border-hairline px-3 py-2 press hover:border-hairline-2 peer-checked:border-signal peer-checked:bg-surface-2 peer-focus-visible:ring-2 peer-focus-visible:ring-signal";
const shareButtonClass =
  "flex min-h-11 flex-1 items-center justify-center rounded-sm border border-hairline-2 px-3 text-[13px] text-ink press hover:bg-surface-2 disabled:opacity-50";
const dialogClass =
  "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[48rem] overflow-y-auto rounded-xl border border-hairline-2 bg-surface p-0 text-ink shadow-[0_24px_80px_rgba(0,0,0,0.55)] backdrop:bg-ground/80";

export function ExportDialog(props: Props) {
  const {
    open, params, styleId, allPalettes, previewInput, artworkLabel,
    onClose,
    onExportPng,
    onExportSvg,
    onExportAnimation,
    onExportJson,
    onImportComposition,
    importStatus,
    onDismissImportStatus,
    onCopyUrl,
    copiedUrl,
    onShare,
    shareSupported,
    shareStatus,
    exportStatus,
    animationStatus,
    isExporting,
    isExportingAnimation,
    isSharing,
    animationAvailable,
    mapDataReady = true,
    capabilities,
    onCancel,
    onDismissErrors,
  } = props;
  const proofRef = useRef<HTMLCanvasElement>(null);
  const { aspectRatio } = params;
  const preview = getPreviewDimensions(aspectRatio);
  // Use the settled scene, even if a reveal is still playing on the stage.
  useEffect(() => {
    if (!open || !previewInput) return;
    const ctx = proofRef.current?.getContext("2d");
    if (ctx) renderStyleCanvas(styleId, ctx, previewInput, params, allPalettes, params.transparent);
  }, [open, previewInput, params, allPalettes, styleId]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const groupId = useId();
  const titleId = `${groupId}-title`;
  const [format, setFormat] = useState<ExportFormat>(capabilities.pngExport ? "png" : "svg");
  const [size, setSize] = useState<ExportSize>(2048);
  const [animFormat, setAnimFormat] = useState<AnimationFormat>(
    supportedAnimationFormats(capabilities)[0] ?? "gif",
  );

  const availableFormats: ExportFormat[] = supportedExportFormats(capabilities);
  const availableAnimationFormats = supportedAnimationFormats(capabilities);

  useEffect(() => {
    if (!availableFormats.includes(format)) setFormat(availableFormats[0] ?? "svg");
  }, [availableFormats, format]);

  useEffect(() => {
    if (!availableAnimationFormats.includes(animFormat)) {
      setAnimFormat(availableAnimationFormats[0] ?? "gif");
    }
  }, [animFormat, availableAnimationFormats]);

  const animationBlocked = format === "animation" && !animationAvailable;
  const busy = isExporting || isExportingAnimation || isSharing || importStatus.phase === "reading";
  const exportDisabled = busy || !mapDataReady || animationBlocked || availableFormats.length === 0;

  const handleExport = async () => {
    if (format === "png") {
      await onExportPng(size, PNG_SIZES.find((option) => option.value === size)?.dpi);
    } else if (format === "svg") {
      await onExportSvg(size);
    } else {
      await onExportAnimation(animFormat);
    }
  };

  const requestClose = () => {
    if (!busy) onClose();
  };

  const errorMessage =
    exportStatus.phase === "error"
      ? exportStatus.error.message
      : animationStatus.phase === "error"
        ? animationStatus.error.message
        : null;

  const activeMessage = (() => {
    if (animationStatus.phase === "exporting") return animationStatus.note;
    if (animationStatus.phase === "done" || animationStatus.phase === "cancelled") {
      return animationStatus.message;
    }
    if (exportStatus.phase === "fetching" || exportStatus.phase === "rendering") {
      return exportStatus.note ?? "Rendering export…";
    }
    if (exportStatus.phase === "done" || exportStatus.phase === "cancelled") {
      return exportStatus.message;
    }
    if (shareStatus.phase !== "idle") return shareStatus.message;
    return null;
  })();

  const content: ReactNode = (
    <div className="export-layout">
      <div className="proof">
        {previewInput && (
          <canvas ref={proofRef} width={preview.width} height={preview.height}
            aria-label={artworkLabel} role="img" className={params.transparent ? "transparent-proof" : undefined} />
        )}
      </div>
      <div className="export-options min-w-0 flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between">
          <h2 id={titleId} className="text-xl font-semibold text-ink">
            Export
          </h2>
          <button
            type="button"
            data-modal-initial-focus
            onClick={requestClose}
            disabled={busy}
            aria-label={busy ? "Export in progress; use Cancel first" : "Close export dialog"}
            className="-m-2 flex h-11 w-11 items-center justify-center text-ink-muted press hover:text-ink disabled:opacity-40"
          >
            <Icon name="close" size={22} />
          </button>
        </div>

        <fieldset>
          <legend className="instrument-label mb-2 text-ink-faint">Format</legend>
          <div
            className="grid overflow-hidden rounded-sm border border-hairline"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, availableFormats.length)}, minmax(0, 1fr))` }}
          >
            {availableFormats.map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name={`${groupId}-format`}
                  value={value}
                  checked={format === value}
                  onChange={() => setFormat(value)}
                  disabled={busy}
                  className="peer sr-only"
                />
                <span
                  className={`flex h-11 cursor-pointer items-center justify-center border-b-2 font-mono text-[12px] uppercase tracking-[0.08em] press peer-focus-visible:ring-2 peer-focus-visible:ring-inset peer-focus-visible:ring-signal ${
                    format === value
                      ? "border-signal bg-surface-2 text-ink"
                      : "border-transparent text-ink-muted hover:text-ink"
                  }`}
                >
                  {FORMAT_LABELS[value]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="instrument-label mb-2 text-ink-faint">
            {format === "animation" ? `Encoding · ${preview.width} × ${preview.height} px` : "Size"}
          </legend>
          <div className="flex flex-col gap-2">
            {format === "animation"
              ? ANIM_FORMATS.filter((option) => availableAnimationFormats.includes(option.value)).map(
                  (option) => (
                    <label key={option.value}>
                      <input
                        type="radio"
                        name={`${groupId}-anim`}
                        value={option.value}
                        checked={animFormat === option.value}
                        onChange={() => setAnimFormat(option.value)}
                        disabled={busy}
                        className="peer sr-only"
                      />
                      <span className={optionRowClass}>
                        <span className="w-14 shrink-0 font-mono text-[13px] tabular-nums text-ink">
                          {option.label}
                        </span>
                        <span className="text-[12px] text-ink-muted">{option.desc}</span>
                      </span>
                    </label>
                  ),
                )
              : PNG_SIZES.map((option) => {
                  const { width, height } = getExportDimensions(aspectRatio, option.value);
                  const dpi = format === "png" ? option.dpi : undefined;
                  return (
                    <label key={option.value}>
                      <input
                        type="radio"
                        name={`${groupId}-size`}
                        value={option.value}
                        checked={size === option.value}
                        onChange={() => setSize(option.value)}
                        disabled={busy}
                        className="peer sr-only"
                      />
                      <span className={optionRowClass}>
                        <span className="shrink-0 font-mono text-[13px] text-ink">
                          {width} × {height} px
                        </span>
                        {dpi && <span className="ml-auto text-right text-[12px] text-ink-muted">
                          {inches(width, dpi)} × {inches(height, dpi)} in · {dpi} DPI
                        </span>}
                      </span>
                    </label>
                  );
                })}
          </div>
          {!mapDataReady && <p role="status" className="text-[12px] text-alarm">Map data is incomplete. Load streets, buildings and water before exporting. You can still save or copy the composition.</p>}
          {animationBlocked && (
            <p className="mt-2 text-[12px] leading-snug text-amber">
              Animation is set to none. Choose an animation style in the panel first.
            </p>
          )}
        </fieldset>

        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => void handleExport()}
            disabled={exportDisabled}
            aria-busy={busy}
            className={primaryButtonClass}
          >
            {busy ? <span className="status-live">Working</span> : <><Icon name="export" />Export</>}
          </button>
          {busy && (
            <button
              type="button"
              onClick={onCancel}
              className="instrument-label flex h-10 w-full items-center justify-center rounded-sm border border-hairline-2 text-ink press hover:bg-surface-2"
            >
              Cancel
            </button>
          )}
          {animationStatus.phase === "exporting" && (
            <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-2">
              <div
                className="h-full bg-signal transition-all"
                style={{ width: `${Math.round(animationStatus.progress * 100)}%` }}
              />
            </div>
          )}
          {/* Static export (PNG/SVG) indeterminate progress — the work is
              single-shot (fetch + render), so a shimmering bar communicates
              "working" without a fake percentage. */}
          {(exportStatus.phase === "fetching" || exportStatus.phase === "rendering") && (
            <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-2">
              <div className="strata-shimmer h-full w-1/3 bg-signal" />
            </div>
          )}
          {activeMessage && (
            <p
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className="text-[13px] text-ink-muted [overflow-wrap:anywhere]"
            >
              {activeMessage}
            </p>
          )}
          {errorMessage && (
            <div role="alert" className="flex flex-col gap-2 rounded-sm border border-alarm/40 p-3">
              <p className="text-[12px] leading-snug text-alarm">{errorMessage}</p>
              <button
                type="button"
                onClick={onDismissErrors}
                className="instrument-label flex h-9 w-fit items-center rounded-sm border border-hairline-2 px-3 text-ink-muted press hover:bg-surface-2"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-hairline pt-4">
          <div className="grid grid-cols-2 gap-2">
            {shareSupported && (
              <button
                type="button"
                onClick={() => void onShare()}
                disabled={busy}
                className={shareButtonClass}
              >
                Share…
              </button>
            )}
            <button
              type="button"
              onClick={() => void onCopyUrl()}
              disabled={busy}
              className={`${shareButtonClass} ${shareSupported ? "" : "col-span-2"}`}
            >
              {copiedUrl ? "Copied" : "Copy link"}
            </button>
            <button
              type="button"
              onClick={() => void onExportJson()}
              disabled={busy}
              className={shareButtonClass}
            >
              Save composition
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
              className={shareButtonClass}
            >
              Import composition
            </button>
            <input
              ref={fileInputRef}
              type="file"
              tabIndex={-1}
              aria-label="Import composition file"
              accept="application/json,.json"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void onImportComposition(file);
              }}
            />
          </div>
          {importStatus.phase !== "idle" && importStatus.phase !== "reading" && (
            <div
              role={importStatus.phase === "error" ? "alert" : "status"}
              className={`flex items-start justify-between gap-3 rounded-sm border p-3 ${
                importStatus.phase === "error" ? "border-alarm/40 text-alarm" : "border-ok/40 text-ok"
              }`}
            >
              <p className="text-[12px] leading-snug">{importStatus.message}</p>
              <button
                type="button"
                onClick={onDismissImportStatus}
                aria-label="Dismiss composition import status"
                className="shrink-0 text-ink-muted hover:text-ink"
              >
                ✕
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <ModalSurface
      open={open}
      onClose={onClose}
      closeBlocked={busy}
      supportsNativeDialog={capabilities.dialog}
      ariaLabelledby={titleId}
      className={dialogClass}
    >
      {content}
    </ModalSurface>
  );
}
