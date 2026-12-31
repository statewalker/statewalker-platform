// The diagrams of a page about code (statewalker/statewalker-root#1199). The model never writes one:
// which part imports which is read from the code, and a flow is a list of steps the model picks from
// the page's own sentences, each checked. Code writes the Mermaid of both, so that every name in it
// is one of the code's, and it can always be drawn.

import type { Corpus } from "./corpus.js";
import type { Fact, Statement, Written } from "./page.js";
import { partOf, type Repository } from "./repository.js";
import { statementsOf } from "./state.js";

/** One arrow of a flow: what does something to what, and the facts it rests on. */
export interface FlowStep {
  from: string;
  to: string;
  does: string;
  facts: string[];
}

/** The flow of a page: the topic it stands under, its steps, and those that were not kept. */
export interface PageFlow {
  topic: string;
  steps: FlowStep[];
  dropped: (FlowStep & { reason: string })[];
}

/** The most parts of a diagram of modules, and steps of a flow. */
const PARTS = 16;
export const STEPS = 12;
/** The least steps worth a diagram, and names of code worth a request. */
export const LEAST = 2;

/** A name as it stands in the code: without the brackets of a call. */
export const bare = (name: string) =>
  name
    .replace(/`/g, "")
    .replace(/\(\s*\)$/, "")
    .trim();

/** Text within a diagram, in quotes: its marks would end a label, or a page's block. "" for none. */
const label = (text: string) => {
  const words = text
    .slice(0, 400)
    .replace(/[\s{}`\\]+/g, " ")
    .trim()
    .slice(0, 80);
  return words && `"${words.replace(/[#"<>&;]/g, (c) => `#${c.charCodeAt(0)};`)}"`;
};

/** A diagram's block: its nodes in the order they are first named. */
function mermaid(edges: readonly { from: string; to: string; does?: string }[], down: boolean) {
  const nodes = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
  const id = (name: string) => `n${nodes.indexOf(name) + 1}`;
  return [
    "```mermaid",
    `flowchart ${down ? "TD" : "LR"}`,
    ...nodes.map((name) => `  ${id(name)}[${label(name)}]`),
    ...edges.map(({ from, to, does = "" }) => {
      const said = label(does);
      return `  ${id(from)} -->${said && `|${said}|`} ${id(to)}`;
    }),
    "```",
  ].join("\n");
}

/** Which of the parts a page is about import which; undefined: fewer than two do. */
export function modulesOf(
  repository: Repository,
  written: Iterable<Written>,
  facts: ReadonlyMap<string, Pick<Fact, "path">>,
): string | undefined {
  const cited = new Map<string, number>();
  for (const one of written)
    for (const { facts: ids } of statementsOf(one))
      for (const id of ids) {
        const path = facts.get(id)?.path;
        const part = path === undefined ? undefined : partOf(repository.parts, path);
        // the folder that holds all the others is no part among them
        if (part && part.path !== repository.root)
          cited.set(part.path, (cited.get(part.path) ?? 0) + 1);
      }
  const shown = new Set(
    [...cited]
      .sort((a, b) => b[1] - a[1])
      .slice(0, PARTS)
      .map(([path]) => path),
  );
  const parts = repository.parts.filter((p) => shown.has(p.path));
  // two of one name are told apart by their folders
  const named = (path: string) => {
    const own = parts.find((p) => p.path === path);
    return own && parts.filter((p) => p.name === own.name).length === 1 ? own.name : path;
  };
  const edges = parts.flatMap((p) =>
    p.uses.filter((u) => shown.has(u)).map((u) => ({ from: named(p.path), to: named(u) })),
  );
  return edges.length ? mermaid(edges, parts.length > 6) : undefined;
}

export const flowBlock = (steps: readonly FlowStep[]) => mermaid(steps, steps.length > 4);

/** The names of the code: what it declares, its parts and files; and any other word of it. */
export function namesOf(corpus: Pick<Corpus, "passages">, repository: Repository) {
  const known = new Set<string>();
  for (const { name, path } of repository.parts) known.add(name).add(path);
  const code: string[] = [];
  for (const { path, piece } of corpus.passages) {
    known.add(path).add(path.slice(path.lastIndexOf("/") + 1));
    if (!piece.code) continue;
    if (piece.title) known.add(piece.title);
    code.push(piece.text);
  }
  return {
    declared: (name: string) => known.has(name),
    exists: (name: string) =>
      known.has(name) || (/^[\p{L}_$][\p{L}\p{N}_$.:-]*$/u.test(name) && code.some(hasWord(name))),
  };
}

/** Whether a text has a name as a whole word. */
export const hasWord = (name: string) => (text: string) => {
  const part = /[\p{L}\p{N}_$]/u;
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1))
    if (!part.test(text[at - 1] ?? "") && !part.test(text[at + name.length] ?? "")) return true;
  return false;
};

/** Why a step can't be drawn; undefined: it can. */
export function wrongStep(
  { from, to }: Pick<FlowStep, "from" | "to">,
  statement: Statement | undefined,
  facts: ReadonlyMap<string, Pick<Fact, "quote">>,
  exists: (name: string) => boolean,
): string | undefined {
  if (!statement) return "It names no sentence of the page.";
  if (!label(from) || !label(to) || from === to) return "It leads from nothing to nothing else.";
  for (const name of [from, to]) {
    if (!exists(name)) return `“${name}” is no name in the code.`;
    const said = [statement.text, ...statement.facts.map((id) => facts.get(id)?.quote ?? "")];
    if (!said.some(hasWord(name))) return `Its sentence does not speak of “${name}”.`;
  }
  return undefined;
}

/** The diagrams a page still draws beside those a person made of them. */
export function notTheirs<D extends { block: string }>(
  diagrams: readonly D[],
  kept: readonly string[],
): D[] {
  const lines = (text: string) =>
    new Set(text.split("\n").flatMap((l) => (/-->|\["/.test(l) ? [l.trim()] : [])));
  const theirs = kept.filter((text) => /^\s{0,3}(?:```+|~~~+)\s*mermaid\b/.test(text)).map(lines);
  return diagrams.filter(({ block }) => {
    const own = [...lines(block)];
    return !theirs.some((t) => own.filter((line) => t.has(line)).length * 2 >= own.length);
  });
}
