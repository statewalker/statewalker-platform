// Layers that are answers: a data file's rows, or those of a query kept in a `.sql` file, asked of the
// SQL fragment where the application has it. An answer is given to the layer's instance as a file of
// shapes is, with a stamp of what it was asked of.

import {
  type Ctx,
  type Failed,
  failed,
  isFailed,
  nameOf,
  type Workspace,
} from "@statewalker/core.sdk";
import { SqlAnswers, type SqlAnswersApi } from "@statewalker/fragment.sql-tables/api";
import { giveBytes, type Instance } from "@statewalker/geo.shape-tiles";
import { MAX_ANSWERED, type NotOpened, type Params } from "./api.js";
import { shapesOf, wheresIn } from "./rows.js";

/** Of an answer, in characters. */
const MAX_SIZE = 20_000_000;
/** So long a failure that may pass is told without asking again, in ms. */
const TOLD = 30_000;
/** What is kept of failures. */
const FAILURES = 200;

/** What a failure of the engine means, where it has no error of its own here. */
const REASONS: Record<string, string> = {
  "no-memory": "it needs more memory than a query may take",
  "no-query": "the file holds no query",
  "no-time": "it takes too long",
  "not-a-database": "the database beside it can't be read",
  "not-a-table": "it is no table",
  "not-made": "it asks for data that a script makes: save them as a file",
  "old-excel": "an old or protected Excel file: save it as .xlsx, without a password",
  stopped: "it was stopped",
  "too-large": "the files it reads are too large together",
};
/** A file changed between two questions: it is asked again at once. */
const CHANGED = "changed";
/** What may be otherwise the next time, though no file changed. */
const PASSING = new Set(["no-memory", "no-time", "stopped"]);

const refusedOf = (answer: unknown) => {
  const { code, data } = (answer as Failed<string, Record<string, unknown>>)["~failed"];
  return { code, data };
};
function told(answer: unknown, file: string): NotOpened {
  const { code, data } = refusedOf(answer);
  if (code === "not-found") return failed(code, { file });
  if (code === "no-engine") return failed(code, { file });
  if (code === "not-yours") return failed(code, { file });
  const reason = REASONS[code] ?? data.message ?? data.reason ?? code;
  return failed("no-answer", { file, reason: String(reason).slice(0, 1000) });
}

/** What is asked of a file, as the files are now. */
export interface Asking {
  /** Apart from the file, what makes it a layer of its own: the values given. */
  values: string;
  reads: string[];
  names: string[];
  stamp: string;
  /** The shapes, as a GeoJSON file. */
  shapes(): Promise<string | NotOpened | undefined>;
}

export async function askingOf(
  workspace: Workspace,
  caller: Ctx["caller"],
  uri: string,
  params: Params = {},
): Promise<Asking | NotOpened> {
  const file = nameOf(uri);
  if (!workspace.registry.has(SqlAnswers.id)) return failed("no-engine", { file });
  const answers = workspace.requireFor(SqlAnswers, caller) as SqlAnswersApi;
  const question = await answers.question(uri);
  if (isFailed(question)) return told(question, file);
  const { sql, names, reads, stamp } = question as Exclude<typeof question, Failed<string, object>>;
  // a name without a value is null: a query can say what it does then
  const values = Object.fromEntries(names.map((name) => [name, params[name] ?? null]));
  const given = names.length ? JSON.stringify(values) : "";
  const shapes = async () => {
    let ask = sql;
    if (ask === undefined) {
      const tables = await answers.tables(uri, stamp);
      if (isFailed(tables) && refusedOf(tables).code === CHANGED) return undefined;
      if (isFailed(tables)) return told(tables, file);
      const its = (tables as Exclude<typeof tables, Failed<string, object>>).find(
        ({ columns }) => wheresIn(columns).length,
      );
      if (!its) return failed("no-places", { file });
      ask = `SELECT * FROM "${its.name.replaceAll('"', '""')}"`;
    }
    const answer = await answers.answer(uri, ask, {
      ...(names.length && { params: values }),
      ...{ rows: MAX_ANSWERED, size: MAX_SIZE, stamp },
    });
    if (isFailed(answer)) {
      if (refusedOf(answer).code === CHANGED) return undefined;
      const why = told(answer, file);
      return PASSING.has(refusedOf(answer).code) ? passing(why) : why;
    }
    const { columns, rows, more } = answer as Exclude<typeof answer, Failed<string, object>>;
    const wheres = wheresIn(columns);
    if (!wheres.length) return failed("no-places", { file });
    if (more) return failed("too-many-rows", { file, max: MAX_ANSWERED });
    for (const where of wheres) {
      const { text, count } = shapesOf(columns, rows, where);
      // columns may be so called and hold something else, as meters
      if (count || !rows.length) return text;
    }
    return failed("no-places", { file });
  };
  return { values: given, reads, names, stamp: JSON.stringify([stamp, given]), shapes };
}

