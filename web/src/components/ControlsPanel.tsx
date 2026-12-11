import type { Palette, StyleParams, ElevationGrid } from "../engine/types.ts";
import type { Preset } from "../presets/stylePresets.ts";
import { getStyle } from "../studios/registry.ts";
import {
  AnimationSection,
  CompositionSection,
  DataSection,
  FeaturesSection,
  PresetsSection,
  SeedPaletteSection,
  StudioSwitcher,
  StyleSection,
  TerrainSection,
} from "./controls/sections.tsx";
import { buildControlSet } from "./controls/controlSet.ts";

export type ControlsPanelProps = {
  params: StyleParams;
  styleId: string;
  onChange: (params: StyleParams) => void;
  onStyleChange: (styleId: string) => void;
  onApplyPreset: (preset: Preset) => void;
  onFetchFeatures: (isRetry?: boolean) => void;
  isFeatureLoading: boolean;
  featureInfo: string | null;
  featureError?: string | null;
  hasFeatures: boolean;
  osmAreaHint?: string | null;
  terrainGrid: ElevationGrid | null;
  allPalettes: Record<string, Palette>;
  allPaletteNames: Record<string, string>;
  onSavePalette: (id: string, name: string, palette: Palette) => void;
  onDeletePalette: (id: string) => void;
  isAnimating: boolean;
  onToggleAnimation: () => void;
  backgroundInert?: boolean;
};

export function ControlsPanel({
  params,
  styleId,
  onChange,
  onStyleChange,
  onApplyPreset,
  onFetchFeatures,
  isFeatureLoading,
  featureInfo,
  featureError,
  hasFeatures,
  osmAreaHint,
  terrainGrid,
  allPalettes,
  allPaletteNames,
  onSavePalette,
  onDeletePalette,
  isAnimating,
  onToggleAnimation,
  backgroundInert = false,
}: ControlsPanelProps) {
  const update = (patch: Partial<StyleParams>) => {
    onChange({ ...params, ...patch });
  };

  const activeStyle = getStyle(styleId);
  const studio = activeStyle.studio;
  const controls = buildControlSet(activeStyle.controls);

  return (
    <aside
      id="controls-panel"
      inert={backgroundInert ? true : undefined}
      className="controls-panel"
    >
      <StudioSwitcher studio={studio} onStyleChange={onStyleChange} />
      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        <StyleSection
          studio={studio}
          styleId={styleId}
          palette={params.palette}
          selectedPalette={allPalettes[params.palette]}
          onPaletteChange={(palette) => update({ palette })}
          onStyleChange={onStyleChange}
          terrainGrid={terrainGrid}
        />
        <PresetsSection studio={studio} onApplyPreset={onApplyPreset} terrainGrid={terrainGrid} />
        <CompositionSection params={params} controls={controls} update={update} />
        <SeedPaletteSection
          params={params}
          update={update}
          allPalettes={allPalettes}
          allPaletteNames={allPaletteNames}
          onSavePalette={onSavePalette}
          onDeletePalette={onDeletePalette}
        />
        <TerrainSection params={params} controls={controls} update={update} />
        <FeaturesSection
          params={params}
          controls={controls}
          update={update}
          onFetchFeatures={onFetchFeatures}
          isFeatureLoading={isFeatureLoading}
          featureInfo={featureInfo}
          featureError={featureError}
          hasFeatures={hasFeatures}
          osmAreaHint={osmAreaHint}
        />
        <AnimationSection
          params={params}
          update={update}
          isAnimating={isAnimating}
          onToggleAnimation={onToggleAnimation}
        />
        <DataSection />
      </div>
    </aside>
  );
}
