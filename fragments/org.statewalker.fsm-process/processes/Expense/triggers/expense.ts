import { observe } from "@statewalker/fsm.process/triggers";

// The Expense process's triggers: each observes its state's form and proposes the event its
// answer decides, binding the answer to a variable in the same commit.

type Form = { status: string; answer?: { action: string; value?: Record<string, unknown> } };

export const Describe = observe({ watch: ["form:details"] }, (d) => {
  const form = d.get("form:details") as Form | undefined;
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return undefined;
  return { event: "described", assign: { expense: form.answer?.value } };
});

export const Attach = observe({ watch: ["form:receipt"] }, (d) => {
  const form = d.get("form:receipt") as Form | undefined;
  if (form?.status === "declined") return "attached";
  if (form?.status !== "answered") return undefined;
  return { event: "attached", assign: { receipt: form.answer?.value } };
});

export const Approve = observe({ watch: ["form:ok"] }, (d) => {
  const form = d.get("form:ok") as Form | undefined;
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return undefined;
  return form.answer?.value?.decision as string;
});

export const Done = observe({ watch: [] }, () => "closed");
