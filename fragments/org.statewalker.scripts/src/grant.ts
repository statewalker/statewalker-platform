// What a project's scripts may do of the platform beyond reading its files (statewalker/
// statewalker-root#1143, points 16 and 17): write in one folder of the project, and run the commands
// named. Nothing until an administrator grants it. A path that a script names is checked here.

import { ASK_FIRST } from "@statewalker/fragment.assistant/api";

/** What the owner lets the scripts of a project do. */
export interface ScriptGrant {
  /** The folder of the project where they write and delete files: "/" for all of it. */
  folder?: string;
  /** The ids of the commands they run. */
  commands: string[];
}

export const EMPTY_GRANT: ScriptGrant = { commands: [] };

/** The names of `path`, a path in the project; throws for one that leaves it, or that has the
 * project's own part: its manifest, its repository, any name that begins with a dot. */
export function namesOf(path: unknown): string[] {
  if (typeof path !== "string") throw new Error("A path is a text");
  const names = path.split("/").filter((name, i) => name && !(name === "." && i === 0));
  if (names.some((name) => name === "." || name === ".." || /[\\\0]/.test(name)))
    throw new Error(`"${path}" is no path in the project`);
  const hidden = names.find((name) => name.startsWith("."));
  if (hidden)
    throw new Error(`"${path}" is closed to scripts, as is every name that begins with a dot`);
  return names;
}

/** A folder as a grant has it. */
export const folderOf = (path: string): string => namesOf(path).join("/") || "/";

/** Whether `grant` lets the scripts write the file of these names. */
export function mayWrite({ folder }: ScriptGrant, names: readonly string[]): boolean {
  if (folder === undefined) return false;
  const granted = folder === "/" ? [] : folder.split("/");
  return names.length > granted.length && granted.every((name, i) => name === names[i]);
}

/** Whether scripts may ever be granted a command: one that agents may run, and no system
 * fragment's, no administrator's, none that asks a person first (nobody is there when a script runs),
 * none of the scripts' or the sandbox's own, which would widen what they may do. */
export function isGrantable({
  id,
  access,
  expose,
  tags,
}: {
  id: string;
  access?: string;
  expose: readonly string[];
  tags?: readonly string[];
}): boolean {
  const [fragment = ""] = id.split("/");
  return (
    expose.includes("agent") &&
    access !== "admin" &&
    !tags?.includes(ASK_FIRST) &&
    fragment !== "system" &&
    !fragment.startsWith("system.") &&
    fragment !== "org.statewalker.scripts" &&
    fragment !== "org.statewalker.sandbox"
  );
}
