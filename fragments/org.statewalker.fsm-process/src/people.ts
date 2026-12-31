// The people a process asks (statewalker-platform#952). The engine's schemas have no kind of field
// for a person, so the fragment goes by its name: a text field named as one of these takes the
// name of a member of the workspace, or several separated by commas. Its form offers the members
// who may answer, and a command that names anyone else is refused.

import { Members, type Workspace } from "@statewalker/core.sdk";
import { peopleIn } from "./field-names.js";

/** The members who may answer a request, by name. A person's key is no name to choose by. */
export function peopleOf(workspace: Workspace): string[] {
  if (!workspace.registry.has(Members.id)) return [];
  return workspace
    .require(Members)
    .list()
    .filter((m) => m.level !== "read" && !m.name.startsWith("key:"))
    .map((m) => m.name);
}

/** Why `values` name somebody who cannot answer; undefined when everyone they name can. */
export function unknownPerson(
  workspace: Workspace,
  values: Record<string, unknown>,
): string | undefined {
  const people = peopleOf(workspace);
  if (!people.length) return undefined;
  for (const [field, value] of Object.entries(values)) {
    const kind = peopleIn(field);
    if (!kind || typeof value !== "string") continue;
    const names = kind === "several" ? value.split(",") : [value];
    for (const name of names.map((n) => n.trim()))
      if (name && !people.includes(name))
        return `${field}: ${name} is not a member who can answer here. Choose among ${people.join(", ")}`;
  }
  return undefined;
}
