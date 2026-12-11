/**
 * Animation engine for Strata Studio.
 *
 * Supports three animation styles:
 * - drift: Re-renders frames with a time-varying noise phase, creating organic drift
 * - draw: Stroke-dash reveal animation (lines draw themselves in, then loop)
 * - parallax: Depth-based layer separation with different scroll speeds
 *
 * The drift mode works by modifying params.phase before each frame render,
 * which styles can use to offset their noise sampling.
 *
 * The draw and parallax modes work as post-processing on the canvas after
 * a normal render, using stroke-dash and transform techniques.
 */

import type { StyleParams, AnimationMode } from "./types.ts";
import type { Scene, Stroke, ScenePoint } from "./scene.ts";

export const DEFAULT_FRAMES = 24;
export const DEFAULT_FPS = 24;

/** Quantize cumulative timestamps, so rounding does not drift once per frame. */
export function frameDelayMs(frame: number, fps: number, quantumMs = 1): number {
  const before = Math.round(frame * 1000 / fps / quantumMs);
  const after = Math.round((frame + 1) * 1000 / fps / quantumMs);
  return (after - before) * quantumMs;
}

/** Returns the phase value (0–1) for a given frame in the loop. */
export function framePhase(frame: number, totalFrames: number): number {
  if (totalFrames <= 0) return 0;
  return (frame / totalFrames) % 1;
}

/**
 * For drift animation: returns params with the phase set for this frame.
 * Styles that use createAnimatedNoise will pick up the phase automatically.
 * Styles that don't will render identically each frame (no drift).
 */
export function paramsForFrame(params: StyleParams, frame: number, totalFrames: number): StyleParams {
  return { ...params, phase: framePhase(frame, totalFrames) };
}

/**
 * Splits draw progress into the count of fully completed prefix strokes and
 * any partially revealed frontier strokes, matching `sceneWithDrawProgress`.
 */
export function drawProgressSplit(
  scene: Scene,
  progress: number,
): { completedCount: number; partialStrokes: Stroke[] } {
  const strokes = scene.strokes;
  const totalStrokes = strokes.length;
  if (totalStrokes === 0 || progress <= 0) {
    return { completedCount: 0, partialStrokes: [] };
  }

  const stagger = 0.7;
  const perStroke = stagger / totalStrokes;
  const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

  let completedCount = Math.max(0, Math.min(totalStrokes, Math.floor(progress / perStroke)));
  // Adjust for floating-point boundary agreement with (progress - i/N*stagger)/perStroke >= 1.
  while (
    completedCount > 0 &&
    (progress - ((completedCount - 1) / totalStrokes) * stagger) / perStroke < 1
  ) {
    completedCount--;
  }
  while (
    completedCount < totalStrokes &&
    (progress - (completedCount / totalStrokes) * stagger) / perStroke >= 1
  ) {
    completedCount++;
  }

  const partialStrokes: Stroke[] = [];
  for (let i = completedCount; i < totalStrokes; i++) {
    const strokeStart = (i / totalStrokes) * stagger;
    const strokeProgress = (progress - strokeStart) / perStroke;
    if (strokeProgress <= 0) break;
    const clamped = Math.min(1, strokeProgress);
    const eased = easeOut(clamped);
    const stroke = strokes[i];
    if (stroke.fill) {
      partialStrokes.push({ ...stroke, opacity: (stroke.opacity ?? 1) * eased });
      continue;
    }
    const points =
      stroke.closed && stroke.points.length > 1
        ? [...stroke.points, stroke.points[0]]
        : stroke.points;
    let total = 0;
    for (let j = 1; j < points.length; j++) {
      total += Math.hypot(points[j].x - points[j - 1].x, points[j].y - points[j - 1].y);
    }
    if (!(total > 0) || !Number.isFinite(total)) continue;
    let remaining = total * eased;
    const revealed: ScenePoint[] = [points[0]];
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1], b = points[j];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length <= remaining) {
        revealed.push(b);
        remaining -= length;
      } else {
        const t = remaining / length;
        revealed.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        break;
      }
    }
    partialStrokes.push({ ...stroke, points: revealed, closed: false });
  }
  return { completedCount, partialStrokes };
}

