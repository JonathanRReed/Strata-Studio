/**
 * Daily Strata editions. The daily piece is numbered by its UTC day, counted
 * from the day the rotation first greeted fresh visits. Nothing is stored:
 * the number is a pure function of the date, on the same UTC day basis as
 * dailyPlace().
 */
import type { GeoBounds, StyleParams } from "../engine/types.ts";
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
 */
const PRESENTATION_KEYS = new Set<keyof StyleParams>([
  "labelStyle",
  "transparent",
  "phase",
  "animationMode",
  "animationSpeed",
]);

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
  if (!geoBoundsEquivalent(current.bounds, daily.bounds)) return false;
  for (const key of Object.keys(daily.params) as (keyof StyleParams)[]) {
    if (PRESENTATION_KEYS.has(key)) continue;
    if (current.params[key] !== daily.params[key]) return false;
  }
  return true;
}