const passings = new WeakSet<object>();
const passing = <T extends object>(why: T): T => {
  passings.add(why);
  return why;
};

interface Going {
  stamp: string;
  done: Promise<void>;
  /** Somebody waits no more, and is told. */
  late?: true;
}
type Filled = Instance & { expects(reads: string[]): Promise<void> };

/** The answers that are waited for, and why others were none. */
export class Answers {
  readonly #going = new Map<string, Going>();
  readonly #failed = new Map<string, { stamp: string; why: NotOpened; until: number }>();

  failure(key: string, stamp: string): NotOpened | undefined {
    const its = this.#failed.get(key);
    return its?.stamp === stamp && its.until > Date.now() ? its.why : undefined;
  }
  /** Asks, unless it is asked already, and waits for `ms`. True when the answer, or a failure, is
   * there; otherwise `tell` is called once it is. */
  async take(
    key: string,
    instance: Filled,
    file: string,
    asking: Asking,
    ms: number,
    tell: () => void,
    filled: () => Promise<void>,
  ): Promise<boolean> {
    const { stamp } = asking;
    for (let going = this.#going.get(key); ; going = this.#going.get(key)) {
      if (!going) {
        const mine: Going = { stamp, done: Promise.resolve() };
        mine.done = this.#ask(key, instance, file, asking, filled).then(() => {
          this.#going.delete(key);
          if (mine.late) tell();
        });
        going = mine;
        this.#going.set(key, mine);
      }
      const waited = going;
      const start = Date.now();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const over = new Promise<false>((done) => {
        timer = setTimeout(() => done(false), Math.max(0, ms));
      });
      const there = await Promise.race([waited.done.then(() => true), over]);
      clearTimeout(timer);
      if (!there) {
        waited.late = true;
        return false;
      }
      if (waited.stamp === stamp) return true;
      ms -= Date.now() - start;
    }
  }

  async #ask(
    key: string,
    instance: Filled,
    file: string,
    { stamp, reads, shapes }: Asking,
    filled: () => Promise<void>,
  ): Promise<void> {
    let why: NotOpened | undefined;
    try {
      const its = await shapes();
      if (typeof its === "string") {
        await instance.expects(reads);
        await giveBytes(instance, file, new TextEncoder().encode(its), stamp);
        await filled();
      } else why = its;
    } catch (e) {
      console.error("A layer was not asked for:", e);
      const reason = e instanceof Error ? e.message : String(e);
      why = passing(failed("no-answer", { file: nameOf(file), reason }));
    }
    this.#failed.delete(key);
    if (!why) return;
    const until = passings.has(why) ? Date.now() + TOLD : Number.POSITIVE_INFINITY;
    this.#failed.set(key, { stamp, why, until });
    const [oldest] = this.#failed.keys();
    if (this.#failed.size > FAILURES && oldest) this.#failed.delete(oldest);
  }
}
