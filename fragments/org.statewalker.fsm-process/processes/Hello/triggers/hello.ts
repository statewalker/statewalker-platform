import { observe } from "@statewalker/fsm.process/triggers";

type Form = { status: string; answer?: { value?: Record<string, unknown> } };

export const Greet = observe({ watch: ["form:ack"] }, (d) => {
  const form = d.get("form:ack") as Form | undefined;
  if (form?.status === "declined") return "done";
  if (form?.status !== "answered") return undefined;
  return { event: "done", assign: { ack: form.answer?.value } };
});
