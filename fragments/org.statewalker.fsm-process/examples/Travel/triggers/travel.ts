// The Travel process's trigger: the choice is the event it ends on, and its output.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: { choice?: string } } };

export const Choose = observe({ watch: ["form:travel"] }, (d) => {
  const r = d.get("form:travel") as Request | undefined;
  const choice = r?.status === "answered" ? r.answer?.value?.choice : undefined;
  return choice && { event: choice, assign: { choice: choice } };
});
