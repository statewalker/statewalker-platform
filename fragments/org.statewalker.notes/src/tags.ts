// The tags of the notes: a step of the build fragment's chain keeps those of each Markdown file as
// they are written (`TagsRow`). They are gathered when someone asks, from the files they may read.

import { type Ctx, provide } from "@statewalker/core.sdk";
import { CONTENT, Step } from "@statewalker/fragment.build/api";
import { isNote } from "@statewalker/system.files/addresses";
import { ID, type LinkPlace, type NoteTag } from "./api.js";
import { excerpt, placeOf, readRows, uriOf } from "./links.js";
import { tagsIn } from "./markdown-tags.js";

/** The step, and the collection it writes: one row per note that has tags, keyed by its path. */
export const TAGS_STEP = `${ID}/tags`;
const TAGS = "note-tags";

/** The most tags kept of a note, and letters: every note's are in memory at once when asked for. */
const MAX_ROW = 500;
const MAX_KEPT = 50_000;
/** The most tags and notes answered. */
const MAX_TAGS = 2000;
const MAX_PLACES = 200;

type TagsRow = {
  /** One for each tag on a line. */
  tags: { tag: string; line: number; text: string }[];
  /** It has others, which are not kept. */
  more?: true;
};

export const tagsStep = provide(Step, {
  level: "workspace",
  create: () => ({
    id: TAGS_STEP,
    version: "1",
    builders: ({ sections }) => [
      {
        id: TAGS_STEP,
        inputs: [CONTENT],
        outputs: [TAGS],
        async run(ctx) {
          const path = String(ctx.key);
          await ctx.get(CONTENT, path);
          if (!isNote(path)) return;
          const row: TagsRow = { tags: [] };
          let kept = 0;
          let last = 0;
          const onLine = new Set<string>();
          // the first section holds the properties at the note's top
          reading: for (const { markdown, place } of (await sections(path)) ?? [])
            for (const { tag, line: i, at, text: whole } of tagsIn(markdown)) {
              const line = (place.startLine ?? 1) + i;
              if (line !== last) onLine.clear();
              last = line;
              if (onLine.has(tag.toLowerCase())) continue;
              onLine.add(tag.toLowerCase());
              const text = excerpt(whole, at);
              kept += tag.length + text.length;
              if (row.tags.length >= MAX_ROW || kept > MAX_KEPT) {
                row.more = true;
                break reading;
              }
              row.tags.push({ tag, line, text });
            }
          if (row.tags.length || row.more) ctx.emit(TAGS, path, row);
        },
      },
    ],
  }),
});

const byPath = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0);

async function rowsAt(ctx: Ctx, uri: string) {
  const place = await placeOf(ctx.workspace, uri);
  const { rows } = await readRows<TagsRow>(ctx, [place], TAGS_STEP, TAGS);
  return { root: place.root, rows: [...rows].sort(byPath) };
}

/** The tags of the project that `uri` is in, each with the wider ones it is under. `#Roof` and
 * `#roof` are one, written as it is first. */
export async function tagsOf(ctx: Ctx, uri: string) {
  const { rows } = await rowsAt(ctx, uri);
  const found = new Map<string, NoteTag>();
  let more = false;
  for (const [, row] of rows) {
    if (row.more) more = true;
    const its = new Set<string>();
    for (const { tag } of row.tags)
      for (let end = tag.indexOf("/"); ; end = tag.indexOf("/", end + 1)) {
        const wide = end < 0 ? tag : tag.slice(0, end);
        const key = wide.toLowerCase();
        if (!its.has(key)) {
          its.add(key);
          const known = found.get(key);
          if (known) known.notes++;
          else if (found.size < MAX_TAGS) found.set(key, { tag: wide, notes: 1 });
          else more = true;
        }
        if (end < 0) break;
      }
  }
  const tags = [...found].sort(byPath).map(([, tag]) => tag);
  return { tags, more };
}

/** Where the notes of that project have `tag` itself. */
export async function taggedWith(ctx: Ctx, uri: string, tag: string) {
  const { root, rows } = await rowsAt(ctx, uri);
  const key = tag.replace(/^#/, "").toLowerCase();
  const places: LinkPlace[] = [];
  let more = false;
  for (const [path, row] of rows) {
    if (row.more) more = true;
    for (const { tag: its, line, text } of row.tags) {
      if (its.toLowerCase() !== key) continue;
      if (places.length >= MAX_PLACES) return { places, more: true };
      places.push({ uri: uriOf(root, path), line, text });
    }
  }
  return { places, more };
}
