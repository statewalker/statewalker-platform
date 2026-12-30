// What a statement of a script, or of a person, may be on a project's database
// (statewalker/statewalker-root#1148). The database is that of the project's data instance, where the
// host and the blobs have tables of their own: a statement that names one is refused, and so is one
// that opens another database or a transaction. `reads` tells a statement that only reads.
//
// It splits SQL into words, quoted names, texts and signs, as SQLite does, and judges those: what a
// comment or a text says is no word of the statement.

/** The host's tables, and the prefixes of the blobs' and of the runtime's own. */
const TAKEN = new Set(["kv", "_job", "_job_log", "_jobs"]);
export const BLOB_TABLES = "blobs";
const PREFIXES = [`fs_${BLOB_TABLES}_`, "_cf_"];
export const isTaken = (name: string): boolean => {
  const n = name.toLowerCase();
  return TAKEN.has(n) || PREFIXES.some((p) => n.startsWith(p));
};

/** The pragmas that tell what is there. */
const PRAGMAS = new Set([
  "table_info",
  "table_xinfo",
  "table_list",
  "index_list",
  "index_info",
  "index_xinfo",
  "foreign_key_list",
]);
const REFUSED = new Set([
  "attach",
  "detach",
  "vacuum",
  "begin",
  "commit",
  "end",
  "rollback",
  "savepoint",
  "release",
]);
const READING = new Set(["select", "with", "values", "explain", "pragma"]);
const WRITING = new Set([
  "insert",
  "update",
  "delete",
  "replace",
  "create",
  "drop",
  "alter",
  "reindex",
  "analyze",
]);

type Piece = { kind: "word" | "name" | "text" | "sign"; text: string };
/** One statement: where it is in the text, and its pieces. */
interface Statement {
  sql: string;
  pieces: Piece[];
}

const CLOSES: Record<string, string> = { "'": "'", '"': '"', "`": "`", "[": "]" };
const WORD = /[A-Za-z_\u0080-\uffff][\w$\u0080-\uffff]*/y;

/** Whether these pieces begin a trigger, whose body holds statements of its own up to its END. */
const inTrigger = (pieces: Piece[]) =>
  pieces[0]?.text.toLowerCase() === "create" &&
  /^(trigger|temp|temporary)$/i.test(pieces[1]?.text ?? "") &&
  pieces.slice(1, 3).some((p) => p.text.toLowerCase() === "trigger") &&
  !(pieces.at(-1)?.text.toLowerCase() === "end" && pieces.at(-2)?.text === ";");

/** The statements of `sql`; empty ones left out. */
function split(sql: string): Statement[] {
  const statements: Statement[] = [];
  let pieces: Piece[] = [];
  let start = 0;
  const close = (end: number) => {
    if (pieces.length) statements.push({ sql: sql.slice(start, end), pieces });
    pieces = [];
    start = end + 1;
  };
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    if (/\s/.test(c)) {
      i++;
    } else if (sql.startsWith("--", i)) {
      const end = sql.indexOf("\n", i);
      i = end < 0 ? sql.length : end;
    } else if (sql.startsWith("/*", i)) {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 2;
    } else if (CLOSES[c]) {
      const closing = CLOSES[c];
      let text = "";
      let at = i + 1;
      for (; ; at++) {
        if (at >= sql.length) throw new Error(`A quote ${c} is not closed`);
        if (sql[at] !== closing) text += sql[at];
        else if (closing !== "]" && sql[at + 1] === closing) text += sql[at++];
        else break;
      }
      pieces.push({ kind: c === "'" ? "text" : "name", text });
      i = at + 1;
    } else if (c === ";" && !inTrigger(pieces)) {
      close(i++);
    } else {
      WORD.lastIndex = i;
      const word = WORD.exec(sql)?.[0];
      pieces.push({ kind: word ? "word" : "sign", text: word ?? c });
      i += word?.length ?? 1;
    }
  }
  close(sql.length);
  return statements;
}

/** Refuses what no statement here may be; gives them one by one, and whether they only read. */
export function checked(sql: string): { statements: string[]; reads: boolean } {
  if (typeof sql !== "string") throw new Error("SQL is a text");
  const statements = split(sql);
  for (const { pieces } of statements) {
    for (const { kind, text } of pieces)
      if (kind !== "sign" && isTaken(text))
        throw new Error(
          `"${text}" is a name of the platform's own: use another, or give it as a value (?)`,
        );
    const first = pieces[0]?.text.toLowerCase() ?? "";
    if (REFUSED.has(first))
      throw new Error(
        `${first.toUpperCase()} is not for a script: statements given together are applied together`,
      );
    if (first === "pragma" && !PRAGMAS.has(pieces.at(1)?.text.toLowerCase() ?? ""))
      throw new Error("This PRAGMA is not for a script");
  }
  const reads = statements.every(
    ({ pieces }) =>
      READING.has(pieces[0]?.text.toLowerCase() ?? "") &&
      !pieces.some(
        ({ kind, text }, i) =>
          // replace(…) is a function too
          kind === "word" && WRITING.has(text.toLowerCase()) && pieces[i + 1]?.text !== "(",
      ),
  );
  return { statements: statements.map((s) => s.sql), reads };
}
