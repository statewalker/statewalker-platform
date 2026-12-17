// The Trip process's triggers. Plan waits for both children; each ends on its choice, which the
// step that ends Plan assigns.
import { observe } from "@statewalker/fsm.process/triggers";

type Child = { process: string; status: string; event?: string };
type Request = { status: string; answer?: { action: string; value?: Record<string, unknown> } };

export const Plan = observe({ watch: ["child:*"] }, (d) => {
  const kids = d.list("child:").map((c) => d.get(`child:${c.name}`) as Child);
  const travel = kids.find((k) => k.process === "Travel" && k.status === "completed");
  const stay = kids.find((k) => k.process === "Stay" && k.status === "completed");
  return travel && stay
    ? { event: "planned", assign: { booking: { travel: travel.event, stay: stay.event } } }
    : undefined;
});

export const Confirm = observe({ watch: ["form:ok"] }, (d) => {
  const r = d.get("form:ok") as Request | undefined;
  const decision = r?.status === "answered" ? (r.answer?.value?.decision as string) : undefined;
  return decision && { event: decision, assign: { decision } };
});
