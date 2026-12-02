/**
 * Daily Strata editions. The daily piece is numbered by its UTC day, counted
 * from the day the rotation first greeted fresh visits. Nothing is stored:
 * the number is a pure function of the date, on the same UTC day basis as
 * dailyPlace().
 */
import { useCallback, useState } from "react";
import type { AnimationMode, GeoBounds, StyleParams } from "../engine/types.ts";
import { geoBoundsEquivalent } from "./stateSafety.ts";

const DAY_MS = 86_400_000;

/**
 * Edition Nº 1. Commit d6366b9 ("Zero-friction flow, poster title blocks,
 * print-grade PNG") made fresh visits open on dailyPlace(); it landed at
 * 2026-07-11 01:30 UTC.
 */
export const DAILY_STRATA_FIRST_DAY_UTC = Date.UTC(2026, 6, 11);

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** Whole UTC days since the Unix epoch (the dailyPlace() basis). */
export function utcDayIndex(date: Date): number {
  return Math.floor(date.getTime() / DAY_MS);
}

/** Edition number for a date; null before the rotation existed. */
export function dailyEditionNumber(date: Date): number | null {
  const number = utcDayIndex(date) - utcDayIndex(new Date(DAILY_STRATA_FIRST_DAY_UTC)) + 1;
  return Number.isFinite(number) && number >= 1 ? number : null;
}

/** "DAILY STRATA · 02 DEC 2026 · Nº 145", or null before edition 1. */
export function dailyEditionLine(date: Date): string | null {
  const number = dailyEditionNumber(date);
  if (number === null) return null;
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `DAILY STRATA · ${day} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} · Nº ${number}`;
}

/**
 * Params that only change how the piece is presented or exported, not the
 * piece itself: the label treatment, transparency, and animation playback.
 * The animation mode is checked separately: some modes redraw the piece.
 */
const PRESENTATION_KEYS = new Set<keyof StyleParams>([
  "labelStyle",
  "transparent",
  "phase",
  "animationMode",
  "animationSpeed",
]);

/**
 * Drift regenerates the strata on every frame and parallax moves them, so the
 * frames are no longer the edition. Draw reveals the same lines.
 */
const GEOMETRY_ANIMATIONS = new Set<AnimationMode>(["drift", "parallax"]);

export type DailyPiece = {
  placeId: string | null;
  bounds: GeoBounds;
  styleId: string;
  params: StyleParams;
};

/**
 * True while the composition is still the untouched daily piece: same place,
 * same framing and same style. Any change to those makes it the visitor's own
 * piece. Presentation choices (label treatment, transparency, animation) do
 * not.
 */
export function isUntouchedDailyPiece(current: DailyPiece, daily: DailyPiece): boolean {
  if (current.placeId !== daily.placeId || current.styleId !== daily.styleId) return false;
  if (GEOMETRY_ANIMATIONS.has(current.params.animationMode)) return false;
  if (!geoBoundsEquivalent(current.bounds, daily.bounds)) return false;
  for (const key of Object.keys(daily.params) as (keyof StyleParams)[]) {
    if (PRESENTATION_KEYS.has(key)) continue;
    if (current.params[key] !== daily.params[key]) return false;
  }
  return true;
}

/**
 * Where the session's edition stands. "boot" is the piece exactly as the app
 * opened it; "bumped" is that piece after the app's own influence bump (map
 * features arriving), and from then on only that state is the edition;
 * "ended" is for good.
 */
export type EditionStage = "boot" | "bumped" | "ended";

/**
 * The next stage for the composition on screen. `bumped` is the boot piece
 * with the automatic influence bump applied, or null when that style gets no
 * bump. Once the app has bumped the piece, the unbumped boot state is a
 * visitor's edit (re-applying the preset produces it), not the edition.
 */
export function nextEditionStage(
  stage: EditionStage,
  current: DailyPiece,
  daily: DailyPiece,
  bumped: DailyPiece | null,
): EditionStage {
  const isBumped = !!bumped && isUntouchedDailyPiece(current, bumped);
  if (stage === "boot") {
    if (isUntouchedDailyPiece(current, daily)) return "boot";
    return isBumped ? "bumped" : "ended";
  }
  if (stage === "bumped") return isBumped ? "bumped" : "ended";
  return "ended";
}

/**
 * The edition for this session: live while the composition is exactly the
 * state the app produced on the daily boot, and ended for good once it is
 * not. Restoring a value or picking today's place again does not bring it
 * back. `end` is for visitor actions that can land on the same state, such as
 * applying a preset: anything the visitor applies makes the piece theirs.
 */
export function useDailyEdition(
  daily: DailyPiece | null,
  bumped: DailyPiece | null,
  current: DailyPiece,
): { live: boolean; end: () => void } {
  const [stage, setStage] = useState<EditionStage>(daily ? "boot" : "ended");
  const next = daily ? nextEditionStage(stage, current, daily, bumped) : "ended";
  // Derived during render (React's "store information from previous renders"
  // pattern), so the latch holds from the very render that touched it.
  if (next !== stage) setStage(next);
  const end = useCallback(() => setStage("ended"), []);
  return { live: next !== "ended", end };
}
