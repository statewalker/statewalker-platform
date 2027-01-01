// What a form calls a field that has only its name in the process: "document_name" and
// "documentName" read "Document name". No runtime and no React: the views and the client half
// both use it.

/** A field's name as people read it; one that is a text already (with a space) stays as it is. */
export function fieldLabel(name: string): string {
  if (/\s/.test(name)) return name;
  const words = name
    .replace(/([\p{Ll}\d])(\p{Lu})/gu, "$1 $2")
    .split(/[\s_.-]+/)
    .filter(Boolean)
    // an abbreviation (URL) keeps its capitals
    .map((w) => (/^\p{Lu}{2,}$/u.test(w) ? w : w.toLowerCase()));
  const said = words.join(" ");
  return said ? said[0]?.toUpperCase() + said.slice(1) : name;
}

const ONE = new Set(["approver", "assignee", "reviewer", "voter"]);
const SEVERAL = new Set(["approvers", "assignees", "reviewers", "voters"]);

/** Whether (people.ts) the field `name` takes a person ("one"), several ("several"), or no person. */
export const peopleIn = (name: string): "one" | "several" | undefined =>
  ONE.has(name) ? "one" : SEVERAL.has(name) ? "several" : undefined;
