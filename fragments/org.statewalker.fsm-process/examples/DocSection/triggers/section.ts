// DocSection's triggers: each agent state ends once its declared outputs are there; Check sends a
// draft back with its problems as the reason (the engine puts it in the next prompt).
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { value?: { choice?: string } } };

export const Gather = observe({ watch: ["var:notes", "var:sources"] }, (d) =>
  typeof d.get("var:notes") === "string" && Array.isArray(d.get("var:sources"))
    ? "gathered"
    : undefined,
);

export const Draft = observe({ watch: ["file:/section.md"] }, (d) =>
  d.get("file:/section.md") ? "drafted" : undefined,
);

export const Check = observe({ watch: ["var:check"] }, (d) => {
  const check = d.get("var:check") as { problems: string[]; shared: boolean } | undefined;
  if (!check) return undefined;
  return check.shared
    ? "written"
    : { event: "redraft", facts: { reason: check.problems.join("\n") } };
});

export const Stuck = observe({ watch: ["form:recover"] }, (d) => {
  const r = d.get("form:recover") as Request | undefined;
  const choice = r?.status === "answered" ? r.answer?.value?.choice : undefined;
  if (choice === "retry") {
    return {
      event: "retry",
      facts: { reason: "A person asked to try the section again." },
      assign: { recovery: choice },
    };
  }
  return choice === "skip" ? { event: "skip", assign: { recovery: choice } } : undefined;
});
