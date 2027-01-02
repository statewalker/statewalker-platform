// What a site keeps beside its pages, in `.site/state.json` of its folder: the evidence of each
// topic, what each page was saved with, what the verification did, and the run under way (so that
// it goes on after a restart). It goes with the folder: synced, versioned and shared with it. A
// member may have changed the file: what does not read as it should is as if it were not there.

import { WEB } from "./addresses.js";
import type { Also } from "./also.js";
import type { PageCharts } from "./charts.js";
import type { PageFlow } from "./diagrams.js";
import type { Fact, Statement, Written } from "./page.js";
import { hashOf } from "./words.js";

/** What was found for a topic. */
export interface TopicEvidence {
  /** The searches made for it. */
  searches: string[];
  /** The passages judged for it, by their fingerprints. */
  seen: string[];
  /** The facts kept, by their ids. */
  facts: string[];
  /** Those a person asked for: the section must have them. */
  wanted?: string[];
}

export interface Change {
  /** The statement as it was, and as it is; none: removed. */
  from: string;
  to?: string;
  reason: string;
}

export interface SavedPage {
  /** The page as it was saved: its text's fingerprint, and its blocks'. */
  hash: string;
  blocks: string[];
  /** The fingerprint of its topics and their evidence: another one, and it is out of date. */
  key: string;
  /** The heading of its list of sources, in the language it was written in. */
  sources: string;
  topics: string[];
  written: [topic: string, Written][];
  at: number;
}

export interface PageRecord {
  topics: Record<string, TopicEvidence>;
  facts: Record<string, Fact>;
  saved?: SavedPage;
  mark?: "outdated" | "nothing" | "failed";
  error?: string;
  /** What its last verification did. */
  checked: number;
  changes: Change[];
  /** A person's paragraphs the sources do not support, each with why. */
  unsupported: Change[];
  /** Its charts, in a site of notebooks; none: not chosen yet, or its tables changed under them. */
  charts?: PageCharts;
  /** The flow drawn on a page about code; none: not looked for. */
  flow?: PageFlow;
  /** A page added with its text (`add-page`): its blocks as they were added, which the page gives
   * up when it is asked to be written from the site's files. */
  given?: { blocks: string[]; sources: string };
  /** The other pages it leads to. */
  also?: Also;
}

/** Two statements of the site that cannot both be true. */
export interface Conflict {
  a: { file: string; text: string };
  b: { file: string; text: string };
  reason: string;
}

/** A topic being written. */
export interface Draft {
  written: Written;
  /** Those that failed, by their number in the text; "again": the ones written again. */
  failed: { at: number; reason: string }[];
  /** What each statement written again was, by its number. */
  was: Record<number, { from: string; reason: string }>;
  checked: number;
  changes: Change[];
  /** Once some went, those that leaned on them as they were, by their number. */
  leaning?: Record<number, Statement>;
}

export type Phase =
  | "gather"
  | "write"
  | "support"
  | "coherence"
  | "rewrite"
  | "leaning"
  | "charts"
  | "flow"
  | "save"
  | "put"
  | "yours";

export interface Run {
  job: string;
  pages: string[];
  /** The page it works on, by its number, what it does there, and for which topic. */
  at: number;
  phase: Phase;
  topic: number;
  round: number;
  searches: string[];
  /** What the page is written from (`SavedPage.key`), as it was when its writing began. */
  key: string;
  drafts: Record<string, Draft>;
  /** The page's new text, kept before it is written: a run cut there writes it again, and never
   * takes its own text for a person's. With what was saved before, should it not be written, and
   * the fingerprint of the page it was made from (none: there was no page). */
  put?: { text: string; from?: string; before?: SavedPage };
  /** The pages written, and how many were left for the next run. */
  written: string[];
  left: number;
  /** Requests that failed: of this step, and pages one after the other. */
  tries: number;
  failures: number;
  /** The pairs still to be compared across pages, once the pages are written. */
  pairs?: { a: Conflict["a"]; b: Conflict["b"] }[];
}

export interface SiteState {
  version: 1;
  pages: Record<string, PageRecord>;
  conflicts: Conflict[];
  /** The tables the charts read, by the name of their copy in the site's `data`. */
  data?: Record<string, { path: string; columns: string[] }>;
  run?: Run;
  /** When its pages were last checked against its files. */
  checked?: number;
}

export const emptyState = (): SiteState => ({ version: 1, pages: {}, conflicts: [] });
export const emptyPage = (): PageRecord => ({
  topics: {},
  facts: {},
  checked: 0,
  changes: [],
  unsupported: [],
});

export type Shape = (value: unknown) => boolean;
export const str: Shape = (v) => typeof v === "string";
const like =
  (form: RegExp): Shape =>
  (v) =>
    typeof v === "string" && form.test(v);
export const num: Shape = (v) => typeof v === "number";
export const each =
  (is: Shape): Shape =>
  (v) =>
    Array.isArray(v) && v.every(is);
export const record =
  (is: Shape): Shape =>
  (v) =>
    !!v && typeof v === "object" && !Array.isArray(v) && Object.values(v).every(is);
