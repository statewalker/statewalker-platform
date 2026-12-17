// The TeamPoll process's triggers. Poll waits for every child: a ballot ends on the voter's
// answer (`yes`, `no`, `abstain`), and the count is assigned with the step that ends the poll.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: Record<string, unknown> } };
type Child = { status: string; event?: string };

export const Ask = observe({ watch: ["form:setup"] }, (d) => {
  const r = d.get("form:setup") as Request | undefined;
  return r?.status === "answered" && r.answer?.value
    ? { event: "asked", assign: { poll: r.answer.value } }
    : undefined;
});

export const Poll = observe({ watch: ["child:*", "var:poll"] }, (d) => {
  const poll = d.get("var:poll") as { voters: string } | undefined;
  const expected = (poll?.voters ?? "").split(",").filter((v) => v.trim()).length;
  const kids = d.list("child:").map((c) => d.get(`child:${c.name}`) as Child);
  if (kids.length < expected || kids.some((k) => k.status === "running")) return undefined;
  const tally = { yes: 0, no: 0, abstain: 0 };
  for (const kid of kids) {
    if (kid.event === "yes" || kid.event === "no" || kid.event === "abstain") tally[kid.event]++;
  }
  return { event: tally.yes > tally.no ? "carried" : "rejected", assign: { tally } };
});
