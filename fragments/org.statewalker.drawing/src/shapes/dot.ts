/** How large a point of a file of shapes is shown, across, in pixels, at `zoom` pixels in a unit: the
 * farther away, the smaller, as there are more of them. */
export const dotAt = (zoom: number) => Math.round(DOT * Math.min(1, Math.max(0.4, zoom ** 0.25)));
export const DOT = 10;
