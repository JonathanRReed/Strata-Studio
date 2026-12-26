import { useCallback, useMemo, useState } from "react";
import type { Palette } from "../engine/types.ts";
import { palettes, paletteNames } from "../presets/palettes.ts";
import {
  loadCustomPalettes,
  updateCustomPalette,
  type CustomPaletteEntry,
} from "../presets/customPalettes.ts";

/** Built-in palettes merged with localStorage-persisted and shared custom palettes. */
export function usePalettes(initialPalette?: { id: string; entry: CustomPaletteEntry } | null) {
  const [customPalettes, setCustomPalettes] = useState<Record<string, CustomPaletteEntry>>(() => {
    if (!initialPalette) return loadCustomPalettes();
    const { id, entry } = initialPalette;
    return updateCustomPalette(id, entry) ?? { ...loadCustomPalettes(), [id]: entry };
  });

  const allPalettes = useMemo<Record<string, Palette>>(
    () => ({
      ...palettes,
      ...Object.fromEntries(Object.entries(customPalettes).map(([id, v]) => [id, v.palette])),
    }),
    [customPalettes],
  );

  const allPaletteNames = useMemo<Record<string, string>>(
    () => ({
      ...paletteNames,
      ...Object.fromEntries(Object.entries(customPalettes).map(([id, v]) => [id, v.name])),
    }),
    [customPalettes],
  );

  const changePalette = useCallback((id: string, entry: CustomPaletteEntry | null) => {
    const saved = updateCustomPalette(id, entry);
    if (saved) {
      setCustomPalettes(saved);
      return;
    }
    console.warn("Failed to update custom palettes in localStorage.");
    setCustomPalettes((prev) => {
      const next = { ...prev };
      if (entry) next[id] = entry;
      else delete next[id];
      return next;
    });
  }, []);

  const savePalette = useCallback((id: string, name: string, palette: Palette) => {
    changePalette(id, { name, palette });
  }, [changePalette]);

  const deletePalette = useCallback((id: string) => {
    changePalette(id, null);
  }, [changePalette]);

  return {
    allPalettes,
    allPaletteNames,
    customPalettes,
    savePalette,
    installPalette: changePalette,
    deletePalette,
  };
}
