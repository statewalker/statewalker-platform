// The Summarize process's triggers. Draft's trigger checks the agent's real results (the file and
// the title); Review's sends the draft back with the reviewer's comment as the step's reason, which
// the engine puts in the agent's next prompt.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: Record<string, unknown> } };

export const Paste = observe({ watch: ["form:source"] }, (d) => {
  const r = d.get("form:source") as Request | undefined;
  return r?.status === "answered" && r.answer?.value
    ? { event: "pasted", assign: { source: r.answer.value } }
    : undefined;
});

export const Draft = observe({ watch: ["var:title", "file:/summary.md"] }, (d) =>
  d.get("var:title") && d.get("file:/summary.md") ? "drafted" : undefined,
);

export const Review = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok") as Request | undefined;
  const value = r?.status === "answered" ? r.answer?.value : undefined;
  if (!value) return undefined;
  const reason = (value.comment as string | undefined) ?? "The reviewer gave no reason.";
  return value.decision === "approve"
    ? { event: "approve", assign: { review: value } }
    : { event: "reject", facts: { reason }, assign: { review: value } };
});