/**
 * For draw-in animation: returns a scene with stroke-dash progress applied.
 * Each stroke is progressively revealed based on the current frame.
 * Strokes are ordered by their position in the scene (top to bottom, then order).
 */
export function sceneWithDrawProgress(scene: Scene, progress: number): Scene {
  if (scene.strokes.length === 0) return scene;
  const { completedCount, partialStrokes } = drawProgressSplit(scene, progress);
  if (completedCount === scene.strokes.length && partialStrokes.length === 0) {
    return { strokes: [...scene.strokes] };
  }
  const visibleStrokes = scene.strokes.slice(0, completedCount);
  if (partialStrokes.length > 0) visibleStrokes.push(...partialStrokes);
  return { strokes: visibleStrokes };
}

/**
 * For parallax animation: returns a scene with strokes offset by depth.
 * Strokes are grouped into depth layers based on their vertical position
 * (higher = farther back = slower movement). Each layer gets a different
 * horizontal/vertical offset based on the phase.
 */
export function sceneWithParallax(scene: Scene, phase: number, width: number, height: number): Scene {
  const srcStrokes = scene.strokes;
  if (srcStrokes.length === 0) return scene;
  if (height <= 0) return scene;

  const angle = phase * Math.PI * 2;
  const waveX = Math.sin(angle) * width * 0.02;
  const waveY = Math.cos(angle) * height * 0.012;
  const invHeight = 1 / height;

  // Compute the vertical center of each stroke to determine its depth layer
  const strokes = new Array<Stroke>(srcStrokes.length);
  for (let s = 0; s < srcStrokes.length; s++) {
    const stroke = srcStrokes[s];
    const pts = stroke.points;
    const len = pts.length;
    if (len === 0) {
      strokes[s] = stroke;
      continue;
    }
    let avgY = 0;
    for (let i = 0; i < len; i++) avgY += pts[i].y;
    avgY /= len;
    // Normalize depth: 0 = top (far), 1 = bottom (near)
    const depth = avgY * invHeight;
    // Parallax offset: far layers move less, near layers move more.
    // The motion uses a sinusoidal curve for smooth looping, with a slight
    // ease applied via the squared depth so near layers accelerate more —
    // mimicking how closer objects appear to move faster under perspective.
    const depthEase = depth * depth; // quadratic depth weighting
    const offsetX = waveX * depthEase;
    const offsetY = waveY * depthEase;
    // Atmospheric perspective: far layers fade slightly toward transparent,
    // giving the parallax depth cue a tonal dimension, not just positional.
    const opacity = stroke.opacity ?? 1;
    const depthOpacity = opacity * (0.7 + depth * 0.3);
    const shifted = new Array<ScenePoint>(len);
    for (let i = 0; i < len; i++) {
      const p = pts[i];
      shifted[i] = { x: p.x + offsetX, y: p.y + offsetY };
    }
    strokes[s] = {
      ...stroke,
      points: shifted,
      opacity: stroke.opacity !== undefined || depthOpacity < 1 ? depthOpacity : undefined,
    };
  }

  return { strokes };
}

/**
 * Applies the appropriate animation transform to a scene based on the mode.
 * For drift, this is a no-op (the phase is injected into params before generation).
 * For draw and parallax, this post-processes the scene.
 */
export function animateScene(
  scene: Scene,
  params: StyleParams,
  frame: number,
  totalFrames: number,
  width: number,
  height: number,
): Scene {
  if (totalFrames <= 0) return scene;
  const progress = framePhase(frame, totalFrames);
  switch (params.animationMode) {
    case "draw":
      return sceneWithDrawProgress(scene, progress);
    case "parallax":
      return sceneWithParallax(scene, progress, width, height);
    case "drift":
    case "none":
    default:
      return scene;
  }
}

export function needsRegeneration(mode: AnimationMode): boolean {
  return mode === "drift";
}

export function needsPostProcess(mode: AnimationMode): boolean {
  return mode === "draw" || mode === "parallax";
}
