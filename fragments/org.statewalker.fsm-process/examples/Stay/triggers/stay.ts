// The Stay process's trigger: the choice is the event it ends on, and its output.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: { choice?: string } } };

export const Choose = observe({ watch: ["form:stay"] }, (d) => {
  const r = d.get("form:stay") as Request | undefined;
  const choice = r?.status === "answered" ? r.answer?.value?.choice : undefined;
  return choice && { event: choice, assign: { choice: choice } };
});
