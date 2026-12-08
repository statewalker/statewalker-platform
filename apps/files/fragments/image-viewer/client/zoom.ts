// The image viewer's zoom arithmetic. Pure (tested in Node).

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** "fit" follows the panel's size; a number is a fixed scale (1 is actual size). */
export type Zoom = "fit" | number;

/** Preset scales the zoom buttons and keys step through. */
export const ZOOM_LEVELS = [
  0.05, 0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 16,
];

export const MIN_ZOOM = ZOOM_LEVELS[0] ?? 0.05;
export const MAX_ZOOM = ZOOM_LEVELS[ZOOM_LEVELS.length - 1] ?? 16;

/** The scale that fits `image` inside `box`; never above 1 (small images stay actual size). */
export function fitScale(image: Size, box: Size): number {
  if (image.width <= 0 || image.height <= 0 || box.width <= 0 || box.height <= 0) return 1;
  return Math.min(1, box.width / image.width, box.height / image.height);
}

/** The scale `zoom` means for `image` in `box`. */
export function scaleOf(zoom: Zoom, image: Size, box: Size): number {
  return zoom === "fit" ? fitScale(image, box) : zoom;
}

/**
 * The next preset above (`1`) or below (`-1`) `current`; past the last preset in that direction,
 * `current` itself (it never steps backwards).
 */
export function stepZoom(current: number, direction: 1 | -1): number {
  const levels = direction > 0 ? ZOOM_LEVELS : [...ZOOM_LEVELS].reverse();
  const next = levels.find((z) => (direction > 0 ? z > current + 1e-9 : z < current - 1e-9));
  return next ?? current;
}

/** The scale after a wheel step of `deltaY` (ctrl+wheel, pinch): smooth, clamped to the presets' range. */
export function wheelZoom(current: number, deltaY: number): number {
  const next = current * Math.exp(-deltaY * 0.002);
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
}

export function formatZoom(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
