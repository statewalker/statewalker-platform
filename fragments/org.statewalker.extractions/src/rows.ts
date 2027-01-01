// Typed rows for a script's `ai.extract` (org.statewalker.scripts): the files it names, read as those
// of a definition are, their answers kept beside them. A few files for each request, which the
// script's side counts before it makes the next.

import type { RowsFromFilesApi } from "@statewalker/fragment.scripts/api";
import { hashOf } from "@statewalker/fragment.sites/checked";
import type { ModelApi } from "@statewalker/system.agents/api";
import { Store, SUFFIX } from "./api.js";
import { readDefinition } from "./extract.js";
import {
  answers,
  keepFailed,
  keepOne,
  keysOf,
  LIMITS,
  Moved,
  missingOf,
  planOf,
  readFiles,
  type Scope,
  textsIn,
  tokensIn,
} from "./fill.js";

const TABLE = "rows";

export const rowsFromFiles = (scope: Scope): RowsFromFilesApi => ({
  async from({ project, files, fields, options, going }, { taken, model: step, left }) {
    const { each, about, larger } = options;
    const read = readDefinition(
      JSON.stringify({ files, about, larger, tables: { [TABLE]: { each, fields } } }),
    );
    if (read.problems)
      throw new Error(
        `The rows can't be asked for: ${read.problems.map((p) => `${p.at} ${p.message}`).join("; ")}`,
      );
    const { definition } = read;
    const store = scope.workspace.requireFor(Store, undefined);
    const plan = await planOf(scope, `${project}/${TABLE}${SUFFIX}`, definition, taken);
    const keys = keysOf(plan.units);
    // one place in the store for each thing that is asked: fields that changed leave the old answers
    await store.use(`${project}#${hashOf(JSON.stringify([files, keys]))}`, textsIn(plan), keys);
    if (!going) await store.forgetFailed(textsIn(plan), keys);
    const missing = await missingOf(scope, plan);
    if (missing.length) {
      const some: typeof missing = [];
      let budget = left;
      for (const one of missing) {
        if (some.length === LIMITS.atOnce) break;
        if (tokensIn(one.document) > budget) continue;
        budget -= tokensIn(one.document);
        some.push(one);
      }
      if (!some.length)
        throw new Error(
          `What is left of the limit, ${left} tokens, is too little for the next document`,
        );
      const model = { step } as ModelApi;
      const done = await Promise.allSettled(
        some.map(({ document, units }) => keepOne(scope, model, definition, document, units, "")),
      );
      const refused = done.flatMap((d, i) =>
        d.status === "rejected" && !(d.reason instanceof Moved)
          ? [{ ...(some[i] as (typeof some)[number]), why: d.reason as Error }]
          : [],
      );
      // the model answers others: this text is at fault, and holds up nothing else
      if (refused.length && refused.length === some.length && !(await answers(model)))
        throw refused[0]?.why;
      for (const { document, units, why } of refused) await keepFailed(scope, document, units, why);
      const more = missing.length - some.length;
      if (more || done.some((d) => d.status === "rejected")) return { more: Math.max(1, more) };
    }
    const all = await readFiles(scope, plan);
    return {
      rows: all.flatMap(({ kept }, i) => {
        const uri = plan.documents[i]?.uri as string;
        const parts = kept.get(TABLE) ?? [];
        if (each !== undefined)
          return parts.flatMap((k) => k.rows.map((row) => ({ uri, row: row as Json })));
        // a field of a table of one row is kept by itself
        const row = Object.assign({}, ...parts.flatMap((k) => k.rows)) as Json;
        const whole = Object.fromEntries(fields.map(({ name }) => [name, row[name] ?? null]));
        // one that the model gave nothing on is a problem, no row of nothing
        return parts.some((k) => k.rows.length || !k.failed) ? [{ uri, row: whole as Json }] : [];
      }),
      problems: all.flatMap(({ kept, problem, state }, i) => {
        const uri = plan.documents[i]?.uri as string;
        if (state === "no text") return [{ uri, message: problem ?? "no-text" }];
        // fields are kept by themselves, and one reason may be that of them all
        const told = new Map(
          (kept.get(TABLE) ?? []).flatMap((k) =>
            k.problems.map(({ field, message }) => [
              `${field} ${message}`,
              { uri, ...(field ? { field } : {}), message },
            ]),
          ),
        );
        return [...told.values()];
      }),
      leftOut: plan.leftOut.length,
    };
  },
});
type Json = Record<string, unknown>;
