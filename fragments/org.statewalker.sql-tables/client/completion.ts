// What the SQL editor completes: the tables and their columns, DuckDB's functions, and the keywords,
// which the language's own mode gives.

import { autocompletion, type CompletionSource } from "@codemirror/autocomplete";
import { PostgreSQL, SQLDialect, schemaCompletionSource } from "@codemirror/lang-sql";
import type { Extension } from "@codemirror/state";
import type { TableInfo } from "../src/api.js";

/** DuckDB takes names in any case: "Budget" needs no quotes. */
const names = SQLDialect.define({ caseInsensitiveIdentifiers: true });

/** The columns of every table and the functions, where a word stands alone. */
function words(tables: readonly TableInfo[], functions: readonly string[]): CompletionSource {
  const columns = new Map(
    tables.flatMap((t) => t.columns.map((c) => [c.name, `${c.type}, ${t.name}`] as const)),
  );
  const options = [
    ...[...columns].map(([name, detail]) => ({
      label: name,
      apply: /^[a-z_][a-z0-9_]*$/i.test(name) ? name : `"${name.replaceAll('"', '""')}"`,
      detail,
      type: "property",
      boost: 2,
    })),
    ...functions.map((name) => ({ label: name, type: "function", boost: -50 })),
  ];
  return (context) => {
    const word = context.matchBefore(/[\p{L}_][\p{L}\p{N}_]*/u);
    // after a point the table's own columns are asked for
    if (!word || context.state.sliceDoc(word.from - 1, word.from) === ".") return null;
    return { from: word.from, options, validFor: /^[\p{L}\p{N}_]*$/u };
  };
}

export function completes(tables: readonly TableInfo[], functions: readonly string[]): Extension {
  const schema = Object.fromEntries(
    tables.map((t) => [
      // a point in a tab's name is no schema's
      t.name.replaceAll(".", "\\."),
      t.columns.map((c) => ({ label: c.name, detail: c.type, type: "property" })),
    ]),
  );
  return [
    autocompletion(),
    PostgreSQL.language.data.of({
      autocomplete: schemaCompletionSource({ dialect: names, schema }),
    }),
    PostgreSQL.language.data.of({ autocomplete: words(tables, functions) }),
  ];
}
