// The note's properties as the page's Properties panel has them (core.sdk/client's
// `DocumentProperties`): the same lines as above its text (./properties-view.tsx).

import type { DocumentProperties, EditorTool } from "@statewalker/core.sdk/client";
import {
  type Entry,
  itemOf,
  newProperty,
  readProperties,
  type Value,
  withValue,
  writeProperties,
} from "./properties.js";

/** The properties in `markdown`, a note's front matter, which `onChange` hears of anew; undefined
 * for one that is no list of names. Nobody changes them while it is only read. */
export function pageProperties(
  markdown: string,
  reading: boolean,
  onChange: (markdown: string) => void,
): DocumentProperties | undefined {
  const entries = markdown ? readProperties(markdown) : [];
  if (!entries) return undefined;
  const put = (entry: Entry, value: Value) =>
    onChange(writeProperties(entries.map((e) => (e === entry ? withValue(entry, value) : e))));
  const fields = entries.flatMap((entry): EditorTool[] => {
    const { key, value } = entry;
    if (key === undefined || !value) return [];
    const field = { id: key, label: key, enabled: !reading };
    switch (value.kind) {
      case "check":
        return [
          { ...field, pressed: value.on, run: () => put(entry, { kind: "check", on: !value.on }) },
        ];
      case "list": {
        const set = (words: readonly string[]) =>
          put(entry, {
            ...value,
            // an item that stays is spelled as it was
            items: words.map((w) => value.items.find((item) => item.text === w) ?? itemOf(w)),
          });
        return [{ ...field, value: { type: "list", is: value.items.map((i) => i.text), set } }];
      }
      case "text": {
        const set = (text: string) => put(entry, { ...value, text });
        return [{ ...field, value: { type: "text", is: value.text, set } }];
      }
      // YAML of more than a line: changed above the text
      default:
        return [{ ...field, value: { type: "text", is: value.yaml.trim() } }];
    }
  });
  if (reading) return { fields };
  return {
    fields,
    remove: (id) => onChange(writeProperties(entries.filter((e) => e.key !== id))),
    add(name) {
      if (!entries.some((e) => e.key === name))
        onChange(writeProperties([...entries, newProperty(name)]));
    },
  };
}
