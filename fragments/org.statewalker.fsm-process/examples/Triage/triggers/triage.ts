// The Triage process's triggers. Classify's trigger checks the agent's outputs and ends the run
// on the severity it gave.
import { observe } from "@statewalker/fsm.process/triggers";

type Request = { status: string; answer?: { action: string; value?: Record<string, unknown> } };

export const Report = observe({ watch: ["form:issue"] }, (d) => {
  const r = d.get("form:issue") as Request | undefined;
  return r?.status === "answered" && r.answer?.value
    ? { event: "reported", assign: { issue: r.answer.value } }
    : undefined;
});

export const Classify = observe({ watch: ["var:severity", "var:component"] }, (d) => {
  const severity = d.get("var:severity");
  return d.get("var:component") && (severity === "high" || severity === "low")
    ? severity
    : undefined;
});
