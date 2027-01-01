// SVG files as the drawing fragment (org.statewalker.drawing) opens and changes them.

import type { DrawingFormatApi } from "@statewalker/fragment.drawing/api";
import { type Known, readObjects } from "./objects.js";
import { EMPTY } from "./shapes.js";
import { writeObjects } from "./written.js";

const knownOf = (said = ""): Partial<Known> => (said ? JSON.parse(said) : {});

/** A file with nothing in it is a drawing with nothing on it. */
const filled = (text: string) => (text.trim() ? text : EMPTY);

export const svgFormat: DrawingFormatApi = {
  extension: ".svg",
  empty: EMPTY,
  read(text, help, said) {
    const known = knownOf(said);
    const its = readObjects(filled(text), help, known);
    if (!("parts" in its)) return its;
    const { objects, names, page } = its;
    return {
      objects,
      ...(page && { page }),
      known: JSON.stringify({ names: names.filter(Boolean), gone: known.gone ?? [] }),
    };
  },
  write: (text, said, objects, draft) => writeObjects(filled(text), knownOf(said), objects, draft),
};
