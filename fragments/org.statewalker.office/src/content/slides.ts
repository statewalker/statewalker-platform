// The slides of a presentation, whatever its format, as sections.

import { MAX_TITLE, type SectionSource, sectionKeys } from "@statewalker/system.files/content";
import { type Item, type Paragraph, sectionOf, textOf } from "./model.js";

export interface Slide {
  title: Paragraph[];
  items: Item[];
  notes: Item[];
}

export function slideSections(slides: readonly Slide[]): SectionSource[] {
  const nextKey = sectionKeys();
  return slides.map(({ title, items, notes }, i) => {
    const words = title.map(textOf).join(" ");
    const name = words.slice(0, MAX_TITLE) || String(i + 1);
    return sectionOf({ key: nextKey(name), title: name, level: 1, place: { slide: i + 1 } }, [
      { spans: [{ text: words || name }], heading: 1 },
      ...items,
      ...notes.map((note) => ("spans" in note ? { ...note, quote: true } : note)),
    ]);
  });
}
