import { getStyle } from "../studios/registry.ts";
import { applyPreset, presets, type Preset } from "../presets/stylePresets.ts";
import type { CuratedPlace } from "../data/places.ts";
import type { StyleParams } from "../engine/types.ts";

/**
 * The params a fresh visit opens the Daily Strata piece with: the place's
 * preset over its style's defaults, set as a finished poster (the visitor
 * can switch the label back to plain). Null when the preset is unknown.
 */
export function dailyBootParams(place: CuratedPlace): { preset: Preset; params: StyleParams } | null {
  const presetId = place.daily?.presetId ?? place.presetId;
  const preset = presets.find((p) => p.id === presetId);
  if (!preset) return null;
  return {
    preset,
    params: { ...applyPreset(preset, getStyle(preset.styleId).defaultParams), labelStyle: "poster" },
  };
}
