// The policy per command (sandclaw's Agent tools prototype), as settings of the settings dialog:
// one for each command exposed to agents, in a group per fragment under "Agent policy". A command
// follows its level until someone chooses for it. src/session.ts applies them.

import type { Choice, Workspace } from "@statewalker/core.sdk";
import type { MoreSettingsApi } from "@statewalker/system.workbench/api";
import { choiceWith, commandSetting, toolsOf } from "./session.js";

export const GROUP = "agent-policy";

const DECISIONS: Choice[] = [
  { value: "allow", label: "Allow" },
  { value: "review", label: "Review" },
  { value: "ask", label: "Ask" },
  { value: "block", label: "Block" },
];

/** What may be chosen for a level: a read is never kept for review, its answer is all it does. */
export const choicesOf = (level: keyof typeof LEVELS): Choice[] =>
  level === "read" ? DECISIONS.filter(({ value }) => value !== "review") : DECISIONS;

/** The policy's levels, as the settings name them. */
export const LEVELS = { read: "Reads", write: "Writes", admin: "Administration" } as const;

/** "Doc versions" for `org.statewalker.doc-versions`. */
const nameOf = (fragment: string) => {
  const last = fragment.slice(fragment.lastIndexOf(".") + 1).replaceAll("-", " ");
  return last.charAt(0).toUpperCase() + last.slice(1);
};

export const commandPolicies = (workspace: Workspace): MoreSettingsApi => ({
  async settings() {
    const tools = toolsOf({ workspace });
    // a "." in a group's id nests it
    const groupOf = (fragment: string) => `${GROUP}.${fragment.replaceAll(".", "-")}`;
    return {
      groups: [...new Set(tools.map((c) => c.source))]
        .map((fragment) => ({ id: groupOf(fragment), title: nameOf(fragment) }))
        .sort((a, b) => a.title.localeCompare(b.title)),
      settings: tools.map((c) => {
        const level = LEVELS[c.access];
        const own = DECISIONS.find(({ value }) => value === choiceWith({ workspace }, c.id));
        return {
          key: commandSetting(c.id),
          group: groupOf(c.source),
          title: c.title ?? c.id,
          type: "choice" as const,
          default: "level",
          choices: [
            { value: "level", label: own ? `As its connection: ${own.label}` : `Same as ${level}` },
            ...choicesOf(c.access ?? "write"),
          ],
        };
      }),
    };
  },
});