export const maybe =
  (is: Shape): Shape =>
  (v) =>
    v === undefined || is(v);
export const has =
  (fields: Record<string, Shape>): Shape =>
  (v) =>
    !!v &&
    typeof v === "object" &&
    Object.entries(fields).every(([k, is]) => is((v as Record<string, unknown>)[k]));

const step = { op: str, of: each(str), result: str };
const statement = has({
  text: str,
  facts: each(str),
  computed: maybe(has({ ...step, steps: maybe(each(has(step))) })),
});
const written = each(each(statement));
const changes = each(has({ from: str, to: maybe(str), reason: str }));
const end = has({ file: str, text: str });
const savedShape = has({
  hash: str,
  blocks: each(str),
  key: str,
  sources: str,
  topics: each(str),
  written: each((v) => Array.isArray(v) && str(v[0]) && written(v[1])),
  at: num,
});
const steps = { from: str, to: str, does: str, facts: each(str) };
const pageShape = has({
  topics: record(
    has({ searches: each(str), seen: each(str), facts: each(str), wanted: maybe(each(str)) }),
  ),
  facts: record(
    has({
      id: str,
      statement: str,
      quote: str,
      path: str,
      section: str,
      place: has({
        ...Object.fromEntries(
          ["startLine", "endLine", "page", "startRow", "endRow", "slide", "time"].map((k) => [
            k,
            maybe(num),
          ]),
        ),
        sheet: maybe(str),
      }),
      at: maybe(has({ commit: like(/^[0-9a-f]{40,64}$/), web: maybe(like(WEB)) })),
    }),
  ),
  saved: maybe(savedShape),
  mark: maybe(str),
  error: maybe(str),
  checked: num,
  changes,
  unsupported: changes,
  given: maybe(has({ blocks: each(str), sources: str })),
  also: maybe(has({ files: each(str), line: str })),
  flow: maybe(
    has({
      topic: str,
      steps: each(has(steps)),
      dropped: each(has({ ...steps, reason: str })),
    }),
  ),
  charts: maybe(
    has({
      drawn: each(
        has({
          topic: str,
          path: str,
          data: str,
          kind: str,
          x: str,
          y: str,
          by: maybe(str),
          title: str,
        }),
      ),
      dropped: each(has({ title: str, path: str, reason: str })),
    }),
  ),
});
const runShape = has({
  job: str,
  pages: each(str),
  at: num,
  phase: str,
  topic: num,
  round: num,
  searches: each(str),
  key: str,
  drafts: record(
    has({
      written,
      failed: each(has({ at: num, reason: str })),
      was: record(has({ from: str, reason: str })),
      checked: num,
      changes,
      leaning: maybe(record(statement)),
    }),
  ),
  put: maybe(has({ text: str, from: maybe(str), before: maybe(savedShape) })),
  written: each(str),
  left: num,
  tries: num,
  failures: num,
  pairs: maybe(each(has({ a: end, b: end }))),
});

export function readState(text: string | undefined): SiteState {
  const state = emptyState();
  let kept: Partial<SiteState>;
  try {
    kept = JSON.parse(text ?? "") as Partial<SiteState>;
  } catch {
    return state;
  }
  if (kept?.version !== 1) return state;
  if (kept.pages && typeof kept.pages === "object")
    for (const [file, page] of Object.entries(kept.pages))
      if (pageShape(page)) state.pages[file] = page;
  if (each(has({ a: end, b: end, reason: str }))(kept.conflicts))
    state.conflicts = kept.conflicts as Conflict[];
  if (kept.data && record(has({ path: str, columns: each(str) }))(kept.data))
    state.data = Object.fromEntries(
      // the runtime writes and removes these: a name leads nowhere else
      Object.entries(kept.data).filter(([name]) => /^[\p{L}\p{N}_-]+\.csv$/u.test(name)),
    );
  if (runShape(kept.run)) state.run = kept.run;
  if (num(kept.checked)) state.checked = kept.checked;
  return state;
}

/** Leaves the page's new text of `state.run` that was not written: what is saved is again what
 * stands in the page, `text`. */
export function takeBack(state: SiteState, text: string | undefined): void {
  const { run } = state;
  const file = run?.pages[run.at];
  const record = file === undefined ? undefined : state.pages[file];
  if (!run?.put || !record) return;
  const { put } = run;
  run.put = undefined;
  const now = text === undefined ? undefined : hashOf(text);
  // written, and its state was not kept
  if (now === hashOf(put.text)) return;
  run.written = run.written.filter((f) => f !== file);
  const { saved } = record;
  if (now === put.from || !saved) {
    record.saved = put.before;
    return;
  }
  // a person changed it since: what the model wrote, before or now, is not theirs
  record.saved = {
    ...(put.before ?? { ...saved, hash: "", key: "" }),
    blocks: [...new Set([...(put.before?.blocks ?? []), ...saved.blocks])],
  };
}

export const statementsOf = (written: Written): Statement[] => written.flat();
