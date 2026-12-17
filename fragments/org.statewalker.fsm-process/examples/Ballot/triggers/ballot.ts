// The Ballot process's trigger: the voter's choice is the event the ballot ends on, and its vote.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: { choice?: string } } };

export const Cast = observe({ watch: ["form:ballot"] }, (d) => {
  const r = d.get("form:ballot") as Request | undefined;
  const choice = r?.status === "answered" ? r.answer?.value?.choice : undefined;
  return choice && { event: choice, assign: { vote: choice } };
});
