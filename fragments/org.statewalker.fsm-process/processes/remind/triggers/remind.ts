import { observe } from "@statewalker/fsm.process/triggers";

type Form = { status: string; answer?: { value?: { decision?: string } } };

// Sleep: only the state's timer (`after`) moves it on. Approve: the approval's answer decides.
export const Sleep = observe({ watch: [] }, () => undefined);
export const Approve = observe({ watch: ["form:approved"] }, (d) => {
  const form = d.get("form:approved") as Form | undefined;
  if (form?.status === "declined") return "declined";
  if (form?.status !== "answered") return undefined;
  const decision = form.answer?.value?.decision;
  return decision ? { event: decision, assign: { decision } } : undefined;
});
