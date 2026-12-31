// What a run asked and what came of it (statewalker-platform#952), folded from its history entries:
// each question with its addressee, its answer, who gave it (and in whose place) and when; and once
// the run ended, its outcome: the words its chart has for the event it ended with, and what its
// root instance's variables hold then. A run's own instance keeps the fold and reads on from its
// last entry, so a run with a long history costs each load what is new.

import type { ActorApi, HistoryEntry, ProcessState } from "@statewalker/fsm.process";
import type { AskedQuestion, RunHistory } from "./api.js";

/** The time a history entry's stamp was taken at (`20261210T081608123Z-000000`). */
export const stampTime = (stamp: string): number | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(\d{3})Z/.exec(stamp);
  if (!m) return undefined;
  const [y, mo, d, h, mi, sec, ms] = m.slice(1).map(Number) as number[];
  return Date.UTC(y as number, (mo as number) - 1, d, h, mi, sec, ms);
};

/** The questions a run's view lists: the latest. */
const LISTED = 200;
/** A value of the outcome longer than this is a document, not a result to read in a line. */
const LONG = 300;

/** The person an open request is addressed to by name (`ctx.form`'s `to`), if it names one. */
export const namedIn = (request: { addressee?: { actors?: { kind: string; id: string }[] } }) =>
  request.addressee?.actors?.find((a) => a.kind === "person")?.id;

type Fold = {
  since?: string;
  asked: Map<string, AskedQuestion>;
  hash?: string;
  /** The root's variables set since its start. */
  results: Map<string, unknown>;
  last?: { event: string; from: string[] };
  end?: { status: RunHistory["status"]; at?: number };
};

const keyOf = (e: { instance: string; state: string; visit: number }, id: string) =>
  `${e.instance}/${e.state}/${e.visit}/${id}`;

function add(fold: Fold, e: HistoryEntry) {
  const at = stampTime(e.stamp);
  if (e.type === "request") {
    const { id, kind, message, schema, options } = e.request;
    const to = namedIn(e.request);
    fold.asked.set(keyOf(e, id), {
      instance: e.instance,
      key: id,
      kind,
      message,
      ...(at !== undefined ? { at } : {}),
      ...(to ? { to } : {}),
      titles: Object.fromEntries(
        Object.entries(schema.properties ?? {}).flatMap(([name, p]) =>
          p.title ? [[name, p.title]] : [],
        ),
      ),
      ...(options ? { options } : {}),
    });
    for (const old of fold.asked.keys()) {
      if (fold.asked.size <= LISTED) break;
      fold.asked.delete(old);
    }
  } else if (e.type === "answer") {
    const question = fold.asked.get(keyOf(e, e.id));
    if (question)
      question.answer = {
        ...(e.actor !== "deadline" ? { by: e.actor.name ?? e.actor.id } : {}),
        ...(e.by ? { inPlaceBy: e.by.name ?? e.by.id } : {}),
        at: e.at,
        ...(e.answer.action === "accept"
          ? { value: e.answer.value }
          : { declined: e.answer.reason }),
      };
  }
  if (e.instance !== "root") return;
  if (e.type === "start") fold.hash = e.hash;
  if (e.type === "step") fold.last = { event: e.event, from: e.from };
  if (e.type === "end") fold.end = { status: e.status, ...(at !== undefined ? { at } : {}) };
  const changes = "variables" in e && e.type !== "start" ? e.variables : undefined;
  for (const [name, value] of Object.entries(changes?.set ?? {})) fold.results.set(name, value);
  for (const name of changes?.unset ?? []) fold.results.delete(name);
}

/** What the chart says of `event`, left from the state at `path` (from the chart's own key). */
function wordsOf(chart: ProcessState | undefined, path: string[], event: string) {
  const states = chart ? [chart] : [];
  for (const key of path.slice(1)) {
    const next = states.at(-1)?.states?.find((s) => s.key === key);
    if (!next) break;
    states.push(next);
  }
  for (const state of states.reverse()) {
    const said = state.events?.[event] as string | { description?: string } | undefined;
    const words = typeof said === "string" ? said : said?.description;
    if (words) return words;
  }
  return event;
}

const folds = new WeakMap<object, Map<string, Fold>>();

/** The history of `run`, read through `api`; `host` keeps what was read. */
export async function historyOf(host: object, api: ActorApi, run: string): Promise<RunHistory> {
  const runs = folds.get(host) ?? new Map<string, Fold>();
  folds.set(host, runs);
  // a fold of its own until it is read whole: two loads at once never add an entry twice
  const kept = runs.get(run);
  const fold: Fold = kept
    ? { ...kept, asked: new Map(kept.asked), results: new Map(kept.results) }
    : { asked: new Map(), results: new Map() };
  for (;;) {
    const page = await api.history(run, {
      ...(fold.since ? { since: fold.since } : {}),
      limit: 500,
    });
    for (const e of page.entries) add(fold, e);
    fold.since = page.entries.at(-1)?.stamp ?? fold.since;
    if (!page.next || page.entries.length === 0) break;
  }
  runs.set(run, fold);
  const asked = [...fold.asked.values()];
  if (!fold.end) return { asked };
  const definition = fold.hash
    ? await api.definition(fold.hash, { run }).catch(() => undefined)
    : undefined;
  const by = asked.findLast((q) => q.answer?.by && q.instance === "root")?.answer?.by;
  return {
    asked,
    status: fold.end.status,
    ...(fold.end.at !== undefined ? { endedAt: fold.end.at } : {}),
    ...(fold.end.status === "completed" && fold.last
      ? { outcome: wordsOf(definition?.chart, fold.last.from, fold.last.event) }
      : {}),
    ...(by ? { by } : {}),
    results: Object.fromEntries(
      [...fold.results].filter(([, v]) => (JSON.stringify(v) ?? "").length <= LONG),
    ),
  };
}
