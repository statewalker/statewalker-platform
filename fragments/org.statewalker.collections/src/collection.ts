// A collection's file: its title and what it takes, as JSON a person can read and change by hand.

import { plainUri } from "@statewalker/core.sdk";
import { FOLDER, MAX_FILES, MAX_PATH, SUFFIX } from "./api.js";

export interface Held {
  title: string;
  files: string[];
}

export const written = ({ title, files }: Held): string =>
  `${JSON.stringify({ title, files }, undefined, 2)}\n`;

/** What the text of a file holds; undefined when that is no collection. */
export function parsed(text: string): Held | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const { title, files } = (value ?? {}) as { title?: unknown; files?: unknown };
  if (typeof title !== "string" || !Array.isArray(files)) return undefined;
  const paths = files.map((file) =>
    typeof file === "string" && file.length <= MAX_PATH ? pathOf(file) : undefined,
  );
  // one that can't be read may be one that leaves out: then nothing can be told of the others
  if (paths.length > MAX_FILES || paths.some((path) => !path)) return undefined;
  return { title, files: paths as string[] };
}

/** `file` as a collection keeps it, `<project>/<path>`: given so, with a "/" first as an agent's
 * file tools name it, or as a URI; "!" first leaves out. Undefined when it names no project. */
export function pathOf(file: string): string | undefined {
  const [, out = "", named = ""] = /^\s*(!?)\s*(.*?)\s*$/s.exec(file) ?? [];
  const uri = named.startsWith("resource://");
  const plain = uri ? plainUri(named.slice("resource://".length)) : named.replace(/^\/+/, "");
  const parts = plain.split("/").filter((part) => part && part !== ".");
  // a project is named: no mask reaches into all of them
  if (!parts.length || parts.includes("..") || /[*?]/.test(parts[0] as string)) return undefined;
  if (/[\n\r]/.test(plain)) return undefined;
  return `${out}${parts.join("/")}${plain.endsWith("/") ? "/" : ""}`;
}

/** The name of the file of a collection with this title. */
export function fileName(title: string): string {
  const name = title
    .normalize()
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${name || FOLDER}${SUFFIX}`;
}
