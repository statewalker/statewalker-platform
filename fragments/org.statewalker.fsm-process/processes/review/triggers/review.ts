import { observe } from "@statewalker/fsm.process/triggers";

type Form = { status: string; answer?: { value?: { decision?: string } } };

// The approval's answer decides: approve or reject; a decline ends it too.
export const Approve = observe({ watch: ["form:approved"] }, (d) => {
  const form = d.get("form:approved") as Form | undefined;
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return undefined;
  const decision = form.answer?.value?.decision;
  return decision ? { event: decision, assign: { decision } } : undefined;
});
