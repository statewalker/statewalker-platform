// Words quoted from files, given as data: whether each file holds them, and whether all who may
// read a place may read the file. What a text cites is checked here before it is kept where others
// read it: a page of a site, a report.

import { Access, plainUri, type Workspace } from "@statewalker/core.sdk";
import { type DocumentPiece, Products, SPLIT } from "@statewalker/fragment.build/api";
import { addressOf, projectOf } from "./corpus.js";
import type { Fact } from "./page.js";
import { hashOf, holds, plain } from "./words.js";

/** Writes a text with its numbered citations of the facts checked. */
export { renderGiven } from "./page.js";

/** Exact words of a file; `section` names the one they stand in, where it is known. */
export interface Quoted {
  uri: string;
  section?: string;
  words: string;
}

/** Why words are not taken: the file is none of the project (or none the caller sees), it does not
 * hold them, or someone who may read the place may not read the file. */
export type QuoteProblem = "not-a-source" | "not-held" | "not-for-all";

/** Each of `quotes` as a fact, its path the one in the project of `at`, or the first that does not
 * hold with why. `at` is the place whose readers read them, named as its files are. */
export async function checkQuotes(
  ws: Workspace,
  o: { at: string; project: string; quotes: readonly Quoted[]; caller?: string | undefined },
): Promise<{ facts: Fact[] } | { problem: QuoteProblem; uri: string }> {
  const access = ws.registry.has(Access.id) ? ws.require(Access) : undefined;
  const products = ws.requireFor(Products, undefined);
  const facts: Fact[] = [];
  for (const { uri, section, words } of o.quotes) {
    const file = fileOf(ws, uri);
    const address = file && addressOf(file);
    if (
      !file?.startsWith(`${o.project}/`) ||
      !address ||
      (o.caller && access?.of({ caller: o.caller })(address) === "hidden")
    )
      return { problem: "not-a-source", uri };
    if (access?.covers && !access.covers(address, addressOf(o.at)))
      return { problem: "not-for-all", uri };
    // a file of a project inside this one is read by its own chain
    const project = (await projectOf(ws, file)) ?? o.project;
    await products.ready(project, [SPLIT]);
    const pieces = (await products.pieces(project, file.slice(project.length + 1))) ?? [];
    const held = pieceWith(pieces, words, section);
    if (!held) return { problem: "not-held", uri };
    const path = file.slice(o.project.length + 1);
    facts.push({
      id: hashOf(`${path}\n${plain(words)}`),
      statement: words,
      quote: words,
      path,
      section: held.section,
      place: held.place,
    });
  }
  return { facts };
}

function fileOf(ws: Workspace, uri: string): string | undefined {
  try {
    const { mount, path } = ws.resource(uri);
    return path ? `${plainUri(mount.root).replace(/\/+$/, "")}/${path}` : undefined;
  } catch {
    return undefined;
  }
}

/** The piece where `words` stand, or begin: in `section` first, else in any. */
function pieceWith(
  pieces: readonly DocumentPiece[],
  words: string,
  section?: string,
): DocumentPiece | undefined {
  const sections = new Map<string, DocumentPiece[]>();
  for (const piece of pieces)
    sections.set(piece.section, [...(sections.get(piece.section) ?? []), piece]);
  const named = section === undefined ? undefined : sections.get(section);
  for (const own of [...(named ? [named] : []), ...sections.values()])
    if (holds(own.map((p) => p.text).join("\n"), words))
      return own.find((p) => holds(p.text, words)) ?? own[0];
  return undefined;
}
