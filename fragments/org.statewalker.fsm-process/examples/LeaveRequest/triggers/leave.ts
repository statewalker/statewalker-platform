// The LeaveRequest process's triggers: each observes its state's form and proposes the event its
// answer decides, assigning what the answer gives. Counting revisions is a trigger's assign, so it
// commits once with its step however often the trigger is evaluated.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = {
  status: "open" | "answered" | "declined" | "expired" | "withdrawn";
  answer?: { action: "accept"; value: Record<string, unknown> } | { action: "decline" };
};
const accepted = (r: Request | undefined) =>
  r?.status === "answered" && r.answer?.action === "accept" ? r.answer.value : undefined;

export const Apply = observe({ watch: ["form:request"] }, (d) => {
  const r = d.get("form:request") as Request | undefined;
  const value = accepted(r);
  if (value) return { event: "applied", assign: { request: value } };
  return r?.status === "declined" ? "declined" : undefined;
});

export const Approve = observe({ watch: ["form:approval"] }, (d) => {
  const value = accepted(d.get("form:approval") as Request | undefined);
  return value && { event: value.decision as string, assign: { decision: value } };
});

export const Revise = observe({ watch: ["form:next", "var:revisions"] }, (d) => {
  const value = accepted(d.get("form:next") as Request | undefined);
  if (!value) return undefined;
  if (value.choice !== "revise") return "withdraw";
  const revisions = (d.get("var:revisions") as number | undefined) ?? 0;
  return { event: "revise", assign: { revisions: revisions + 1 } };
});
