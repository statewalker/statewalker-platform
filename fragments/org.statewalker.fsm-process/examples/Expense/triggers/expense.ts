// The Expense process's triggers: each observes its state's form and proposes the event its
// answer decides, assigning what it gives. The handlers (handlers/main/) open the forms.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = {
  status: "open" | "answered" | "declined" | "expired" | "withdrawn";
  answer?: { action: "accept"; value: Record<string, unknown> } | { action: "decline" };
};

/** Once the expense is described (or the request declined), the review follows. */
export const Collect = observe({ watch: ["form:details"] }, (d) => {
  const r = d.get("form:details") as Request | undefined;
  if (r?.status === "answered" && r.answer?.action === "accept")
    return { event: "collected", assign: { expense: r.answer.value } };
  return r?.status === "declined" ? "collected" : undefined;
});

/** The reviewer's decision is the event; a decline is `declined`. */
export const Review = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok") as Request | undefined;
  const event =
    r?.status === "answered" && r.answer?.action === "accept"
      ? (r.answer.value.decision as string)
      : r?.status === "declined"
        ? "declined"
        : undefined;
  return event && { event, assign: { decision: event } };
});
