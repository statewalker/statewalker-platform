// The boxes a person draws over an image, which is as large as their parent.

import { type PointerEvent, useState } from "react";

/** In the image's own pixels, from its upper left corner, as it is shown. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}
/** Less is a click, in pixels of the screen. */
const SMALL = 4;
const LOOK = "absolute border-2 border-red-600 bg-black/40";

const between = (from: { x: number; y: number }, to: { x: number; y: number }): Box => ({
  left: Math.min(from.x, to.x),
  top: Math.min(from.y, to.y),
  width: Math.abs(from.x - to.x),
  height: Math.abs(from.y - to.y),
});
const percent = (part: number, whole: number) => `${(100 * part) / whole}%`;

/** `wide`, `high`: how large the image is itself. */
export function Boxes(p: {
  areas: Box[];
  wide: number;
  high: number;
  onChange(areas: Box[]): void;
}) {
  const [from, setFrom] = useState<{ x: number; y: number }>();
  const [box, setBox] = useState<Box>();
  const { wide, high } = p;
  /** Where the pointer is, in the image's pixels, and within its edges. */
  const at = ({ clientX, clientY, currentTarget }: PointerEvent) => {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    const [x, y] = [(clientX - left) / width, (clientY - top) / height];
    return {
      x: Math.round(Math.min(1, Math.max(0, x)) * wide),
      y: Math.round(Math.min(1, Math.max(0, y)) * high),
    };
  };
  const placed = (its: Box) => ({
    left: percent(its.left, wide),
    top: percent(its.top, high),
    width: percent(its.width, wide),
    height: percent(its.height, high),
  });
  return (
    <>
      <div
        data-marking=""
        className="absolute inset-0 cursor-crosshair touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setFrom(at(e));
        }}
        onPointerMove={(e) => {
          if (from) setBox(between(from, at(e)));
        }}
        onPointerCancel={() => {
          setFrom(undefined);
          setBox(undefined);
        }}
        onPointerUp={({ currentTarget }) => {
          const scale = currentTarget.clientWidth / wide;
          if (box && Math.min(box.width, box.height) * scale > SMALL) p.onChange([...p.areas, box]);
          setFrom(undefined);
          setBox(undefined);
        }}
      >
        {box ? <div className={`pointer-events-none ${LOOK}`} style={placed(box)} /> : null}
      </div>
      {p.areas.map((area) => (
        <button
          key={`${area.left} ${area.top} ${area.width} ${area.height}`}
          type="button"
          aria-label={`${area.left}, ${area.top}`}
          className={`cursor-pointer ${LOOK}`}
          style={placed(area)}
          onClick={() => p.onChange(p.areas.filter((its) => its !== area))}
        />
      ))}
    </>
  );
}
