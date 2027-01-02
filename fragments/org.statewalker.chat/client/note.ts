// An answer as it is kept as a note: beside its links, the sources they lead to, numbered, each with
// the words of its section that the answer rests on (statewalker-platform#1167).

import { GetBlock } from "@statewalker/fragment.search/api";
import { nearest } from "@statewalker/fragment.search/nearest";

/** A Markdown link to a section of a document: its name, its address, its section. */
const SOURCE = /(?<!!)\[((?:\\.|[^\]\\])+)\]\((resource:\/\/[^)\s#]+)#([^)\s]+)\)/g;

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};
/** What the answer says up to the link at `end`: its sentence. */
const saidBefore = (text: string, end: number) =>
  text
    .slice(0, end)
    .replace(SOURCE, " ")
    .trimEnd()
    .slice(0, -1)
    .split(/(?<=[.!?])\s+|\n/)
    .at(-1) ?? "";
/** Words of a document among the note's Markdown: as they stand there. */
const plain = (words: string) => words.replace(/\s+/g, " ").replace(/[\\`*_[\]<>#|]/g, "\\$&");

/** The note of an answer. A source that the person may not read any more, or that is gone, has its
 * link and no words. */
export async function noteOf(
  text: string,
  run: (command: string, args: object) => Promise<unknown>,
  title: string,
): Promise<string> {
  const sources = new Map<string, { name: string; uri: string; key: string; said: string }>();
  for (const link of text.matchAll(SOURCE)) {
    const [, name = "", uri = "", section = ""] = link;
    const address = `${uri}#${section}`;
    const said = `${sources.get(address)?.said ?? ""} ${saidBefore(text, link.index)}`;
    sources.set(address, { name, uri, key: decoded(section), said });
  }
  if (!sources.size) return text;
  const lines = await Promise.all(
    [...sources].map(async ([address, { name, uri, key, said }], i) => {
      const { block } = (await run(GetBlock.id, { uri, key }).catch(() => ({}))) as {
        block?: { text: string };
      };
      const words = block && nearest(block.text, said);
      return `${i + 1}. [${name}](${address})${words ? `: “${plain(words)}”` : ""}`;
    }),
  );
  return `${text.trimEnd()}\n\n**${title}**\n\n${lines.join("\n")}\n`;
}
