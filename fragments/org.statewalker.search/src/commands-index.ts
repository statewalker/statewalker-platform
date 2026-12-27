// The index of the runtime's commands: what an agent (or a person) finds one by. It is kept beside
// the projects' indexes, in the instance's own storage, on the same indexer: one index of words, of
// parts of words and, with a model, of vectors. The runtime half says which commands there are each
// time they changed (`put`); what is the same is left as it is. It holds the commands' own words
// only, no member's: who may see which is decided by the command that asks (commands.ts).

import type { Command, CommandLabels } from "@statewalker/core.sdk";

/** A command as the index has it: its name with its labels, and what it does. */
export interface CommandText {
  id: string;
  /** Its title, its id, its categories, tags and keywords. */
  name: string;
  /** Its description; "" for none. */
  text: string;
}

/** What to find: words or a question, a regular expression, or both (then what both find). */
export interface CommandQuery {
  query?: string;
  pattern?: string;
}

export type FoundBy = "words" | "parts" | "meaning" | "pattern";
/** A command found, the best first. */
export interface FoundCommand {
  id: string;
  by: FoundBy[];
}

/** The words `command` is found by. */
export const commandText = ({
  id,
  title = "",
  description = "",
  categories = [],
  tags = [],
  keywords = [],
}: Pick<Command, "id" | keyof CommandLabels | "title">): CommandText => ({
  id,
  name: [title, id, ...categories, ...tags, keywords.join(", ")].filter(Boolean).join("\n"),
  text: description,
});
