// The search fragment's adapters (ADR fragment-declaration-api, point 2): the only gateway of its
// commands, its view and its steps to its server part. Its reads act as the call's caller (the
// server part answers only what they may read, `access.check`, and the chain's products are read as
// them); its indexes act as the runtime, an explicit choice: files are read as the runtime, so an
// index is the same whoever used it last.

import { adapter, type Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { Products } from "@statewalker/fragment.build/api";
import { MANIFEST } from "@statewalker/system.files/api";
import {
  type BlockText,
  type Hit,
  ID,
  type IndexChoice,
  type IndexKind,
  type IndexReport,
  type IndexStatus,
  MEANING,
  PARTS,
} from "./api.js";
import { sectionText, textsOf, untabled } from "./blocks.js";
import { type Choice, kindsOf } from "./choice.js";
import { type CommandQuery, commandText, type FoundCommand } from "./commands-index.js";
import { type Indexes, indexesOf, type ProjectScope } from "./indexing.js";
import { addressOf } from "./names.js";
import { around } from "./parts.js";
import type { FoundSection, Scope, SearchOptions, server, Ways } from "./server.js";
import { IndexStore, type IndexStoreApi } from "./steps.js";

export interface SearchIndexApi {
  /** Which of `uris` the caller may read. */
  visible(uris: string[]): Promise<string[]>;
  /** The sections matching `query` best in `scopes`, only those the caller may read; `text`: with
   * their text. */
  search(
    scopes: Scope[],
    query: string,
    options: Omit<SearchOptions, "ways"> & { text?: boolean },
  ): Promise<Hit[]>;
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
    /** What the chain has of the sections found: their snippets and texts. */
    const filled = async (found: FoundSection[], withText: boolean): Promise<Hit[]> => {
      const read = new Map<string, ReturnType<typeof piecesOf>>();
      const piecesOf = async ({ project, path }: FoundSection) =>
        textsOf((await products().pieces(project, path)) ?? []);
      return Promise.all(
        found.map(async (hit) => {
          const { piece, part, ...rest } = hit;
          const cells = (snippet: string) => untabled(snippet, hit.sheet !== undefined);
          if (rest.snippet !== undefined && !withText)
            return { ...rest, snippet: cells(rest.snippet) };
          const pieces = read.get(hit.uri) ?? piecesOf(hit);
          read.set(hit.uri, pieces);
          const text =
            (await pieces).find((p) => p.section === hit.key && p.part === piece)?.text ?? "";
          const snippet = cells(
            rest.snippet ??
              ((part && around(text, part)?.replace(/\s+/g, " ").trim()) || startOf(text)),
          );
          if (!withText) return { ...rest, snippet };
          const section = (await products().sections(hit.project, hit.path))?.find(
            (s) => s.key === hit.key,
          );
          return { ...rest, snippet, text: section ? sectionText(section, text) : text };
        }),
      );
    };
    return {
      visible: (uris) => f.server.visible(uris),
      search: async (scopes, query, { text, ...options }) => {
        const all = await choices();
        const on = scopes.filter(({ project }) => all.get(project)?.on !== false);
        const ways = await waysOf(f);
        return filled(
          await f.server.search(withWays(on, all), query, { ...options, ways }),
          !!text,
        );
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
