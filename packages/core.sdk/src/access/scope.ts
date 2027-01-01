// An agent held to chosen files (statewalker/statewalker-platform#388): a chat about some documents,
// whose agent finds no others, whatever it is told. Its token says so (`withinFiles`, ./tokens), and
// what is said goes wherever the agent's name goes: into a call's envelope, a job's record, a
// question's state. So the files are part of the name itself: a place that passes the agent on
// cannot forget what it is held to.

import { chosen, mayHold } from "./masks.js";

/** Files an agent is held to: `<project>/<path>`, names as they are, with masks (./masks: `*`, `?`,
 * `**`, a folder for all it holds, `!` first to leave out). */
export type Files = readonly string[];

/** The agent's name, and every set of files it is held to: it reaches what is in all of them. */
export interface HeldAgent {
  name: string;
  within: Files[];
  /** It only reads (`onlyReading`, ./tokens), whatever its user may do. */
  reads?: true;
}

/** The most masks a token holds, and letters of them all: they go with every call. */
export const MAX_WITHIN = 200;
export const MAX_WITHIN_LETTERS = 20_000;

/** Leaves out the files that say what an agent is held to (collections of documents): it would choose
 * there what its next turn is held to. They are no secret, so leaving them out makes no part of a
 * folder (`notHeldToPart`). */
export const WITHOUT_COLLECTIONS = "!**/*.collection.json";

const SEPARATOR = "\n";
/** In the name, one that only reads. Where it is not known, it is a set that holds no file. */
const READS = JSON.stringify("reads");

/** The agent `name` held to `within`, or to reading, as one name. */
export const heldAgent = ({ name, within, reads }: HeldAgent): string =>
  [name, ...(reads ? [READS] : []), ...within.map((files) => JSON.stringify(files))].join(
    SEPARATOR,
  );

const isFiles = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");

/** What `heldAgent` made one name of. A set that can't be read holds no file at all. */
export function agentOf(agent: string): HeldAgent {
  const [name = "", ...held] = agent.split(SEPARATOR);
  const sets = held.filter((set) => set !== READS);
  return {
    name,
    ...(sets.length < held.length ? { reads: true as const } : {}),
    within: sets.map((set) => {
      try {
        const files: unknown = JSON.parse(set);
        return isFiles(files) ? files : [];
      } catch {
        return [];
      }
    }),
  };
}

/** A resource as the masks name it: `<project>/<path>`. */
export function pathOf(resource: string): string {
  const [mount = "", ...rest] = resource.slice("resource://".length).split("/");
  let project = mount;
  try {
    project = decodeURIComponent(mount);
  } catch {
    // a name that is no encoding: as it is written
  }
  return [project, ...rest].join("/");
}

/** What an agent held to files may do at a resource (as `resourceOf` spells it), at most:
 * "all" its rules give it there, "list" of a folder on the way to a chosen file, or "none". What is
 * no resource is not a matter of files. */
export function heldTo(
  agent: string | undefined,
): ((resource: string) => "all" | "list" | "none") | undefined {
  const { within } = agent === undefined ? { within: [] } : agentOf(agent);
  if (!within.length) return undefined;
  return (resource) => {
    if (!resource.startsWith("resource://")) return "all";
    const path = pathOf(resource);
    if (within.every((files) => chosen(files, path))) return "all";
    return within.every((files) => chosen(files, path) || mayHold(files, path)) ? "list" : "none";
  };
}
