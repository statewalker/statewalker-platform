// The search fragment's adapters (ADR fragment-declaration-api, point 2): the only gateway of its
// commands, its view and its steps to its server part. Its reads act as the call's caller (the
// server part answers only what they may read, `access.check`, and the chain's products are read as
// them); its indexes act as the runtime, an explicit choice: files are read as the runtime, so an
// index is the same whoever used it last.

import { adapter, type Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { Products, SUMMARIES, type SummaryRow } from "@statewalker/fragment.build/api";
import { MANIFEST } from "@statewalker/system.files/api";
import {
  type BlockText,
  type Hit,
  ID,
  type IndexChoice,
  type IndexKind,
  type IndexReport,
  type IndexStatus,
  type LineFound,
  MEANING,
  Meaning,
  type MeaningApi,
  PARTS,
} from "./api.js";
import { SUMMARY, sectionText, textsOf, untabled } from "./blocks.js";
import { type Choice, kindsOf } from "./choice.js";
import { type CommandQuery, commandText, type FoundCommand } from "./commands-index.js";
import { type Indexes, indexesOf, type ProjectScope } from "./indexing.js";
import { addressOf } from "./names.js";
import { around } from "./parts.js";
import { passage, shares } from "./passages.js";
import { linesOf, wordsIn } from "./patterns.js";
import type { FoundSection, Scope, SearchOptions, server, Ways } from "./server.js";
import { IndexStore, type IndexStoreApi } from "./steps.js";

export interface SearchIndexApi {
  /** Which of `uris` the caller may read. */
  visible(uris: string[]): Promise<string[]>;
  /** The sections matching `query` best in `scopes`, only those the caller may read; `text`: with
   * their text; `size`: with their texts cut to so many characters together. */
  search(
    scopes: Scope[],
    query: string,
    options: Omit<SearchOptions, "ways"> & { text?: boolean; size?: number },
  ): Promise<Hit[]>;
  /** The documents nearest in meaning to a text, or to a document or its section, which is not
   * among them; why there are none otherwise. */
  similar(
    scopes: Scope[],
    to: { text: string } | { project: string; path: string; key?: string },
    limit: number,
  ): Promise<Hit[] | "nothing-there" | "no-meaning">;
  /** The lines that match `pattern`, one `refusedPattern` takes, in the files the caller may
   * read; `partial`: there may be more. */
  lines(
    scopes: Scope[],
    pattern: string,
    options: { limit: number; ignoreCase?: boolean; extensions?: string[] },
  ): Promise<{ lines: LineFound[]; partial: boolean }>;
  /** Whether the application ships a model for search by meaning. */
  hasModel(): Promise<boolean>;
  /** The indexes of `scopes`, counting only what the caller may read. */
  status(scopes: Scope[]): Promise<IndexStatus[]>;
  /** Takes the choice for a project that its manifest holds now: what it leaves out is dropped,
   * and what it adds is being made when this returns. */
  chosen(scope: ProjectScope, dropped?: readonly IndexKind[]): Promise<IndexChoice>;
  /** A document's section with its text; undefined when the caller may not read it. */
  block(project: string, path: string, key?: string): Promise<BlockText | undefined>;
  /** Has the projects read ahead of their first use, where search by meaning is on and there is a
   * model, and the indexes that are behind caught up with. */
  start(): Promise<void>;
  /** Brings the indexes of `scopes` up to date, as the runtime. */
  ready(scopes: ProjectScope[]): Promise<void>;
  /** Looks at a project's files again, as the runtime (`Indexes.reindex`). */
  reindex(
    scope: ProjectScope,
    prefix: string,
    force: boolean,
  ): Promise<
    IndexReport & { paths: Record<"documents" | "added" | "updated" | "removed", string[]> }
  >;
}

/** Internal to the fragment: other fragments run its commands. */
export const SearchIndex = declare(ID).adapter<SearchIndexApi>("index");

/** The index of the runtime's commands, as the runtime: it holds the commands' own words. */
export interface CommandIndexApi {
  /** Puts the commands there are now into the index, when they are not in it as they are. */
  ready(): Promise<void>;
  /** Those that match, the best first, whoever may run them. */
  find(query: CommandQuery): Promise<FoundCommand[]>;
}
/** Internal to the fragment: `FindCommands` answers only what its caller may ask for. */
export const CommandIndex = declare(ID).adapter<CommandIndexApi>("command-index");

/** What each workspace's index was last given: its commands (the registry's revision) and whether
 * they are found by meaning. */
const given = new WeakMap<Workspace, { as: string; done: Promise<void> }>();

export const commandIndex = () =>
  adapter<CommandIndexApi, typeof server, Record<Way, boolean>>(CommandIndex, (f) => {
    const { workspace } = f;
    const { registry } = workspace;
    const { server } = f.asRuntime();
    const ready = async () => {
      const { meaning } = await waysOf(f);
      const as = `${registry.revision} ${meaning}`;
      const last = given.get(workspace);
      if (last?.as === as) return last.done;
      const done = server.putCommands(registry.commandsFor().map(commandText), meaning);
      given.set(workspace, { as, done });
      // a failed one is tried again
      done.catch(() => given.delete(workspace));
      return done;
    };
    return {
      ready,
      find: async (query) => {
        await ready();
        return server.findCommands(query);
      },
    };
  });

/** The ways to find, beside the words, that are on (the settings). */
async function waysOf(f: { setting(key: Way): Promise<unknown> }): Promise<Ways> {
  const [meaning, parts] = await Promise.all([f.setting(MEANING), f.setting(PARTS)]);
  return { meaning: meaning !== false, parts: parts === true };
}
type Way = typeof MEANING | typeof PARTS;

/** A choice as commands answer it; `files`: with those it takes, which name folders. */
const choiceShown = (choice: Choice | undefined, files: boolean): IndexChoice => ({
  on: !!choice?.on,
  kinds: choice ? kindsOf(choice) : [],
  ...(files && choice?.extensions ? { extensions: choice.extensions } : {}),
  ...(files && choice?.exclude ? { exclude: choice.exclude } : {}),
});
const manifestOf = (project: string) => addressOf(`${project}/${MANIFEST}`);

/** The most of a document that is compared with others, in characters: its first ten pages or so. */
const COMPARED = 40_000;
/** How long a search by pattern reads files (ms), and how many characters of them. */
const LINES_MS = 5000;
const LINES_READ = 50_000_000;

/** The start of a section's piece, as the snippet of one found by its meaning only. */
const startOf = (text: string) => {
  const plain = text.slice(0, 1000).replace(/\s+/g, " ").trim();
  return plain.length > 200 ? `${plain.slice(0, 200).replace(/\s\S*$/, "")}…` : plain;
};

export const indexStore = () =>
  adapter<IndexStoreApi, typeof server, Record<Way, boolean>>(IndexStore, (f) => ({
    server: f.asRuntime().server,
    ways: () => waysOf(f),
  }));

/** Of texts that their asker holds already: nothing of a file is told. */
export const meaning = () =>
  adapter<MeaningApi, typeof server>(Meaning, (f) => {
    const { server } = f.asRuntime();
    return {
      model: async () => (await server.meaningModel()) ?? undefined,
      closest: (phrases, text) => server.closest(phrases, text),
    };
  });

export const searchIndex = () =>
  adapter<SearchIndexApi, typeof server, Record<Way, boolean>>(SearchIndex, (f) => {
    /** As the runtime, for the files the server part has just found the caller may read: they may see
     * a folder and not the project around it, which the chain answers nothing of. */
    const products = () => f.workspace.requireFor(Products, undefined);
    const indexes = (): Indexes => indexesOf(f.workspace, f.asRuntime().server);
    const choices = async () => indexes().heed(await waysOf(f));
    /** Each with the ways that are on for its project. */
    const withWays = (scopes: Scope[], all: Map<string, Choice>) =>
      scopes.map((scope) => {
        const choice = all.get(scope.project);
        if (!choice) return scope;
        const { meaning, parts } = choice;
        return { ...scope, ways: { meaning, parts } };
      });
    /** Those that have an index, with their ways. */
    const searched = async (scopes: Scope[]) => {
      const all = await choices();
      return withWays(
        scopes.filter(({ project }) => all.get(project)?.on !== false),
        all,
      );
    };
    /** The summary of a file, when it has one. */
    const summaryOf = async (project: string, path: string) =>
      (await products().rows<SummaryRow>(project, SUMMARIES)).find((r) => r.path === path)?.value
        .text ?? "";
    /** What the chain has of the sections found: their snippets and texts. */
    const filled = async (
      found: FoundSection[],
      texts?: { query: string; size?: number },
    ): Promise<Hit[]> => {
      const read = new Map<string, ReturnType<typeof piecesOf>>();
      const piecesOf = async ({ project, path }: FoundSection) =>
        textsOf((await products().pieces(project, path)) ?? []);
      const filled = await Promise.all(
        found.map(async (hit): Promise<{ hit: Hit; near?: string }> => {
          const { piece, part, ...rest } = hit;
          if (rest.summary) {
            const text = await summaryOf(hit.project, hit.path);
            return { hit: { ...rest, snippet: startOf(text), ...(texts ? { text } : {}) } };
          }
          const cells = (snippet: string) => untabled(snippet, hit.sheet !== undefined);
          if (rest.snippet !== undefined && !texts)
            return { hit: { ...rest, snippet: cells(rest.snippet) } };
          const pieces = read.get(hit.uri) ?? piecesOf(hit);
          read.set(hit.uri, pieces);
          const text =
            (await pieces).find((p) => p.section === hit.key && p.part === piece)?.text ?? "";
          const snippet = cells(
            rest.snippet ??
              ((part && around(text, part)?.replace(/\s+/g, " ").trim()) || startOf(text)),
          );
          if (!texts) return { hit: { ...rest, snippet } };
          const section = (await products().sections(hit.project, hit.path))?.find(
            (s) => s.key === hit.key,
          );
          const whole = section ? sectionText(section, text) : text;
          return { hit: { ...rest, snippet, text: whole }, near: text };
        }),
      );
      if (texts?.size === undefined) return filled.map(({ hit }) => hit);
      const { query, size } = texts;
      const lettersOf = (summary: boolean) =>
        filled.flatMap(({ hit }) => (!!hit.summary === summary ? [hit.text?.length ?? 0] : []));
      // the sections first, the summaries from what those leave
      const own = lettersOf(false);
      const share = shares(own, size);
      const taken = own.reduce((n, length) => n + Math.min(length, share), 0);
      const rest = shares(lettersOf(true), Math.max(0, size - taken));
      return filled.map(({ hit, near }) => ({
        ...hit,
        text: hit.summary
          ? (hit.text ?? "").slice(0, rest)
          : passage(hit.text ?? "", share, query, near),
      }));
    };
    return {
      hasModel: async () => !!(await f.asRuntime().server.model()),
      visible: (uris) => f.server.visible(uris),
      search: async (scopes, query, { text, size, ...options }) =>
        filled(
          await f.server.search(await searched(scopes), query, {
            ...options,
            ways: await waysOf(f),
          }),
          text || size !== undefined
            ? { query, ...(size === undefined ? {} : { size }) }
            : undefined,
        ),
      similar: async (scopes, to, limit) => {
        let text = "text" in to ? to.text : "";
        let except: string | undefined;
        if ("path" in to) {
          except = addressOf(`${to.project}/${to.path}`);
          if (!(await f.server.visible([except])).length) return "nothing-there";
          const sections = (await products().sections(to.project, to.path)) ?? [];
          const its = sections.filter((s) => to.key === undefined || s.key === to.key);
          text = its.map((s) => s.markdown).join("\n\n");
          if (!text.trim()) return "nothing-there";
        }
        const options = { limit, ways: await waysOf(f) };
        const from = text.slice(0, COMPARED);
        const found = await f.server.similar(await searched(scopes), from, options, except);
        return found ? filled(found) : "no-meaning";
      },
      lines: async (scopes, pattern, { limit, ignoreCase, extensions }) => {
        const words = wordsIn(pattern);
        const files = await f.server.files(await searched(scopes), {
          ways: await waysOf(f),
          ...(words ? { words } : {}),
          ...(extensions ? { extensions } : {}),
        });
        const regexp = new RegExp(pattern, ignoreCase ? "i" : "");
        const end = Date.now() + LINES_MS;
        let read = 0;
        const lines: LineFound[] = [];
        for (const { project, path } of files) {
          if (Date.now() >= end || read >= LINES_READ) return { lines, partial: true };
          const uri = addressOf(`${project}/${path}`);
          const sections = (await products().sections(project, path)) ?? [];
          for (const { markdown } of sections) read += markdown.length;
          for (const found of linesOf(sections, regexp)) {
            if (!found) {
              // the clock of some hosts goes on only then
              await new Promise((resolve) => setTimeout(resolve, 0));
              if (Date.now() >= end) return { lines, partial: true };
              continue;
            }
            if (lines.length >= limit) return { lines, partial: true };
            const { section, ...shown } = found;
            const { key, title, place } = section;
            lines.push({ ...place, key, title, uri, project, path, ...shown });
          }
        }
        return { lines, partial: false };
      },
      status: async (scopes) => {
        const all = await choices();
        const counted = await f.server.status(withWays(scopes, all), await waysOf(f));
        // who sees one folder of a project is not told of the others that its manifest names
        const manifests = new Set(
          await f.server.visible([...new Set(scopes.map((s) => manifestOf(s.project)))]),
        );
        return Promise.all(
          counted.map(async ({ parts, ...count }) => {
            const choice = all.get(count.project);
            const { working } = await products().state(count.project);
            return {
              ...count,
              ...choiceShown(choice, manifests.has(manifestOf(count.project))),
              ...(parts === undefined ? {} : { parts }),
              working: !!choice?.on && working,
            };
          }),
        );
      },
      chosen: async (scope, dropped) => {
        const { server } = f.asRuntime();
        const choice = (await choices()).get(scope.project);
        // a declaration may keep on what the manifest turns off
        if (dropped?.includes("meaning") && !choice?.meaning)
          await server.dropVectors(scope.project);
        if (choice?.on)
          void indexes()
            .ready([scope], await waysOf(f))
            .catch((e) => console.error(`${scope.project}: its index is not made:`, e));
        // the caller has just written it
        return choiceShown(choice, true);
      },
      block: async (project, path, key) => {
        const uri = addressOf(`${project}/${path}`);
        if (!(await f.server.visible([uri])).length) return undefined;
        if (key === SUMMARY) {
          const text = await summaryOf(project, path);
          return text ? { key, title: "", uri, project, path, text, summary: true } : undefined;
        }
        const sections = (await products().sections(project, path)) ?? [];
        const found =
          (key === undefined ? undefined : sections.find((s) => s.key === key)) ?? sections[0];
        if (!found) return undefined;
        const { title, place } = found;
        return { ...place, key: found.key, title, uri, project, path, text: sectionText(found) };
      },
      start: () => indexes().ahead(() => waysOf(f)),
      ready: async (scopes) => indexes().ready(scopes, await waysOf(f)),
      reindex: async (scope, prefix, force) =>
        indexes().reindex(scope, await waysOf(f), prefix, force),
    };
  });
