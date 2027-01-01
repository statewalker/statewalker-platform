// Files of other fragments (`DrawingFormats`, api.ts), such as SVG ones: their fragments read them as
// objects, and write what differs into their text again. Both are done in the runtime half; the
// server part holds the objects, as it does a drawing's.

import type { Workspace } from "@statewalker/core.sdk";
import {
  type DrawingFormatApi,
  DrawingFormats,
  type FormatDraft,
  type FormatHelp,
  type FormatObject,
} from "./api.js";
import { weightOf, widthOf } from "./model/letters.js";
import { type Node, Scene } from "./model/scene.js";
import { markupOf } from "./model/svg.js";

/** The format of `file`; undefined when no fragment says that it is one of its. */
export const formatOf = (workspace: Workspace, file: string): DrawingFormatApi | undefined =>
  workspace.registry
    .match(workspace, DrawingFormats.id)
    .map((provider) => provider.create(workspace) as DrawingFormatApi)
    .find(({ extension }) => file.toLowerCase().endsWith(extension));

export const help: FormatHelp = {
  widthOf: (text, size, weight) => widthOf(text, size, weightOf(weight)),
};

/** Tells a text from another. */
export async function digestOf(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** `objects`: all of the drawing. */
export function draftOf(objects: readonly FormatObject[]): FormatDraft {
  let scene: Scene | undefined;
  return {
    ...help,
    markup(id) {
      scene ??= new Scene(objects.map((object) => ({ ...object, order: "" }) as Node));
      const node = scene.get(id);
      return node ? markupOf(scene, node) : "";
    },
  };
}
