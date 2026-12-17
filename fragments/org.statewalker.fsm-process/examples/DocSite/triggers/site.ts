// DocSite's triggers. Plan's checks the table of contents; Sections' and Revise's wait for each
// child they started (`job:<key>`); Review's sends sections back once, then lets the site through.
import { observe } from "@statewalker/fsm.process/triggers";
import { readToc, type TocItem } from "../lib/site.ts";

type Job = { status: string; outcome?: { event?: string; status?: string }; error?: string };
type Request = { status: string; answer?: { value?: Record<string, unknown> } };

export const Plan = observe({ watch: ["var:toc", "var:inventory"] }, (d) => {
  const read = readToc(d.get("var:toc"));
  if ("problem" in read) return { event: "replan", facts: { reason: read.problem } };
  return Array.isArray(d.get("var:inventory"))
    ? "planned"
    : { event: "replan", facts: { reason: "inventory is not a list of paths" } };
});

/** How each child under `key(id)` ended, once all have. */
function ends(d: { get(key: string): unknown }, ids: string[], key: (id: string) => string) {
  const out: Record<string, string> = {};
  for (const id of ids) {
    const job = d.get(`job:${key(id)}`) as Job | undefined;
    if (!job || job.status === "pending" || job.status === "blocked") return undefined;
    out[id] = job.status === "done" ? (job.outcome?.event ?? job.status) : job.status;
  }
  return out;
}

export const Sections = observe({ watch: ["job:*", "var:toc"] }, (d) => {
  const toc = (d.get("var:toc") as TocItem[] | undefined) ?? [];
  const written = ends(
    d,
    toc.map((s) => s.id),
    (id) => `section-${id}`,
  );
  return written && { event: "written", assign: { written } };
});

export const Assemble = observe({ watch: ["var:pages"] }, (d) =>
  d.get("var:pages") ? "assembled" : undefined,
);

export const Overview = observe({ watch: ["file:/site/index.md"] }, (d) =>
  d.get("file:/site/index.md") ? "overviewed" : undefined,
);

export const CheckLinks = observe({ watch: ["var:links"] }, (d) =>
  d.get("var:links") ? "checked" : undefined,
);

export const Review = observe({ watch: ["var:review", "var:sendBack", "var:round"] }, (d) => {
  if (typeof d.get("var:review") !== "string") return undefined;
  const sendBack = d.get("var:sendBack");
  const round = (d.get("var:round") as number | undefined) ?? 0;
  const items = Array.isArray(sendBack)
    ? (sendBack as { id?: unknown; reason?: unknown }[]).filter(
        (s) => typeof s?.id === "string" && typeof s.reason === "string",
      )
    : [];
  if (!items.length || round >= 1) return "coherent";
  return {
    event: "revise",
    facts: { reason: items.map((s) => `${s.id}: ${s.reason}`).join("\n") },
    assign: { round: round + 1, toRevise: items },
  };
});

export const Revise = observe({ watch: ["job:*", "var:toRevise", "var:round"] }, (d) => {
  const items = (d.get("var:toRevise") as { id: string }[] | undefined) ?? [];
  const round = d.get("var:round") as number;
  const revised = ends(
    d,
    items.map((s) => s.id),
    (id) => `revise-${round}-${id}`,
  );
  return revised && { event: "revised", assign: { revised } };
});

export const Approve = observe({ watch: ["form:publish"] }, (d) => {
  const r = d.get("form:publish") as Request | undefined;
  const value = r?.status === "answered" ? r.answer?.value : undefined;
  if (!value) return undefined;
  return value.decision === "approve"
    ? { event: "approve", assign: { decision: value } }
    : {
        event: "reject",
        facts: { reason: (value.comment as string | undefined) ?? "No reason given." },
        assign: { decision: value },
      };
});
