import * as fs from "node:fs/promises";
import * as nodePath from "node:path";
import { DurableObject } from "cloudflare:workers";
// ../../node_modules/.pnpm/@statewalker+db-sqlite@0.1.4/node_modules/@statewalker/db-sqlite/dist/index.mjs
function newDbCallQueue(name, closeEngine) {
	let tail = Promise.resolve();
	let closing;
	const enqueue = (fn) => {
		const result = tail.then(fn);
		tail = result.catch(() => void 0);
		return result;
	};
	return {
		run: (fn) => closing ? Promise.reject(/* @__PURE__ */ new Error(`${name}: the database is closed`)) : enqueue(fn),
		close: () => {
			closing ??= enqueue(closeEngine);
			return closing;
		}
	};
}
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const isPlainObject = (value) => {
	const proto = Object.getPrototypeOf(value);
	return proto === Object.prototype || proto === null;
};
/** A bigint within ±(2^53 - 1) as a number; arrays and plain objects converted in place. */
function safeInteger(value) {
	if (typeof value === "bigint") return value >= MIN_SAFE && value <= MAX_SAFE ? Number(value) : value;
	if (Array.isArray(value)) for (let i = 0; i < value.length; i++) value[i] = safeInteger(value[i]);
	else if (value !== null && typeof value === "object" && isPlainObject(value)) {
		const record = value;
		for (const key in record) record[key] = safeInteger(record[key]);
	}
	return value;
}
/**
* Integers within ±(2^53 - 1) become numbers, larger ones stay bigints (no precision loss), in
* every column and inside list, struct and map values. The rows are converted in place.
*/
function toSafeIntegers(rows) {
	for (const row of rows) {
		const record = row;
		for (const key in record) record[key] = safeInteger(record[key]);
	}
	return rows;
}
const SEMI = 0;
const WS = 1;
const OTHER = 2;
const EXPLAIN = 3;
const CREATE = 4;
const TEMP = 5;
const TRIGGER = 6;
const END = 7;
/** trans[state][token]; states 0 INVALID, 1 START, 2 NORMAL, 3 EXPLAIN, 4 CREATE, 5 TRIGGER, 6 SEMI, 7 END. */
const TRANS = [
	[
		1,
		0,
		2,
		3,
		4,
		2,
		2,
		2
	],
	[
		1,
		1,
		2,
		3,
		4,
		2,
		2,
		2
	],
	[
		1,
		2,
		2,
		2,
		2,
		2,
		2,
		2
	],
	[
		1,
		3,
		3,
		2,
		4,
		2,
		2,
		2
	],
	[
		1,
		4,
		2,
		2,
		2,
		4,
		5,
		2
	],
	[
		6,
		5,
		5,
		5,
		5,
		5,
		5,
		5
	],
	[
		6,
		6,
		5,
		5,
		5,
		5,
		5,
		7
	],
	[
		1,
		7,
		5,
		5,
		5,
		5,
		5,
		5
	]
];
const KEYWORDS = {
	create: CREATE,
	temp: TEMP,
	temporary: TEMP,
	trigger: TRIGGER,
	end: END,
	explain: EXPLAIN
};
const isIdChar = (c) => /[A-Za-z0-9_$]/.test(c) || c.charCodeAt(0) >= 128;
/** SQLite's whitespace (sqlite3Isspace): space, \t, \n, \v, \f, \r. */
const isSpace = (c) => c === " " || c === "	" || c === "\n" || c === "\v" || c === "\f" || c === "\r";
/**
* The end (exclusive) of a variable token starting at `i` (`$`, `:`, `@` or `#`), as SQLite's
* tokenizer reads it: identifier characters and `::`, and the Tcl form `$name(…)`, which runs to
* the first `)` (included) or whitespace, quotes and semicolons included.
*/
function variableEnd(sql, i) {
	let j = i + 1;
	let n = 0;
	while (j < sql.length) {
		const c = sql[j];
		if (isIdChar(c)) {
			n++;
			j++;
		} else if (c === "(" && n > 0) {
			j++;
			while (j < sql.length && !isSpace(sql[j]) && sql[j] !== ")") j++;
			if (sql[j] === ")") j++;
			break;
		} else if (c === ":" && sql[j + 1] === ":") j += 2;
		else break;
	}
	return j;
}
function countSqlStatements(sql) {
	return scanSqlStatements(sql).count;
}
/**
* The first statement of `sql` without the semicolon that ends it and without the empty tail
* after it (whitespace, comments, semicolons), for engines that reject such a tail (Durable
* Object SQLite: "SQL code did not contain a statement"). Meant for SQL that
* {@link countSqlStatements} counts as "one"; SQL without an ending semicolon comes back as is.
*/
function firstSqlStatement(sql) {
	const { firstEnd } = scanSqlStatements(sql);
	return firstEnd < 0 ? sql : sql.slice(0, firstEnd);
}
/**
* The first word of every statement of `sql`, lowercased, in order ("" for a statement that does
* not start with a word, such as `(SELECT 1)`). Statements are split as SQLite splits them, so a
* keyword inside a literal, a comment or a trigger body is not a head. Empty statements are
* skipped.
*/
function sqlStatementHeads(sql) {
	return scanSqlStatements(sql).heads;
}
/**
* The statements of `sql`, split as {@link sqlStatementHeads} splits them: each from its first
* token to just before the semicolon that ends it (the last to the end of the text).
*/
function splitSqlStatements(sql) {
	return scanSqlStatements(sql).statements;
}
function scanSqlStatements(sql) {
	const heads = [];
	const statements = [];
	let start = 0;
	let firstEnd = -1;
	let state = 0;
	let inStatement = false;
	let i = 0;
	const n = sql.length;
	const result = () => ({
		count: heads.length === 0 ? "empty" : heads.length === 1 ? "one" : "many",
		firstEnd,
		heads,
		statements: inStatement ? [...statements, sql.slice(start)] : statements
	});
	while (i < n) {
		const c = sql[i];
		const tokenStart = i;
		let token;
		let word = "";
		if (c === ";") token = SEMI;
		else if (isSpace(c)) token = WS;
		else if (c === "/" && sql[i + 1] === "*") {
			const close = sql.indexOf("*/", i + 2);
			if (close < 0) break;
			i = close + 1;
			token = WS;
		} else if (c === "-" && sql[i + 1] === "-") {
			const eol = sql.indexOf("\n", i);
			if (eol < 0) break;
			i = eol;
			token = WS;
		} else if (c === "[" || c === "`" || c === "\"" || c === "'") {
			const close = sql.indexOf(c === "[" ? "]" : c, i + 1);
			if (close < 0) {
				if (!inStatement) {
					heads.push("");
					start = tokenStart;
					inStatement = true;
				}
				return result();
			}
			i = close;
			token = OTHER;
		} else if (c === "$" || c === ":" || c === "@" || c === "#") {
			i = variableEnd(sql, i) - 1;
			token = OTHER;
		} else if (isIdChar(c)) {
			let j = i + 1;
			while (j < n && isIdChar(sql[j])) j++;
			word = sql.slice(i, j).toLowerCase();
			token = KEYWORDS[word] ?? OTHER;
			i = j - 1;
		} else token = OTHER;
		if (token !== SEMI && token !== WS && !inStatement) {
			inStatement = true;
			heads.push(word);
			start = tokenStart;
		}
		state = TRANS[state]?.[token] ?? 2;
		if (token === SEMI && state === 1 && inStatement) {
			inStatement = false;
			statements.push(sql.slice(start, i));
			if (firstEnd < 0) firstEnd = i;
		}
		i++;
	}
	return result();
}
/** Key under which a SQLite Db carries its transaction hook. Shared across bundles via Symbol.for. */
const SQLITE_TRANSACTION = Symbol.for("@statewalker/db-sqlite:transaction");
/**
* Key under which a SQLite Db carries its read-only transaction hook (a separate key, so that a Db
* from an older db-sqlite, which has only the committing hook, is refused rather than committed).
*/
const SQLITE_READ_ONLY_TRANSACTION = Symbol.for("@statewalker/db-sqlite:read-only-transaction");
const NO_HOOK = "inTransaction: this Db has no SQLite transaction hook. It is not a @statewalker/db-sqlite* Db, or it wraps one (a wrapper object loses the hook - pass the driver's Db itself), or it is the handle of a running transaction (nesting is not supported).";
/**
* Run `cb` in one SQLite transaction: every statement issued through `tx` commits together, or
* none does if `cb` throws. Other calls on `db` wait until the transaction ends. `cb` must not do
* external I/O and must be idempotent: a Durable Object may run it more than once.
*/
function inTransaction(db, cb) {
	const hook = db[SQLITE_TRANSACTION];
	if (typeof hook !== "function") return Promise.reject(/* @__PURE__ */ new Error(NO_HOOK));
	return hook(cb);
}
const EMPTY_SQL = "db-sqlite: the SQL is empty (only whitespace, comments or semicolons)";
const MANY_STATEMENTS = "db-sqlite: query runs one statement, and this SQL has more after the first; run them one query at a time, or use exec (no parameters, no rows)";
function checkSql(sql, one) {
	if (typeof sql !== "string") throw new TypeError("db-sqlite: the SQL must be a string");
	const count = countSqlStatements(sql);
	if (count === "empty") throw new Error(EMPTY_SQL);
	if (one && count === "many") throw new Error(MANY_STATEMENTS);
}
/** The type a rejected parameter is named by: `symbol`, `function`, or the object's class. */
function typeName$1(value) {
	if (typeof value !== "object" || value === null) return typeof value;
	const name = value.constructor?.name;
	return typeof name === "string" && name ? name : "Object";
}
/**
* boolean → 1/0, undefined → NULL, Date → ISO 8601 UTC text, ArrayBuffer or any ArrayBuffer view →
* a Uint8Array over exactly its bytes; null, number, bigint and string are left as given. Anything
* else (a plain object, Map, array, function, symbol, boxed primitive) rejects: node:sqlite would
* take a leading object as named parameters and bind the rest one place to the left, and SQLite
* has no array type (bind a list as JSON text and read it with `json_each`).
*/
function toSqliteParam(value, index) {
	if (value === null || typeof value === "string" || typeof value === "number") return value;
	if (typeof value === "bigint") return value;
	if (typeof value === "boolean") return value ? 1 : 0;
	if (value === void 0) return null;
	if (value instanceof Date) {
		if (Number.isNaN(value.getTime())) throw new RangeError(`db-sqlite: parameter ${index + 1} is an invalid Date`);
		return value.toISOString();
	}
	if ((ArrayBuffer.isView(value) || value instanceof ArrayBuffer) && value.byteLength === 0) return (/* @__PURE__ */ new Uint8Array(1)).subarray(0, 0);
	if (value instanceof Uint8Array && value.constructor === Uint8Array) return value;
	if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
	if (value instanceof ArrayBuffer) return new Uint8Array(value);
	const hint = Array.isArray(value) ? "; bind a list as JSON text and read it with json_each" : "";
	throw new TypeError(`db-sqlite: parameter ${index + 1} has type ${typeName$1(value)}, which SQLite cannot bind; pass null, undefined, a boolean, number, bigint, string, Date, ArrayBuffer or ArrayBuffer view${hint}`);
}
function runAll(engine, sql, params) {
	checkSql(sql, true);
	return toSafeIntegers(engine.all(firstSqlStatement(sql), params.map(toSqliteParam)));
}
function runExec(engine, sql) {
	checkSql(sql, false);
	engine.exec(sql);
}
/** Statements a read-only transaction refuses: they end it, or reach outside it. */
const READ_ONLY_REFUSED = /* @__PURE__ */ new Set([
	"begin",
	"commit",
	"end",
	"rollback",
	"savepoint",
	"release",
	"attach",
	"detach",
	"pragma",
	"vacuum"
]);
function checkReadOnly(sql) {
	if (typeof sql !== "string") return;
	for (const head of sqlStatementHeads(sql)) {
		if (head === "") throw new Error("db-sqlite: a read-only transaction refuses a statement that does not start with a keyword");
		if (READ_ONLY_REFUSED.has(head)) throw new Error(`db-sqlite: a read-only transaction refuses ${head.toUpperCase()} (it would end the transaction or reach outside it)`);
	}
}
const READ_ONLY_FAILED = "db-sqlite: a statement of this read-only transaction failed, so it refuses later calls (SQLite may have ended the transaction)";
const ROLLBACK_ON_PURPOSE = "db-sqlite: the read-only transaction is rolled back";
/**
* Wrap an engine as a `Db` with the lifecycle of `newSerialisedDb` (calls run one at a time, in
* call order; `close()` waits for earlier calls; later calls reject with
* `db-sqlite: the database is closed`; closing twice is a no-op) and the `inTransaction` hook.
* Every SQLite driver gets the same input handling here: empty SQL rejects, `query` rejects a
* second statement, parameters are normalised (one SQLite cannot bind rejects) and safe integers come back as numbers. The `tx`
* handed to a transaction callback bypasses the queue, has no hook (so nesting is rejected) and
* rejects once its transaction has finished.
*/
function newSerialisedSqliteDb(engine) {
	const queue = newDbCallQueue("db-sqlite", () => engine.close());
	const runTransaction = engine.transaction?.bind(engine) ?? (async (fn) => {
		engine.exec("BEGIN IMMEDIATE");
		try {
			const result = await fn();
			engine.exec("COMMIT");
			return result;
		} catch (error) {
			try {
				engine.exec("ROLLBACK");
			} catch {}
			throw error;
		}
	});
	const platformTransaction = engine.transaction?.bind(engine);
	const runReadOnlyTransaction = platformTransaction ? async (fn) => {
		let result;
		let returned = false;
		try {
			await platformTransaction(async () => {
				returned = false;
				result = await fn();
				returned = true;
				throw new Error(ROLLBACK_ON_PURPOSE);
			});
		} catch (error) {
			if (returned && error instanceof Error && error.message === ROLLBACK_ON_PURPOSE) return result;
			throw error;
		}
		throw new Error("db-sqlite: the platform did not roll back the read-only transaction");
	} : async (fn) => {
		const rollback = () => {
			try {
				engine.exec("ROLLBACK");
			} catch (error) {
				if (!/no transaction is active/i.test(String(error?.message))) throw error;
			}
		};
		engine.exec("BEGIN");
		let result;
		try {
			result = await fn();
		} catch (error) {
			rollback();
			throw error;
		}
		rollback();
		return result;
	};
	const newTransactionHook = (readOnly) => (cb) => queue.run(async () => {
		let finished = false;
		let failed = false;
		const run = (fn) => {
			if (finished) throw new Error("db-sqlite: the transaction is finished; use the outer Db");
			if (!readOnly) return fn();
			if (failed) throw new Error(READ_ONLY_FAILED);
			try {
				return fn();
			} catch (error) {
				failed = true;
				throw error;
			}
		};
		const tx = {
			async query(sql, params = []) {
				return run(() => {
					if (readOnly) checkReadOnly(sql);
					return runAll(engine, sql, params);
				});
			},
			async exec(sql) {
				run(() => {
					if (!readOnly) return runExec(engine, sql);
					checkReadOnly(sql);
					checkSql(sql, false);
					for (const statement of splitSqlStatements(sql)) runAll(engine, statement, []);
				});
			},
			async close() {
				throw new Error("db-sqlite: close the outer Db, not the transaction handle");
			}
		};
		try {
			return await (readOnly ? runReadOnlyTransaction : runTransaction)(() => cb(tx));
		} finally {
			finished = true;
		}
	});
	return {
		query: (sql, params = []) => queue.run(() => runAll(engine, sql, params)),
		exec: (sql) => queue.run(() => runExec(engine, sql)),
		close: () => queue.close(),
		[SQLITE_TRANSACTION]: newTransactionHook(false),
		[SQLITE_READ_ONLY_TRANSACTION]: newTransactionHook(true)
	};
}
// ../../node_modules/.pnpm/@statewalker+db-sqlite-do@0.1.4/node_modules/@statewalker/db-sqlite-do/dist/index.mjs
/** DO SQLite binds BLOBs from ArrayBuffer; copy exactly the view's bytes. */
const toDoValue = (value) => ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value;
/** DO SQLite reads BLOBs back as ArrayBuffer; every SQLite Db returns Uint8Array. */
const fromDoRow = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value instanceof ArrayBuffer ? new Uint8Array(value) : value]));
/**
* A {@link Db} over a Durable Object's SQLite storage (`ctx.storage`). Transactions go through
* `storage.transaction`, since DO SQLite rejects `BEGIN`. Create one per DO, in its constructor.
*/
function newDoSqliteDb(storage) {
	return newSerialisedSqliteDb({
		all: (sql, params) => storage.sql.exec(sql, ...params.map(toDoValue)).toArray().map(fromDoRow),
		exec: (sql) => {
			storage.sql.exec(sql).toArray();
		},
		close: () => {},
		transaction: (fn) => storage.transaction(fn)
	});
}
// ../../node_modules/.pnpm/@statewalker+webrun-files@0.12.1/node_modules/@statewalker/webrun-files/dist/esm/index.js
/**
* The order every `FilesApi.list()` yields: paths compared by Unicode code
* point, which is the same as comparing their UTF-8 bytes — the order of
* SQLite's `BINARY` collation and of S3 key listings.
*
* Not JavaScript's `<`, which compares UTF-16 code units and so puts a
* character above U+FFFF (a surrogate pair) before U+E000–U+FFFF.
*/
function comparePaths(a, b) {
	const length = Math.min(a.length, b.length);
	for (let i = 0; i < length; i++) {
		const x = a.charCodeAt(i);
		const y = b.charCodeAt(i);
		if (x === y) continue;
		const xSurrogate = x >= 55296 && x <= 57343;
		if (xSurrogate !== (y >= 55296 && y <= 57343)) return xSurrogate ? 1 : -1;
		return x - y;
	}
	return a.length - b.length;
}
/** Whether a listing resuming after `after` can still yield anything under `dir`. */
function subtreeMayFollow(dir, after) {
	return after === void 0 || comparePaths(after, `${dir === "/" ? "" : dir}0`) < 0;
}
/**
* List a tree in path order for backends that read one directory at a time.
* `children(dir)` returns a directory's direct entries in any order.
*
* Pending entries sit in a min-heap keyed by path. A directory's children all
* sort after it, so pushing them when the directory is taken never yields out
* of order. Children are read only when the listing reaches their directory,
* and never for a directory whose whole subtree lies at or before `after`.
*/
async function* listInPathOrder(dir, children, options = {}) {
	const { recursive = false, after } = options;
	const heap = new PathHeap((entry) => entry.path);
	if (!subtreeMayFollow(dir, after)) return;
	for (const entry of await children(dir)) heap.push(entry);
	for (let entry = heap.pop(); entry; entry = heap.pop()) {
		if (after === void 0 || comparePaths(entry.path, after) > 0) yield entry;
		if (recursive && entry.kind === "directory" && subtreeMayFollow(entry.path, after)) for (const child of await children(entry.path)) heap.push(child);
	}
}
/** A binary min-heap ordered by {@link comparePaths}. */
var PathHeap = class {
	#items = [];
	#key;
	constructor(key) {
		this.#key = key;
	}
	push(item) {
		const items = this.#items;
		items.push(item);
		for (let i = items.length - 1; i > 0;) {
			const parent = i - 1 >> 1;
			if (this.#less(items[parent], items[i])) break;
			[items[parent], items[i]] = [items[i], items[parent]];
			i = parent;
		}
	}
	pop() {
		const items = this.#items;
		const top = items[0];
		const last = items.pop();
		if (items.length > 0 && last !== void 0) {
			items[0] = last;
			for (let i = 0;;) {
				const left = 2 * i + 1;
				const right = left + 1;
				let smallest = i;
				if (left < items.length && this.#less(items[left], items[smallest])) smallest = left;
				if (right < items.length && this.#less(items[right], items[smallest])) smallest = right;
				if (smallest === i) break;
				[items[smallest], items[i]] = [items[i], items[smallest]];
				i = smallest;
			}
		}
		return top;
	}
	#less(a, b) {
		return comparePaths(this.#key(a), this.#key(b)) < 0;
	}
};
/**
* Path manipulation utilities for virtual filesystem paths.
* All paths use forward slashes and start with "/".
*/
/**
* Returns the normal path of a virtual path: one leading slash, no empty, `.`,
* `..` or trailing segments, never naming anything above the root.
* - Adds leading slash if missing
* - Removes trailing slash
* - Removes `.` segments
* - Collapses multiple slashes
* - Resolves each `..` against the segment before it (`/a/../b` is `/b`)
*
* Guards, filters and mounts decide on this path and backends act on it, so
* both always see the same file.
*
* @throws Error when a `..` segment would climb above the root (`/../x`).
*/
function normalizePath(filePath) {
	const segments = [];
	for (const segment of filePath.split("/")) {
		if (!segment || segment === ".") continue;
		if (segment === "..") {
			if (segments.length === 0) throw new Error(`Path climbs above the root: ${filePath}`);
			segments.pop();
		} else segments.push(segment);
	}
	return `/${segments.join("/")}`;
}
/**
* Joins path segments with proper normalization.
*/
function joinPath(...segments) {
	return normalizePath(segments.join("/"));
}
/**
* Returns the directory portion of a path.
*/
function dirname(path) {
	const normalized = normalizePath(path);
	const lastSlash = normalized.lastIndexOf("/");
	if (lastSlash <= 0) return "/";
	return normalized.substring(0, lastSlash);
}
// ../../node_modules/.pnpm/@statewalker+webrun-files-sqlite@0.13.3/node_modules/@statewalker/webrun-files-sqlite/dist/esm/index.js
/** How often a transaction that could not start is tried again, and the longest pause. */
const MAX_ATTEMPTS = 60;
const MAX_DELAY_MS = 100;
/**
* `inTransaction`, tried again while SQLite refuses to start it because another connection
* to the database holds the write lock (`SQLITE_BUSY`, "database is locked").
*
* db-sqlite opens a write transaction with `BEGIN IMMEDIATE` and sets no busy timeout, so
* that statement fails at once while another connection is between the statements of its
* own transaction: another process over the same file, or another `Db` over it in this one,
* whose transaction awaits between statements. Waiting inside SQLite (a busy timeout) would
* block the thread that has to finish the other transaction, so the wait happens here, with
* timers. Only a transaction that did not start is tried again: once `fn` runs, any error
* is rethrown as it is, so `fn` never runs twice.
*/
async function inBusyRetriedTransaction(db, fn) {
	for (let attempt = 1;; attempt++) {
		let started = false;
		try {
			return await inTransaction(db, (tx) => {
				started = true;
				return fn(tx);
			});
		} catch (error) {
			if (started || attempt >= MAX_ATTEMPTS || !isBusy(error)) throw error;
			const delay = Math.min(MAX_DELAY_MS, 2 ** attempt) * (.5 + Math.random() / 2);
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
	}
}
/**
* One write statement, run outside the caller's transactions, with the same busy retry as
* {@link inBusyRetriedTransaction}: the statement runs alone in a transaction of its own, so a
* busy refusal can only come from `BEGIN IMMEDIATE`, before the statement has started, and the
* statement itself runs at most once. A `Db` without db-sqlite's transaction hook (a wrapper that
* does not forward it) runs the statement as a plain `query`, without retry, as before.
*/
function inBusyRetriedStatement(db, sql, params = []) {
	if (!hasTransactionHook(db)) return db.query(sql, params);
	return inBusyRetriedTransaction(db, (tx) => tx.query(sql, params));
}
function hasTransactionHook(db) {
	return typeof db[SQLITE_TRANSACTION] === "function";
}
/** SQLITE_BUSY from node:sqlite (`errcode` 5, extended codes included) or by its message. */
function isBusy(error) {
	const { errcode, message } = error ?? {};
	if (typeof errcode === "number" && (errcode & 255) === 5) return true;
	return typeof message === "string" && /database is locked|SQLITE_BUSY/.test(message);
}
/** BLOBs arrive as Uint8Array from every @statewalker/db-sqlite driver; SQLAR may hold TEXT. */
function toBytes(value) {
	if (value instanceof Uint8Array) return value;
	if (typeof value === "string") return new TextEncoder().encode(value);
	return /* @__PURE__ */ new Uint8Array(0);
}
/**
* Runs the statements in order on a transaction's Db and returns, per
* statement, the rows it changed — zero exactly when it changed nothing. The
* count is SQLite's `changes()` on the same connection, so index writes are
* not counted. Call it only inside `inTransaction`; it does nothing but SQL,
* so a retried transaction callback is safe.
*/
async function runStatements(tx, statements) {
	const counts = [];
	for (const { sql, params = [] } of statements) {
		await tx.query(sql, params);
		const [row] = await tx.query("SELECT changes() AS n");
		counts.push(Number(row.n));
	}
	return counts;
}
/**
* Pull bytes from a chunk source in bounded pieces.
*
* `read(max)` hands out at most `max` bytes as a zero-copy view of the current
* source chunk, and pulls the next chunk only when the current one is spent.
* The source is therefore never read ahead of its consumer: this is the
* backpressure boundary between a caller's stream and block storage.
*/
var ByteReader = class {
	#iterator;
	#chunk;
	#done = false;
	constructor(source) {
		this.#iterator = Symbol.asyncIterator in source ? source[Symbol.asyncIterator]() : source[Symbol.iterator]();
	}
	/** At most `max` bytes, or `undefined` once the source is exhausted. */
	async read(max) {
		while (!this.#chunk || this.#chunk.length === 0) {
			if (this.#done) return void 0;
			const next = await this.#iterator.next();
			if (next.done) {
				this.#done = true;
				this.#chunk = void 0;
				return;
			}
			this.#chunk = next.value;
		}
		const piece = this.#chunk.subarray(0, max);
		this.#chunk = this.#chunk.subarray(piece.length);
		return piece;
	}
	/** Release the source early, as `break` in a `for await` would. */
	async close() {
		if (this.#done) return;
		this.#done = true;
		this.#chunk = void 0;
		await this.#iterator.return?.();
	}
};
/** One Uint8Array from a stream's chunks — only ever used on a single block's worth. */
async function collectBlock(chunks) {
	const parts = [];
	let total = 0;
	for await (const chunk of chunks) {
		parts.push(chunk);
		total += chunk.length;
	}
	const out = new Uint8Array(total);
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.length;
	}
	return out;
}
/**
* Incremental SHA-256 (FIPS 180-4). WebCrypto only hashes a whole buffer, and
* content here arrives as a stream it must never be collected from.
*/
const K = new Uint32Array([
	0x428a2f98,
	0x71374491,
	0xb5c0fbcf,
	0xe9b5dba5,
	961987163,
	0x59f111f1,
	0x923f82a4,
	0xab1c5ed5,
	0xd807aa98,
	310598401,
	607225278,
	0x550c7dc3,
	0x72be5d74,
	0x80deb1fe,
	0x9bdc06a7,
	0xc19bf174,
	0xe49b69c1,
	0xefbe4786,
	0xfc19dc6,
	604807628,
	770255983,
	0x4a7484aa,
	0x5cb0a9dc,
	0x76f988da,
	0x983e5152,
	0xa831c66d,
	0xb00327c8,
	0xbf597fc7,
	0xc6e00bf3,
	0xd5a79147,
	0x6ca6351,
	338241895,
	666307205,
	773529912,
	0x4d2c6dfc,
	0x53380d13,
	0x650a7354,
	0x766a0abb,
	0x81c2c92e,
	0x92722c85,
	0xa2bfe8a1,
	0xa81a664b,
	0xc24b8b70,
	0xc76c51a3,
	0xd192e819,
	0xd6990624,
	0xf40e3585,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	0x4ed8aa4a,
	0x5b9cca4f,
	0x682e6ff3,
	0x748f82ee,
	0x78a5636f,
	0x84c87814,
	0x8cc70208,
	0x90befffa,
	0xa4506ceb,
	0xbef9a3f7,
	0xc67178f2
]);
var Sha256 = class {
	#state = new Uint32Array([
		0x6a09e667,
		0xbb67ae85,
		0x3c6ef372,
		0xa54ff53a,
		0x510e527f,
		0x9b05688c,
		528734635,
		0x5be0cd19
	]);
	#buffer = /* @__PURE__ */ new Uint8Array(64);
	#words = /* @__PURE__ */ new Uint32Array(80);
	#buffered = 0;
	#length = 0;
	#finished = false;
	update(bytes) {
		if (this.#finished) throw new Error("Sha256: already digested");
		this.#length += bytes.length;
		let at = 0;
		if (this.#buffered > 0) {
			const take = Math.min(64 - this.#buffered, bytes.length);
			this.#buffer.set(bytes.subarray(0, take), this.#buffered);
			this.#buffered += take;
			at = take;
			if (this.#buffered < 64) return this;
			this.#compress(this.#buffer, 0);
			this.#buffered = 0;
		}
		for (; at + 64 <= bytes.length; at += 64) this.#compress(bytes, at);
		if (at < bytes.length) {
			this.#buffer.set(bytes.subarray(at));
			this.#buffered = bytes.length - at;
		}
		return this;
	}
	/** Finalises the hash; the instance cannot be used afterwards. */
	digestHex() {
		if (this.#finished) throw new Error("Sha256: already digested");
		const bitLength = this.#length * 8;
		const padding = new Uint8Array((this.#buffered < 56 ? 56 : 120) - this.#buffered + 8);
		padding[0] = 128;
		const view = new DataView(padding.buffer);
		view.setUint32(padding.length - 8, Math.floor(bitLength / 2 ** 32));
		view.setUint32(padding.length - 4, bitLength >>> 0);
		this.update(padding);
		this.#finished = true;
		let hex = "";
		for (const word of this.#state) hex += word.toString(16).padStart(8, "0");
		return hex;
	}
	#compress(bytes, at) {
		const w = this.#words;
		for (let i = 0; i < 16; i++) {
			const j = at + i * 4;
			w[i] = bytes[j] << 24 | bytes[j + 1] << 16 | bytes[j + 2] << 8 | bytes[j + 3];
		}
		for (let i = 16; i < 64; i++) {
			const a = w[i - 15];
			const b = w[i - 2];
			const s0 = (a >>> 7 | a << 25) ^ (a >>> 18 | a << 14) ^ a >>> 3;
			const s1 = (b >>> 17 | b << 15) ^ (b >>> 19 | b << 13) ^ b >>> 10;
			w[i] = s1 + w[i - 7] + s0 + w[i - 16] | 0;
		}
		const h = this.#state;
		let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
		for (let i = 0; i < 64; i++) {
			const t1 = k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
			const t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c) | 0;
			k = g;
			g = f;
			f = e;
			e = d + t1 | 0;
			d = c;
			c = b;
			b = a;
			a = t1 + t2 | 0;
		}
		h[0] += a;
		h[1] += b;
		h[2] += c;
		h[3] += d;
		h[4] += e;
		h[5] += f;
		h[6] += g;
		h[7] += k;
	}
};
/**
* zlib-wrapped Deflate over Compression Streams — browsers, Node, Deno, Bun,
* Workers. The source is wrapped in a pull-only ReadableStream, so the
* transform asks for input only when it has room, and cancelling the output
* closes the source.
*/
function webDeflateCodec() {
	if (typeof CompressionStream === "undefined") throw new Error("webDeflateCodec: CompressionStream is not available in this runtime");
	return {
		name: "deflate",
		compress: (input) => iterate(pullStream(input).pipeThrough(asPair(new CompressionStream("deflate")))),
		decompress: (input) => iterate(pullStream(input).pipeThrough(asPair(new DecompressionStream("deflate"))))
	};
}
/** Compression streams accept any BufferSource; this pipe only ever writes Uint8Array. */
function asPair(transform) {
	return transform;
}
function pullStream(source) {
	const iterator = source[Symbol.asyncIterator]();
	return new ReadableStream({
		async pull(controller) {
			const next = await iterator.next();
			if (next.done) controller.close();
			else controller.enqueue(next.value);
		},
		async cancel(reason) {
			await iterator.return?.(reason);
		}
	}, { highWaterMark: 0 });
}
async function* iterate(stream) {
	const reader = stream.getReader();
	let finished = false;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				finished = true;
				return;
			}
			yield value;
		}
	} finally {
		if (!finished) await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}
const MiB = 1048576;
/** Rows on Durable Objects are capped at 2 MB; leave room for deflate's worst case. */
const MAX_BLOCK_SIZE_LIMIT = 1.5 * MiB;
const LIST_PAGE = 256;
/**
* A FilesApi over three SQLite tables: paths point at immutable contents, and
* a content is a sequence of bounded, optionally compressed blocks. Reads and
* writes stream one block at a time, so no file is ever held whole and no row
* outgrows the 2 MB row limit of Durable Objects.
*
* Streaming happens outside transactions; every step that changes what a path
* shows is one transaction, so an interruption leaves at most an unreferenced
* content, which {@link sweep} removes.
*/
var SqliteFilesApi = class {
	#db;
	#codec;
	#blockSize;
	#paths;
	#files;
	#blocks;
	#prefix;
	constructor(db, opts = {}) {
		const prefix = opts.tablePrefix ?? "fs_";
		if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) throw new Error(`SqliteFilesApi: tablePrefix must be a plain SQL identifier, got ${prefix}`);
		this.#blockSize = opts.blockSize ?? MiB;
		if (!Number.isInteger(this.#blockSize) || this.#blockSize < 1 || this.#blockSize > MAX_BLOCK_SIZE_LIMIT) throw new Error(`SqliteFilesApi: blockSize must be an integer from 1 to ${MAX_BLOCK_SIZE_LIMIT}, got ${this.#blockSize}`);
		this.#db = db;
		this.#codec = opts.compression === void 0 ? availableWebCodec() : opts.compression;
		this.#prefix = prefix;
		this.#paths = `${prefix}paths`;
		this.#files = `${prefix}files`;
		this.#blocks = `${prefix}blocks`;
	}
	/** Creates the tables and indexes if missing. Await it before any other call. */
	async init() {
		const statements = [
			`CREATE TABLE IF NOT EXISTS ${this.#files}(
        fid INTEGER PRIMARY KEY,
        size INTEGER,
        compression TEXT NOT NULL,
        block_size INTEGER NOT NULL,
        hash TEXT,
        updated INTEGER NOT NULL
      )`,
			`CREATE TABLE IF NOT EXISTS ${this.#blocks}(
        fid INTEGER NOT NULL,
        shift INTEGER NOT NULL,
        block BLOB NOT NULL,
        PRIMARY KEY (fid, shift)
      ) WITHOUT ROWID`,
			`CREATE TABLE IF NOT EXISTS ${this.#paths}(
        pid INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        fid INTEGER,
        mtime INTEGER NOT NULL
      )`,
			`CREATE INDEX IF NOT EXISTS ${this.#prefix}paths_fid ON ${this.#paths}(fid)`,
			`CREATE INDEX IF NOT EXISTS ${this.#prefix}files_hash ON ${this.#files}(hash, size)`
		];
		for (const statement of statements) await inBusyRetriedStatement(this.#db, statement);
	}
	async *read(path, options = {}) {
		options.signal?.throwIfAborted();
		const name = normalizePath(path);
		const entry = await this.#entry(name);
		if (!entry || entry.fid === null || entry.size === null) return;
		const start = Math.max(0, options.start ?? 0);
		const end = Math.min(entry.size, options.length === void 0 ? entry.size : start + options.length);
		if (start >= end) return;
		const { fid, size } = entry;
		const blockSize = entry.block_size ?? this.#blockSize;
		const decoder = this.#decoder(name, entry.compression ?? "none");
		for (let shift = start - start % blockSize; shift < end; shift += blockSize) {
			options.signal?.throwIfAborted();
			const block = await this.#block(fid, shift);
			if (!block) throw new Error(`sqlite-files: ${name} changed during read`);
			const expected = Math.min(blockSize, size - shift);
			const bytes = toBytes(block.block);
			const chunks = decoder ? decoder.decompress(once(bytes)) : once(bytes);
			let offset = shift;
			let stoppedEarly = false;
			for await (const chunk of chunks) {
				if (offset + chunk.length - shift > expected) throw corruptBlock(name, shift, `at least ${offset + chunk.length - shift}`, expected);
				const from = Math.max(0, start - offset);
				const to = Math.min(chunk.length, end - offset);
				offset += chunk.length;
				if (to > from) yield chunk.subarray(from, to);
				if (offset >= end) {
					stoppedEarly = true;
					break;
				}
			}
			if (!stoppedEarly && offset - shift !== expected) throw corruptBlock(name, shift, offset - shift, expected);
		}
	}
	/**
	* Streams the content into a new, invisible content row, one block per
	* transaction, then points the path at it in one transaction. Any failure
	* removes the pending content; a crash leaves it for {@link sweep}.
	*/
	async write(path, content) {
		await this.#writeContent(normalizePath(path), content, false);
	}
	/**
	* Streams the content exactly as {@link write} does, into a content no path shows, then
	* points the path at it in one transaction with `INSERT ... ON CONFLICT DO NOTHING`:
	* exclusive against every connection to the database, since SQLite serializes write
	* transactions. Nothing is visible until the content is complete. A path that already
	* exists is turned away before the content is read; one created meanwhile makes the
	* final insert change nothing, and the content is collected in that same transaction.
	*/
	async createExclusive(path, content) {
		const name = normalizePath(path);
		if (name === "/" || await this.#entry(name)) return false;
		return this.#writeContent(name, content, true);
	}
	/** {@link write}, or with `exclusive` {@link createExclusive}; whether the path was set. */
	async #writeContent(name, content, exclusive) {
		const compression = this.#codec?.name ?? "none";
		const fid = await inBusyRetriedTransaction(this.#db, async (tx) => (await tx.query(`INSERT INTO ${this.#files}(size, compression, block_size, hash, updated)
             VALUES (NULL, ?, ?, NULL, ?) RETURNING fid`, [
			compression,
			this.#blockSize,
			Date.now()
		]))[0].fid);
		const limit = this.#blockSize;
		const reader = new ByteReader(content);
		const hash = new Sha256();
		try {
			let size = 0;
			for (;;) {
				const first = await reader.read(limit);
				if (!first) break;
				let raw = 0;
				const pieces = async function* () {
					let piece = first;
					while (piece) {
						hash.update(piece);
						raw += piece.length;
						yield piece;
						if (raw === limit) return;
						piece = await reader.read(limit - raw);
					}
				};
				const block = await collectBlock(this.#codec ? this.#codec.compress(pieces()) : pieces());
				const [alive] = await this.#transaction([{
					sql: `UPDATE ${this.#files} SET updated = ? WHERE fid = ? AND size IS NULL`,
					params: [Date.now(), fid]
				}, {
					sql: `INSERT INTO ${this.#blocks}(fid, shift, block)
                  SELECT ?, ?, ? WHERE EXISTS (${this.#pending("?")})`,
					params: [
						fid,
						size,
						block,
						fid
					]
				}]);
				if (alive === 0) throw sweptDuringWrite(name);
				size += raw;
			}
			const previous = exclusive ? void 0 : await this.#entry(name);
			const statements = this.#finishWrite(name, fid, size, hash.digestHex(), compression, previous?.fid ?? null, exclusive);
			const counts = await this.#transaction(statements.statements);
			if (counts[0] === 0) throw sweptDuringWrite(name);
			return counts[statements.pathIndex] > 0;
		} catch (error) {
			try {
				await reader.close();
			} catch {}
			try {
				await this.#transaction([{
					sql: `DELETE FROM ${this.#files} WHERE fid = ? AND size IS NULL`,
					params: [fid]
				}, ...this.#deleteBlocksOfMissing(fid)]);
			} catch {}
			throw error;
		}
	}
	/**
	* One transaction: finish the content, create the parents, point the path at
	* an identical content if one exists or else at this one, then collect this
	* content if it ended up unused and the path's previous content. Everything
	* after the first statement is conditioned on the content still existing, so
	* a swept write changes nothing. With `exclusive` an existing path is left
	* as it is, and `pathIndex` names the statement whose change count says so.
	*/
	#finishWrite(name, fid, size, digest, compression, previous, exclusive) {
		const now = Date.now();
		const exists = `SELECT 1 FROM ${this.#files} WHERE fid = ?`;
		const statements = [
			{
				sql: `UPDATE ${this.#files} SET size = ?, hash = ?, updated = ? WHERE fid = ? AND size IS NULL`,
				params: [
					size,
					digest,
					now,
					fid
				]
			},
			...ancestorsAndSelf$1(parentOf(name)).map((dir) => ({
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime) SELECT ?, NULL, ? WHERE EXISTS (${exists})
              ON CONFLICT(path) DO NOTHING`,
				params: [
					dir,
					now,
					fid
				]
			})),
			{
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime)
              SELECT ?, COALESCE((
                SELECT f.fid FROM ${this.#files} f
                WHERE f.hash = ? AND f.size = ? AND f.compression = ? AND f.block_size = ? AND f.fid <> ?
                ORDER BY f.fid LIMIT 1
              ), ?), ?
              WHERE EXISTS (${exists})
              ON CONFLICT(path) ${exclusive ? "DO NOTHING" : "DO UPDATE SET fid = excluded.fid, mtime = excluded.mtime"}`,
				params: [
					name,
					digest,
					size,
					compression,
					this.#blockSize,
					fid,
					fid,
					now,
					fid
				]
			},
			...this.#collect(fid)
		];
		const pathIndex = 1 + ancestorsAndSelf$1(parentOf(name)).length;
		if (previous !== null && previous !== fid) statements.push(...this.#collect(previous));
		return {
			statements,
			pathIndex
		};
	}
	async mkdir(path) {
		const now = Date.now();
		for (const dir of ancestorsAndSelf$1(normalizePath(path))) await inBusyRetriedStatement(this.#db, `INSERT INTO ${this.#paths}(path, fid, mtime) VALUES (?, NULL, ?) ON CONFLICT(path) DO NOTHING`, [dir, now]);
	}
	async stats(path) {
		const name = normalizePath(path);
		if (name === "/") return { kind: "directory" };
		const entry = await this.#entry(name);
		return entry && toStats$1(entry);
	}
	async exists(path) {
		return await this.stats(path) !== void 0;
	}
	async *list(path, options = {}) {
		const base = normalizePath(path);
		if ((await this.stats(base))?.kind !== "directory") return;
		const range = descendants$1(base);
		const prefixLength = base === "/" ? 1 : [...base].length + 1;
		const directOnly = options.recursive ? "" : "AND instr(substr(p.path, ?), '/') = 0";
		let cursor = options.after ?? "";
		for (;;) {
			const params = [...range.params, cursor];
			if (!options.recursive) params.push(prefixLength + 1);
			const rows = await this.#db.query(`SELECT p.path, p.fid, p.mtime, f.size, f.compression, f.block_size
         FROM ${this.#paths} p LEFT JOIN ${this.#files} f ON f.fid = p.fid
         WHERE ${range.where} AND p.path > ? ${directOnly}
         ORDER BY p.path LIMIT ${LIST_PAGE}`, params);
			for (const row of rows) {
				const stats = toStats$1(row);
				if (stats) yield {
					...stats,
					name: row.path.slice(row.path.lastIndexOf("/") + 1),
					path: row.path
				};
			}
			if (rows.length < LIST_PAGE) return;
			cursor = rows[rows.length - 1].path;
		}
	}
	async remove(path) {
		const counts = await this.#transaction(this.#removeTree(normalizePath(path)));
		return counts[counts.length - 1] > 0;
	}
	/**
	* Deletes available contents and blocks referenced only from inside the tree, then the tree's
	* path rows. Set-based, so it needs no ids read beforehand. `guard` conditions every statement.
	*/
	#removeTree(path, guard = NO_GUARD) {
		const inP = selfAndDescendants$1(path, "p");
		const inQ = selfAndDescendants$1(path, "q");
		const referenced = `SELECT p.fid FROM ${this.#paths} p WHERE ${inP.where}`;
		return [
			{
				sql: `DELETE FROM ${this.#files} WHERE size IS NOT NULL
              AND fid IN (${referenced})
              AND NOT EXISTS (
                SELECT 1 FROM ${this.#paths} q WHERE q.fid = ${this.#files}.fid AND NOT ${inQ.where}
              ) ${guard.sql}`,
				params: [
					...inP.params,
					...inQ.params,
					...guard.params
				]
			},
			{
				sql: `DELETE FROM ${this.#blocks} WHERE fid IN (${referenced})
              AND NOT EXISTS (SELECT 1 FROM ${this.#files} f WHERE f.fid = ${this.#blocks}.fid)
              ${guard.sql}`,
				params: [...inP.params, ...guard.params]
			},
			{
				sql: `DELETE FROM ${this.#paths} AS p WHERE ${inP.where} ${guard.sql}`,
				params: [...inP.params, ...guard.params]
			}
		];
	}
	async copy(source, target) {
		return this.#transfer(source, target, "copy");
	}
	/**
	* One transaction (see the private `#transfer`): the target's subtree is removed, its
	* contents collected when no other path shares them, and the source's path rows are
	* renamed by prefix, keeping their content ids, so no content is copied. Atomic for
	* readers on every connection; a failure leaves source and target unchanged.
	*/
	async move(source, target) {
		return this.#transfer(source, target, "move");
	}
	/**
	* One transaction: replace the target's subtree, create its parents, then copy
	* or rename. Everything before the last statement is conditioned on the source
	* existing, so a source that vanished leaves the target untouched.
	*/
	async #transfer(source, target, mode) {
		const from = normalizePath(source);
		const to = normalizePath(target);
		if (from === to) return this.exists(from);
		if (isInside$1(to, from) || isInside$1(from, to)) throw new Error(`sqlite-files: cannot ${mode} ${from} to ${to}: one contains the other`);
		const range = selfAndDescendants$1(from, "p");
		const inS = selfAndDescendants$1(from, "s");
		const guard = {
			sql: `AND EXISTS (SELECT 1 FROM ${this.#paths} s WHERE ${inS.where})`,
			params: inS.params
		};
		const now = Date.now();
		const rest = [...from].length + 1;
		const statements = [
			...this.#removeTree(to, guard),
			...ancestorsAndSelf$1(parentOf(to)).map((dir) => ({
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime) SELECT ?, NULL, ? WHERE 1 ${guard.sql}
              ON CONFLICT(path) DO NOTHING`,
				params: [
					dir,
					now,
					...guard.params
				]
			})),
			mode === "copy" ? {
				sql: `INSERT INTO ${this.#paths}(path, fid, mtime)
                  SELECT ? || substr(p.path, ?), p.fid, ? FROM ${this.#paths} p WHERE ${range.where}`,
				params: [
					to,
					rest,
					now,
					...range.params
				]
			} : {
				sql: `UPDATE ${this.#paths} AS p SET path = ? || substr(p.path, ?), mtime = ?
                  WHERE ${range.where}`,
				params: [
					to,
					rest,
					now,
					...range.params
				]
			}
		];
		const counts = await this.#transaction(statements);
		return counts[counts.length - 1] > 0;
	}
	/**
	* Deletes, in one transaction, every content not updated for `olderThan`
	* milliseconds that is still pending or that no path references, with its
	* blocks. Returns how many contents were deleted.
	*
	* A write refreshes its pending content with every block, so only a write
	* stalled longer than `olderThan` can be swept — and it then fails instead of
	* pointing a path at missing content. Never runs on its own.
	*/
	async sweep(options) {
		const { olderThan } = options;
		if (!(Number.isFinite(olderThan) && olderThan >= 0)) throw new Error(`SqliteFilesApi.sweep: olderThan must be a finite number >= 0, got ${olderThan}`);
		const cutoff = Date.now() - olderThan;
		const eligible = `f.updated < ? AND NOT EXISTS (
      SELECT 1 FROM ${this.#paths} p WHERE p.fid = f.fid
    )`;
		const [, contents] = await this.#transaction([{
			sql: `DELETE FROM ${this.#blocks} WHERE fid IN (SELECT f.fid FROM ${this.#files} f WHERE ${eligible})`,
			params: [cutoff]
		}, {
			sql: `DELETE FROM ${this.#files} AS f WHERE ${eligible}`,
			params: [cutoff]
		}]);
		return contents;
	}
	/** The statements as one transaction; per statement, the rows it changed. */
	#transaction(statements) {
		return inBusyRetriedTransaction(this.#db, (tx) => runStatements(tx, statements));
	}
	async #entry(name) {
		return (await this.#db.query(`SELECT p.fid, p.mtime, f.size, f.compression, f.block_size
       FROM ${this.#paths} p LEFT JOIN ${this.#files} f ON f.fid = p.fid
       WHERE p.path = ?`, [name]))[0];
	}
	#decoder(name, compression) {
		if (compression === "none") return null;
		if (this.#codec?.name === compression) return this.#codec;
		if (compression === "deflate") {
			const web = availableWebCodec();
			if (web) return web;
		}
		throw new Error(`sqlite-files: ${name} is compressed with ${compression}, and no codec reads it`);
	}
	async #block(fid, shift) {
		return (await this.#db.query(`SELECT shift, block FROM ${this.#blocks} WHERE fid = ? AND shift = ?`, [fid, shift]))[0];
	}
	/** A subquery selecting the content `fid` while it is still pending. */
	#pending(fid) {
		return `SELECT 1 FROM ${this.#files} WHERE fid = ${fid} AND size IS NULL`;
	}
	/**
	* Delete a finished content no path references, then its blocks. Inside a
	* transaction the reference check and the delete cannot be separated by a
	* write that shares the content.
	*/
	#collect(fid) {
		return [{
			sql: `DELETE FROM ${this.#files} WHERE fid = ? AND size IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM ${this.#paths} WHERE fid = ?)`,
			params: [fid, fid]
		}, ...this.#deleteBlocksOfMissing(fid)];
	}
	#deleteBlocksOfMissing(fid) {
		return [{
			sql: `DELETE FROM ${this.#blocks} WHERE fid = ?
              AND NOT EXISTS (SELECT 1 FROM ${this.#files} WHERE fid = ?)`,
			params: [fid, fid]
		}];
	}
};
const NO_GUARD = {
	sql: "",
	params: []
};
function sweptDuringWrite(name) {
	return /* @__PURE__ */ new Error(`sqlite-files: ${name} content was swept during write`);
}
function corruptBlock(name, shift, holds, expected) {
	return /* @__PURE__ */ new Error(`sqlite-files: ${name} block at ${shift} holds ${holds} bytes, expected ${expected}`);
}
function availableWebCodec() {
	return typeof CompressionStream === "undefined" ? null : webDeflateCodec();
}
function toStats$1(row) {
	if (row.fid === null) return { kind: "directory" };
	if (row.size === null) return void 0;
	return {
		kind: "file",
		size: row.size,
		lastModified: row.mtime
	};
}
async function* once(bytes) {
	yield bytes;
}
/** Rows strictly under `path` as a range on the unique index (case-sensitive, unlike LIKE). */
function descendants$1(path, alias = "p") {
	if (path === "/") return {
		where: "1",
		params: []
	};
	return {
		where: `(${alias}.path > ? AND ${alias}.path < ?)`,
		params: [`${path}/`, `${path}0`]
	};
}
function selfAndDescendants$1(path, alias = "p") {
	if (path === "/") return descendants$1(path, alias);
	const range = descendants$1(path, alias);
	return {
		where: `(${alias}.path = ? OR ${range.where})`,
		params: [path, ...range.params]
	};
}
function isInside$1(path, ancestor) {
	return ancestor === "/" ? path !== "/" : path.startsWith(`${ancestor}/`);
}
function parentOf(path) {
	const i = path.lastIndexOf("/");
	return i <= 0 ? "/" : path.slice(0, i);
}
/** "/a/b" → ["/a", "/a/b"]; the root yields nothing. */
function ancestorsAndSelf$1(path) {
	const parts = path.split("/").filter(Boolean);
	return parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`);
}
// ../../packages/core.app-runtime/dist/files-backends.js
const backends = /* @__PURE__ */ new Map();
function registerFilesBackend(name, open) {
	backends.set(name, open);
}
const filesBackends = () => [...backends.keys()];
async function openFiles(spec, ctx) {
	const open = backends.get(spec.backend);
	if (!open) throw new Error(`No files backend "${spec.backend}" on this host (have: ${filesBackends().join(", ")})`);
	return open(spec, ctx);
}
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
	const files = new SqliteFilesApi(newDoSqliteDb(storage), { tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_` });
	await files.init();
	return files;
});
// ../../packages/core.app-runtime/dist/kv.js
function sqlKv(sql) {
	sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
	return {
		get: (k) => {
			const row = sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
			return row ? JSON.parse(String(row.v)) : void 0;
		},
		put: (k, v) => {
			sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v));
		},
		delete: (k) => {
			sql.exec("DELETE FROM kv WHERE k = ?", k);
		},
		list: (prefix = "") => sql.exec("SELECT k, v FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, `${prefix}￿`).toArray().map((r) => [String(r.k), JSON.parse(String(r.v))])
	};
}
// ../../packages/core.app-runtime/dist/purge.js
function dropTables(storage) {
	const { sql } = storage;
	const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => String(r.name)).filter((t) => !t.startsWith("sqlite_") && !t.startsWith("_cf_"));
	for (const t of tables) sql.exec(`DROP TABLE IF EXISTS "${t.replaceAll("\"", "\"\"")}"`);
}
// ../../packages/core.app-runtime/dist/fragment-cell.js
var FragmentCell = class {
	kv;
	wakes;
	#storage;
	#catalog;
	#files = /* @__PURE__ */ new Map();
	#runtimes;
	/** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: every check
	* answers as the runtime's own work would). */
	constructor(storage, catalog, runtimes) {
		this.#storage = storage;
		this.#catalog = catalog;
		this.#runtimes = runtimes;
		this.kv = sqlKv(storage.sql);
		this.wakes = (this.kv.get("_wakes") ?? 0) + 1;
		this.kv.put("_wakes", this.wakes);
	}
	/** Runs a server method. `envelope`: who the call is for, set by the app runtime on a link only
	* the host routes (statewalker-root#722), trusted as given. */
	async invoke(appRuntime, fragmentId, method, args, envelope = { appRuntime }) {
		const fn = this.#catalog.fragments.get(fragmentId)?.server?.[method];
		if (typeof fn !== "function") throw new Error(`"${fragmentId}" has no server method "${method}"`);
		const runtimes = this.#runtimes;
		return fn({
			kv: this.kv,
			appRuntime,
			envelope: {
				...envelope,
				appRuntime
			},
			access: { check: async (uris) => envelope.principal && runtimes ? await runtimes.getByName(appRuntime).call("accessCheck", [envelope, [...uris]]) : Object.fromEntries(uris.map((u) => [u, "admin"])) },
			files: (spec) => this.#open(spec)
		}, ...args);
	}
	#open(spec) {
		const key = JSON.stringify(spec);
		let opened = this.#files.get(key);
		if (!opened) {
			opened = openFiles(spec, { storage: this.#storage });
			opened.catch(() => this.#files.delete(key));
			this.#files.set(key, opened);
		}
		return opened;
	}
	/** Deletes everything this instance stores: its kv and every storage it holds (its app
	* runtime's removal window closed, statewalker-root#741). It reads as never used after. */
	purge() {
		this.#files.clear();
		dropTables(this.#storage);
		this.kv = sqlKv(this.#storage.sql);
	}
	stats() {
		return {
			wakes: this.wakes,
			keys: this.kv.list().map(([k]) => k)
		};
	}
	/** Everything in its kv and the tables beside it (the `sqlite` storages' files), as the host's
	* disk holds them (debug: the checks that no secret is kept). */
	dump() {
		const { sql } = this.#storage;
		const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => String(r.name));
		return Object.fromEntries(tables.map((t) => [t, sql.exec(`SELECT * FROM "${t}"`).toArray().map((row) => Object.values(row).map((v) => v instanceof Uint8Array ? `<${v.length} bytes>` : v))]));
	}
};
// ../../packages/core.kernel/dist/adaptable.js
var Adaptable = class {
	level;
	uri;
	parent;
	registry;
	/** Only resources have one; the registry matches providers' `mime` against it. */
	mime;
	#cache = /* @__PURE__ */ new Map();
	constructor(level, uri, parent, registry) {
		this.level = level;
		this.uri = uri;
		this.parent = parent;
		this.registry = registry;
	}
	get(token) {
		return this.getById(token.id);
	}
	require(token) {
		const value = this.get(token);
		if (value === void 0) throw new Error(`No adapter "${token.id}" on ${this.uri}`);
		return value;
	}
	/** Untyped lookup, for ids that arrive as strings (the JSON API). */
	getById(id) {
		const hit = this.#cache.get(id);
		if (hit && hit.revision === this.registry.revision) return hit.value;
		let value;
		for (const p of this.registry.match(this, id)) {
			value = p.create(this);
			if (value !== void 0) break;
		}
		value ??= this.parent?.getById(id);
		this.#cache.set(id, {
			revision: this.registry.revision,
			value
		});
		return value;
	}
	/** What this handle offers now: "Open with…", agents, debugging. */
	list() {
		return this.registry.match(this).map(({ id, source, priority = 0, view }) => ({
			id,
			source,
			priority,
			view
		}));
	}
};
// ../../packages/core.kernel/dist/base64.js
const toBase64$1 = (bytes) => {
	let s = "";
	for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
	return btoa(s);
};
const fromBase64$1 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
// ../../packages/core.kernel/dist/catalog.js
/** Compares two dotted versions ("1.10.0" > "1.9.2"); a pre-release tag is ignored. */
function compareVersions(a, b) {
	const parts = (v) => (v.split("-")[0] ?? "").split(".").map(Number);
	const [x, y] = [parts(a), parts(b)];
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return Math.sign(d);
	}
	return 0;
}
const newCatalog = (applications, fragments, features = []) => {
	const newest = /* @__PURE__ */ new Map();
	for (const a of applications) {
		const current = newest.get(a.id);
		if (!current || compareVersions(a.version, current.version) > 0) newest.set(a.id, a);
	}
	return {
		applications: newest,
		releases: new Map(applications.map((a) => [`${a.id}@${a.version}`, a])),
		features: new Map(features.map((f) => [f.id, f])),
		fragments: new Map(fragments.map((f) => [f.id, f]))
	};
};
/** The application an app runtime refers to: its own version while the host has it, else the
* newest (a host that dropped a version cannot run it). Undefined when the host has none. */
const applicationOf = (catalog, ref) => ref.version && catalog.releases.get(`${ref.id}@${ref.version}`) || catalog.applications.get(ref.id);
// ../../packages/core.kernel/dist/registry.js
var Registry = class {
	#providers = [];
	#commands = /* @__PURE__ */ new Map();
	/** View object types (src/views), by type name, with who contributed each. */
	#viewTypes = /* @__PURE__ */ new Map();
	#menus = [];
	#settingsGroups = [];
	#settings = [];
	#bundles = [];
	#assets = [];
	revision = 0;
	add(provider) {
		this.#providers.push(provider);
		this.revision++;
		return () => {
			const i = this.#providers.indexOf(provider);
			if (i < 0) return;
			this.#providers.splice(i, 1);
			this.revision++;
		};
	}
	addCommand(command) {
		if (this.#commands.has(command.id)) throw new Error(`Command "${command.id}" is taken`);
		this.#commands.set(command.id, command);
	}
	addViewType(type) {
		if (this.#viewTypes.has(type.type)) throw new Error(`View type "${type.type}" is taken`);
		this.#viewTypes.set(type.type, type);
	}
	addMenu(item) {
		this.#menus.push(item);
	}
	/** The items of `menu` (every menu's when omitted) whose command exists, in contribution order;
	* `source` (who contributed it) is whose texts translate its title. */
	menus(menu) {
		return this.#menus.filter((m) => (!menu || m.menu === menu) && this.#commands.has(m.command)).map(({ kind: _, ...item }) => item);
	}
	addMessages(bundle) {
		const taken = bundle.owner && bundle.rank && this.#bundles.find((b) => b.owner && b.rank === bundle.rank && b.namespace === bundle.namespace && b.locale.toLowerCase() === bundle.locale.toLowerCase());
		if (taken) throw new Error(`Fragment "${bundle.source}": the texts of "${bundle.namespace}" in "${bundle.locale}" are already given by "${taken.source}"`);
		this.#bundles.push(bundle);
	}
	addAssets(assets) {
		this.#assets.push(assets);
	}
	/** Every fragment's asset files, in contribution order. */
	assets() {
		return this.#assets;
	}
	/** Every message bundle, in contribution order. */
	bundles() {
		return this.#bundles;
	}
	addSettingsGroup(group) {
		this.#settingsGroups.push(group);
	}
	/** `setting.key` is the full key, "<fragment-id>/<key>". */
	addSetting(setting) {
		if (this.#settings.some((s) => s.key === setting.key)) throw new Error(`Setting "${setting.key}" is taken`);
		this.#settings.push(setting);
	}
	/**
	* The settings and their groups: every group a setting names and that group's parents, the
	* first declaration of an id winning, else titled after its last segment. Groups by order, then
	* title (parents before children); settings by order within a group, then contribution order.
	*/
	settings() {
		const strip = (o) => {
			const { kind: _, ...rest } = o;
			return rest;
		};
		const settings = this.#settings.map((s, i) => ({
			s: strip(s),
			i
		})).sort((a, b) => (a.s.order ?? 0) - (b.s.order ?? 0) || a.i - b.i).map(({ s }) => s);
		const ids = /* @__PURE__ */ new Set();
		for (const group of [...settings.map((s) => s.group), ...this.#settingsGroups.filter((g) => g.view).map((g) => g.id)]) group.split(".").forEach((_, i, parts) => {
			ids.add(parts.slice(0, i + 1).join("."));
		});
		const groups = [...ids].map((id) => {
			const declared = this.#settingsGroups.find((g) => g.id === id);
			const last = id.slice(id.lastIndexOf(".") + 1);
			const dot = id.lastIndexOf(".");
			return {
				...declared ? strip(declared) : {
					id,
					title: last[0]?.toUpperCase() + last.slice(1)
				},
				...dot > 0 ? { parent: id.slice(0, dot) } : {}
			};
		});
		const sorted = (parent) => groups.filter((g) => g.parent === parent).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title)).flatMap((g) => [g, ...sorted(g.id)]);
		return {
			groups: sorted(),
			settings
		};
	}
	viewType(type) {
		return this.#viewTypes.get(type);
	}
	command(id) {
		return this.#commands.get(id);
	}
	commands() {
		return [...this.#commands.values()].map(({ id, source, title }) => ({
			id,
			source,
			title
		}));
	}
	/** Every provider, in registration order. */
	providers() {
		return this.#providers;
	}
	/** Is anything registered under this adapter or command id (at any level, any MIME)? */
	has(id) {
		return this.#commands.has(id) || this.#providers.some((p) => p.id === id);
	}
	removeSource(source) {
		this.#providers = this.#providers.filter((p) => p.source !== source);
		for (const [id, c] of this.#commands) if (c.source === source) this.#commands.delete(id);
		for (const [id, t] of this.#viewTypes) if (t.source === source) this.#viewTypes.delete(id);
		this.#menus = this.#menus.filter((m) => m.source !== source);
		this.#settingsGroups = this.#settingsGroups.filter((g) => g.source !== source);
		this.#settings = this.#settings.filter((s) => s.source !== source);
		this.#bundles = this.#bundles.filter((b) => b.source !== source);
		this.#assets = this.#assets.filter((a) => a.source !== source);
		this.revision++;
	}
	/** Providers serving `handle`, best first; every id when `id` is omitted. */
	match(handle, id) {
		return this.#match(handle, (p) => !id || p.id === id, /* @__PURE__ */ new Set());
	}
	/** The providers of view `name` for this handle, best first. */
	views(handle, name) {
		return this.#match(handle, (p) => p.view === name, /* @__PURE__ */ new Set());
	}
	/** The best provider of view `name` for this handle. */
	view(handle, name) {
		return this.views(handle, name)[0];
	}
	/** `seen`: the views being checked for `needs` (a provider needing a view whose provider
	* needs it back takes nothing). */
	#match(handle, pick, seen) {
		return this.#providers.filter((p) => p.level === handle.level && pick(p) && takes(p, handle) && (p.needs ?? []).every((n) => !seen.has(n) && this.#match(handle, (q) => q.view === n, /* @__PURE__ */ new Set([...seen, n])).length > 0)).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
	}
};
/** A provider's condition: its MIME types or its extensions (either), none: every handle. */
function takes(p, handle) {
	if (!p.mime && !p.extensions) return true;
	const name = (handle.path ?? "").toLowerCase();
	return !!p.mime && mimeMatches(p.mime, handle.mime) || !!p.extensions && p.extensions.some((e) => name.endsWith(e.toLowerCase()));
}
function mimeMatches(patterns, mime) {
	if (!patterns) return true;
	return patterns.some((p) => p === mime || p.endsWith("/*") && !!mime?.startsWith(p.slice(0, -1)));
}
// ../../packages/core.kernel/dist/tokens.js
const adapterToken = (id) => ({
	kind: "adapter",
	id
});
const commandToken = (id, meta = {}) => ({
	kind: "command",
	id,
	...meta
});
// ../../packages/core.kernel/dist/runtime-api.js
/** A reference to a vault entry, kept where the secret would be. */
const vaultRef = (key) => `vault:${key}`;
const isVaultRef = (value) => typeof value === "string" && value.startsWith("vault:");
/** Settings by scope, at workspace and project level. Keys are "<fragment-id>/<key>". */
const Settings = adapterToken("runtime/settings");
const Vault = adapterToken("runtime/vault");
const Content = adapterToken("runtime/content");
const Views = adapterToken("runtime/views");
const Access = adapterToken("runtime/access");
const PageFiles = adapterToken("runtime/page-files");
// ../../packages/core.kernel/dist/workspace.js
/** A mount point as stored ("cloud/team"): no slashes around; the first segment is a URI host
* (lower case, digits, "-"), the others any names. Throws on anything else. */
function mountPointOf(value) {
	const segments = value.trim().replace(/^\/+|\/+$/g, "").split("/");
	const [host, ...rest] = segments;
	if (!host || !/^[a-z0-9][a-z0-9-]*$/.test(host) || rest.some((s) => !/^[^/\\]+$/.test(s.trim()))) throw new Error(`Not a mount point: "${value}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")`);
	return segments.map((s) => s.trim()).join("/");
}
const MIME = {
	md: "text/markdown",
	markdown: "text/markdown",
	txt: "text/plain",
	text: "text/plain",
	log: "text/plain",
	ts: "text/typescript",
	tsx: "text/typescript",
	mts: "text/typescript",
	cts: "text/typescript",
	js: "text/javascript",
	jsx: "text/javascript",
	mjs: "text/javascript",
	cjs: "text/javascript",
	json: "application/json",
	jsonc: "application/json",
	css: "text/css",
	html: "text/html",
	htm: "text/html",
	svg: "image/svg+xml",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	pdf: "application/pdf"
};
/** A name's MIME type, from its extension in any case; `application/octet-stream` if unknown. */
function mimeOfName(name) {
	const dot = name.lastIndexOf(".");
	const ext = dot > name.lastIndexOf("/") && dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
	return Object.hasOwn(MIME, ext) && MIME[ext] || "application/octet-stream";
}
/**
* workspace://alice/notes · project://notes · resource://notes/docs/a.md ·
* resource+html://notes/docs/a.md?w=320
*/
function parseUri(uri) {
	const url = new URL(uri);
	const [scheme, view] = url.protocol.slice(0, -1).split("+");
	if (scheme === "workspace") return {
		kind: "workspace",
		id: `${url.hostname}${url.pathname}`
	};
	if (scheme === "project") return {
		kind: "project",
		project: url.hostname
	};
	if (scheme === "resource") {
		const path = decodeURIComponent(url.pathname.slice(1));
		return view ? {
			kind: "view",
			project: url.hostname,
			path,
			view,
			params: Object.fromEntries(url.searchParams)
		} : {
			kind: "resource",
			project: url.hostname,
			path
		};
	}
	throw new Error(`Unknown URI scheme: ${uri}`);
}
var Workspace = class extends Adaptable {
	id;
	#projects = /* @__PURE__ */ new Map();
	#versions = /* @__PURE__ */ new Map();
	#listeners = /* @__PURE__ */ new Set();
	constructor(o) {
		super("workspace", `workspace://${o.id}`, void 0, o.registry);
		this.id = o.id;
		for (const p of o.projects) this.addProject(p);
	}
	projects() {
		return [...this.#projects.values()];
	}
	project(name) {
		const p = this.#projects.get(name);
		if (!p) throw new Error(`No project "${name}" in ${this.uri}`);
		return p;
	}
	addProject(declaration) {
		const options = typeof declaration === "string" ? { name: declaration } : declaration;
		let project = this.#projects.get(options.name);
		if (!project) {
			project = new Project(this, options);
			this.#projects.set(options.name, project);
		}
		return project;
	}
	/** A project's title or mount point changed: a new Project object for it (its resources,
	* their URIs and adapters, are made again). Refuses a mount point another project has. */
	updateProject(name, patch) {
		const options = {
			...this.project(name).options,
			...patch
		};
		const next = new Project(this, options);
		for (const p of this.#projects.values()) if (p.name !== name && p.mountPoint === next.mountPoint) throw new Error(`"${next.mountPoint}" is the mount point of ${p.title}`);
		this.#projects.set(name, next);
		return next;
	}
	removeProject(name) {
		this.#projects.delete(name);
	}
	/** The project mounted at the longest mount point that `host/path` starts with, as a Unix
	* mount table does ("cloud/team/a.md" is in "cloud/team" before "cloud"), and the path in it. */
	mounted(host, path) {
		const full = path ? `${host}/${path}` : host;
		let best;
		for (const p of this.#projects.values()) {
			const at = p.mountPoint;
			if ((full === at || full.startsWith(`${at}/`)) && at.length > (best?.mountPoint.length ?? -1)) best = p;
		}
		if (!best) throw new Error(`Nothing is mounted at "${full}" in ${this.uri}`);
		return {
			project: best,
			path: full.slice(best.mountPoint.length + 1)
		};
	}
	resolve(uri) {
		const u = parseUri(uri);
		if (u.kind === "workspace") return this;
		if (u.kind === "project") return this.project(u.project);
		const { project, path } = this.mounted(u.project, u.path);
		const resource = project.resource(path);
		return u.kind === "view" ? resource.view(u.view, u.params) : resource;
	}
	/** A resource by URI; throws for any other kind of URI. */
	resource(uri) {
		const handle = this.resolve(uri);
		if (!(handle instanceof Resource)) throw new Error(`Not a resource URI: ${uri}`);
		return handle;
	}
	/** A resource changed: its memoized views recompute, listeners hear it. */
	changed(uri) {
		this.#versions.set(uri, this.version(uri) + 1);
		for (const l of this.#listeners) l(uri);
	}
	version(uri) {
		return this.#versions.get(uri) ?? 0;
	}
	onChange(listener) {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	}
};
var Project = class extends Adaptable {
	workspace;
	name;
	options;
	#resources = /* @__PURE__ */ new Map();
	/** Where its files are (`resource://<mountPoint>/…`). */
	mountPoint;
	/** Its name for a person. */
	title;
	constructor(workspace, options) {
		super("project", `project://${options.name}`, workspace, workspace.registry);
		this.workspace = workspace;
		this.name = options.name;
		this.options = options;
		this.mountPoint = mountPointOf(options.mountPoint ?? options.name);
		this.title = options.title || options.name;
	}
	/** Its root's URI: `resource://<mountPoint>`. */
	get root() {
		return `resource://${this.mountPoint}`;
	}
	/** The resources made so far (each `resource(path)` call keeps its handle). */
	resources() {
		return [...this.#resources.values()];
	}
	resource(path) {
		let resource = this.#resources.get(path);
		if (!resource) {
			resource = new Resource(this, path);
			this.#resources.set(path, resource);
		}
		return resource;
	}
};
var Resource = class extends Adaptable {
	project;
	workspace;
	path;
	mime;
	#memo = /* @__PURE__ */ new Map();
	#views = /* @__PURE__ */ new Map();
	#waits = /* @__PURE__ */ new Map();
	constructor(project, path) {
		super("resource", `${project.root}/${path}`, project, project.registry);
		this.project = project;
		this.workspace = project.workspace;
		this.path = path;
		this.mime = mimeOfName(path);
	}
	get version() {
		return this.workspace.version(this.uri);
	}
	changed() {
		this.workspace.changed(this.uri);
	}
	/** A value derived from this resource, recomputed when the resource changes. */
	memo(key, compute) {
		const hit = this.#memo.get(key);
		if (hit && hit.version === this.version) return hit.value;
		const value = compute();
		this.#memo.set(key, {
			version: this.version,
			value
		});
		return value;
	}
	view(name, params = {}) {
		return new ResourceView(this, typeof name === "string" ? name : name.id, params);
	}
	/** The views it offers now (names, once each, best provider's order): "Open as…", the edge. */
	views() {
		return [...new Set(this.list().flatMap((p) => p.view ? [p.view] : []))];
	}
	/** Which views (keys) wait on which, while they are in flight: `waitFor` adds one wait and
	* returns its removal; `waitPath` is a path of waits from `from` to `to`, if there is one. */
	waitFor(from, to) {
		const waits = this.#waits.get(from) ?? /* @__PURE__ */ new Map();
		this.#waits.set(from, waits);
		waits.set(to, (waits.get(to) ?? 0) + 1);
		return () => {
			const n = (waits.get(to) ?? 1) - 1;
			if (n > 0) waits.set(to, n);
			else waits.delete(to);
		};
	}
	waitPath(from, to, seen = /* @__PURE__ */ new Set()) {
		if (from === to) return [to];
		if (seen.has(from)) return void 0;
		seen.add(from);
		for (const next of this.#waits.get(from)?.keys() ?? []) {
			const rest = this.waitPath(next, to, seen);
			if (rest) return [from, ...rest];
		}
	}
	/** A view's result kept for this resource's version and the registry's revision; the promise
	* is shared while it runs, dropped if it fails. */
	cached(key, compute) {
		const version = this.version;
		const revision = this.registry.revision;
		const hit = this.#views.get(key);
		if (hit && hit.version === version && hit.revision === revision) return hit.value;
		const value = compute();
		const entry = {
			version,
			revision,
			value
		};
		this.#views.set(key, entry);
		value.catch(() => {
			if (this.#views.get(key) === entry) this.#views.delete(key);
		});
		return value;
	}
};
/** An address for one adapter of a resource, with parameters. Not a fourth adapter level.
*
* `open()` asks the view's providers, best first, the first that does not decline answering. A
* provider marked `cache` answers once per (params, resource version, registry revision): the
* promise is shared while in flight, a failure is not kept, and a result computed while the
* resource changed is kept for the version it started from only. A view opens the views it is
* made from through its `ViewContext`, which carries the chain: a view met twice is a cycle. */
var ResourceView = class {
	resource;
	name;
	params;
	uri;
	constructor(resource, name, params) {
		this.resource = resource;
		this.name = name;
		this.params = params;
		const query = new URLSearchParams(params).toString();
		this.uri = `resource+${name}://${resource.project.mountPoint}/${resource.path}${query ? `?${query}` : ""}`;
	}
	open() {
		return this.#open([], void 0);
	}
	/** Opens it with one provider (by id), not the best: "Open With". */
	openWith(provider) {
		return this.#open([], provider);
	}
	/** `chain`: the views (with their params) being opened above this one. */
	/** Its name and sorted params: what the cache and the cycle checks know it by. */
	get key() {
		return `${this.name}?${new URLSearchParams(Object.entries(this.params).sort()).toString()}`;
	}
	#open(chain, only) {
		const { resource } = this;
		const key = this.key;
		if (chain.includes(key)) {
			const names = [...chain.slice(chain.indexOf(key)), key].map((k) => k.replace(/\?$/, ""));
			return Promise.reject(/* @__PURE__ */ new Error(`View cycle on ${resource.uri}: ${names.join(" -> ")}`));
		}
		for (const provider of resource.registry.views(resource, this.name)) {
			if (only && provider.id !== only) continue;
			const adapter = provider.create(resource);
			if (adapter === void 0) continue;
			const context = { open: (view, params = {}) => {
				const child = resource.view(view, params);
				const loop = child.key === key || chain.includes(child.key) ? void 0 : resource.waitPath(child.key, key);
				if (loop) return Promise.reject(/* @__PURE__ */ new Error(`View cycle on ${resource.uri}: ${[key, ...loop].map((k) => k.replace(/\?$/, "")).join(" -> ")}`));
				const done = resource.waitFor(key, child.key);
				return child.#open([...chain, key], void 0).finally(done);
			} };
			const run = () => adapter.open(this.params, context);
			return provider.cache ? resource.cached(`${provider.id}|${key}`, run) : run();
		}
		return Promise.reject(/* @__PURE__ */ new Error(`No view "${this.name}"${only ? ` by ${only}` : ""} for ${resource.uri} (${resource.mime})`));
	}
};
// ../../packages/core.kernel/dist/client.js
/** The runtime's side: its registry and projects as an `AttachSnapshot`. */
function snapshotOf(registry, o) {
	const defined = (value) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== void 0));
	return {
		id: o.id,
		projects: o.projects,
		providers: registry.providers().map(({ create: _, ...info }) => defined(info)),
		commands: registry.commands().map(({ id, source, title }) => defined({
			id,
			source,
			title,
			access: registry.command(id)?.access ?? "write"
		})),
		clients: o.clients
	};
}
// ../../packages/core.kernel/dist/keys.js
const PART = "[a-z][a-z0-9-]*";
const ID$3 = new RegExp(`^${PART}(?:\\.${PART})*$`);
const LOCAL = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/;
/** Whether `id` is a well-formed fragment or application id. */
const isId = (id) => ID$3.test(id);
/** The owner and the local part of a key, or undefined when it is not `<id>/<local key>`. */
function splitKey(key) {
	const at = key.indexOf("/");
	if (at < 0) return void 0;
	const owner = key.slice(0, at);
	const local = key.slice(at + 1);
	return isId(owner) && LOCAL.test(local) ? {
		owner,
		local
	} : void 0;
}
/** Whether `key` is `<owner>/<local key>`, well formed. */
const ownsKey = (owner, key) => splitKey(key)?.owner === owner;
/** A command's name as an MCP or model tool (ADR point 9): `.` -> `_`, `/` -> `__`
* ("system.files/new-file" -> "system_files__new-file"). Keys never contain `_`, so the mapping is
* reversible, and `[A-Za-z0-9_-]` is valid for MCP, Anthropic and OpenAI. */
const toolName = (command) => command.replaceAll("/", "__").replaceAll(".", "_");
/** The command a tool name stands for: `toolName`'s inverse. */
const commandOfTool = (tool) => tool.replaceAll("__", "/").replaceAll("_", ".");
/** Who may run a command as a tool: these exposures make it one. */
const TOOL_EXPOSURES = ["agent", "mcp"];
// ../../packages/core.kernel/dist/fragment.js
/** Types the server methods' context; returns them unchanged. */
const defineServer = (server) => server;
/** `scope` acting for `caller`: commands it runs through `runtime.run` act for the same caller,
* and its project changes (`runtime.addProject`, …) carry it to the owner's profile. */
function withCaller(scope, caller) {
	if (!caller) return scope;
	const run = async (command, args) => {
		const c = scope.workspace.registry.command(command.id);
		if (!c) throw new Error(`No command "${command.id}"`);
		return await c.run(args, caller);
	};
	const { runtime } = scope;
	return {
		...scope,
		caller,
		runtime: {
			...runtime,
			run,
			addProject: (declaration) => runtime.addProject(declaration, { caller }),
			updateProject: (name, patch) => runtime.updateProject(name, patch, { caller }),
			removeProject: (name) => runtime.removeProject(name, { caller }),
			principal: () => runtime.principal({ caller })
		}
	};
}
/** A menu item that runs `token`. */
const menu = (token, item) => ({
	kind: "menu",
	command: token.id,
	...item
});
/** A settings group (several fragments may add settings to one group, any may declare it). */
const settingsGroup = (group) => ({
	kind: "settingsGroup",
	...group
});
/** A setting the settings dialog shows; `key` is one of the fragment's own `settings`. */
const setting = (spec) => ({
	kind: "setting",
	...spec
});
/** A message bundle (fragments/system.l10n/api.ts lists the keys the chrome derives). */
const messages = (locale, texts, namespace) => ({
	kind: "messages",
	locale,
	messages: texts,
	namespace
});
/** A view object type: how its objects load, draw and act. */
const viewType = (type) => ({
	kind: "viewType",
	...type
});
/** An adapter provider: `create` must return what the token says. */
function provide(token, o) {
	return {
		kind: "adapter",
		id: token.id,
		level: o.level,
		mime: o.mime,
		...o.extensions ? { extensions: o.extensions } : {},
		...o.title ? { title: o.title } : {},
		priority: o.priority,
		view: o.view?.id,
		...o.needs ? { needs: o.needs.map((n) => typeof n === "string" ? n : n.id) } : {},
		...o.cache ? { cache: true } : {},
		create: o.create
	};
}
/** A command: `run` gets the token's arguments and must reply with its result. */
function command(token, run, title) {
	return {
		kind: "command",
		id: token.id,
		title,
		access: token.access,
		expose: token.expose,
		input: token.input,
		run
	};
}
function defineSidecar(o) {
	const base = {
		version: o.version ?? "1.0.0",
		sidecarOf: o.of
	};
	if (o.locale) return {
		...base,
		id: `${o.of}.l10n-${o.locale.toLowerCase()}`,
		locale: o.locale,
		assets: o.assets,
		contributes: () => [messages(o.locale, o.messages ?? {})]
	};
	const locales = o.locales ?? {};
	return {
		...base,
		id: `${o.of}.l10n`,
		contributes: () => Object.entries(locales).map(([locale, m]) => messages(locale, m))
	};
}
const defineFragment = (fragment) => fragment;
/**
* Registers a fragment's contributions (app-runtime side). Checks first, then adds: a taken
* command id leaves the registry as it was.
* @param link reaches the fragment's instance: (method, args, caller?) => result; with a caller,
* the host sets the envelope for the principal it verifies
*/
function contribute(registry, fragment, link, scope) {
	const remote = (caller) => new Proxy({}, { get: (_, method) => (...args) => link(String(method), args, caller) });
	const server = remote();
	const f = {
		id: fragment.id,
		server,
		for: (caller) => ({ server: caller ? remote(caller) : server }),
		setting: (handle, key) => handle.require(Settings).get(`${fragment.id}/${key}`)
	};
	const contributions = fragment.contributes?.(f) ?? [];
	if (fragment.assets?.length) registry.addAssets({
		namespace: fragment.sidecarOf ?? fragment.id,
		source: fragment.id,
		locale: fragment.locale,
		files: fragment.assets
	});
	checkKeys(fragment, contributions);
	for (const c of contributions) {
		if (c.kind === "command" && registry.command(c.id)) throw new Error(`Fragment "${fragment.id}": command "${c.id}" is taken`);
		if (c.kind === "viewType" && registry.viewType(c.type)) throw new Error(`Fragment "${fragment.id}": view type "${c.type}" is taken`);
		if (c.kind === "setting" && !(c.key in (fragment.settings ?? {}))) throw new Error(`Fragment "${fragment.id}": setting "${c.key}" has no default`);
	}
	for (const c of contributions) if (c.kind === "adapter") registry.add({
		...c,
		source: fragment.id
	});
	else if (c.kind === "menu") registry.addMenu({
		...c,
		source: fragment.id
	});
	else if (c.kind === "viewType") registry.addViewType({
		...c,
		source: fragment.id
	});
	else if (c.kind === "settingsGroup") registry.addSettingsGroup({
		...c,
		source: fragment.id
	});
	else if (c.kind === "messages") registry.addMessages({
		locale: c.locale,
		namespace: c.namespace ?? fragment.sidecarOf ?? fragment.id,
		messages: c.messages,
		source: fragment.id,
		owner: (c.namespace ?? fragment.sidecarOf ?? fragment.id) === (fragment.sidecarOf ?? fragment.id),
		rank: fragment.sidecarOf ? fragment.locale ? 2 : 1 : 0
	});
	else if (c.kind === "setting") registry.addSetting({
		...c,
		key: `${fragment.id}/${c.key}`,
		source: fragment.id
	});
	else registry.addCommand({
		id: c.id,
		source: fragment.id,
		title: c.title,
		access: c.access ?? "write",
		expose: c.expose ?? [],
		input: c.input,
		run: (args, caller) => c.run(withCaller(scope, caller), args)
	});
}
/** The resource views several fragments may provide by design (ADR resource-views, 2, and
* `editor`, the view every editing fragment gives, core.a2ui's `Editor`); any other is named
* `<fragment id>.<name>`. */
const WELL_KNOWN_VIEWS = [
	"text",
	"html",
	"thumb",
	"meta",
	"ast",
	"editor"
];
/** Whether `name` is a view `owner` may provide: well-known, or `<owner>.<name>`. */
const isViewName = (owner, name) => WELL_KNOWN_VIEWS.includes(name) || name.startsWith(`${owner}.`) && /^[a-z][a-z0-9-]*$/.test(name.slice(owner.length + 1));
/**
* The naming rules (ADR fragment-and-key-naming): a well-formed id; a sidecar contributes only
* texts; every command and view type a fragment declares is under its own id; its settings' local
* keys are `[a-z0-9-]` parts (stored as `<id>/<key>`); a resource view it provides has a
* well-known name or `<id>.<name>` (ADR resource-views, 2); a command exposed as a tool has a tool
* name every provider takes. Throws on the first broken rule.
*/
function checkKeys(fragment, contributions) {
	const where = `Fragment "${fragment.id}"`;
	if (!isId(fragment.id)) throw new Error(`${where}: not a well-formed id`);
	if (fragment.sidecarOf) {
		const own = contributions.find((c) => c.kind !== "messages");
		if (own) throw new Error(`${where}: a sidecar declares no ${own.kind}, only texts`);
		const other = contributions.find((c) => c.kind === "messages" && c.namespace && c.namespace !== fragment.sidecarOf);
		if (other?.kind === "messages") throw new Error(`${where}: a sidecar gives only the texts of "${fragment.sidecarOf}", not of "${other.namespace}"`);
		return;
	}
	for (const key of Object.keys(fragment.settings ?? {})) if (!ownsKey(fragment.id, `${fragment.id}/${key}`)) throw new Error(`${where}: setting "${key}" is not a local key ([a-z0-9-] parts)`);
	for (const c of contributions) if (c.kind === "adapter" && c.view !== void 0 && !isViewName(fragment.id, c.view)) throw new Error(`${where}: view "${c.view}" is neither well-known (${WELL_KNOWN_VIEWS.join(", ")}) nor "${fragment.id}.<name>"`);
	for (const c of contributions) {
		const key = c.kind === "command" ? c.id : c.kind === "viewType" ? c.type : void 0;
		if (key === void 0) continue;
		if (!ownsKey(fragment.id, key)) throw new Error(`${where}: ${c.kind} "${key}" is not under "${fragment.id}/"`);
		if (c.kind === "command" && (c.expose ?? []).some((e) => TOOL_EXPOSURES.includes(e)) && toolName(key).length > 64) throw new Error(`${where}: command "${key}" is too long as a tool name (more than 64)`);
	}
}
/** The ids of the adapters and commands a fragment contributes, read without running it: its
* contributions are descriptions, and its instance is never called. */
function providedIds(fragment) {
	const unused = () => Promise.reject(/* @__PURE__ */ new Error("providedIds: no instance"));
	const server = new Proxy({}, { get: () => unused });
	const f = {
		id: fragment.id,
		server,
		for: () => ({ server }),
		setting: unused
	};
	return (fragment.contributes?.(f) ?? []).flatMap((c) => c.kind === "adapter" || c.kind === "command" ? [c.id] : []);
}
/** Every token a fragment requires is provided (by a fragment or the runtime); throws otherwise. */
function checkRequires(registry, fragments) {
	for (const fragment of fragments) for (const token of fragment.requires ?? []) if (token.kind === "view" ? !registry.providers().some((p) => p.view === token.id) : !registry.has(token.id)) throw new Error(`Fragment "${fragment.id}" requires ${token.kind} "${token.id}", which nothing in this runtime provides`);
}
// ../../packages/core.kernel/dist/json-schema.js
const typeOf = (value) => Array.isArray(value) ? "array" : value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value;
/** What is wrong with `value` against `schema`, one line each; empty when it fits. */
function validate(schema, value, at = "arguments") {
	const type = typeOf(value);
	if (schema.type) {
		if (!(schema.type === type || schema.type === "number" && type === "integer")) return [`${at}: a ${schema.type}, not ${type}`];
	}
	if (schema.enum && !schema.enum.includes(value)) return [`${at}: one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}`];
	const errors = [];
	if (type === "object") {
		const object = value;
		for (const key of schema.required ?? []) if (object[key] === void 0) errors.push(`${at}.${key}: required`);
		for (const [key, v] of Object.entries(object)) {
			const property = schema.properties?.[key];
			if (property) errors.push(...validate(property, v, `${at}.${key}`));
			else if (schema.additionalProperties === false) errors.push(`${at}.${key}: not expected`);
		}
	}
	if (type === "array" && schema.items) value.forEach((v, i) => {
		errors.push(...validate(schema.items, v, `${at}[${i}]`));
	});
	return errors;
}
// ../../packages/core.app-runtime/dist/page-protocol.js
/** JSON with bytes: a Uint8Array becomes { $bytes: base64 } and back. */
const encode = (value) => JSON.stringify(value, (_, v) => v instanceof Uint8Array ? { $bytes: toBase64$1(v) } : ArrayBuffer.isView(v) && !(v instanceof DataView) ? { $bytes: toBase64$1(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v);
const decode = (text) => JSON.parse(text, (_, v) => v && typeof v === "object" && typeof v.$bytes === "string" ? fromBase64$1(v.$bytes) : v);
/** A WebSocket as a Port (both ends: the browser's and the Durable Object's accepted one). */
const socketPort = (ws) => ({
	postMessage: (data) => ws.send(data),
	addEventListener: (type, l) => ws.addEventListener(type, l),
	removeEventListener: (type, l) => ws.removeEventListener(type, l)
});
// ../../packages/core.app-runtime/dist/page-files.js
/** The runtime's end: calls go to the page that connected last. */
var PageFilesHub = class {
	#pages = [];
	#pending = /* @__PURE__ */ new Map();
	#next = 0;
	/** Serves one page's connection; returns what stops it (the socket closed). */
	serve(port) {
		this.#pages.push(port);
		port.addEventListener("message", ({ data }) => {
			let reply;
			try {
				reply = decode(String(data));
			} catch (e) {
				console.warn(`page storage: a frame that is not JSON: ${e.message}`);
				return;
			}
			const p = this.#pending.get(reply.id);
			if (!p) return;
			this.#pending.delete(reply.id);
			clearTimeout(p.timer);
			if (reply.error !== void 0) p.reject(new Error(reply.error));
			else p.resolve(reply.value);
		});
		port.start?.();
		return () => {
			this.#pages = this.#pages.filter((p) => p !== port);
		};
	}
	get connected() {
		return this.#pages.length > 0;
	}
	call(spec, method, args) {
		const where = `${spec.backend}: ${spec.root ?? spec.handle}`;
		return this.#send({
			spec,
			method,
			args
		}, 3e4, `This storage is kept by a browser (${where}): open the app there`, `The page holding ${where} did not answer`);
	}
	/** Asks the latest page for its vault: it may ask the person for the password first, so it
	* waits longer. */
	vault(request) {
		return this.#send({ vault: request }, 3e5, "The vault is locked: open the app in a browser and unlock it", "The vault was not unlocked in time");
	}
	#send(message, timeout, none, late) {
		const page = this.#pages.at(-1);
		if (!page) return Promise.reject(new Error(none));
		const id = this.#next++;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(late));
			}, timeout);
			this.#pending.set(id, {
				resolve,
				reject,
				timer
			});
			page.postMessage(encode({
				id,
				...message
			}));
		});
	}
};
// ../../packages/core.app-runtime/dist/profile-cell.js
var ProfileCell = class {
	kv;
	constructor(storage) {
		this.kv = sqlKv(storage.sql);
	}
	getSetting(key) {
		return this.kv.get(`setting/${key}`);
	}
	setSetting(key, value) {
		if (value == null) this.kv.delete(`setting/${key}`);
		else this.kv.put(`setting/${key}`, value);
	}
	settings() {
		return Object.fromEntries(this.kv.list("setting/").map(([k, v]) => [k.slice(8), v]));
	}
	vaultHeader() {
		return this.kv.get("vault/header");
	}
	vaultCreate(header) {
		if (this.kv.get("vault/header")) throw new Error("The vault exists");
		this.kv.put("vault/header", header);
	}
	vaultPut(key, sealed) {
		if (!this.kv.get("vault/header")) throw new Error("No vault");
		this.kv.put(`vault/entry/${key}`, sealed);
	}
	vaultDelete(key) {
		this.kv.delete(`vault/entry/${key}`);
	}
	vaultGet(key) {
		return this.kv.get(`vault/entry/${key}`);
	}
	vaultKeys() {
		return this.kv.list("vault/entry/").map(([k]) => k.slice(12));
	}
	/** Everything stored, as the host's disk holds it. */
	dump() {
		return Object.fromEntries(this.kv.list());
	}
};
// ../../packages/core.app-runtime/dist/rpc.js
const METHODS = {
	runtime: {
		edge: ["entry", "admit"],
		public: [
			"run",
			"attach",
			"describe",
			"commands",
			"tools",
			"tool",
			"clientModules",
			"create",
			"install",
			"remove",
			"upgrade",
			"removeRuntime",
			"restoreRuntime",
			"exportRuntime",
			"importRuntime",
			"share",
			"revoke",
			"setRules",
			"consent",
			"readContent",
			"writeContent"
		],
		internal: ["alarm", "accessCheck"],
		debug: [
			"call",
			"open",
			"adapters",
			"setting",
			"setSetting",
			"views",
			"dump",
			"audit"
		]
	},
	fragment: {
		edge: [],
		public: [],
		internal: ["invoke", "purge"],
		debug: ["stats", "dump"]
	},
	profile: {
		edge: [],
		public: [],
		internal: [
			"getSetting",
			"setSetting",
			"vaultHeader",
			"vaultCreate",
			"vaultPut",
			"vaultGet",
			"vaultDelete",
			"vaultKeys"
		],
		debug: ["settings", "dump"]
	}
};
const isKind = (kind) => Object.hasOwn(METHODS, kind);
const listed = (kind, list, method) => METHODS[kind][list].includes(method);
/** A method of the public JSON API. */
const isPublic = (method) => listed("runtime", "public", method);
/** Runs `method` of a cell if its kind answers it; throws otherwise. */
function dispatch(kind, cell, method, args) {
	const answered = Object.keys(METHODS[kind]).some((list) => listed(kind, list, method));
	const fn = cell[method];
	if (!answered || typeof fn !== "function") throw new Error(`No method "${method}" on a ${kind}`);
	return fn.apply(cell, args);
}
/** A connection's address under the edge: `/ws/<kind>/<runtime>` (kind `runtime`, `events` or
* `storage`), or undefined for any other path. */
function connectionOf(pathname) {
	const [, root, kind = "", name = ""] = pathname.split("/");
	if (root !== "ws" || !name) return void 0;
	if (kind !== "runtime" && kind !== "events" && kind !== "storage") return void 0;
	return {
		kind,
		name: decodeURIComponent(name)
	};
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/paths.js
/** A key as one JSON Pointer segment. */
const escapeKey = (key) => key.replace(/~/g, "~0").replace(/\//g, "~1");
/** The keys a path names. */
const pathParts = (path) => path.split("/").filter(Boolean).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
/** Sets `value` at `path` in `model`, in place, creating the objects on the way; the root path
* replaces the whole model, which is returned. */
function setPath(model, path, value) {
	const ps = pathParts(path);
	const last = ps.pop();
	if (last === void 0) return structuredClone(value ?? {});
	let cur = model;
	for (const p of ps) {
		if (cur[p] === null || typeof cur[p] !== "object") cur[p] = {};
		cur = cur[p];
	}
	cur[last] = structuredClone(value);
	return model;
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/profile.js
/** The profile's key in A2UI `metadata.extensions` (a UAX #31 identifier). */
const PROFILE_KEY = "sw_views";
/** Where a surface's data model holds its object's version. */
const VERSION_PATH = "/meta/version";
/** A call id `<session>-<n>`: the writer's session, and its increasing number in it. */
function parseCallId(callId) {
	const m = /^(.+)-(\d+)$/.exec(callId);
	return m?.[1] && m[2] ? {
		session: m[1],
		n: Number(m[2])
	} : void 0;
}
/** Where a surface's data model holds the outcome of this connection's last run of an event:
* `/meta/actions/<event>` (sent to the runner only). */
const actionStatusPath = (event) => `/meta/actions/${escapeKey(event)}`;
const bind = (path) => ({ "@path": path });
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/ui.js
const ID_START = /^[\p{XID_Start}_]$/u;
const ID_CONTINUE = /^\p{XID_Continue}$/u;
/** `raw` as a UAX #31 identifier: each other character becomes `_`, and `_` goes first when
* the first character cannot start one. A valid identifier is returned unchanged. */
function id(raw) {
	const chars = Array.from(raw, (ch) => ID_CONTINUE.test(ch) ? ch : "_");
	const first = chars[0];
	if (first === void 0 || !ID_START.test(first)) chars.unshift("_");
	return chars.join("");
}
const c = (componentId, component, props) => ({
	id: id(componentId),
	component,
	...props
});
const children = (list) => Array.isArray(list) ? list.map(id) : {
	...list,
	componentId: id(list.componentId)
};
const ui = {
	id,
	/** Any component by type, an app's own included (a TreeRow, a map). */
	component: (componentId, type, props = {}) => c(componentId, type, props),
	card: (cardId, child) => c(cardId, "Card", { child: id(child) }),
	/** A Column; `props` are its layout (`align`, `justify`). */
	column: (columnId, list, props = {}) => c(columnId, "Column", {
		children: children(list),
		...props
	}),
	/** A Row; `props` are its layout (`align`, `justify`). */
	row: (rowId, list, props = {}) => c(rowId, "Row", {
		children: children(list),
		...props
	}),
	divider: (dividerId) => c(dividerId, "Divider", {}),
	image: (imageId, url, props = {}) => c(imageId, "Image", {
		url,
		...props
	}),
	/** Text is Markdown in A2UI 1.0 (headings with `##`). */
	text: (textId, text, props = {}) => c(textId, "Text", {
		text,
		...props
	}),
	/** A caption renderers show as a notice line (an error tone in the component's metadata). */
	notice: (noticeId, path) => c(noticeId, "Text", {
		text: bind(path),
		variant: "caption",
		metadata: { extensions: { [PROFILE_KEY]: { tone: "error" } } }
	}),
	/** A TextField bound to a field's path, the field's schema turned into A2UI `checks`. */
	textField: (fieldId, path, label, schema, opts = {}) => c(fieldId, "TextField", {
		label,
		value: bind(path),
		variant: opts.long ? "longText" : schema.type === "number" || schema.type === "integer" ? "number" : "shortText",
		...opts.placeholder ? { placeholder: opts.placeholder } : {},
		checks: checksFor(path, label, schema, opts.required)
	}),
	/** A ChoicePicker bound to a field holding a list of strings (A2UI 1.0's value of a choice):
	* one of the options (a list of one), or several with `multiple`. */
	choicePicker: (pickerId, path, label, options, opts = {}) => c(pickerId, "ChoicePicker", {
		label,
		variant: opts.multiple ? "multipleSelection" : "mutuallyExclusive",
		options: options.map((o) => ({
			label: o.label ?? o.value,
			value: o.value
		})),
		value: bind(path),
		...opts.required ? { checks: [{
			condition: {
				"@call": "required",
				args: { value: bind(path) }
			},
			message: `${label} is required`
		}] } : {}
	}),
	/** A CheckBox bound to a boolean field. */
	checkBox: (boxId, path, label) => c(boxId, "CheckBox", {
		label,
		value: bind(path)
	}),
	/** An A2UI action running `event` with `context` (an app component's `action`). */
	action: (event, context = {}) => ({ event: {
		name: event,
		context
	} }),
	/** A Button and its label (two components); its event carries `context` and, unless `base` is
	* false, the object version it was pressed on, as `base` (a view object's action checks it). */
	button: (buttonId, label, event, opts = {}) => {
		const labelId = id(`${id(buttonId)}Label`);
		const context = opts.base === false ? { ...opts.context } : {
			...opts.context,
			base: bind(VERSION_PATH)
		};
		return [c(buttonId, "Button", {
			child: labelId,
			variant: opts.variant ?? (opts.primary ? "primary" : "default"),
			action: ui.action(event, context)
		}), c(labelId, "Text", { text: label })];
	},
	/** A Button whose action calls one of the profile's client functions (`openFile`,
	* `uploadFile`) with `args`, and its label (two components). */
	callButton: (buttonId, label, call, args) => {
		const labelId = id(`${id(buttonId)}Label`);
		return [c(buttonId, "Button", {
			child: labelId,
			action: { functionCall: {
				call,
				args
			} }
		}), c(labelId, "Text", { text: label })];
	}
};
/** A field's schema as A2UI 1.0 checks (`required`, `numeric`, `length`): what a renderer shows
* as validation, and what an agent reads as the field's schema. */
function checksFor(path, label, schema, required) {
	const value = bind(path);
	const checks = [];
	if (required) checks.push({
		condition: {
			"@call": "required",
			args: { value }
		},
		message: `${label} is required`
	});
	if (schema.type === "number" || schema.type === "integer") {
		const { minimum: min, maximum: max } = schema;
		if (min !== void 0 || max !== void 0) checks.push({
			condition: {
				"@call": "numeric",
				args: {
					value,
					...min !== void 0 ? { min } : {},
					...max !== void 0 ? { max } : {}
				}
			},
			message: min === void 0 ? `${label} must be a number up to ${max}` : max === void 0 ? `${label} must be a number from ${min}` : `${label} must be a number from ${min} to ${max}`
		});
	}
	if (schema.type === "string" && (schema.minLength || schema.maxLength)) {
		const { minLength: min, maxLength: max } = schema;
		checks.push({
			condition: {
				"@call": "length",
				args: {
					value,
					...min ? { min } : {},
					...max ? { max } : {}
				}
			},
			message: !min ? `${label} must be at most ${max} characters` : !max ? `${label} must be at least ${min} characters` : `${label} must be ${min} to ${max} characters`
		});
	}
	return checks;
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/objects/schema.js
function kindOf(value) {
	if (value === null) return "null";
	if (Array.isArray(value)) return "array";
	return typeof value;
}
const SCALARS = /* @__PURE__ */ new Set([
	"string",
	"number",
	"integer",
	"boolean"
]);
/** Why `value` cannot be a draft of a field typed by `schema`, or undefined when it can. A draft
* holds what is being typed, so only the kind of value is checked: a value of the schema's type,
* any text for a scalar field (`48.` in a number field), or null (cleared). Ranges, lengths and
* required properties wait for a submit. */
function draftProblem(schema, value) {
	if (value === void 0) return "no value";
	const kind = kindOf(value);
	const want = schema.type;
	if (!want || kind === "null") return void 0;
	if (kind === "string" && SCALARS.has(want)) return void 0;
	if (kind === want || want === "integer" && kind === "number") return void 0;
	return `must be ${want === "integer" ? "a number" : `${/^[aeiou]/.test(want) ? "an" : "a"} ${want}`}`;
}
/** No value: absent, null, or empty text (a cleared input). */
const isEmptyValue = (value) => value === void 0 || value === null || value === "";
/** `value` as a number: a number, or text that reads as one (what a number input holds). */
function asNumber(value) {
	if (typeof value === "number") return Number.isFinite(value) ? value : void 0;
	if (typeof value === "string" && value.trim() !== "") {
		const n = Number(value);
		return Number.isFinite(n) ? n : void 0;
	}
}
function range(min, max) {
	if (min === void 0) return `up to ${max}`;
	if (max === void 0) return `from ${min}`;
	return `from ${min} to ${max}`;
}
/** Why `value` cannot be submitted for a field typed by `schema`, or undefined when it can: the
* full schema, unlike a draft's check. An empty value (absent, null or empty text) passes unless
* `required`; a number field takes text that reads as a number (what a number input holds). */
function submitProblem(schema, value, required = false) {
	if (isEmptyValue(value)) return required ? "is required" : void 0;
	switch (schema.type) {
		case "number":
		case "integer": {
			const n = asNumber(value);
			if (n === void 0) return "must be a number";
			if (schema.type === "integer" && !Number.isInteger(n)) return "must be an integer";
			const { minimum: min, maximum: max } = schema;
			if (min !== void 0 && n < min || max !== void 0 && n > max) return `must be ${range(min, max)}`;
			return;
		}
		case "string": {
			if (typeof value !== "string") return "must be text";
			const { minLength: min, maxLength: max } = schema;
			if (min !== void 0 && value.length < min) return `must be at least ${min} characters`;
			if (max !== void 0 && value.length > max) return `must be at most ${max} characters`;
			return;
		}
		case "object": {
			if (kindOf(value) !== "object") return "must be an object";
			const object = value;
			const needed = new Set(schema.required ?? []);
			for (const [key, sub] of Object.entries(schema.properties ?? {})) {
				const problem = submitProblem(sub, object[key], needed.has(key));
				if (problem) return `${key} ${problem}`;
			}
			for (const key of needed) if (!Object.hasOwn(schema.properties ?? {}, key) && isEmptyValue(object[key])) return `${key} is required`;
			return;
		}
		case void 0: return;
		default: return kindOf(value) === schema.type ? void 0 : `must be ${article(schema.type)}`;
	}
}
const article = (word) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;
/** Why `value` cannot be a continuous field's value, or undefined when it can. A continuous value
* (a map's center and zoom) is written whole, as one value, so all of its schema is checked: its
* type (no text for a number), its required properties, each property in turn, ranges and
* lengths; null only where the schema is nullable. */
function continuousProblem(schema, value) {
	return wholeProblem(schema, value, "");
}
function wholeProblem(schema, value, at) {
	if (value === void 0) return `${at}is missing`;
	const kind = kindOf(value);
	const want = schema.type;
	if (kind === "null") return !want || want === "null" || schema.nullable ? void 0 : `${at}must not be null`;
	if (want) {
		if (!(kind === want || want === "integer" && kind === "number" && Number.isInteger(value))) return `${at}must be ${want === "integer" ? "an integer" : `${/^[aeiou]/.test(want) ? "an" : "a"} ${want}`}`;
	}
	if (typeof value === "number") {
		if (!Number.isFinite(value)) return `${at}must be a finite number`;
		if (schema.minimum !== void 0 && value < schema.minimum) return `${at}must be at least ${schema.minimum}`;
		if (schema.maximum !== void 0 && value > schema.maximum) return `${at}must be at most ${schema.maximum}`;
	}
	if (typeof value === "string") {
		if (schema.minLength !== void 0 && value.length < schema.minLength) return `${at}is too short`;
		if (schema.maxLength !== void 0 && value.length > schema.maxLength) return `${at}is too long`;
	}
	if (kind === "object") {
		const o = value;
		for (const key of schema.required ?? []) if (!Object.hasOwn(o, key) || o[key] === void 0) return `${at}${key} is missing`;
		for (const [key, sub] of Object.entries(schema.properties ?? {})) {
			if (!Object.hasOwn(o, key)) continue;
			const problem = wholeProblem(sub, o[key], `${at}${key} `);
			if (problem) return problem;
		}
	}
}
// ../../node_modules/.pnpm/@statewalker+shared-baseclass@0.1.6/node_modules/@statewalker/shared-baseclass/dist/notifier.js
/**
* An in-process listener set with one set of rules, shared by `BaseClass`,
* the commands registry and `Slots`:
*
* - **Iterating a copy.** A listener added during a pass is first called by
*   the next pass; a listener removed during a pass is not called by it.
* - **Error isolation.** A throwing listener never stops the others (see
*   {@link NotifierOptions.onError} for where the errors go).
* - **Idempotent disposal.** A disposer removes only its own subscription,
*   once: calling it again, or after the same function was subscribed again,
*   is a no-op.
* - **Snapshot identity.** Every listener of a pass receives the same
*   `value` passed to `notify`.
*/
var Notifier = class {
	#subs = /* @__PURE__ */ new Set();
	#byFn;
	#onError;
	constructor(options = {}) {
		this.#byFn = options.dedupe ? /* @__PURE__ */ new Map() : void 0;
		this.#onError = options.onError;
	}
	/** Number of live subscriptions. */
	get size() {
		return this.#subs.size;
	}
	/** Subscribes `fn` and returns its disposer. */
	add(fn) {
		let sub = this.#byFn?.get(fn);
		if (!sub) {
			sub = {
				fn,
				active: true
			};
			this.#subs.add(sub);
			this.#byFn?.set(fn, sub);
		}
		const owned = sub;
		return () => {
			if (!owned.active) return;
			owned.active = false;
			this.#subs.delete(owned);
			if (this.#byFn?.get(owned.fn) === owned) this.#byFn.delete(owned.fn);
		};
	}
	/** Calls every live listener with `value`. */
	notify(value) {
		if (this.#subs.size === 0) return;
		const errors = [];
		for (const sub of [...this.#subs]) {
			if (!sub.active) continue;
			try {
				sub.fn(value);
			} catch (error) {
				if (this.#onError) this.#onError(error);
				else errors.push(error);
			}
		}
		if (errors.length === 0) return;
		if (errors.length === 1) throw errors[0];
		throw new AggregateError(errors, `${errors.length} listeners threw`);
	}
};
// ../../node_modules/.pnpm/@statewalker+shared-baseclass@0.1.6/node_modules/@statewalker/shared-baseclass/dist/base-class.js
const UNSAFE_KEYS$1 = /* @__PURE__ */ new Set([
	"__proto__",
	"constructor",
	"prototype"
]);
var BaseClass = class {
	_notifier = new Notifier({ dedupe: true });
	/**
	* Registers `callback` and returns its disposer. Listeners are deduplicated by reference:
	* registering the same function twice keeps one entry, and either disposer removes it. Wrap
	* the callback (`() => cb()`) for independent subscriptions. A disposer is idempotent and never
	* removes a later registration of the same function.
	*/
	onUpdate = (callback) => this._notifier.add(callback);
	/**
	* Calls every listener registered before this call. A listener added during the pass is first
	* called by the next `notify()`; one removed during it is skipped. A throwing listener does not
	* stop the others: `notify()` rethrows once all have run (an `AggregateError` when several
	* threw).
	*/
	notify() {
		this._notifier.notify();
	}
	toJSON() {
		const obj = {};
		for (const key of Object.keys(this)) {
			if (key.startsWith("_")) continue;
			const value = this[key];
			if (typeof value !== "function") obj[key] = value;
		}
		return obj;
	}
	/**
	* Assigns the keys of `obj` (usually parsed JSON) and notifies once if any value changed.
	* Mirrors `toJSON`: `__proto__`, `constructor`, `prototype`, `_`-prefixed keys and keys whose
	* current value is a function (methods, `onUpdate`) are ignored.
	*/
	fromJSON(obj) {
		const self = this;
		let changed = false;
		for (const key of Object.keys(obj)) {
			if (UNSAFE_KEYS$1.has(key) || key.startsWith("_")) continue;
			if (typeof self[key] === "function") continue;
			if (self[key] !== obj[key]) {
				self[key] = obj[key];
				changed = true;
			}
		}
		if (changed) this.notify();
		return this;
	}
};
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/objects/view-object.js
/** A value of a view object that subscribers may write. */
var Field$1 = class extends BaseClass {
	name = "";
	label = "";
	schema = {};
	policy = "draft";
	/** Whether a submit needs a value (not empty, null or absent). */
	required = false;
	value = null;
};
/** A named act on a view object: a button, a menu item, a command. */
var Action = class extends BaseClass {
	name = "";
	label = "";
	enabled = true;
	/** A submit: it runs only when every field's value fits the field's full schema (required,
	* ranges, lengths), not only a draft's check. */
	submit = false;
};
/**
* A reactive, serializable data object an app publishes to show data and take input. It stays on
* the hub's side: subscribers only ever see its surface.
*/
var ViewObject = class extends BaseClass {
	/** Its address: the id of its surface. */
	id;
	/** Its view type's name, which selects its A2UI form. */
	type = "ViewObject";
	/** The hub's sequence number of its last change. */
	version = 0;
	title = "";
	/** Data to show (read-only for subscribers). */
	data = {};
	fields = {};
	actions = {};
	constructor(id = "") {
		super();
		this.id = id;
	}
	addField(name, schema, value = null, policy = "draft", options = {}) {
		if (!name) throw new Error("a field name must not be empty");
		const field = new Field$1();
		const required = options.required ?? false;
		Object.assign(field, {
			name,
			label: schema.title ?? name,
			schema,
			value,
			policy,
			required
		});
		this.fields[name] = field;
		return field;
	}
	addAction(name, label, enabled = true, options = {}) {
		const action = new Action();
		Object.assign(action, {
			name,
			label,
			enabled,
			submit: options.submit ?? false
		});
		this.actions[name] = action;
		return action;
	}
	/** A field's value. */
	value(field) {
		return this.fields[field]?.value;
	}
	/** The object as plain JSON: its own values, each field (its value too: drafts are kept) and
	* each action as plain JSON. */
	toJSON() {
		const json = super.toJSON();
		json.fields = Object.fromEntries(Object.entries(this.fields).map(([k, f]) => [k, f.toJSON()]));
		json.actions = Object.fromEntries(Object.entries(this.actions).map(([k, a]) => [k, a.toJSON()]));
		return json;
	}
	/** Assigns what `toJSON` gave (a restore), and notifies once. Each field and action in `json`
	* updates the object's own one of that name, or is added; the object's fields and actions that
	* `json` does not name keep their values (an object created by a newer view type keeps the
	* defaults of what it added). */
	fromJSON(json) {
		const { fields, actions, ...rest } = json;
		const self = this;
		for (const [key, value] of Object.entries(rest)) {
			if (UNSAFE_KEYS.has(key) || key.startsWith("_") || typeof self[key] === "function") continue;
			self[key] = value;
		}
		for (const [name, f] of entries(fields)) {
			const field = Object.hasOwn(this.fields, name) ? this.fields[name] : void 0;
			this.fields[name] = assign(field ?? new Field$1(), f, name);
		}
		for (const [name, a] of entries(actions)) {
			const action = Object.hasOwn(this.actions, name) ? this.actions[name] : void 0;
			this.actions[name] = assign(action ?? new Action(), a, name);
		}
		this.notify();
		return this;
	}
};
const UNSAFE_KEYS = /* @__PURE__ */ new Set([
	"__proto__",
	"constructor",
	"prototype"
]);
const isPlain = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
/** The plain-object entries of a JSON map (none when it is not one), unsafe keys left out. */
function entries(map) {
	if (!isPlain(map)) return [];
	return Object.entries(map).filter((e) => !UNSAFE_KEYS.has(e[0]) && isPlain(e[1]));
}
/** `target` with the values of `json` (its own keys only, without notifying), named `name`. */
function assign(target, json, name) {
	const self = target;
	for (const [key, value] of Object.entries(json)) {
		if (!Object.hasOwn(self, key) || key.startsWith("_") || typeof self[key] === "function") continue;
		self[key] = value;
	}
	target.name = name;
	return target;
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/hub/view-hub.js
/** The change log keeps at most this many entries ... */
const CHANGE_LOG_MAX_ENTRIES = 1e3;
/** ... and none older than this (15 minutes, by `Date.now`), whichever is reached first. */
const CHANGE_LOG_MAX_AGE_MS = 9e5;
/** The format of `ViewHub.serialize`'s snapshot. */
const HUB_SNAPSHOT_FORMAT = "statewalker.webrun-views.hub";
/** The snapshot format version this hub writes and reads. */
const HUB_SNAPSHOT_VERSION = 1;
/**
* The authority over a set of published view objects: it publishes and removes them, numbers every
* change with one sequence, and delivers the changes to its subscribers in that order.
*/
var ViewHub = class ViewHub {
	/** The number of the last change. */
	seq = 0;
	objects = /* @__PURE__ */ new Map();
	listeners = /* @__PURE__ */ new Set();
	queue = [];
	/** The change log, oldest first: every change after `floor`, bounded by
	* `CHANGE_LOG_MAX_ENTRIES` and `CHANGE_LOG_MAX_AGE_MS`. It serves the stale check and duplicate
	* re-sends, and is kept in the snapshot. */
	log = [];
	/** Changes up to this seq are evicted from the log (unknown to the stale check). */
	floor = 0;
	/** Per writer session (`by#session`): its last applied write still in the log. */
	writers = /* @__PURE__ */ new Map();
	handlers = /* @__PURE__ */ new Map();
	/** Per object: the end of its runs so far (they run one at a time). */
	runs = /* @__PURE__ */ new Map();
	draining = false;
	/** Who sees and writes what (empty: everyone everything). */
	access;
	/** The view types of the objects this hub serves, by name. */
	types;
	constructor(types = {}, options = {}) {
		this.types = types;
		this.access = options.access ?? {};
	}
	get(id) {
		return this.objects.get(id);
	}
	/** The published objects, in the order they were published. */
	list() {
		return [...this.objects.values()];
	}
	/** Whether `clientId` sees `object` (the access policy's `canSee`; true without one). */
	canSee(clientId, object) {
		return this.access.canSee?.(clientId, object) ?? true;
	}
	/** Whether `clientId` may write `field` of `object` (the access policy's `canWrite`; true
	* without one). It does not ask `canSee`. */
	canWrite(clientId, object, field) {
		return this.access.canWrite?.(clientId, object, field) ?? true;
	}
	/** Receives every change from now on, in sequence order; returns the unsubscriber. */
	subscribe(listener) {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}
	/** Publishes `object` under its id (which must be new here); its version becomes this change's
	* number. */
	publish(object) {
		if (this.objects.has(object.id)) throw new Error(`already published: ${object.id}`);
		const seq = ++this.seq;
		object.version = seq;
		this.objects.set(object.id, object);
		this.append({
			seq,
			time: Date.now(),
			id: object.id,
			kind: "published",
			owner: ""
		});
		this.emit({
			seq,
			kind: "published",
			id: object.id
		});
		return object;
	}
	/** Removes the object with this id; false if none is published. */
	remove(id) {
		if (!this.objects.delete(id)) return false;
		this.emit({
			seq: ++this.seq,
			kind: "removed",
			id
		});
		return true;
	}
	/** Checks a write and applies it, ordered after every earlier change (its writer `by` must see
	* the object and may write the field, by the access policy): the field takes the value, the
	* object the write's number as its version. Drafts and continuous fields: the last writer wins
	* (a continuous value whole, never merged). Then the
	* field and the object are notified (`onUpdate`), after the hub's own listeners. */
	write(w) {
		const object = this.objects.get(w.id);
		if (!object || !this.canSee(w.by, object)) return {
			accepted: false,
			refusal: "gone"
		};
		const field = Object.hasOwn(object.fields, w.field) ? object.fields[w.field] : void 0;
		if (!field) return {
			accepted: false,
			refusal: "not-writable",
			detail: `no field ${w.field}`
		};
		if (!this.canWrite(w.by, object, w.field)) return {
			accepted: false,
			refusal: "not-writable",
			detail: w.field
		};
		const writer = w.session !== void 0 ? `${w.by}#${w.session}` : void 0;
		this.evict();
		const last = writer !== void 0 ? this.writers.get(writer) : void 0;
		if (last?.writeId !== void 0 && w.writeId !== void 0 && w.writeId <= last.writeId) return {
			accepted: true,
			seq: last.seq,
			duplicate: true
		};
		if (field.policy === "versioned" && w.base === void 0 && w.requireBase) return {
			accepted: false,
			refusal: "stale",
			detail: "no base version"
		};
		if (field.policy === "versioned" && w.base !== void 0) {
			const by = this.changedByOthers(object, w.base, writer ?? w.by);
			if (by !== void 0) return {
				accepted: false,
				refusal: "stale",
				detail: `changed by ${by} since ${w.base}`
			};
		}
		const problem = this.check(field, w.value);
		if (problem) return {
			accepted: false,
			refusal: "invalid",
			detail: `${w.field} ${problem}`
		};
		const seq = ++this.seq;
		field.value = structuredClone(w.value);
		object.version = seq;
		const cause = w.cause && (w.cause.session !== void 0 ? `${w.cause.by}#${w.cause.session}` : w.cause.by);
		this.append({
			seq,
			time: Date.now(),
			id: object.id,
			kind: "field",
			owner: cause ?? writer ?? w.by,
			...writer !== void 0 && w.writeId !== void 0 ? {
				writer,
				writeId: w.writeId
			} : {}
		});
		try {
			const { id, field: name, by, session } = w;
			const value = field.value;
			this.emit({
				seq,
				kind: "field",
				id,
				field: name,
				value,
				by,
				...session !== void 0 ? { session } : {}
			});
		} finally {
			field.notify();
			object.notify();
		}
		return {
			accepted: true,
			seq
		};
	}
	/** Binds the handler of an action for every object of a type; returns the unbinder. */
	handle(type, action, handler) {
		const key = `${type}/${action}`;
		this.handlers.set(key, handler);
		return () => {
			if (this.handlers.get(key) === handler) this.handlers.delete(key);
		};
	}
	/** Runs an action, checked like a versioned write: refused `gone` (no such object or action),
	* `disabled`, `stale` (changed by someone else since `base`), `unhandled` (no handler), or
	* `invalid` (a submit whose fields do not fit their full schemas, or the handler's refusal).
	* A runner that may not see the object is answered `gone`, as for a missing one.
	* Accepted, its `seq` is the hub's last change once the handler is done, so a handler that
	* removes its own object still reports. */
	run(r) {
		const next = (this.runs.get(r.id) ?? Promise.resolve()).then(() => this.runNow(r));
		const settled = next.then(() => void 0, () => void 0);
		this.runs.set(r.id, settled);
		settled.then(() => {
			if (this.runs.get(r.id) === settled) this.runs.delete(r.id);
		});
		return next;
	}
	async runNow(r) {
		const object = this.objects.get(r.id);
		if (!object || !this.canSee(r.by, object)) return {
			accepted: false,
			refusal: "gone"
		};
		const action = Object.hasOwn(object.actions, r.action) ? object.actions[r.action] : void 0;
		if (!action) return {
			accepted: false,
			refusal: "gone",
			detail: `no action ${r.action}`
		};
		if (!action.enabled) return {
			accepted: false,
			refusal: "disabled",
			detail: r.action
		};
		if (!(this.access.canRun?.(r.by, object, r.action) ?? true)) return {
			accepted: false,
			refusal: "not-writable",
			detail: r.action
		};
		if (r.base !== void 0) {
			const writer = r.session !== void 0 ? `${r.by}#${r.session}` : r.by;
			const by = this.changedByOthers(object, r.base, writer);
			if (by !== void 0) return {
				accepted: false,
				refusal: "stale",
				detail: `changed by ${by} since ${r.base}`
			};
		}
		const handler = this.handlers.get(`${object.type}/${r.action}`);
		if (!handler) return {
			accepted: false,
			refusal: "unhandled",
			detail: r.action
		};
		if (action.submit && r.base === void 0 && r.requireBase) return {
			accepted: false,
			refusal: "stale",
			detail: "no base version"
		};
		if (action.submit) {
			const problems = Object.values(object.fields).flatMap((f) => {
				const problem = submitProblem(f.schema, f.value, f.required);
				return problem ? [`${f.name} ${problem}`] : [];
			});
			if (problems.length) return {
				accepted: false,
				refusal: "invalid",
				detail: problems.join("; ")
			};
		}
		const refused = await handler({
			hub: this,
			object,
			input: r.input ?? {},
			by: r.by
		});
		if (refused) return {
			accepted: false,
			...refused
		};
		return {
			accepted: true,
			seq: this.seq
		};
	}
	/** Who else (a client id, `?` when unknown) changed `object` after the version `base`, its
	* writer's own changes aside ("stale": changed by someone else since the writer looked). */
	changedByOthers(object, base, writer) {
		if (object.version <= base) return void 0;
		this.evict();
		if (base < this.floor) return "?";
		for (const entry of this.log) {
			if (entry.seq <= base || entry.id !== object.id) continue;
			if (entry.kind === "published") return "?";
			if (entry.owner !== writer) return entry.owner.split("#")[0];
		}
	}
	/** Adds a change to the log, then evicts what is beyond its bounds. */
	append(entry) {
		this.log.push(entry);
		if (entry.writer !== void 0) this.writers.set(entry.writer, entry);
		this.evict();
	}
	/** Drops the entries beyond `CHANGE_LOG_MAX_ENTRIES` or older than `CHANGE_LOG_MAX_AGE_MS`: an
	* evicted write no longer deduplicates, and a base before it is refused `stale`. */
	evict() {
		const oldest = Date.now() - CHANGE_LOG_MAX_AGE_MS;
		let n = 0;
		while (n < this.log.length && (this.log.length - n > CHANGE_LOG_MAX_ENTRIES || (this.log[n]?.time ?? 0) < oldest)) n++;
		if (n === 0) return;
		for (const entry of this.log.splice(0, n)) {
			this.floor = entry.seq;
			if (entry.writer !== void 0 && this.writers.get(entry.writer) === entry) this.writers.delete(entry.writer);
		}
	}
	/** The whole hub as one JSON string: its sequence, every object (its fields' values, drafts
	* included, its actions, data and version) and its change log, under a format version. Action
	* handlers and the access policy are code: the app binds them again after a restore. */
	serialize() {
		this.evict();
		const snapshot = {
			format: HUB_SNAPSHOT_FORMAT,
			formatVersion: HUB_SNAPSHOT_VERSION,
			seq: this.seq,
			objects: this.list().map((o) => o.toJSON()),
			log: {
				floor: this.floor,
				entries: this.log
			}
		};
		return JSON.stringify(snapshot);
	}
	/** A hub rebuilt from `serialize`'s text: each object created by its view type's `create` (a
	* plain `ViewObject` for a type not in `types`, served with the generic form) and assigned its
	* snapshot (`fromJSON`), with the sequence and the change log as they were. A snapshot of
	* another format or format version throws, and nothing is built. */
	static restore(text, types = {}, options = {}) {
		const snapshot = parseSnapshot(text);
		const hub = new ViewHub(types, options);
		for (const json of snapshot.objects) {
			const id = json.id;
			const object = types[json.type]?.create(id) ?? new ViewObject(id);
			object.fromJSON(json);
			object.id = id;
			if (hub.objects.has(id)) throw new Error(`hub snapshot: object ${id} appears twice`);
			hub.objects.set(id, object);
		}
		hub.seq = snapshot.seq;
		hub.floor = snapshot.log.floor;
		for (const entry of snapshot.log.entries) hub.append({ ...entry });
		return hub;
	}
	/** What is wrong with `value` for `field`, by its policy: a continuous value is checked whole
	* against the schema; the others take a draft's check for now. */
	check(field, value) {
		if (field.policy === "continuous") return continuousProblem(field.schema, value);
		return draftProblem(field.schema, value);
	}
	/** Delivers events in sequence order, also when a listener changes the hub while handling one.
	* A throwing listener stops no other: once the queue is empty, its error is rethrown (an
	* `AggregateError` when several threw). */
	emit(event) {
		this.queue.push(event);
		if (this.draining) return;
		this.draining = true;
		const errors = [];
		try {
			for (let next = this.queue.shift(); next; next = this.queue.shift()) for (const listener of [...this.listeners]) try {
				listener(next);
			} catch (error) {
				errors.push(error);
			}
		} finally {
			this.draining = false;
		}
		if (errors.length === 1) throw errors[0];
		if (errors.length > 1) throw new AggregateError(errors, `${errors.length} listeners threw`);
	}
};
/** The snapshot in `text`, its format and shape checked; throws a clear error otherwise. */
function parseSnapshot(text) {
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (error) {
		throw new Error(`hub snapshot: not JSON (${error.message})`);
	}
	const s = parsed ?? {};
	if (s.format !== HUB_SNAPSHOT_FORMAT) throw new Error(`hub snapshot: unknown format ${JSON.stringify(s.format)}`);
	if (s.formatVersion !== HUB_SNAPSHOT_VERSION) throw new Error(`hub snapshot: unknown format version ${JSON.stringify(s.formatVersion)} (this hub reads version ${HUB_SNAPSHOT_VERSION})`);
	if (!(typeof s.seq === "number" && Array.isArray(s.objects) && s.objects.every((o) => o && typeof o === "object" && typeof o.id === "string") && typeof s.log?.floor === "number" && Array.isArray(s.log.entries))) throw new Error("hub snapshot: malformed (seq, objects or log missing)");
	return s;
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/wire/port.js
/** A frame as the text a port carries: the one place a frame is encoded. */
const frameText = (frame) => JSON.stringify(frame);
/** The frame `text` carries; undefined for text that is not JSON. The one place a frame's text
* is decoded. */
function parseFrameText(text) {
	try {
		return JSON.parse(text);
	} catch {
		return;
	}
}
/** Sends `frame` over `port` as its text (`frameText`). */
function sendFrame(port, frame) {
	port.postMessage(frameText(frame));
}
/** Calls `handle` with each frame `port` receives (a string that is not JSON is dropped);
* returns the unsubscriber. */
function onFrames(port, handle) {
	const listener = (event) => {
		const data = event.data;
		if (typeof data !== "string") return handle(data);
		const frame = parseFrameText(data);
		if (frame !== void 0) handle(frame);
	};
	port.addEventListener("message", listener);
	port.start?.();
	return () => port.removeEventListener?.("message", listener);
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/form.js
/** The surface's data model: the read-only data, each field at its path, the version at
* `/meta/version`. */
function surfaceDataModel(form, object) {
	let model = structuredClone(form.data?.(object) ?? {});
	for (const [path, field] of Object.entries(form.fields)) model = setPath(model, path, object.fields[field]?.value ?? null);
	return setPath(model, VERSION_PATH, object.version);
}
/** The field a data-model path writes (only a field's own path, never one below it). */
function fieldAt(form, path) {
	const normal = `/${pathParts(path).map(escapeKey).join("/")}`;
	return Object.hasOwn(form.fields, normal) ? form.fields[normal] : void 0;
}
/** The data-model path that shows a field, if the form shows it. */
function pathOf(form, field) {
	return Object.entries(form.fields).find(([, name]) => name === field)?.[0];
}
/** The action an A2UI event runs: the form's `events` mapping when it declares one (and only the
* events it lists), otherwise the object's action of the event's name. */
function actionFor(form, object, event) {
	if (form.events) return Object.hasOwn(form.events, event) ? form.events[event] : void 0;
	return Object.hasOwn(object.actions, event) ? event : void 0;
}
/** `createSurface.metadata`: the profile with each writable path's policy (`writable`: whether
* the subscriber may write a field; a field it may not is left out). */
function surfaceMetadata(form, object, writable = () => true) {
	const policies = {};
	for (const [path, name] of Object.entries(form.fields)) {
		const field = object.fields[name];
		if (field && writable(name)) policies[path] = field.policy;
	}
	const profile = {
		policies,
		versionPath: VERSION_PATH
	};
	return { extensions: { [PROFILE_KEY]: profile } };
}
/**
* `components` with every component bound to one of `paths` (one of its own properties is the
* binding `{ "@path": <path> }`) marked read-only: `metadata.extensions.sw_views.readOnly: true`.
* A2UI 1.0's basic catalog has no read-only or disabled flag (its components are strict), so the
* mark rides in the extension point every component has; renderers show such a component
* disabled. The components are copied, never changed.
*/
function markReadOnly(components, paths) {
	if (!paths.size) return components;
	const normal = (path) => `/${pathParts(path).map(escapeKey).join("/")}`;
	const bound = (value) => !!value && typeof value === "object" && typeof value["@path"] === "string" && paths.has(normal(value["@path"]));
	return components.map((component) => {
		if (!Object.values(component).some(bound)) return component;
		const metadata = component.metadata ?? {};
		const extensions = metadata.extensions ?? {};
		const own = extensions["sw_views"] ?? {};
		return {
			...component,
			metadata: {
				...metadata,
				extensions: {
					...extensions,
					[PROFILE_KEY]: {
						...own,
						readOnly: true
					}
				}
			}
		};
	});
}
/** The generic form of an object whose type declares none: its title, its data as captions, a
* TextField per field at `/fields/<name>` (escaped as a JSON Pointer segment), a Button per
* action. Usable, but poor for people and agents alike: every view type should declare its own. */
function genericFormFor(object) {
	const fieldNames = Object.keys(object.fields);
	return {
		fields: Object.fromEntries(fieldNames.map((name) => [`/fields/${escapeKey(name)}`, name])),
		data: (o) => ({ data: o.data }),
		components(o) {
			const ids = uniqueIds();
			const out = [];
			const children = [];
			if (o.title) {
				children.push(ids("title"));
				out.push(ui.text("title", `## ${o.title}`));
			}
			for (const key of Object.keys(o.data)) {
				if (!key) continue;
				const id = ids(`data_${key}`);
				children.push(id);
				out.push(ui.text(id, bind(`/data/${escapeKey(key)}`), { variant: "caption" }));
			}
			for (const [name, field] of Object.entries(o.fields)) {
				const id = ids(`field_${name}`);
				children.push(id);
				out.push(ui.textField(id, `/fields/${escapeKey(name)}`, field.label, field.schema, { required: field.required }));
			}
			const buttons = [];
			for (const action of Object.values(o.actions)) {
				const id = ids(`action_${action.name}`);
				buttons.push(id);
				out.push(...ui.button(id, action.label, action.name));
			}
			if (buttons.length) {
				children.push(ids("actions"));
				out.push(ui.row("actions", buttons));
			}
			return [
				ui.card("root", "body"),
				ui.column("body", children),
				...out
			];
		}
	};
}
/** Safe ids, made unique within one form (`a-b` and `a_b` would both become `a_b`). */
function uniqueIds() {
	const used = /* @__PURE__ */ new Set(["root", "body"]);
	return (raw) => {
		const base = ui.id(raw);
		let id = base;
		for (let n = 2; used.has(id) || used.has(`${id}Label`); n++) id = `${base}_${n}`;
		used.add(id);
		used.add(`${id}Label`);
		return id;
	};
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/wire/serve.js
/** Serves `hub` over `port`, from the client's `hello` on; returns the function that stops. */
function serve(hub, port, options = {}) {
	const version = "1.0";
	/** The surfaces this connection shows. */
	const shown = /* @__PURE__ */ new Set();
	/** Per surface: this connection's last run outcome of each event (its own, never sent to
	* another connection). */
	const runs = /* @__PURE__ */ new Map();
	/** Who is connected, from its `hello`. */
	let clientId = "";
	let offHub;
	/** Set when the server's `clientId` gave no id: the connection is served nothing more. */
	let refused = false;
	const send = (frame) => {
		options.onFrame?.("out", frame);
		sendFrame(port, frame);
	};
	const formOf = (object) => hub.types[object.type]?.a2ui ?? genericFormFor(object);
	/** Sends the surface of `object`; `resume`: the client already has it (it said so in its
	* `hello`), so only its components and its whole data model are sent. */
	const open = (object, resume = false) => {
		const form = formOf(object);
		const surfaceId = object.id;
		shown.add(surfaceId);
		const writable = (field) => hub.canWrite(clientId, object, field);
		const readOnly = new Set(Object.entries(form.fields).filter(([, field]) => !writable(field)).map(([path]) => path));
		if (!resume) send({
			version,
			createSurface: {
				surfaceId,
				catalogId: options.catalogId ?? "https://statewalker.dev/a2ui/views/v1/catalog.json",
				metadata: surfaceMetadata(form, object, writable)
			}
		});
		const components = markReadOnly(form.components(object), readOnly);
		send({
			version,
			updateComponents: {
				surfaceId,
				components
			}
		});
		let model = surfaceDataModel(form, object);
		for (const [event, status] of Object.entries(runs.get(surfaceId) ?? {})) model = setPath(model, actionStatusPath(event), status);
		send({
			version,
			updateDataModel: {
				surfaceId,
				path: "/",
				value: model
			}
		});
	};
	const close = (surfaceId) => {
		runs.delete(surfaceId);
		if (shown.delete(surfaceId)) send({
			version,
			deleteSurface: { surfaceId }
		});
	};
	const onEvent = (event) => {
		if (event.kind === "published") {
			const object = hub.get(event.id);
			if (object && hub.canSee(clientId, object)) open(object);
		} else if (event.kind === "field") {
			const object = hub.get(event.id);
			if (!object) return;
			if (!hub.canSee(clientId, object)) return close(event.id);
			if (!shown.has(event.id)) return open(object);
			const surfaceId = event.id;
			const path = pathOf(formOf(object), event.field);
			if (path) send({
				version,
				updateDataModel: {
					surfaceId,
					path,
					value: event.value
				}
			});
			send({
				version,
				updateDataModel: {
					surfaceId,
					path: VERSION_PATH,
					value: event.seq
				}
			});
		} else if (event.kind === "removed") close(event.id);
	};
	const respond = (functionCallId, outcome) => send({
		version,
		agentFunctionResponse: outcome.accepted ? {
			functionCallId,
			value: {
				seq: outcome.seq,
				...outcome.duplicate ? { duplicate: true } : {}
			}
		} : {
			functionCallId,
			error: {
				code: outcome.refusal,
				message: outcome.detail ?? outcome.refusal
			}
		}
	});
	/** A `setData` call: the hub checks and orders it; the answer goes to this connection only,
	* after the updates the write caused. */
	const call = ({ callAgentFunction: c }) => {
		const id = c.functionCallId;
		const fn = c.callFunction ?? {};
		const name = fn["@call"] ?? fn.call;
		const args = fn.args ?? {};
		const object = hub.get(c.surfaceId);
		if (name !== "setData" || typeof args.path !== "string" || !("value" in args)) {
			const detail = name === "setData" ? "setData needs a path and a value" : `no function ${name}`;
			return respond(id, {
				accepted: false,
				refusal: "invalid",
				detail
			});
		}
		if (!object || !shown.has(c.surfaceId) || !hub.canSee(clientId, object)) return respond(id, {
			accepted: false,
			refusal: "gone"
		});
		const field = fieldAt(formOf(object), args.path);
		if (!field) return respond(id, {
			accepted: false,
			refusal: "not-writable",
			detail: args.path
		});
		const callId = parseCallId(id);
		const before = hub.seq;
		let outcome;
		try {
			outcome = hub.write({
				id: c.surfaceId,
				field,
				value: args.value,
				by: clientId,
				...callId ? {
					session: callId.session,
					writeId: callId.n
				} : {},
				...typeof args.base === "number" ? { base: args.base } : {},
				requireBase: true
			});
		} catch (error) {
			if (hub.seq > before) respond(id, {
				accepted: true,
				seq: before + 1
			});
			throw error;
		}
		respond(id, outcome);
	};
	/** An action: the hub runs the action its event maps to. The outcome goes to this connection
	* only: at `/meta/actions/<event>` while the surface is still shown, and as the
	* `agentFunctionResponse` to its actionId (when it has one), so a run whose handler removed
	* its own surface still reports. A run without a `base` is not checked for staleness, except a
	* submit's, which the hub refuses `stale` (`requireBase`, after its other checks). */
	const act = async ({ action: a }) => {
		const actionId = (a.metadata?.extensions ?? {})[PROFILE_KEY]?.actionId;
		const { base, ...input } = a.context ?? {};
		const object = hub.get(a.surfaceId);
		const name = object && shown.has(a.surfaceId) ? actionFor(formOf(object), object, a.name) : void 0;
		let outcome;
		if (!name) outcome = {
			accepted: false,
			refusal: "gone",
			detail: `no action ${a.name}`
		};
		else {
			const runId = typeof actionId === "string" ? parseCallId(actionId) : void 0;
			try {
				outcome = await hub.run({
					id: a.surfaceId,
					action: name,
					by: clientId,
					...typeof base === "number" ? { base } : {},
					input,
					requireBase: true,
					...runId ? { session: runId.session } : {}
				});
			} catch (error) {
				outcome = {
					accepted: false,
					refusal: "unhandled",
					detail: `the handler failed: ${error instanceof Error ? error.message : String(error)}`
				};
			}
		}
		const status = {
			status: outcome.accepted ? "done" : "failed",
			error: outcome.accepted ? "" : `${outcome.refusal}${outcome.detail ? `: ${outcome.detail}` : ""}`,
			actionId: typeof actionId === "string" ? actionId : ""
		};
		if (shown.has(a.surfaceId)) {
			runs.set(a.surfaceId, {
				...runs.get(a.surfaceId),
				[a.name]: status
			});
			const path = actionStatusPath(a.name);
			send({
				version,
				updateDataModel: {
					surfaceId: a.surfaceId,
					path,
					value: status
				}
			});
		}
		if (typeof actionId === "string" && actionId) respond(actionId, outcome);
	};
	const offFrames = onFrames(port, (raw) => {
		options.onFrame?.("in", raw);
		const frame = raw;
		if (refused || !frame || typeof frame !== "object") return;
		if ("callAgentFunction" in frame) return call(frame);
		if ("action" in frame) return void act(frame);
		if ("hello" in frame) {
			const id = options.clientId ? options.clientId(frame.hello.clientId) : frame.hello.clientId;
			offHub?.();
			offHub = void 0;
			if (typeof id !== "string" || !id) {
				refused = true;
				clientId = "";
				return;
			}
			clientId = id;
			const known = new Set(Array.isArray(frame.hello.knownSurfaces) ? frame.hello.knownSurfaces.filter((id) => typeof id === "string") : []);
			shown.clear();
			runs.clear();
			for (const object of hub.list()) if (hub.canSee(clientId, object)) open(object, known.has(object.id));
			for (const surfaceId of known) if (!shown.has(surfaceId)) send({
				version,
				deleteSurface: { surfaceId }
			});
			offHub = hub.subscribe(onEvent);
		}
	});
	return () => {
		offHub?.();
		offFrames();
	};
}
// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/declarative/index.js
/** An opened object: a ViewObject that remembers its params. */
var DeclaredObject = class extends ViewObject {
	params = {};
	declareField(name, value, policy) {
		this.addField(name, {}, value ?? null, policy);
	}
	declareAction(name) {
		this.addAction(name, name);
	}
};
const APP = "app";
const same$1 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Declarative view types run on a ViewHub (serve `hub` to connections as usual). */
var DeclarativeViews = class {
	hub;
	#o;
	#forms = /* @__PURE__ */ new WeakMap();
	#handled = /* @__PURE__ */ new Set();
	#chains = /* @__PURE__ */ new Map();
	#snapshotListeners = /* @__PURE__ */ new Set();
	/** A subscriber's writes to an object, and how many of them the last autosave covered. */
	#edits = /* @__PURE__ */ new Map();
	constructor(options) {
		this.#o = options;
		const readOnly = (id) => options.readOnly?.(id) ?? false;
		const forms = new Proxy({}, { get: (_, name) => {
			const type = typeof name === "string" ? options.types(name) : void 0;
			return type && {
				type: type.type,
				create: () => new DeclaredObject(),
				a2ui: this.#form(type)
			};
		} });
		this.hub = new ViewHub(forms, { access: {
			canWrite: (clientId, object, field) => clientId === APP || !readOnly(clientId) && !!options.types(object.type)?.fields?.includes(field),
			canRun: (clientId) => !readOnly(clientId)
		} });
		this.hub.subscribe((event) => {
			if (event.kind === "field" && event.by !== APP) this.#edited(event.id);
			if (event.kind === "removed") {
				clearTimeout(this.#edits.get(event.id)?.timer);
				this.#edits.delete(event.id);
			}
		});
	}
	#form(type) {
		let form = this.#forms.get(type);
		if (!form) {
			const keys = [...type.fields ?? [], ...type.data];
			if (keys.includes("meta")) throw new Error(`View type "${type.type}": "meta" is reserved`);
			form = {
				fields: Object.fromEntries(keys.map((k) => [`/${k}`, k])),
				components: (o) => type.components(this.#copy(o)).flat()
			};
			this.#forms.set(type, form);
		}
		return form;
	}
	#copy(o) {
		const type = this.#o.types(o.type);
		const pick = (keys = []) => Object.fromEntries(keys.map((k) => [k, structuredClone(o.fields[k]?.value ?? void 0)]));
		return {
			id: o.id,
			type: o.type,
			params: o.params ?? {},
			data: pick(type?.data),
			fields: pick(type?.fields)
		};
	}
	/** Runs `work` after the object's earlier loads and actions. */
	#serial(id, work) {
		const next = (this.#chains.get(id) ?? Promise.resolve()).then(work, work);
		this.#chains.set(id, next.catch(() => {}));
		return next;
	}
	/** Writes back what changed in `view` since `before`, as the app. */
	#sync(view, before, cause) {
		for (const part of ["data", "fields"]) for (const [field, value] of Object.entries(view[part])) if (!same$1(value, before[part][field])) this.hub.write({
			id: view.id,
			field,
			value: value ?? null,
			by: APP,
			...cause ? { cause: { by: cause } } : {}
		});
	}
	#bind(type) {
		for (const action of [...Object.keys(type.actions ?? {}), "close"]) {
			const key = `${type.type}/${action}`;
			if (this.#handled.has(key)) continue;
			this.#handled.add(key);
			this.hub.handle(type.type, action, ({ object, input, by }) => this.#serial(object.id, async () => {
				if (action === "close") {
					const edits = this.#edits.get(object.id);
					const save = this.#o.types(object.type)?.autosave;
					if (save && edits && edits.n > edits.saved) await this.#act(object, save, {}, APP);
					this.hub.remove(object.id);
				} else await this.#act(object, action, input, by);
			}));
		}
	}
	/** Runs an action, then reloads the object; inside its #serial chain. An `autosave` action,
	* however it was started, covers the writes made before it. */
	async #act(object, action, input, by) {
		const type = this.#o.types(object.type);
		const run = type?.actions?.[action];
		if (!type || !run) throw new Error(`no action "${action}" on ${object.type}`);
		const edits = this.#edits.get(object.id);
		const covered = edits?.n ?? 0;
		const view = this.#copy(object);
		const before = structuredClone(view);
		await run({
			object: view,
			input,
			by,
			context: this.#o.actionContext?.(by) ?? this.#o.context
		});
		const saving = action === type.autosave;
		if (edits && saving && covered > edits.saved) {
			edits.saved = covered;
			this.#snapshotChanged();
		}
		const typed = !saving && edits && edits.n > edits.saved ? structuredClone(view.fields) : void 0;
		await type.load(view, this.#o.context);
		if (typed) view.fields = typed;
		if (this.hub.get(object.id) === object) this.#sync(view, before, by);
	}
	/** A subscriber wrote a field: an `autosave` object runs its action once typing pauses. */
	#edited(id) {
		const object = this.hub.get(id);
		const save = object && this.#o.types(object.type)?.autosave;
		if (!object || !save) return;
		const edits = this.#edits.get(id) ?? {
			n: 0,
			saved: 0
		};
		this.#edits.set(id, edits);
		edits.n++;
		if (edits.n === edits.saved + 1) this.#snapshotChanged();
		clearTimeout(edits.timer);
		edits.timer = setTimeout(() => {
			this.#serial(id, async () => {
				if (this.hub.get(id) !== object || edits.saved >= edits.n) return;
				await this.#act(object, save, {}, APP);
			}).catch((e) => console.warn(`autosave ${id}: ${e?.message ?? e}`));
		}, this.#o.autosaveMs ?? 500);
	}
	/** Publishes the object `ref` names, loading it first (`fields` over what `load` set); an open
	* object is returned as it is. */
	async open(ref, fields = {}) {
		if (this.hub.get(ref.id)) return ref.id;
		const type = this.#o.types(ref.type);
		if (!type) throw new Error(`No view type "${ref.type}"`);
		const view = {
			id: ref.id,
			type: ref.type,
			params: ref.params ?? {},
			data: {},
			fields: { ...fields }
		};
		await type.load(view, this.#o.context);
		Object.assign(view.fields, fields);
		if (this.hub.get(ref.id)) return ref.id;
		const object = new DeclaredObject(ref.id);
		object.type = ref.type;
		object.params = view.params;
		for (const name of type.fields ?? []) object.declareField(name, view.fields[name], "draft");
		for (const name of type.data) object.declareField(name, view.data[name], "continuous");
		for (const action of [...Object.keys(type.actions ?? {}), "close"]) object.declareAction(action);
		this.#bind(type);
		this.hub.publish(object);
		if (Object.keys(fields).length) this.#edited(ref.id);
		return ref.id;
	}
	remove(id) {
		this.hub.remove(id);
	}
	/** An open object's current values (a plain copy). */
	get(id) {
		const object = this.hub.get(id);
		return object && this.#copy(object);
	}
	/** Reloads an object's data from its params; unsaved typing stays. A failing load keeps what
	* the object showed. */
	reload(id) {
		return this.#serial(id, async () => {
			const object = this.hub.get(id);
			const type = object && this.#o.types(object.type);
			if (!object || !type) return;
			const view = this.#copy(object);
			const before = structuredClone(view);
			const edits = this.#edits.get(id);
			const typed = edits && edits.n > edits.saved ? before.fields : void 0;
			try {
				await type.load(view, this.#o.context);
				if (typed) view.fields = structuredClone(typed);
			} catch (e) {
				console.warn(`reload ${id}: ${e?.message ?? e}`);
				return;
			}
			if (this.hub.get(id) === object) this.#sync(view, before);
		});
	}
	/** A resource changed: reloads the objects that watch it. */
	async resourceChanged(uri) {
		await Promise.all(this.hub.list().filter((o) => this.#o.types(o.type)?.watches?.(this.#copy(o), uri)).map((o) => this.reload(o.id)));
	}
	/** Removes the objects whose type is gone. */
	prune() {
		for (const o of this.hub.list()) if (!this.#o.types(o.type)) this.hub.remove(o.id);
	}
	/** Calls `listener` whenever what `snapshot()` returns may have changed: an object opened or
	* removed, a field written, and a save that covered typing (which changes no field when the
	* reload reads back what was typed). A host that stores the snapshot stores it here. Returns
	* the function that stops it. */
	subscribeSnapshot(listener) {
		this.#snapshotListeners.add(listener);
		const off = this.hub.subscribe(() => this.#call(listener));
		return () => {
			this.#snapshotListeners.delete(listener);
			off();
		};
	}
	/** A snapshot listener; one that throws is reported and does not stop the others. */
	#call(listener) {
		try {
			listener();
		} catch (e) {
			console.warn(`snapshot listener: ${e?.message ?? e}`);
		}
	}
	#snapshotChanged() {
		for (const listener of this.#snapshotListeners) this.#call(listener);
	}
	/** Refs and subscriber fields: what brings the objects back (JSON). */
	snapshot() {
		return this.hub.list().map((o) => {
			const ref = {
				id: o.id,
				type: o.type,
				params: o.params
			};
			if (!this.#o.types(o.type)?.autosave) return {
				...ref,
				fields: this.#copy(o).fields
			};
			const edits = this.#edits.get(o.id);
			return edits && edits.n > edits.saved ? {
				...ref,
				fields: this.#copy(o).fields,
				unsaved: true
			} : {
				...ref,
				fields: {}
			};
		});
	}
	/** Opens every object of a snapshot; one that no longer loads is dropped. */
	async restore(snapshot) {
		for (const { fields, unsaved, ...ref } of snapshot) {
			const drafts = !this.#o.types(ref.type)?.autosave || unsaved ? fields : {};
			await this.open(ref, drafts).catch(() => {});
		}
	}
};
// ../../packages/core.app-runtime/dist/runtime-views.js
/** web_core accepts only UAX #31 identifiers as component ids; the fragments name theirs with
* dots (`head.title`). Each id, and each reference to one (`child`, `children`, a template's
* `componentId`), gets `_` for `.`. */
function identifiers(components) {
	const id = (v) => typeof v === "string" ? v.replaceAll(".", "_") : v;
	return components.map((c) => {
		const out = {
			...c,
			id: id(c.id)
		};
		if ("child" in c) out.child = id(c.child);
		if (Array.isArray(c.children)) out.children = c.children.map(id);
		else if (c.children && typeof c.children === "object") {
			const t = c.children;
			out.children = {
				...t,
				componentId: id(t.componentId)
			};
		}
		return out;
	});
}
/** A fragment's view type as a declarative one: its actions get `scope`, its components valid
* ids. Made once per type, so the hub sees one object per type. */
const declared = /* @__PURE__ */ new WeakMap();
function declarative(type) {
	let out = declared.get(type);
	if (!out) {
		const actions = type.actions;
		out = {
			...type,
			components: (view) => identifiers(type.components(view).flat()),
			actions: actions && Object.fromEntries(Object.entries(actions).map(([name, run]) => [name, ({ context, ...rest }) => run({
				...rest,
				scope: context
			})]))
		};
		declared.set(type, out);
	}
	return out;
}
/** The caller of an action by `client`: the token its live connections hold, if they all hold
* the same one. Different tokens under one id give no caller (refused where one is needed)
* rather than one connection's token lent to another. */
function callerOf(tokens, client) {
	const held = new Set(tokens.get(client)?.values());
	return held.size === 1 ? [...held][0] : void 0;
}
var RuntimeViews = class extends DeclarativeViews {
	/** The subscriber connections served now. */
	connections = 0;
	/** The connections that only read (a user given "read" on the runtime), by client id. */
	#readOnly;
	#tokens;
	constructor(types, scope) {
		const readOnly = /* @__PURE__ */ new Set();
		const tokens = /* @__PURE__ */ new Map();
		super({
			types: (name) => {
				const type = types(name);
				return type && declarative(type);
			},
			context: scope,
			actionContext: (by) => withCaller(scope, callerOf(tokens, by)),
			readOnly: (clientId) => readOnly.has(clientId)
		});
		this.#readOnly = readOnly;
		this.#tokens = tokens;
	}
	/** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
	update(id, fields) {
		if (!this.hub.get(id)) return;
		for (const [field, value] of Object.entries(fields)) this.hub.write({
			id,
			field,
			value: value ?? null,
			by: "app"
		});
		this.reload(id);
	}
	list() {
		return this.hub.list().map((o) => o.id);
	}
	#forget(client, connection) {
		const held = this.#tokens.get(client);
		held?.delete(connection);
		if (held && !held.size) this.#tokens.delete(client);
	}
	/** Serves the hub to one subscriber connection (webrun-views' server stub). `as`: the
	* authenticated user, whose client ids are "<user>/<claimed id>"; `readOnly`: they only read;
	* `token`: theirs, kept on the server for their actions (`CommandScope.caller`). */
	serve(port, as) {
		this.connections++;
		const connection = {};
		const ids = /* @__PURE__ */ new Set();
		const stop = serve(this.hub, port, as && { clientId: (claimed) => {
			const id = `${as.user}/${claimed}`;
			if (as.readOnly) this.#readOnly.add(id);
			else this.#readOnly.delete(id);
			for (const other of ids) this.#forget(other, connection);
			ids.clear();
			ids.add(id);
			const held = this.#tokens.get(id) ?? /* @__PURE__ */ new Map();
			held.set(connection, as.token);
			this.#tokens.set(id, held);
			return id;
		} });
		let stopped = false;
		return () => {
			if (!stopped) this.connections--;
			if (!stopped) for (const id of ids) this.#forget(id, connection);
			stopped = true;
			stop();
		};
	}
};
// ../../packages/core.access/dist/paths.js
const ROLE_LEVEL = {
	owner: "admin",
	editor: "write",
	viewer: "read"
};
const LEVEL_ROLE = {
	admin: "owner",
	write: "editor",
	read: "viewer"
};
/** The level a role (or a level) stands for; throws for anything else. */
function levelOf(roleOrLevel) {
	if (roleOrLevel in ROLE_LEVEL) return ROLE_LEVEL[roleOrLevel];
	if (roleOrLevel in LEVEL_ROLE) return roleOrLevel;
	throw new Error(`Not a role: "${String(roleOrLevel)}" (owner, editor, viewer)`);
}
/** The role a level stands for. */
const roleOf = (level) => LEVEL_ROLE[level];
const RANK$1 = {
	hidden: 0,
	read: 1,
	write: 2,
	admin: 3
};
const lower = (a, b) => RANK$1[a] <= RANK$1[b] ? a : b;
/** A URI's resource, in the one spelling the rules compare: a view URI's resource
* (`resource+html://notes/a.md?x` → `resource://notes/a.md`), its path read as the workspace
* reads it (core.kernel's `parseUri`: `.` and `..` resolved, `%xx` decoded, then the files
* layer's normalisation of that decoded path), without a trailing slash. Any other string is returned as it is. */
function resourceOf(uri) {
	if (!/^resource(?:\+[\w.-]+)?:\/\//.test(uri)) return uri;
	try {
		const url = new URL(uri);
		const segments = [];
		for (const segment of decodeURIComponent(url.pathname).split("/")) {
			if (!segment || segment === ".") continue;
			if (segment === "..") {
				if (!segments.length) return uri;
				segments.pop();
			} else segments.push(segment);
		}
		const path = segments.join("/");
		return `resource://${url.hostname}${path ? `/${path}` : ""}`;
	} catch {
		return uri;
	}
}
const escapeRegExp = (s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&");
/** A pattern's test of one URI: a glob matches the URI or one of its ancestors; a plain URI
* matches itself and what is under it (boundary-aware: `…/priv` is not `…/private`). */
function matcher(pattern) {
	const base = resourceOf(pattern);
	if (!base.includes("*")) return (uri) => uri === base || uri.startsWith(base.endsWith("/") ? base : `${base}/`);
	const re = new RegExp(`^${base.split("**").map((part) => part.split("*").map(escapeRegExp).join("[^/]*")).join(".*")}$`);
	return (uri) => {
		for (let at = uri.length; at > 0; at = uri.lastIndexOf("/", at - 1)) if (re.test(uri.slice(0, at))) return true;
		return false;
	};
}
/** The rules compiled for one subject: what it may do at a URI (a view URI is its resource's). */
function pathAccess(rules, subject) {
	const role = roleOf(subject.level);
	const mine = rules.filter((r) => (r.user === void 0 || r.user === subject.user || !!subject.teams?.includes(r.user)) && (r.role === void 0 || r.role === role)).map((r) => ({
		length: resourceOf(r.path).length,
		mode: r.mode,
		test: matcher(r.path)
	})).sort((a, b) => b.length - a.length || RANK$1[a.mode] - RANK$1[b.mode]);
	return (uri) => {
		const resource = resourceOf(uri);
		const rule = mine.find((r) => r.test(resource));
		return rule ? lower(subject.level, rule.mode) : subject.level;
	};
}
/** The URI a string names, when the string is one token (an id such as `editor:resource://…#2`
* counts; a sentence does not). */
function uriIn(text) {
	if (/\s/.test(text)) return void 0;
	return /resource(?:\+[\w.-]+)?:\/\/[^\s#?"]*/.exec(text)?.[0];
}
/** Every URI a value names (strings that are one token, deep in arrays and objects, keys too). */
function urisIn(value, out = []) {
	if (typeof value === "string") {
		const uri = uriIn(value);
		if (uri !== void 0) out.push(uri);
	} else if (Array.isArray(value)) for (const v of value) urisIn(v, out);
	else if (value && typeof value === "object" && !(value instanceof Uint8Array)) for (const [k, v] of Object.entries(value)) {
		urisIn(k, out);
		urisIn(v, out);
	}
	return out;
}
const GONE = Symbol("gone");
/** Whether a value names a URI `visible` refuses: itself, or as an object's `uri`, `id` or
* `surfaceId`. */
function names(value, visible) {
	const refused = (v) => {
		const uri = typeof v === "string" ? uriIn(v) : void 0;
		return uri !== void 0 && !visible(uri);
	};
	if (typeof value === "string") return refused(value);
	if (value && typeof value === "object" && !Array.isArray(value)) {
		const o = value;
		return refused(o.uri) || refused(o.id) || refused(o.surfaceId);
	}
	return false;
}
function walk(value, visible) {
	if (names(value, visible)) return GONE;
	if (Array.isArray(value)) return value.map((v) => walk(v, visible)).filter((v) => v !== GONE);
	if (value && typeof value === "object" && !(value instanceof Uint8Array)) {
		const out = {};
		for (const [k, v] of Object.entries(value)) {
			const key = uriIn(k);
			if (key !== void 0 && !visible(key)) continue;
			const w = walk(v, visible);
			out[k] = w === GONE ? null : w;
		}
		return out;
	}
	return value;
}
/** `value` without what names a URI `visible` refuses: dropped from arrays and from objects'
* keys, `null` in fields; `undefined` when the value itself names one. Strings with spaces (texts,
* messages) are not searched. */
function redact(value, visible) {
	const out = walk(value, visible);
	return out === GONE ? void 0 : out;
}
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_u64.js
const U32_MASK64 = /* @__PURE__ */ (() => BigInt(2 ** 32 - 1))();
const _32n = /* @__PURE__ */ BigInt(32);
function fromBig(n, le = false) {
	if (le) return {
		h: Number(n & U32_MASK64),
		l: Number(n >> _32n & U32_MASK64)
	};
	return {
		h: Number(n >> _32n & U32_MASK64) | 0,
		l: Number(n & U32_MASK64) | 0
	};
}
function split(lst, le = false) {
	const len = lst.length;
	let Ah = new Uint32Array(len);
	let Al = new Uint32Array(len);
	for (let i = 0; i < len; i++) {
		const { h, l } = fromBig(lst[i], le);
		[Ah[i], Al[i]] = [h, l];
	}
	return [Ah, Al];
}
const fromNumH = (n) => n / 2 ** 32 | 0;
const fromNumL = (n) => n >>> 0;
function setU64FromNum(view, byteOffset, n, isLE) {
	const h = fromNumH(n);
	const l = fromNumL(n);
	view.setUint32(byteOffset, isLE ? l : h, isLE);
	view.setUint32(byteOffset + 4, isLE ? h : l, isLE);
}
const shrSH = (h, _l, s) => h >>> s;
const shrSL = (h, l, s) => h << 32 - s | l >>> s;
const rotrSH = (h, l, s) => h >>> s | l << 32 - s;
const rotrSL = (h, l, s) => h << 32 - s | l >>> s;
const rotrBH = (h, l, s) => h << 64 - s | l >>> s - 32;
const rotrBL = (h, l, s) => h >>> s - 32 | l << 64 - s;
function add(Ah, Al, Bh, Bl) {
	const l = (Al >>> 0) + (Bl >>> 0);
	return {
		h: Ah + Bh + (l / 2 ** 32 | 0) | 0,
		l: l | 0
	};
}
const add3L = (Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0);
const add3H = (low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0;
const add4L = (Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0);
const add4H = (low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0;
const add5L = (Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0);
const add5H = (low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0;
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/utils.js
/**
* Checks if something is Uint8Array. Be careful: nodejs Buffer will return true.
* @param a - value to test
* @returns `true` when the value is a Uint8Array-compatible view.
* @example
* Check whether a value is a Uint8Array-compatible view.
* ```ts
* isBytes(new Uint8Array([1, 2, 3]));
* ```
*/
function isBytes$1(a) {
	return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
const atitle$1 = (title) => title ? `"${title}" ` : "";
/**
* Asserts something is a non-negative integer.
* @param n - number to validate
* @param title - label included in thrown errors
* @returns The validated number.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Validate a non-negative integer option.
* ```ts
* anumber(32, 'length');
* ```
*/
function anumber$1(n, title = "") {
	if (typeof n !== "number") throw new TypeError(atitle$1(title) + "expected number, got " + typeof n);
	if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(atitle$1(title) + "expected integer >= 0, got " + n);
	return n;
}
/**
* Asserts something is Uint8Array.
* @param value - value to validate
* @param length - optional exact length constraint
* @param title - label included in thrown errors
* @returns The validated byte array.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Validate that a value is a byte array.
* ```ts
* abytes(new Uint8Array([1, 2, 3]));
* ```
*/
function abytes$1(value, length, title = "") {
	if (isBytes$1(value) && (length === void 0 || value.length === length)) return value;
	if (length !== void 0) anumber$1(length, "length");
	const bytes = isBytes$1(value);
	const ofLen = length !== void 0 ? ` of length ${length}` : "";
	const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
	const message = atitle$1(title) + "expected Uint8Array" + ofLen + ", got " + got;
	if (!bytes) throw new TypeError(message);
	throw new RangeError(message);
}
/**
* Asserts something is a wrapped hash constructor.
* @param h - hash constructor to validate
* @throws On wrong argument types or invalid hash wrapper shape. {@link TypeError}
* @throws On invalid hash metadata ranges or values. {@link RangeError}
* @throws If the hash metadata allows empty outputs or block sizes. {@link Error}
* @example
* Validate a callable hash wrapper.
* ```ts
* import { ahash } from '@noble/hashes/utils.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* ahash(sha256);
* ```
*/
function ahash(h) {
	if (typeof h !== "function" || typeof h.create !== "function") throw new TypeError("expected hash wrapped by utils.createHasher");
	anumber$1(h.outputLen);
	anumber$1(h.blockLen);
	if (h.outputLen < 1 || h.blockLen < 1) throw new Error("hash blockLen / outputLen must be >= 1");
}
const aobject$1 = (value, label) => {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
};
const aopts = (value, label) => {
	aobject$1(value, label);
	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) throw new TypeError(`"${label}" expected plain object`);
	if (Object.hasOwn(value, "__proto__")) throw new TypeError(`"${label}.__proto__" is not allowed`);
};
/**
* Asserts a hash instance has not been destroyed or finished.
* @param instance - hash instance to validate
* @param checkFinished - whether to reject finalized instances
* @throws If the hash instance has already been destroyed or finalized. {@link Error}
* @example
* Validate that a hash instance is still usable.
* ```ts
* import { aexists } from '@noble/hashes/utils.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* const hash = sha256.create();
* aexists(hash);
* ```
*/
function aexists(instance, checkFinished = true) {
	if (instance.destroyed) throw new Error("hash was destroyed");
	if (checkFinished && instance.finished) throw new Error("digest() was already called");
}
/**
* Asserts output is a sufficiently-sized byte array.
* @param out - destination buffer
* @param instance - hash instance providing output length
* Oversized buffers are allowed; downstream code only promises to fill the first `outputLen` bytes.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Validate a caller-provided digest buffer.
* ```ts
* import { aoutput } from '@noble/hashes/utils.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* const hash = sha256.create();
* aoutput(new Uint8Array(hash.outputLen), hash);
* ```
*/
function aoutput(out, instance) {
	abytes$1(out, void 0, "output");
	const min = instance.outputLen;
	if (!(out.length >= min)) throw new RangeError("\"output\" expected length >= " + min);
}
/**
* Zeroizes typed arrays in place. Warning: JS provides no guarantees.
* @param arrays - arrays to overwrite with zeros
* @example
* Zeroize sensitive buffers in place.
* ```ts
* clean(new Uint8Array([1, 2, 3]));
* ```
*/
function clean(...arrays) {
	for (let i = 0; i < arrays.length; i++) arrays[i].fill(0);
}
/**
* Creates a DataView for byte-level manipulation.
* @param arr - source typed array
* @returns DataView over the same buffer region.
* @example
* Create a DataView over an existing buffer.
* ```ts
* createView(new Uint8Array(4));
* ```
*/
function createView(arr) {
	return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
/**
* Rotate-right operation for uint32 values.
* @param word - source word
* @param shift - shift amount in bits
* @returns Rotated word.
* @example
* Rotate a 32-bit word to the right.
* ```ts
* rotr(0x12345678, 8);
* ```
*/
function rotr(word, shift) {
	return word << 32 - shift | word >>> shift;
}
const hasHexBuiltin = /* @__PURE__ */ (() => typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function")();
const hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
/**
* Convert byte array to hex string.
* Uses the built-in function when available and assumes it matches the tested
* fallback semantics.
* @param bytes - bytes to encode
* @returns Lowercase hexadecimal string.
* @throws On wrong argument types. {@link TypeError}
* @example
* Convert bytes to lowercase hexadecimal.
* ```ts
* bytesToHex(Uint8Array.from([0xca, 0xfe, 0x01, 0x23])); // 'cafe0123'
* ```
*/
function bytesToHex$1(bytes) {
	abytes$1(bytes);
	if (hasHexBuiltin) return bytes.toHex();
	let hex = "";
	for (let i = 0; i < bytes.length; i++) hex += hexes[bytes[i]];
	return hex;
}
function asciiToBase16(ch) {
	return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - 55 : ch >= 97 && ch <= 102 ? ch - 87 : void 0;
}
/**
* Convert hex string to byte array. Uses built-in function, when available.
* @param hex - hexadecimal string to decode
* @returns Decoded bytes.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Decode lowercase hexadecimal into bytes.
* ```ts
* hexToBytes('cafe0123'); // Uint8Array.from([0xca, 0xfe, 0x01, 0x23])
* ```
*/
function hexToBytes$1(hex) {
	if (typeof hex !== "string") throw new TypeError("hex string expected, got " + typeof hex);
	if (hasHexBuiltin) try {
		return Uint8Array.fromHex(hex);
	} catch (error) {
		if (error instanceof SyntaxError) throw new RangeError(error.message);
		throw error;
	}
	const hl = hex.length;
	const al = hl / 2;
	if (hl % 2) throw new RangeError("hex string expected, got unpadded hex of length " + hl);
	const array = new Uint8Array(al);
	for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
		const n1 = asciiToBase16(hex.charCodeAt(hi));
		const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
		if (n1 === void 0 || n2 === void 0) {
			const char = hex[hi] + hex[hi + 1];
			throw new RangeError("hex string expected, got non-hex character \"" + char + "\" at index " + hi);
		}
		array[ai] = n1 * 16 + n2;
	}
	return array;
}
/**
* Copies several Uint8Arrays into one.
* @param arrays - arrays to concatenate
* @returns Concatenated byte array.
* @throws On wrong argument types. {@link TypeError}
* @example
* Concatenate multiple byte arrays.
* ```ts
* concatBytes(new Uint8Array([1]), new Uint8Array([2]));
* ```
*/
function concatBytes$1(...arrays) {
	let sum = 0;
	for (let i = 0; i < arrays.length; i++) {
		const a = arrays[i];
		abytes$1(a);
		sum += a.length;
	}
	const res = new Uint8Array(sum);
	for (let i = 0, pad = 0; i < arrays.length; i++) {
		const a = arrays[i];
		res.set(a, pad);
		pad += a.length;
	}
	return res;
}
/**
* Merges default options and passed options.
* @param defaults - base option object
* @param opts - user overrides
* @param title - label included in thrown override errors
* @returns Fresh merged option object with a null prototype.
* @throws On wrong argument types. {@link TypeError}
* @example
* Merge user overrides onto default options.
* ```ts
* checkOpts({ dkLen: 32 }, { asyncTick: 10 });
* ```
*/
function checkOpts(defaults, opts, title = "opts") {
	aopts(defaults, "defaults");
	if (opts !== void 0) aopts(opts, title);
	return Object.assign(Object.create(null), defaults, opts);
}
/**
* Creates a callable hash function from a stateful class constructor.
* @param hashCons - hash constructor or factory
* @param info - optional metadata such as DER OID
* @returns Frozen callable hash wrapper with `.create()`.
*   Wrapper construction eagerly calls `hashCons(undefined)` once to read
*   `outputLen` / `blockLen`, so constructor side effects happen at module
*   init time.
* @throws On wrong argument types. {@link TypeError}
* @example
* Wrap a stateful hash constructor into a callable helper.
* ```ts
* import { createHasher } from '@noble/hashes/utils.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* const wrapped = createHasher(sha256.create, { oid: sha256.oid });
* wrapped(new Uint8Array([1]));
* ```
*/
function createHasher(hashCons, info = {}) {
	if (typeof hashCons !== "function") throw new TypeError("\"hashCons\" expected function, got type=" + typeof hashCons);
	info = checkOpts({}, info, "info");
	const hashC = (msg, opts) => hashCons(opts).update(msg).digest();
	const tmp = hashCons(void 0);
	hashC.outputLen = tmp.outputLen;
	hashC.blockLen = tmp.blockLen;
	hashC.canXOF = tmp.canXOF;
	hashC.create = (opts) => hashCons(opts);
	Object.assign(hashC, info);
	return Object.freeze(hashC);
}
/**
* Cryptographically secure PRNG backed by `crypto.getRandomValues`.
* @param bytesLength - number of random bytes to generate
* @returns Random bytes.
* The platform `getRandomValues()` implementation still defines any
* single-call length cap, and this helper rejects oversize requests
* with a stable library `RangeError` instead of host-specific errors.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @throws If the current runtime does not provide `crypto.getRandomValues`. {@link Error}
* @example
* Generate a fresh random key or nonce.
* ```ts
* const key = randomBytes(16);
* ```
*/
function randomBytes$1(bytesLength = 32) {
	anumber$1(bytesLength, "bytesLength");
	const cr = typeof globalThis === "object" ? globalThis.crypto : null;
	if (typeof cr?.getRandomValues !== "function") throw new Error("crypto.getRandomValues must be defined");
	if (bytesLength > 65536) throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
	return cr.getRandomValues(new Uint8Array(bytesLength));
}
/**
* Creates OID metadata for NIST hashes with prefix `06 09 60 86 48 01 65 03 04 02`.
* @param suffix - final OID byte for the selected hash.
*   The helper accepts any byte even though only the documented NIST hash
*   suffixes are meaningful downstream.
* @returns Object containing the DER-encoded OID.
* @example
* Build OID metadata for a NIST hash.
* ```ts
* oidNist(0x01);
* ```
*/
const oidNist = (suffix) => ({ oid: Uint8Array.from([
	6,
	9,
	96,
	134,
	72,
	1,
	101,
	3,
	4,
	2,
	suffix
]) });
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_md.js
/**
* Internal Merkle-Damgard hash utils.
* @module
*/
/**
* Shared 32-bit conditional boolean primitive reused by SHA-256, SHA-1, and MD5 `F`.
* Returns bits from `b` when `a` is set, otherwise from `c`.
* The XOR form is equivalent to MD5's `F(X,Y,Z) = XY v not(X)Z` because the masked terms never
* set the same bit.
* @param a - selector word
* @param b - word chosen when selector bit is set
* @param c - word chosen when selector bit is clear
* @returns Mixed 32-bit word.
* @example
* Combine three words with the shared 32-bit choice primitive.
* ```ts
* Chi(0xffffffff, 0x12345678, 0x87654321);
* ```
*/
function Chi(a, b, c) {
	return a & b ^ ~a & c;
}
/**
* Shared 32-bit majority primitive reused by SHA-256 and SHA-1.
* Returns bits shared by at least two inputs.
* @param a - first input word
* @param b - second input word
* @param c - third input word
* @returns Mixed 32-bit word.
* @example
* Combine three words with the shared 32-bit majority primitive.
* ```ts
* Maj(0xffffffff, 0x12345678, 0x87654321);
* ```
*/
function Maj(a, b, c) {
	return a & b ^ a & c ^ b & c;
}
/**
* Merkle-Damgard hash construction base class.
* Could be used to create MD5, RIPEMD, SHA1, SHA2.
* Accepts only byte-aligned `Uint8Array` input, even when the underlying spec describes bit
* strings with partial-byte tails.
* @param blockLen - internal block size in bytes
* @param outputLen - digest size in bytes
* @param padOffset - trailing length field size in bytes
* @param isLE - whether length and state words are encoded in little-endian
* @example
* Use a concrete subclass to get the shared Merkle-Damgard update/digest flow.
* ```ts
* import { _SHA1 } from '@noble/hashes/legacy.js';
* const hash = new _SHA1();
* hash.update(new Uint8Array([97, 98, 99]));
* hash.digest();
* ```
*/
var HashMD = class {
	blockLen;
	outputLen;
	canXOF = false;
	padOffset;
	isLE;
	buffer;
	view;
	finished = false;
	length = 0;
	pos = 0;
	destroyed = false;
	constructor(blockLen, outputLen, padOffset, isLE) {
		this.blockLen = blockLen;
		this.outputLen = outputLen;
		this.padOffset = padOffset;
		this.isLE = isLE;
		this.buffer = new Uint8Array(blockLen);
		this.view = createView(this.buffer);
	}
	update(data) {
		aexists(this);
		abytes$1(data);
		const { view, buffer, blockLen } = this;
		const len = data.length;
		let processed = false;
		for (let pos = 0; pos < len;) {
			const take = Math.min(blockLen - this.pos, len - pos);
			if (take === blockLen) {
				const dataView = createView(data);
				for (; blockLen <= len - pos; pos += blockLen) this.process(dataView, pos);
				processed = true;
				continue;
			}
			buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
			this.pos += take;
			pos += take;
			if (this.pos === blockLen) {
				this.process(view, 0);
				this.pos = 0;
				processed = true;
			}
		}
		this.length += data.length;
		if (processed) this.roundClean();
		return this;
	}
	digestInto(out) {
		aexists(this);
		aoutput(out, this);
		this.finished = true;
		const { buffer, view, blockLen, isLE } = this;
		let { pos } = this;
		buffer[pos++] = 128;
		buffer.fill(0, pos);
		if (this.padOffset > blockLen - pos) {
			this.process(view, 0);
			buffer.fill(0);
		}
		setU64FromNum(view, blockLen - 8, this.length * 8, isLE);
		this.process(view, 0);
		this.roundClean();
		const oview = out === buffer ? view : createView(out);
		const len = this.outputLen;
		const outLen = len / 4;
		const state = this.get();
		if (len % 4 || outLen > state.length) throw new Error("invalid outputLen");
		for (let i = 0; i < outLen; i++) oview.setUint32(4 * i, state[i], isLE);
	}
	digest() {
		const { buffer, outputLen } = this;
		this.digestInto(buffer);
		const res = buffer.slice(0, outputLen);
		this.destroy();
		return res;
	}
	_cloneIntoMeta(to) {
		const { buffer, length, finished, destroyed, pos } = this;
		to.destroyed = destroyed;
		to.finished = finished;
		to.length = length;
		to.pos = pos;
		if (pos) to.buffer.set(buffer);
		return to;
	}
	clone() {
		return this._cloneInto();
	}
};
/**
* Initial SHA-2 state: fractional parts of square roots of first 16 primes 2..53.
* Check out `test/misc/sha2-gen-iv.js` for recomputation guide.
*/
/** Initial SHA256 state from RFC 6234 §6.1: the first 32 bits of the fractional parts of the
* square roots of the first eight prime numbers. Exported as a shared table; callers must treat
* it as read-only because constructors copy words from it by index. */
const SHA256_IV = /* @__PURE__ */ Uint32Array.from([
	0x6a09e667,
	0xbb67ae85,
	0x3c6ef372,
	0xa54ff53a,
	0x510e527f,
	0x9b05688c,
	528734635,
	0x5be0cd19
]);
/** Initial SHA512 state from RFC 6234 §6.3: eight RFC 64-bit `H(0)` words stored as sixteen
* big-endian 32-bit halves. Derived from the fractional parts of the square roots of the first
* eight prime numbers. Exported as a shared table; callers must treat it as read-only because
* constructors copy halves from it by index. */
const SHA512_IV = /* @__PURE__ */ Uint32Array.from([
	0x6a09e667,
	0xf3bcc908,
	0xbb67ae85,
	0x84caa73b,
	0x3c6ef372,
	0xfe94f82b,
	0xa54ff53a,
	0x5f1d36f1,
	0x510e527f,
	0xade682d1,
	0x9b05688c,
	725511199,
	528734635,
	0xfb41bd6b,
	0x5be0cd19,
	327033209
]);
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/sha2.js
/**
* SHA2 hash function. A.k.a. sha256, sha384, sha512, sha512_224, sha512_256.
* SHA256 is the fastest hash implementable in JS, even faster than Blake3.
* Check out {@link https://www.rfc-editor.org/rfc/rfc4634 | RFC 4634} and
* {@link https://nvlpubs.nist.gov/nistpubs/FIPS/NIST.FIPS.180-4.pdf | FIPS 180-4}.
* @module
*/
/**
* SHA-224 / SHA-256 round constants from RFC 6234 §5.1: the first 32 bits
* of the cube roots of the first 64 primes (2..311).
*/
const SHA256_K = /* @__PURE__ */ Uint32Array.from([
	0x428a2f98,
	0x71374491,
	0xb5c0fbcf,
	0xe9b5dba5,
	961987163,
	0x59f111f1,
	0x923f82a4,
	0xab1c5ed5,
	0xd807aa98,
	310598401,
	607225278,
	0x550c7dc3,
	0x72be5d74,
	0x80deb1fe,
	0x9bdc06a7,
	0xc19bf174,
	0xe49b69c1,
	0xefbe4786,
	0xfc19dc6,
	604807628,
	770255983,
	0x4a7484aa,
	0x5cb0a9dc,
	0x76f988da,
	0x983e5152,
	0xa831c66d,
	0xb00327c8,
	0xbf597fc7,
	0xc6e00bf3,
	0xd5a79147,
	0x6ca6351,
	338241895,
	666307205,
	773529912,
	0x4d2c6dfc,
	0x53380d13,
	0x650a7354,
	0x766a0abb,
	0x81c2c92e,
	0x92722c85,
	0xa2bfe8a1,
	0xa81a664b,
	0xc24b8b70,
	0xc76c51a3,
	0xd192e819,
	0xd6990624,
	0xf40e3585,
	275423344,
	430227734,
	506948616,
	659060556,
	883997877,
	958139571,
	0x4ed8aa4a,
	0x5b9cca4f,
	0x682e6ff3,
	0x748f82ee,
	0x78a5636f,
	0x84c87814,
	0x8cc70208,
	0x90befffa,
	0xa4506ceb,
	0xbef9a3f7,
	0xc67178f2
]);
/** Reusable SHA-224 / SHA-256 message schedule buffer `W_t` from RFC 6234 §6.2 step 1. */
const SHA256_W = /* @__PURE__ */ new Uint32Array(64);
/** Internal SHA-224 / SHA-256 compression engine from RFC 6234 §6.2. */
var SHA2_32B = class extends HashMD {
	A = 0;
	B = 0;
	C = 0;
	D = 0;
	E = 0;
	F = 0;
	G = 0;
	H = 0;
	constructor(outputLen, IV) {
		super(64, outputLen, 8, false);
		this.A = IV[0] | 0;
		this.B = IV[1] | 0;
		this.C = IV[2] | 0;
		this.D = IV[3] | 0;
		this.E = IV[4] | 0;
		this.F = IV[5] | 0;
		this.G = IV[6] | 0;
		this.H = IV[7] | 0;
	}
	get() {
		const { A, B, C, D, E, F, G, H } = this;
		return [
			A,
			B,
			C,
			D,
			E,
			F,
			G,
			H
		];
	}
	set(A, B, C, D, E, F, G, H) {
		this.A = A | 0;
		this.B = B | 0;
		this.C = C | 0;
		this.D = D | 0;
		this.E = E | 0;
		this.F = F | 0;
		this.G = G | 0;
		this.H = H | 0;
	}
	_cloneInto(to) {
		(to ||= new this.constructor()).set(...this.get());
		return this._cloneIntoMeta(to);
	}
	process(view, offset) {
		for (let i = 0; i < 16; i++, offset += 4) SHA256_W[i] = view.getUint32(offset, false);
		for (let i = 16; i < 64; i++) {
			const W15 = SHA256_W[i - 15];
			const W2 = SHA256_W[i - 2];
			const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
			const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
			SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
		}
		let { A, B, C, D, E, F, G, H } = this;
		for (let i = 0; i < 64; i++) {
			const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
			const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
			const T2 = (rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22)) + Maj(A, B, C) | 0;
			H = G;
			G = F;
			F = E;
			E = D + T1 | 0;
			D = C;
			C = B;
			B = A;
			A = T1 + T2 | 0;
		}
		A = A + this.A | 0;
		B = B + this.B | 0;
		C = C + this.C | 0;
		D = D + this.D | 0;
		E = E + this.E | 0;
		F = F + this.F | 0;
		G = G + this.G | 0;
		H = H + this.H | 0;
		this.set(A, B, C, D, E, F, G, H);
	}
	roundClean() {
		clean(SHA256_W);
	}
	destroy() {
		this.destroyed = true;
		this.set(0, 0, 0, 0, 0, 0, 0, 0);
		clean(this.buffer);
	}
};
/** Internal SHA-256 hash class grounded in RFC 6234 §6.2. */
var _SHA256 = class extends SHA2_32B {
	constructor() {
		super(32, SHA256_IV);
	}
};
const K512 = /* @__PURE__ */ (() => split([
	"0x428a2f98d728ae22",
	"0x7137449123ef65cd",
	"0xb5c0fbcfec4d3b2f",
	"0xe9b5dba58189dbbc",
	"0x3956c25bf348b538",
	"0x59f111f1b605d019",
	"0x923f82a4af194f9b",
	"0xab1c5ed5da6d8118",
	"0xd807aa98a3030242",
	"0x12835b0145706fbe",
	"0x243185be4ee4b28c",
	"0x550c7dc3d5ffb4e2",
	"0x72be5d74f27b896f",
	"0x80deb1fe3b1696b1",
	"0x9bdc06a725c71235",
	"0xc19bf174cf692694",
	"0xe49b69c19ef14ad2",
	"0xefbe4786384f25e3",
	"0x0fc19dc68b8cd5b5",
	"0x240ca1cc77ac9c65",
	"0x2de92c6f592b0275",
	"0x4a7484aa6ea6e483",
	"0x5cb0a9dcbd41fbd4",
	"0x76f988da831153b5",
	"0x983e5152ee66dfab",
	"0xa831c66d2db43210",
	"0xb00327c898fb213f",
	"0xbf597fc7beef0ee4",
	"0xc6e00bf33da88fc2",
	"0xd5a79147930aa725",
	"0x06ca6351e003826f",
	"0x142929670a0e6e70",
	"0x27b70a8546d22ffc",
	"0x2e1b21385c26c926",
	"0x4d2c6dfc5ac42aed",
	"0x53380d139d95b3df",
	"0x650a73548baf63de",
	"0x766a0abb3c77b2a8",
	"0x81c2c92e47edaee6",
	"0x92722c851482353b",
	"0xa2bfe8a14cf10364",
	"0xa81a664bbc423001",
	"0xc24b8b70d0f89791",
	"0xc76c51a30654be30",
	"0xd192e819d6ef5218",
	"0xd69906245565a910",
	"0xf40e35855771202a",
	"0x106aa07032bbd1b8",
	"0x19a4c116b8d2d0c8",
	"0x1e376c085141ab53",
	"0x2748774cdf8eeb99",
	"0x34b0bcb5e19b48a8",
	"0x391c0cb3c5c95a63",
	"0x4ed8aa4ae3418acb",
	"0x5b9cca4f7763e373",
	"0x682e6ff3d6b2b8a3",
	"0x748f82ee5defb2fc",
	"0x78a5636f43172f60",
	"0x84c87814a1f0ab72",
	"0x8cc702081a6439ec",
	"0x90befffa23631e28",
	"0xa4506cebde82bde9",
	"0xbef9a3f7b2c67915",
	"0xc67178f2e372532b",
	"0xca273eceea26619c",
	"0xd186b8c721c0c207",
	"0xeada7dd6cde0eb1e",
	"0xf57d4f7fee6ed178",
	"0x06f067aa72176fba",
	"0x0a637dc5a2c898a6",
	"0x113f9804bef90dae",
	"0x1b710b35131c471b",
	"0x28db77f523047d84",
	"0x32caab7b40c72493",
	"0x3c9ebe0a15c9bebc",
	"0x431d67c49c100d4c",
	"0x4cc5d4becb3e42b6",
	"0x597f299cfc657e2a",
	"0x5fcb6fab3ad6faec",
	"0x6c44198c4a475817"
].map((n) => BigInt(n))))();
const SHA512_Kh = /* @__PURE__ */ (() => K512[0])();
const SHA512_Kl = /* @__PURE__ */ (() => K512[1])();
const SHA512_W_H = /* @__PURE__ */ new Uint32Array(80);
const SHA512_W_L = /* @__PURE__ */ new Uint32Array(80);
/** Internal SHA-384 / SHA-512 compression engine from RFC 6234 §6.4. */
var SHA2_64B = class extends HashMD {
	Ah = 0;
	Al = 0;
	Bh = 0;
	Bl = 0;
	Ch = 0;
	Cl = 0;
	Dh = 0;
	Dl = 0;
	Eh = 0;
	El = 0;
	Fh = 0;
	Fl = 0;
	Gh = 0;
	Gl = 0;
	Hh = 0;
	Hl = 0;
	constructor(outputLen, IV) {
		super(128, outputLen, 16, false);
		this.Ah = IV[0] | 0;
		this.Al = IV[1] | 0;
		this.Bh = IV[2] | 0;
		this.Bl = IV[3] | 0;
		this.Ch = IV[4] | 0;
		this.Cl = IV[5] | 0;
		this.Dh = IV[6] | 0;
		this.Dl = IV[7] | 0;
		this.Eh = IV[8] | 0;
		this.El = IV[9] | 0;
		this.Fh = IV[10] | 0;
		this.Fl = IV[11] | 0;
		this.Gh = IV[12] | 0;
		this.Gl = IV[13] | 0;
		this.Hh = IV[14] | 0;
		this.Hl = IV[15] | 0;
	}
	get() {
		const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
		return [
			Ah,
			Al,
			Bh,
			Bl,
			Ch,
			Cl,
			Dh,
			Dl,
			Eh,
			El,
			Fh,
			Fl,
			Gh,
			Gl,
			Hh,
			Hl
		];
	}
	set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl) {
		this.Ah = Ah | 0;
		this.Al = Al | 0;
		this.Bh = Bh | 0;
		this.Bl = Bl | 0;
		this.Ch = Ch | 0;
		this.Cl = Cl | 0;
		this.Dh = Dh | 0;
		this.Dl = Dl | 0;
		this.Eh = Eh | 0;
		this.El = El | 0;
		this.Fh = Fh | 0;
		this.Fl = Fl | 0;
		this.Gh = Gh | 0;
		this.Gl = Gl | 0;
		this.Hh = Hh | 0;
		this.Hl = Hl | 0;
	}
	_cloneInto(to) {
		(to ||= new this.constructor()).set(...this.get());
		return this._cloneIntoMeta(to);
	}
	process(view, offset) {
		for (let i = 0; i < 16; i++, offset += 4) {
			SHA512_W_H[i] = view.getUint32(offset);
			SHA512_W_L[i] = view.getUint32(offset += 4);
		}
		for (let i = 16; i < 80; i++) {
			const W15h = SHA512_W_H[i - 15] | 0;
			const W15l = SHA512_W_L[i - 15] | 0;
			const s0h = rotrSH(W15h, W15l, 1) ^ rotrSH(W15h, W15l, 8) ^ shrSH(W15h, W15l, 7);
			const s0l = rotrSL(W15h, W15l, 1) ^ rotrSL(W15h, W15l, 8) ^ shrSL(W15h, W15l, 7);
			const W2h = SHA512_W_H[i - 2] | 0;
			const W2l = SHA512_W_L[i - 2] | 0;
			const s1h = rotrSH(W2h, W2l, 19) ^ rotrBH(W2h, W2l, 61) ^ shrSH(W2h, W2l, 6);
			const s1l = rotrSL(W2h, W2l, 19) ^ rotrBL(W2h, W2l, 61) ^ shrSL(W2h, W2l, 6);
			const SUMl = add4L(s0l, s1l, SHA512_W_L[i - 7], SHA512_W_L[i - 16]);
			const SUMh = add4H(SUMl, s0h, s1h, SHA512_W_H[i - 7], SHA512_W_H[i - 16]);
			SHA512_W_H[i] = SUMh | 0;
			SHA512_W_L[i] = SUMl | 0;
		}
		let { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
		for (let i = 0; i < 80; i++) {
			const sigma1h = rotrSH(Eh, El, 14) ^ rotrSH(Eh, El, 18) ^ rotrBH(Eh, El, 41);
			const sigma1l = rotrSL(Eh, El, 14) ^ rotrSL(Eh, El, 18) ^ rotrBL(Eh, El, 41);
			const CHIh = Eh & Fh ^ ~Eh & Gh;
			const CHIl = El & Fl ^ ~El & Gl;
			const T1ll = add5L(Hl, sigma1l, CHIl, SHA512_Kl[i], SHA512_W_L[i]);
			const T1h = add5H(T1ll, Hh, sigma1h, CHIh, SHA512_Kh[i], SHA512_W_H[i]);
			const T1l = T1ll | 0;
			const sigma0h = rotrSH(Ah, Al, 28) ^ rotrBH(Ah, Al, 34) ^ rotrBH(Ah, Al, 39);
			const sigma0l = rotrSL(Ah, Al, 28) ^ rotrBL(Ah, Al, 34) ^ rotrBL(Ah, Al, 39);
			const MAJh = Ah & Bh ^ Ah & Ch ^ Bh & Ch;
			const MAJl = Al & Bl ^ Al & Cl ^ Bl & Cl;
			Hh = Gh | 0;
			Hl = Gl | 0;
			Gh = Fh | 0;
			Gl = Fl | 0;
			Fh = Eh | 0;
			Fl = El | 0;
			({h: Eh, l: El} = add(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
			Dh = Ch | 0;
			Dl = Cl | 0;
			Ch = Bh | 0;
			Cl = Bl | 0;
			Bh = Ah | 0;
			Bl = Al | 0;
			const All = add3L(T1l, sigma0l, MAJl);
			Ah = add3H(All, T1h, sigma0h, MAJh);
			Al = All | 0;
		}
		({h: Ah, l: Al} = add(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
		({h: Bh, l: Bl} = add(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
		({h: Ch, l: Cl} = add(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
		({h: Dh, l: Dl} = add(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
		({h: Eh, l: El} = add(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
		({h: Fh, l: Fl} = add(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
		({h: Gh, l: Gl} = add(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
		({h: Hh, l: Hl} = add(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
		this.set(Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl);
	}
	roundClean() {
		clean(SHA512_W_H, SHA512_W_L);
	}
	destroy() {
		this.destroyed = true;
		clean(this.buffer);
		this.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
	}
};
/** Internal SHA-512 hash class grounded in RFC 6234 §6.3 and §6.4. */
var _SHA512 = class extends SHA2_64B {
	constructor() {
		super(64, SHA512_IV);
	}
};
/**
* SHA2-256 hash function from RFC 4634. In JS it's the fastest: even faster than Blake3. Some info:
*
* - Trying 2^128 hashes would get 50% chance of collision, using birthday attack.
* - BTC network is doing 2^70 hashes/sec (2^95 hashes/year) as per 2025.
* - Each sha256 hash is executing 2^18 bit operations.
* - Good 2024 ASICs can do 200Th/sec with 3500 watts of power, corresponding to 2^36 hashes/joule.
* @param msg - message bytes to hash
* @param opts - Reserved hash options.
* @returns Digest bytes.
* @example
* Hash a message with SHA2-256.
* ```ts
* sha256(new Uint8Array([97, 98, 99]));
* ```
*/
const sha256 = /* @__PURE__ */ createHasher(() => new _SHA256(), /* @__PURE__ */ oidNist(1));
/**
* SHA2-512 hash function from RFC 4634.
* @param msg - message bytes to hash
* @param opts - Reserved hash options.
* @returns Digest bytes.
* @example
* Hash a message with SHA2-512.
* ```ts
* sha512(new Uint8Array([97, 98, 99]));
* ```
*/
const sha512 = /* @__PURE__ */ createHasher(() => new _SHA512(), /* @__PURE__ */ oidNist(3));
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/utils.js
/**
* Hex, bytes and number utilities.
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
/**
* Validates that a value is an array, optionally validating each element.
* @param item - Value to validate.
* @param title - Label included in thrown errors.
* @param inner - Optional per-element validator, called with the element and its label.
* @returns The validated array.
* @example
* Validate an array of points before batch processing.
*
* ```ts
* aarray([1n, 2n], 'scalars');
* ```
*/
function aarray(item, title, inner = () => {}) {
	if (!Array.isArray(item)) throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
	for (let i = 0; i < item.length; i++) inner(item[i], `${title}[${i}]`);
	return item;
}
/**
* Validates that a value is a byte array.
* @param value - Value to validate.
* @param length - Optional exact byte length.
* @param title - Optional field name.
* @returns Original byte array.
* @example
* Reject non-byte input before passing data into curve code.
*
* ```ts
* abytes(new Uint8Array(1));
* ```
*/
const abytes = (value, length, title) => abytes$1(value, length, title);
/**
* Validates that a value is a non-negative safe integer.
* @param n - Value to validate.
* @param title - Optional field name.
* @returns The validated number.
* @example
* Validate a numeric length before allocating buffers.
*
* ```ts
* anumber(1);
* ```
*/
const anumber = anumber$1;
/**
* Asserts something is a string.
* @param value - Value to validate.
* @param title - Label included in thrown errors.
* @returns The validated string.
* @throws On wrong argument types. {@link TypeError}
* @example
* Validate a label string.
*
* ```ts
* astring('example', 'label');
* ```
*/
function astring(value, title = "") {
	if (typeof value !== "string") {
		const prefix = title && `"${title}" `;
		throw new TypeError(prefix + "expected string, got type=" + typeof value);
	}
	return value;
}
/**
* Asserts something is a plain object-ish value, not null or array.
* @param value - Value to validate.
* @param title - Label included in thrown errors.
* @returns The validated object.
* @throws On wrong argument types. {@link TypeError}
* @example
* Validate an options object before checking fields.
*
* ```ts
* aobject({ flag: true });
* ```
*/
function aobject(value, title = "object") {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
	return value;
}
/**
* Asserts something is a function.
* @param value - Value to validate.
* @param title - Label included in thrown errors.
* @returns The validated function.
* @throws On wrong argument types. {@link TypeError}
* @example
* Validate a required method before calling it.
*
* ```ts
* afunction(() => true, 'predicate');
* ```
*/
function afunction(value, title) {
	if (typeof value !== "function") throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
	return value;
}
/**
* Encodes bytes as lowercase hex.
* @param bytes - Bytes to encode.
* @returns Lowercase hex string.
* @example
* Serialize bytes as hex for logging or fixtures.
*
* ```ts
* bytesToHex(Uint8Array.of(1, 2, 3));
* ```
*/
const bytesToHex = bytesToHex$1;
/**
* Concatenates byte arrays.
* @param arrays - Byte arrays to join.
* @returns Concatenated bytes.
* @example
* Join domain-separated chunks into one buffer.
*
* ```ts
* concatBytes(Uint8Array.of(1), Uint8Array.of(2));
* ```
*/
const concatBytes = (...arrays) => concatBytes$1(...arrays);
/**
* Decodes lowercase or uppercase hex into bytes.
* @param hex - Hex string to decode.
* @returns Decoded bytes.
* @example
* Parse fixture hex into bytes before hashing.
*
* ```ts
* hexToBytes('0102');
* ```
*/
const hexToBytes = (hex) => hexToBytes$1(hex);
/**
* Checks whether a value is a Uint8Array.
* @param a - Value to inspect.
* @returns `true` when `a` is a Uint8Array.
* @example
* Branch on byte input before decoding it.
*
* ```ts
* isBytes(new Uint8Array(1));
* ```
*/
const isBytes = isBytes$1;
/**
* Reads random bytes from the platform CSPRNG.
* @param bytesLength - Number of random bytes to read.
* @returns Fresh random bytes.
* @example
* Generate a random seed for a keypair.
*
* ```ts
* randomBytes(2);
* ```
*/
const randomBytes = (bytesLength) => randomBytes$1(bytesLength);
const _0n$5 = /* @__PURE__ */ BigInt(0);
const _1n$5 = /* @__PURE__ */ BigInt(1);
const atitle = (title) => title ? `"${title}" ` : "";
/**
* Validates that a flag is boolean.
* @param value - Value to validate.
* @param title - Optional field name.
* @returns Original value.
* @throws On wrong argument types. {@link TypeError}
* @example
* Reject non-boolean option flags early.
*
* ```ts
* abool(true);
* ```
*/
function abool(value, title = "") {
	if (typeof value !== "boolean") throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
	return value;
}
/**
* Validates that a value is a non-negative bigint or safe integer.
* @param n - Value to validate.
* @returns The same validated value.
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Validate one integer-like value before serializing it.
*
* ```ts
* abignumber(1n);
* ```
*/
function abignumber(n) {
	if (typeof n === "bigint") {
		if (!isPosBig(n)) throw new RangeError("positive bigint expected, got " + n);
	} else anumber(n);
	return n;
}
/**
* Validates that a value is a safe integer.
* @param value - Integer to validate.
* @param title - Optional field name.
* @throws On wrong argument types. {@link TypeError}
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Validate a window size before scalar arithmetic uses it.
*
* ```ts
* asafenumber(1);
* ```
*/
function asafenumber(value, title = "") {
	if (typeof value !== "number") {
		const prefix = title && `"${title}" `;
		throw new TypeError(prefix + "expected number, got type=" + typeof value);
	}
	if (!Number.isSafeInteger(value)) {
		const prefix = title && `"${title}" `;
		throw new RangeError(prefix + "expected safe integer, got " + value);
	}
}
/**
* Encodes a bigint into even-length big-endian hex.
* The historical "unpadded" name only means "no fixed-width field padding"; odd-length hex still
* gets one leading zero nibble so the result always represents whole bytes.
* @param num - Number to encode.
* @returns Big-endian hex string.
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Encode a scalar into hex without a `0x` prefix.
*
* ```ts
* numberToHexUnpadded(255n);
* ```
*/
function numberToHexUnpadded(num) {
	const hex = abignumber(num).toString(16);
	return hex.length & 1 ? "0" + hex : hex;
}
/**
* Parses a big-endian hex string into bigint.
* Accepts odd-length hex through the native `BigInt('0x' + hex)` parser and currently surfaces the
* same native `SyntaxError` for malformed hex instead of wrapping it in a library-specific error.
* @param hex - Hex string without `0x`.
* @returns Parsed bigint value.
* @throws On wrong argument types. {@link TypeError}
* @example
* Parse a scalar from fixture hex.
*
* ```ts
* hexToNumber('ff');
* ```
*/
function hexToNumber(hex) {
	if (typeof hex !== "string") throw new TypeError("hex string expected, got " + typeof hex);
	return hex === "" ? _0n$5 : BigInt("0x" + hex);
}
/**
* Parses big-endian bytes into bigint.
* @param bytes - Bytes in big-endian order.
* @returns Parsed bigint value.
* @throws On wrong argument types. {@link TypeError}
* @example
* Read a scalar encoded in network byte order.
*
* ```ts
* bytesToNumberBE(Uint8Array.of(1, 0));
* ```
*/
function bytesToNumberBE(bytes) {
	return hexToNumber(bytesToHex$1(bytes));
}
/**
* Parses little-endian bytes into bigint.
* @param bytes - Bytes in little-endian order.
* @returns Parsed bigint value.
* @throws On wrong argument types. {@link TypeError}
* @example
* Read a scalar encoded in little-endian form.
*
* ```ts
* bytesToNumberLE(Uint8Array.of(1, 0));
* ```
*/
function bytesToNumberLE(bytes) {
	return hexToNumber(bytesToHex$1(copyBytes(abytes$1(bytes)).reverse()));
}
/**
* Encodes a bigint into fixed-length big-endian bytes.
* @param n - Number to encode.
* @param len - Output length in bytes. Must be greater than zero.
* @returns Big-endian byte array.
* @throws On wrong argument ranges or values. {@link RangeError}
* @throws If a documented runtime validation or state check fails. {@link Error}
* @example
* Serialize a scalar into a 32-byte field element.
*
* ```ts
* numberToBytesBE(255n, 2);
* ```
*/
function numberToBytesBE(n, len) {
	anumber$1(len);
	if (len === 0) throw new Error("zero output length is invalid");
	n = abignumber(n);
	const expectedLen = len * 2;
	const hex = n.toString(16);
	if (hex.length > expectedLen) throw new RangeError("number is too large");
	return hexToBytes$1(hex.padStart(expectedLen, "0"));
}
/**
* Encodes a bigint into fixed-length little-endian bytes.
* @param n - Number to encode.
* @param len - Output length in bytes.
* @returns Little-endian byte array.
* @throws On wrong argument ranges or values. {@link RangeError}
* @throws If a documented runtime validation or state check fails. {@link Error}
* @example
* Serialize a scalar for little-endian protocols.
*
* ```ts
* numberToBytesLE(255n, 2);
* ```
*/
function numberToBytesLE(n, len) {
	return numberToBytesBE(n, len).reverse();
}
/**
* Copies Uint8Array. We can't use u8a.slice(), because u8a can be Buffer,
* and Buffer#slice creates mutable copy. Never use Buffers!
* @param bytes - Bytes to copy.
* @returns Detached copy.
* @example
* Make an isolated copy before mutating serialized bytes.
*
* ```ts
* copyBytes(Uint8Array.of(1, 2, 3));
* ```
*/
function copyBytes(bytes) {
	return Uint8Array.from(abytes(bytes));
}
/**
* Checks whether n is non-negative bigint. Historical name.
* @param n - candidate value
* @returns `true` when the value is bigint and 0 or larger
* @example
* Check a candidate scalar before range validation.
*
* ```ts
* isPosBig(2n);
* ```
*/
function isPosBig(n) {
	return typeof n === "bigint" && _0n$5 <= n;
}
/**
* Checks whether a bigint lies inside a half-open range.
* @param n - Candidate value.
* @param min - Inclusive lower bound.
* @param max - Exclusive upper bound.
* @returns `true` when the value is inside the range.
* @example
* Check whether a candidate scalar fits the field order.
*
* ```ts
* inRange(2n, 1n, 3n);
* ```
*/
function inRange(n, min, max) {
	return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
/**
* Asserts `min <= n < max`. NOTE: upper bound is exclusive.
* @param title - Value label for error messages.
* @param n - Candidate value.
* @param min - Inclusive lower bound.
* @param max - Exclusive upper bound.
* Wrong-type inputs are not separated from out-of-range values here: they still flow through the
* shared `RangeError` path because this is only a throwing wrapper around `inRange(...)`.
* @throws On wrong argument ranges or values. {@link RangeError}
* @example
* Assert that a bigint stays within one half-open range.
*
* ```ts
* aInRange('x', 2n, 1n, 256n);
* ```
*/
function aInRange(title, n, min, max) {
	if (!inRange(n, min, max)) throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
/**
* Calculates amount of bits in a bigint.
* Same as `n.toString(2).length`
* TODO: merge with nLength in modular
* @param n - Value to inspect.
* @returns Bit length.
* @throws If the value is negative. {@link Error}
* @example
* Measure the bit length of a scalar before serialization.
*
* ```ts
* bitLen(8n);
* ```
*/
function bitLen(n) {
	if (n < _0n$5) throw new Error("expected non-negative bigint, got " + n);
	return n === _0n$5 ? 0 : n.toString(2).length;
}
/**
* Calculate mask for N bits. Not using ** operator with bigints because of old engines.
* Same as BigInt(`0b${Array(i).fill('1').join('')}`)
* @param n - Number of bits. Negative widths are currently passed through to raw bigint shift
*   semantics and therefore produce `-1n`.
* @returns Bitmask value.
* @example
* Calculate mask for N bits.
*
* ```ts
* bitMask(4);
* ```
*/
const bitMask = (n) => {
	asafenumber(n, "n");
	return (_1n$5 << BigInt(n)) - _1n$5;
};
/**
* Minimal HMAC-DRBG from NIST 800-90 for RFC6979 sigs.
* @param hashLen - Hash output size in bytes. Callers are expected to pass a positive length; `0`
*   is not rejected here and would make the internal generate loop non-progressing.
* @param qByteLen - Requested output size in bytes. Callers are expected to pass a positive length.
* @param hmacFn - HMAC implementation.
* @returns Function that will call DRBG until the predicate returns anything
*   other than `undefined`.
* @throws On wrong argument types. {@link TypeError}
* @example
* Build a deterministic nonce generator for RFC6979-style signing.
*
* ```ts
* import { createHmacDrbg } from '@noble/curves/utils.js';
* import { hmac } from '@noble/hashes/hmac.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* const hmacFn = (key: Uint8Array, msg: Uint8Array) => hmac(sha256, key, msg);
* const drbg = createHmacDrbg(32, 32, hmacFn);
* const seed = new Uint8Array(32);
* drbg(seed, (bytes) => bytes);
* ```
*/
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
	anumber$1(hashLen, "hashLen");
	anumber$1(qByteLen, "qByteLen");
	if (typeof hmacFn !== "function") throw new TypeError("hmacFn must be a function");
	const u8n = (len) => new Uint8Array(len);
	const NULL = Uint8Array.of();
	const byte0 = Uint8Array.of(0);
	const byte1 = Uint8Array.of(1);
	const _maxDrbgIters = 1e3;
	let v = u8n(hashLen);
	let k = u8n(hashLen);
	let i = 0;
	const reset = () => {
		v.fill(1);
		k.fill(0);
		i = 0;
	};
	const h = (...msgs) => hmacFn(k, concatBytes(v, ...msgs));
	const reseed = (seed = NULL) => {
		k = h(byte0, seed);
		v = h();
		if (seed.length === 0) return;
		k = h(byte1, seed);
		v = h();
	};
	const gen = () => {
		if (i++ >= _maxDrbgIters) throw new Error("drbg: tried max amount of iterations");
		let len = 0;
		const out = [];
		while (len < qByteLen) {
			v = h();
			const sl = v.slice();
			out.push(sl);
			len += v.length;
		}
		return concatBytes(...out);
	};
	const genUntil = (seed, pred) => {
		reset();
		reseed(seed);
		let res = void 0;
		while ((res = pred(gen())) === void 0) reseed();
		reset();
		return res;
	};
	return genUntil;
}
/**
* Validates declared required and optional field types on a plain object.
* Extra keys are intentionally ignored because many callers validate only the subset they use from
* richer option bags or runtime objects.
* This walks field schemas and formats detailed errors, so avoid it on hot paths; use direct
* one-line guards such as `aobject()`, `afunction()`, `abool()`, or `asafenumber()` instead.
* @param object - Object to validate.
* @param fields - Required field types.
* @param optFields - Optional field types.
* @param title - Object label included in thrown errors.
* @throws On wrong argument types. {@link TypeError}
* @example
* Check user options before building a curve helper.
*
* ```ts
* validateObject({ flag: true }, { flag: 'boolean' });
* ```
*/
function validateObject(object, fields = {}, optFields = {}, title = "object") {
	aobject(object, title);
	aobject(fields, "fields");
	aobject(optFields, "optFields");
	function checkField(fieldName, expectedType, isOpt) {
		const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
		const val = object[fieldName];
		if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) throw new TypeError(`${label} is invalid: expected own property`);
		if (isOpt && val === void 0) return;
		const current = typeof val;
		if (current !== expectedType || val === null) throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
	}
	const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
	iter(fields, false);
	iter(optFields, true);
}
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/modular.js
/**
* Utils for modular division and fields.
* Field over 11 is a finite (Galois) field is integer number operations `mod 11`.
* There is no division: it is replaced by modular multiplicative inverse.
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const _0n$4 = /* @__PURE__ */ BigInt(0);
const _1n$4 = /* @__PURE__ */ BigInt(1);
const _2n$3 = /* @__PURE__ */ BigInt(2);
const _3n$1 = /* @__PURE__ */ BigInt(3);
const _4n$3 = /* @__PURE__ */ BigInt(4);
const _5n$1 = /* @__PURE__ */ BigInt(5);
const _7n = /* @__PURE__ */ BigInt(7);
const _8n$2 = /* @__PURE__ */ BigInt(8);
const _9n = /* @__PURE__ */ BigInt(9);
const _15n = /* @__PURE__ */ BigInt(15);
const _16n = /* @__PURE__ */ BigInt(16);
const POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
/**
* @param a - Dividend value.
* @param b - Positive modulus.
* @returns Reduced value in `[0, b)` only when `b` is positive.
* @throws If the modulus is not positive. {@link Error}
* @example
* Normalize a bigint into one field residue.
*
* ```ts
* mod(-1n, 5n);
* ```
*/
function mod(a, b) {
	if (b <= _0n$4) throw new Error("mod: expected positive modulus, got " + b);
	const result = a % b;
	return result >= _0n$4 ? result : b + result;
}
/**
* Efficiently raise num to a power with modular reduction.
* Unsafe in some contexts: uses ladder, so can expose bigint bits.
* Low-level helper: callers that need canonical residues must pass a valid `num` for the chosen
* modulus instead of relying on the `power===0/1` fast paths to normalize it.
* @param num - Base value.
* @param power - Exponent value.
* @param modulo - Reduction modulus.
* @returns Modular exponentiation result.
* @throws If the modulus or exponent is invalid. {@link Error}
* @example
* Raise one bigint to a modular power.
*
* ```ts
* pow(2n, 6n, 11n) // 64n % 11n == 9n
* ```
*/
function pow(num, power, modulo) {
	if (modulo <= _1n$4) throw new Error("pow: expected modulus > 1, got " + modulo);
	if (typeof power !== "bigint") throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
	if (power < _0n$4) throw new Error("invalid exponent, negatives unsupported");
	if (power === _0n$4) return _1n$4;
	if (power === _1n$4) return num;
	let d = num % modulo;
	if (d < _0n$4) d += modulo;
	if (power < POW_WINDOWED_MIN) {
		let p = _1n$4;
		while (power > _0n$4) {
			if (power & _1n$4) p = p * d % modulo;
			d = d * d % modulo;
			power >>= _1n$4;
		}
		return p;
	}
	const digits = [];
	while (power > _0n$4) {
		digits.push(Number(power & _15n));
		power >>= _4n$3;
	}
	const table = new Array(16);
	table[0] = _1n$4;
	table[1] = d;
	for (let i = 2; i < 16; i++) table[i] = table[i - 1] * d % modulo;
	let p = table[digits[digits.length - 1]];
	for (let w = digits.length - 2; w >= 0; w--) {
		p = p * p % modulo;
		p = p * p % modulo;
		p = p * p % modulo;
		p = p * p % modulo;
		const digit = digits[w];
		if (digit !== 0) p = p * table[digit] % modulo;
	}
	return p;
}
/**
* Does `x^(2^power)` mod p. `pow2(30, 4)` == `30^(2^4)`.
* Low-level helper: callers that need canonical residues must pass a valid `x` for the chosen
* modulus; the `power===0` fast path intentionally returns the input unchanged.
* @param x - Base value.
* @param power - Number of squarings.
* @param modulo - Reduction modulus.
* @returns Repeated-squaring result.
* @throws If the exponent is negative. {@link Error}
* @example
* Apply repeated squaring inside one field.
*
* ```ts
* pow2(3n, 2n, 11n);
* ```
*/
function pow2(x, power, modulo) {
	if (modulo <= _1n$4) throw new Error("pow2: expected modulus > 1, got " + modulo);
	if (power < _0n$4) throw new Error("pow2: expected non-negative exponent, got " + power);
	let res = x;
	while (power-- > _0n$4) {
		res *= res;
		res %= modulo;
	}
	return res;
}
/**
* Inverses number over modulo.
* Implemented using the {@link https://brilliant.org/wiki/extended-euclidean-algorithm/ | extended Euclidean algorithm}.
* @param number - Value to invert.
* @param modulo - Modulus greater than 1.
* @returns Multiplicative inverse.
* @throws If the modulus is invalid or the inverse does not exist. {@link Error}
* @example
* Compute one modular inverse with the extended Euclidean algorithm.
*
* ```ts
* invert(3n, 11n);
* ```
*/
function invert(number, modulo) {
	if (number === _0n$4) throw new Error("invert: expected non-zero number");
	if (modulo <= _1n$4) throw new Error("invert: expected modulus > 1, got " + modulo);
	let a = mod(number, modulo);
	let b = modulo;
	let x = _0n$4, u = _1n$4;
	while (a !== _0n$4) {
		const q = b / a;
		const r = b - a * q;
		const m = x - u * q;
		b = a, a = r, x = u, u = m;
	}
	if (b !== _1n$4) throw new Error("invert: does not exist");
	return mod(x, modulo);
}
/**
* Inverses number over modulo using Fermat's little theorem: `a^(p-2) ≡ a⁻¹ (mod p)`.
*
* Unlike {@link invert} (extended Euclidean), the exponent `p-2` is a public constant, so the
* underlying square-and-multiply has the same control flow for every secret `a`: there is no
* data-dependent branching or loop count that could leak `a` through timing (e.g. Minerva-style
* ECDSA nonce-inversion attacks). This is only "algorithmically" constant-time — JS bigint
* multiplication/reduction is still value-dependent — and it is roughly 4x slower than
* {@link invert}.
*
* REQUIRES a prime modulus; Fermat's theorem does not hold otherwise. The result is verified to be
* a real inverse, so a non-prime modulus (or a non-invertible input) fails closed with an error
* instead of returning a wrong value.
* @param a - Value to invert.
* @param prime - Prime modulus.
* @returns Multiplicative inverse in `[1, prime)`.
* @throws If the modulus is below 2, the input reduces to zero, or the inverse does not exist.
*   {@link Error}
* @example
* Compute one modular inverse without secret-dependent branching.
*
* ```ts
* invertCt(3n, 11n); // 4n, since 3 * 4 = 12 ≡ 1 (mod 11)
* ```
*/
function invertCt(a, prime) {
	if (prime <= _1n$4) throw new Error("invertCt: expected prime modulus > 1, got " + prime);
	const an = mod(a, prime);
	if (an === _0n$4) throw new Error("invertCt: expected non-zero number");
	const inverse = pow(an, prime - _2n$3, prime);
	if (mod(an * inverse, prime) !== _1n$4) throw new Error("invertCt: does not exist");
	return inverse;
}
function assertIsSquare(Fp, root, n) {
	const F = Fp;
	if (!F.eql(F.sqr(root), n)) throw new Error("Cannot find square root");
}
function aoddModulus(order, fnName) {
	if ((order & _1n$4) === _0n$4) throw new Error(fnName + ": expected odd modulus, got " + order);
}
function sqrt3mod4(Fp, n) {
	const F = Fp;
	const p1div4 = (F.ORDER + _1n$4) / _4n$3;
	const root = F.pow(n, p1div4);
	assertIsSquare(F, root, n);
	return root;
}
function sqrt5mod8(Fp, n) {
	const F = Fp;
	const p5div8 = (F.ORDER - _5n$1) / _8n$2;
	const n2 = F.mul(n, _2n$3);
	const v = F.pow(n2, p5div8);
	const nv = F.mul(n, v);
	const i = F.mul(F.mul(nv, _2n$3), v);
	const root = F.mul(nv, F.sub(i, F.ONE));
	assertIsSquare(F, root, n);
	return root;
}
function sqrt9mod16(P) {
	const Fp_ = Field(P);
	const tn = tonelliShanks(P);
	const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
	const c2 = tn(Fp_, c1);
	const c3 = tn(Fp_, Fp_.neg(c1));
	const c4 = (P + _7n) / _16n;
	return ((Fp, n) => {
		const F = Fp;
		let tv1 = F.pow(n, c4);
		let tv2 = F.mul(tv1, c1);
		const tv3 = F.mul(tv1, c2);
		const tv4 = F.mul(tv1, c3);
		const e1 = F.eql(F.sqr(tv2), n);
		const e2 = F.eql(F.sqr(tv3), n);
		tv1 = F.cmov(tv1, tv2, e1);
		tv2 = F.cmov(tv4, tv3, e2);
		const e3 = F.eql(F.sqr(tv2), n);
		const root = F.cmov(tv1, tv2, e3);
		assertIsSquare(F, root, n);
		return root;
	});
}
/**
* Tonelli-Shanks square root search algorithm.
* This implementation is variable-time: it searches data-dependently for the first non-residue `Z`
* and for the smallest `i` in the main loop, unlike RFC 9380 Appendix I.4's constant-time shape.
* 1. {@link https://eprint.iacr.org/2012/685.pdf | eprint 2012/685}, page 12
* 2. Square Roots from 1; 24, 51, 10 to Dan Shanks
* @param P - field order
* @returns function that takes field Fp (created from P) and number n
* @throws If the field is too small, non-prime, or the square root does not exist. {@link Error}
* @example
* Construct a square-root helper for primes that need Tonelli-Shanks.
*
* ```ts
* import { Field, tonelliShanks } from '@noble/curves/abstract/modular.js';
* const Fp = Field(17n);
* const sqrt = tonelliShanks(17n)(Fp, 4n);
* ```
*/
function tonelliShanks(P) {
	if (P < _3n$1) throw new Error("sqrt is not defined for small field");
	aoddModulus(P, "tonelliShanks");
	let Q = P - _1n$4;
	let S = 0;
	while (Q % _2n$3 === _0n$4) {
		Q /= _2n$3;
		S++;
	}
	let Z = _2n$3;
	const _Fp = Field(P);
	while (FpLegendre(_Fp, Z) === 1) if (Z++ > 1e3) throw new Error("Cannot find square root: probably non-prime P");
	if (S === 1) return sqrt3mod4;
	let cc = _Fp.pow(Z, Q);
	const Q1div2 = (Q + _1n$4) / _2n$3;
	return function tonelliSlow(Fp, n) {
		const F = Fp;
		if (F.is0(n)) return n;
		if (FpLegendre(F, n) !== 1) throw new Error("Cannot find square root");
		let M = S;
		let c = F.mul(F.ONE, cc);
		let t = F.pow(n, Q);
		let R = F.pow(n, Q1div2);
		while (!F.eql(t, F.ONE)) {
			if (F.is0(t)) throw new Error("Cannot find square root: probably non-prime P");
			let i = 1;
			let t_tmp = F.sqr(t);
			while (!F.eql(t_tmp, F.ONE)) {
				i++;
				t_tmp = F.sqr(t_tmp);
				if (i === M) throw new Error("Cannot find square root");
			}
			const exponent = _1n$4 << BigInt(M - i - 1);
			const b = F.pow(c, exponent);
			M = i;
			c = F.sqr(b);
			t = F.mul(t, c);
			R = F.mul(R, b);
		}
		return R;
	};
}
/**
* Square root for a finite field. Will try optimized versions first:
*
* 1. P ≡ 3 (mod 4)
* 2. P ≡ 5 (mod 8)
* 3. P ≡ 9 (mod 16)
* 4. Tonelli-Shanks algorithm
*
* Different algorithms can give different roots, it is up to user to decide which one they want.
* For example there is FpSqrtOdd/FpSqrtEven to choose a root by oddness
* (used for hash-to-curve).
* @param P - Field order.
* @returns Square-root helper. The generic fallback inherits Tonelli-Shanks' variable-time
*   behavior and this selector assumes prime-field-style integer moduli.
* @throws If the field is unsupported or the square root does not exist. {@link Error}
* @example
* Choose the square-root helper appropriate for one field modulus.
*
* ```ts
* import { Field, FpSqrt } from '@noble/curves/abstract/modular.js';
* const Fp = Field(17n);
* const sqrt = FpSqrt(17n)(Fp, 4n);
* ```
*/
function FpSqrt(P) {
	aoddModulus(P, "Fp.sqrt");
	if (P % _4n$3 === _3n$1) return sqrt3mod4;
	if (P % _8n$2 === _5n$1) return sqrt5mod8;
	if (P % _16n === _9n) return sqrt9mod16(P);
	return tonelliShanks(P);
}
/**
* @param num - Value to inspect.
* @param modulo - Field modulus.
* @returns `true` when the least-significant little-endian bit is set.
* @throws If the modulus is invalid for `mod(...)`. {@link Error}
* @example
* Inspect the low bit used by little-endian sign conventions.
*
* ```ts
* isNegativeLE(3n, 11n);
* ```
*/
const isNegativeLE = (num, modulo) => (mod(num, modulo) & _1n$4) === _1n$4;
const FIELD_FIELDS = [
	"create",
	"isValid",
	"is0",
	"neg",
	"inv",
	"sqrt",
	"sqr",
	"eql",
	"add",
	"sub",
	"mul",
	"pow",
	"div",
	"addN",
	"subN",
	"mulN",
	"sqrN"
];
/**
* @param field - Field implementation.
* @returns Validated field. This only checks the arithmetic subset needed by generic helpers; it
*   does not guarantee full runtime-method coverage for serialization, batching, `cmov`, or
*   field-specific extras beyond positive `BYTES` / `BITS`.
* @throws If the field shape or numeric metadata are invalid. {@link Error}
* @example
* Check that a field implementation exposes the operations curve code expects.
*
* ```ts
* import { Field, validateField } from '@noble/curves/abstract/modular.js';
* const Fp = validateField(Field(17n));
* ```
*/
function validateField(field) {
	aobject(field, "field");
	if (typeof field.ORDER !== "bigint") throw new TypeError("param \"ORDER\" is invalid: expected bigint, got " + typeof field.ORDER);
	asafenumber(field.BYTES, "BYTES");
	asafenumber(field.BITS, "BITS");
	for (const name of FIELD_FIELDS) afunction(field[name], "field." + name);
	if (field.BYTES < 1 || field.BITS < 1) throw new Error("invalid field: expected BYTES/BITS > 0");
	if (field.ORDER <= _1n$4) throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
	return field;
}
function FpInvertBatch(Fp, nums, passZero = false) {
	validateField(Fp);
	aarray(nums, "nums");
	abool(passZero, "passZero");
	const F = Fp;
	const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
	const multipliedAcc = nums.reduce((acc, num, i) => {
		if (F.is0(num)) return acc;
		inverted[i] = acc;
		return F.mul(acc, num);
	}, F.ONE);
	const invertedAcc = F.inv(multipliedAcc);
	nums.reduceRight((acc, num, i) => {
		if (F.is0(num)) return acc;
		inverted[i] = F.mul(acc, inverted[i]);
		return F.mul(acc, num);
	}, invertedAcc);
	return inverted;
}
/**
* Legendre symbol.
* Legendre constant is used to calculate Legendre symbol (a | p)
* which denotes the value of a^((p-1)/2) (mod p).
*
* * (a | p) ≡ 1    if a is a square (mod p), quadratic residue
* * (a | p) ≡ -1   if a is not a square (mod p), quadratic non residue
* * (a | p) ≡ 0    if a ≡ 0 (mod p)
* @param Fp - Field implementation.
* @param n - Value to inspect.
* @returns Legendre symbol.
* @throws If the powered value does not match a valid Legendre symbol. {@link Error}
* @example
* Compute the Legendre symbol of one field element.
*
* ```ts
* import { Field, FpLegendre } from '@noble/curves/abstract/modular.js';
* const Fp = Field(17n);
* const symbol = FpLegendre(Fp, 4n);
* ```
*/
function FpLegendre(Fp, n) {
	validateField(Fp);
	const F = Fp;
	aoddModulus(F.ORDER, "FpLegendre");
	const p1mod2 = (F.ORDER - _1n$4) / _2n$3;
	const powered = F.pow(n, p1mod2);
	const yes = F.eql(powered, F.ONE);
	const zero = F.eql(powered, F.ZERO);
	const no = F.eql(powered, F.neg(F.ONE));
	if (!yes && !zero && !no) throw new Error("invalid Legendre symbol result");
	return yes ? 1 : zero ? 0 : -1;
}
/**
* @param n - Curve order. Callers are expected to pass a positive order.
* @param nBitLength - Optional cached bit length. Callers are expected to pass a positive cached
*   value when overriding the derived bit length.
* @returns Byte and bit lengths.
* @throws If the order or cached bit length is invalid. {@link Error}
* @example
* Measure the encoding sizes needed for one modulus.
*
* ```ts
* nLength(255n);
* ```
*/
function nLength(n, nBitLength) {
	if (nBitLength !== void 0) anumber(nBitLength);
	if (n <= _0n$4) throw new Error("invalid n length: expected positive n, got " + n);
	if (nBitLength !== void 0 && nBitLength < 1) throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
	const bits = bitLen(n);
	if (nBitLength !== void 0 && nBitLength < bits) throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
	const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
	return {
		nBitLength: _nBitLength,
		nByteLength: Math.ceil(_nBitLength / 8)
	};
}
const FIELD_SQRT = /* @__PURE__ */ new WeakMap();
var _Field = class {
	ORDER;
	BITS;
	BYTES;
	isLE;
	ZERO = _0n$4;
	ONE = _1n$4;
	_lengths;
	_mod;
	constructor(ORDER, opts = {}) {
		if (ORDER <= _1n$4) throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
		let _nbitLength = void 0;
		this.isLE = false;
		if (opts != null && typeof opts === "object") {
			if (typeof opts.BITS === "number") _nbitLength = opts.BITS;
			if (typeof opts.sqrt === "function") Object.defineProperty(this, "sqrt", {
				value: opts.sqrt,
				enumerable: true
			});
			if (typeof opts.isLE === "boolean") this.isLE = opts.isLE;
			if (opts.allowedLengths) this._lengths = Object.freeze(opts.allowedLengths.slice());
			if (typeof opts.modFromBytes === "boolean") this._mod = opts.modFromBytes;
		}
		const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
		if (nByteLength > 2048) throw new Error("invalid field: expected ORDER of <= 2048 bytes");
		this.ORDER = ORDER;
		this.BITS = nBitLength;
		this.BYTES = nByteLength;
		Object.freeze(this);
	}
	create(num) {
		return mod(num, this.ORDER);
	}
	isValid(num) {
		if (typeof num !== "bigint") throw new TypeError("invalid field element: expected bigint, got " + typeof num);
		return _0n$4 <= num && num < this.ORDER;
	}
	is0(num) {
		return num === _0n$4;
	}
	isValidNot0(num) {
		return !this.is0(num) && this.isValid(num);
	}
	isOdd(num) {
		return (num & _1n$4) === _1n$4;
	}
	neg(num) {
		return mod(-num, this.ORDER);
	}
	eql(lhs, rhs) {
		return lhs === rhs;
	}
	sqr(num) {
		return mod(num * num, this.ORDER);
	}
	add(lhs, rhs) {
		return mod(lhs + rhs, this.ORDER);
	}
	sub(lhs, rhs) {
		return mod(lhs - rhs, this.ORDER);
	}
	mul(lhs, rhs) {
		return mod(lhs * rhs, this.ORDER);
	}
	pow(num, power) {
		return pow(num, power, this.ORDER);
	}
	div(lhs, rhs) {
		return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
	}
	sqrN(num) {
		return num * num;
	}
	addN(lhs, rhs) {
		return lhs + rhs;
	}
	subN(lhs, rhs) {
		return lhs - rhs;
	}
	mulN(lhs, rhs) {
		return lhs * rhs;
	}
	inv(num) {
		return invert(num, this.ORDER);
	}
	sqrt(num) {
		let sqrt = FIELD_SQRT.get(this);
		if (!sqrt) FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
		return sqrt(this, num);
	}
	toBytes(num) {
		return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
	}
	fromBytes(bytes, skipValidation = false) {
		abytes(bytes);
		const { _lengths: allowedLengths, BYTES, isLE, ORDER, _mod: modFromBytes } = this;
		if (allowedLengths) {
			if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
			const padded = new Uint8Array(BYTES);
			padded.set(bytes, isLE ? 0 : padded.length - bytes.length);
			bytes = padded;
		}
		if (bytes.length !== BYTES) throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
		let scalar = isLE ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
		if (modFromBytes) scalar = mod(scalar, ORDER);
		if (!skipValidation) {
			if (!this.isValid(scalar)) throw new Error("invalid field element: outside of range 0..ORDER");
		}
		return scalar;
	}
	invertBatch(lst) {
		return FpInvertBatch(this, lst, true);
	}
	cmov(a, b, condition) {
		abool(condition, "condition");
		return condition ? b : a;
	}
};
/**
* Creates a finite field. Major performance optimizations:
* * 1. Denormalized operations like mulN instead of mul.
* * 2. Identical object shape: never add or remove keys.
* * 3. Frozen stable object shape; the lazy sqrt cache lives in a module-level `WeakMap`.
* Fragile: always run a benchmark on a change.
* Security note: operations and low-level serializers like `toBytes` don't check `isValid` for
* all elements for performance and protocol-flexibility reasons; callers are responsible for
* supplying valid elements when they need canonical field behavior.
* This is low-level code, please make sure you know what you're doing.
*
* Note about field properties:
* * CHARACTERISTIC p = prime number, number of elements in main subgroup.
* * ORDER q = similar to cofactor in curves, may be composite `q = p^m`.
*
* @param ORDER - field order, probably prime, or could be composite
* @param opts - Field options such as bit length or endianness. See {@link FieldOpts}.
* @returns Frozen field instance with a stable object shape. This wrapper forwards `opts` straight
*   into `_Field`, so it inherits `_Field`'s assumptions about cached sizes and `allowedLengths`.
* @example
* Construct one prime field with optional overrides.
*
* ```ts
* Field(11n);
* ```
*/
function Field(ORDER, opts = {}) {
	Object.freeze(_Field.prototype);
	return new _Field(ORDER, opts);
}
/**
* Returns total number of bytes consumed by the field element.
* For example, 32 bytes for usual 256-bit weierstrass curve.
* @param fieldOrder - number of field elements, usually CURVE.n. Callers are expected to pass an
*   order greater than 1.
* @returns byte length of field
* @throws If the field order is not a bigint. {@link Error}
* @example
* Read the fixed-width byte length of one field.
*
* ```ts
* getFieldBytesLength(255n);
* ```
*/
function getFieldBytesLength(fieldOrder) {
	if (typeof fieldOrder !== "bigint") throw new Error("field order must be bigint");
	if (fieldOrder <= _1n$4) throw new Error("field order must be greater than 1");
	const bitLength = bitLen(fieldOrder - _1n$4);
	return Math.ceil(bitLength / 8);
}
/**
* Returns minimal amount of bytes that can be safely reduced
* by field order.
* Should be 2^-128 for 128-bit curve such as P256.
* This is the reduction / modulo-bias lower bound; higher-level helpers may still impose a larger
* absolute floor for policy reasons.
* @param fieldOrder - number of field elements greater than 1, usually CURVE.n.
* @returns byte length of target hash
* @throws If the field order is invalid. {@link Error}
* @example
* Compute the minimum hash length needed for field reduction.
*
* ```ts
* getMinHashLength(255n);
* ```
*/
function getMinHashLength(fieldOrder) {
	const length = getFieldBytesLength(fieldOrder);
	return length + Math.ceil(length / 2);
}
/**
* "Constant-time" private key generation utility.
* Can take (n + n/2) or more bytes of uniform input e.g. from CSPRNG or KDF
* and convert them into private scalar, with the modulo bias being negligible.
* Needs at least 48 bytes of input for 32-byte private key. The implementation also keeps a hard
* 16-byte minimum even when `getMinHashLength(...)` is smaller, so toy-small inputs do not look
* accidentally acceptable for real scalar derivation.
* See {@link https://research.kudelskisecurity.com/2020/07/28/the-definitive-guide-to-modulo-bias-and-how-to-avoid-it/ | Kudelski's modulo-bias guide},
* {@link https://csrc.nist.gov/publications/detail/fips/186/5/final | FIPS 186-5 appendix A.2}, and
* {@link https://www.rfc-editor.org/rfc/rfc9380#section-5 | RFC 9380 section 5}. Unlike RFC 9380
* `hash_to_field`, this helper intentionally maps into the non-zero private-scalar range `1..n-1`.
* @param key - Uniform input bytes.
* @param fieldOrder - Size of subgroup.
* @param isLE - interpret hash bytes as LE num
* @returns valid private scalar
* @throws If the hash length or field order is invalid for scalar reduction. {@link Error}
* @example
* Map hash output into a private scalar range.
*
* ```ts
* mapHashToField(new Uint8Array(48).fill(1), 255n);
* ```
*/
function mapHashToField(key, fieldOrder, isLE = false) {
	abytes(key);
	const len = key.length;
	const fieldLen = getFieldBytesLength(fieldOrder);
	const minLen = Math.max(getMinHashLength(fieldOrder), 16);
	if (len < minLen || len > 1024) throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
	const reduced = mod(isLE ? bytesToNumberLE(key) : bytesToNumberBE(key), fieldOrder - _1n$4) + _1n$4;
	return isLE ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/curve.js
/**
* Methods for elliptic curve multiplication by scalars.
* Contains wNAF-based ScalarMultiplier, pippenger.
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const _0n$3 = /* @__PURE__ */ BigInt(0);
const _1n$3 = /* @__PURE__ */ BigInt(1);
const _4n$2 = /* @__PURE__ */ BigInt(4);
const BLIND_BYTES = 16;
const BLIND_BITS = 128;
const FW_WINDOW = 5;
const TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
/**
* Validates the static surface of a point constructor.
* This is only a cheap sanity check for the constructor hooks and fields consumed by generic
* factories; it does not certify `BASE`/`ZERO` semantics or prove the curve implementation itself.
* @param Point - Runtime point constructor.
* @throws On missing constructor hooks or malformed field metadata. {@link TypeError}
* @example
* Check that one point constructor exposes the static hooks generic helpers need.
*
* ```ts
* import { ed25519 } from '@noble/curves/ed25519.js';
* import { validatePointCons } from '@noble/curves/abstract/curve.js';
* validatePointCons(ed25519.Point);
* ```
*/
function validatePointCons(Point) {
	const pc = Point;
	if (typeof pc !== "function") throw new TypeError("\"Point\" expected constructor, got type=" + typeof Point);
	afunction(pc.fromAffine, "Point.fromAffine");
	afunction(pc.fromBytes, "Point.fromBytes");
	afunction(pc.fromHex, "Point.fromHex");
	aobject(pc.BASE, "Point.BASE");
	aobject(pc.ZERO, "Point.ZERO");
	validateField(pc.Fp);
	validateField(pc.Fn);
}
/**
* Takes a bunch of Projective Points but executes only one
* inversion on all of them. Inversion is very slow operation,
* so this improves performance massively.
* Optimization: converts a list of projective points to a list of identical points with Z=1.
* Input points are left unchanged; the normalized points are returned as fresh instances.
* @param c - Point constructor.
* @param points - Projective points.
* @returns Fresh projective points reconstructed from normalized affine coordinates.
* @example
* Batch-normalize projective points with a single shared inversion.
*
* ```ts
* import { normalizeZ } from '@noble/curves/abstract/curve.js';
* import { p256 } from '@noble/curves/nist.js';
* const points = normalizeZ(p256.Point, [p256.Point.BASE, p256.Point.BASE.double()]);
* ```
*/
function normalizeZ(c, points) {
	validatePointCons(c);
	validateMSMPoints(points, c);
	const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
	return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits, min = 1) {
	if (!Number.isSafeInteger(W) || W < min || W > bits) throw new Error("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
}
function validateTableBytes(numPoints, fpBytes) {
	const bytes = numPoints * (4 * fpBytes + 128);
	if (bytes > TABLE_BYTES_MAX) throw new Error("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
}
/**
* Probes an RNG once, at construction time: returns `undefined` when it is unavailable —
* throws or returns malformed bytes — so callers can downgrade to their unblinded /
* deterministic constant-time fallback. Blinding is defense-in-depth (DPA/template
* hardening), not a correctness or key-secrecy requirement, so availability-based
* downgrade is acceptable.
*
* The downgrade decision is deliberately static. After a successful probe the RNG becomes
* part of the trusted contract: later misbehavior must fail closed in per-call validation
* (throw), never downgrade — a dynamic fallback would let a tampered RNG silently strip
* blinding on demand. A probe can only ever classify broken environments, not adversarial
* RNGs: a stateful RNG can always behave while probed and misbehave later.
* @param randomBytes - RNG to probe, or `undefined` when the environment provides none.
* @param length - Byte length requested from the probe call.
* @returns The RNG when the probe produced `length` valid bytes; `undefined` otherwise.
* @example
* Probe an RNG once before enabling scalar blinding.
*
* ```ts
* import { probeRandomBytes } from '@noble/curves/abstract/curve.js';
* import { randomBytes } from '@noble/hashes/utils.js';
* const rng = probeRandomBytes(randomBytes, 16);
* ```
*/
function probeRandomBytes(randomBytes, length) {
	if (randomBytes === void 0) return void 0;
	afunction(randomBytes, "randomBytes");
	try {
		const probe = randomBytes(length);
		if (!isBytes(probe) || probe.length !== length) return void 0;
	} catch {
		return;
	}
	return randomBytes;
}
function validateMSMPoints(points, c) {
	aarray(points, "points");
	points.forEach((p, i) => {
		if (!(p instanceof c)) throw new Error("invalid point at index " + i);
	});
}
function validateMSMScalars(scalars, field, maxScalar) {
	if (!Array.isArray(scalars)) throw new Error("array of scalars expected");
	scalars.forEach((s, i) => {
		if (!(maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar)) throw new Error("invalid scalar at index " + i);
	});
}
const pointWindowSizes = /* @__PURE__ */ new WeakMap();
function getWindowSize(P) {
	return pointWindowSizes.get(P) || 1;
}
/** Table of odd multiples [1P, 3P, ..., (2⋅size−1)P]; width-W wNAF uses size = 2^(W−2). */
function oddMultiples(p, size) {
	const dbl = p.double();
	const t = [p];
	for (let j = 1; j < size; j++) t.push(t[j - 1].add(dbl));
	return t;
}
/**
* Width-W wNAF signed-digit recoding (W >= 2), LSB-first: digits are 0 or odd with
* |digit| < 2^(W−1); nonzero density ~1/(W+1) (a nonzero digit is followed by W−1 zeros).
*/
function wnafDigits(n, W) {
	const size = 2 ** W;
	const half = size / 2;
	const mask = BigInt(size - 1);
	const d = [];
	while (n > _0n$3) {
		let w = 0;
		if (n & _1n$3) {
			w = Number(n & mask);
			if (w >= half) w -= size;
			n -= BigInt(w);
		}
		d.push(w);
		n >>= _1n$3;
	}
	return d;
}
/**
* Fixed-position signed-window recoding for precomputed wNAF: `n = Σ digits[w]⋅2^(w⋅W)` with
* digits in `[−2^(W−1)+1, 2^(W−1)]`. Digit count is fixed by `windows` (callers reserve one
* extra window for the final carry), so recoding length does not depend on the scalar.
*/
function signedWindowDigits(n, W, windows) {
	const size = 2 ** W;
	const half = size / 2;
	const mask = BigInt(size - 1);
	const shiftBy = BigInt(W);
	const d = [];
	for (let w = 0; w < windows; w++) {
		let v = Number(n & mask);
		n >>= shiftBy;
		if (v > half) {
			v -= size;
			n += _1n$3;
		}
		d.push(v);
	}
	if (n !== _0n$3) throw new Error("invalid wnaf");
	return d;
}
/**
* Shared vartime walk over per-scalar wNAF digit streams: one doubling of a single shared
* accumulator per bit position of the longest recoding, one signed table addition per
* nonzero digit. `tables[i]` must hold the odd multiples of the i-th point.
*/
function wnafWalk(zero, tables, digits) {
	let max = 0;
	for (const d of digits) max = Math.max(max, d.length);
	let acc = zero;
	for (let bit = max - 1; bit >= 0; bit--) {
		if (bit !== max - 1) acc = acc.double();
		for (let i = 0; i < digits.length; i++) {
			const w = digits[i][bit];
			if (w) {
				const item = tables[i][Math.abs(w) - 1 >> 1];
				acc = acc.add(w < 0 ? item.negate() : item);
			}
		}
	}
	return acc;
}
/**
* Elliptic curve multiplication of Point by scalar.
* Routes between cached-table, fixed-window, and one-shot wNAF paths; entry points validate
* their own scalars (`mulCT`/`mulCTBlinded`: `1 <= s < Fn.ORDER`; `mulUnsafe`: up to the
* `Fn.ORDER^4` DoS cap via {@link mulAddUnsafe}).
* Table generation is expensive and happens on first call of `multiply()`
* (or eagerly via `precompute(W, false)`). By default, `BASE` point is precomputed.
*
* Cached algorithm is signed fixed-window wNAF:
* - table stores, for every window w, the multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P` — all doublings
*   are baked in, so a multiplication is exactly one table addition per window
* - window count is fixed (`ceil(bits/W) + 1`), so the point-operation count is scalar-independent
*   (basis of the constant-time path)
* - for a 256-bit curve and W=6: 44⋅32 = 1408 table points, 44 additions per multiply
* - secret scalars are additionally blinded (see {@link ScalarMultiplier.mulCTBlinded}), which
*   widens tables by 128 bits
* @param Point - Point constructor.
* @param randomBytes - RNG used for scalar blinding; required by the blinded secret path.
* @example
* Elliptic curve multiplication of Point by scalar.
*
* ```ts
* import { ScalarMultiplier } from '@noble/curves/abstract/curve.js';
* import { p256 } from '@noble/curves/nist.js';
* const mul = new ScalarMultiplier(p256.Point);
* ```
*/
var ScalarMultiplier = class {
	Point;
	BASE;
	ZERO;
	randomBytes;
	wnafPrecomputes = /* @__PURE__ */ new WeakMap();
	baseCanBeBlinded;
	bits;
	constructor(Point, randomBytes) {
		validatePointCons(Point);
		this.randomBytes = probeRandomBytes(randomBytes, BLIND_BYTES);
		this.Point = Point;
		this.BASE = Point.BASE;
		this.ZERO = Point.ZERO;
		this.bits = Point.Fn.BITS;
	}
	/**
	* Creates a signed fixed-window wNAF precomputation table: for every window w, the
	* multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
	* so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
	* window absorbs the final carry of signed-digit recoding.
	* For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
	* @param point - Point instance
	* @param W - window size
	* @param bits - scalar bitlength the table must cover
	*/
	buildWnafTable(point, W, bits) {
		const windows = Math.ceil(bits / W) + 1;
		const half = 2 ** (W - 1);
		const comp = [];
		let base = point;
		for (let w = 0; w < windows; w++) {
			let acc = base;
			for (let i = 0; i < half; i++) {
				comp.push(acc);
				acc = acc.add(base);
			}
			base = comp[comp.length - 1].double();
		}
		return {
			W,
			bits,
			windows,
			comp
		};
	}
	/**
	* Implements ec multiplication using precomputed signed fixed-window wNAF tables.
	* Constant-time: fixed window count with one table addition per window — zero digits feed
	* the fake accumulator — and no doublings; the lookup scans the whole window slice.
	* Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
	* {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
	* signedWindowDigits throws if `n` exceeds the table.
	* @returns real and fake (for const-time) points
	*/
	wnafCachedCT(precomputes, n) {
		const { W, windows, comp } = precomputes;
		const half = 2 ** (W - 1);
		const digits = signedWindowDigits(n, W, windows);
		let p = this.ZERO;
		let f = this.BASE;
		for (let w = 0; w < windows; w++) {
			const digit = digits[w];
			const start = w * half;
			const idx = Math.abs(digit) - 1;
			let sel = comp[start];
			for (let i = 1; i < half; i++) sel = i === idx ? comp[start + i] : sel;
			const neg = sel.negate();
			if (digit === 0) f = f.add(comp[start]);
			else p = p.add(digit < 0 ? neg : sel);
		}
		return {
			p,
			f
		};
	}
	getWnafPrecomputes(W, point, bits, transform) {
		let entries = this.wnafPrecomputes.get(point);
		let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
		if (!comp) {
			comp = this.buildWnafTable(point, W, bits);
			if (typeof transform === "function") comp = {
				...comp,
				comp: transform(comp.comp)
			};
			if (!entries) {
				entries = [];
				this.wnafPrecomputes.set(point, entries);
			}
			entries.push(comp);
		}
		return comp;
	}
	assertPoint(point) {
		if (!(point instanceof this.Point)) throw new TypeError("\"point\" expected Point instance, got type=" + typeof point);
	}
	validateMulInput(point, scalar) {
		this.assertPoint(point);
		if (!inRange(scalar, _1n$3, this.Point.Fn.ORDER)) throw new Error("invalid scalar");
	}
	runCT(point, n, bits, transform) {
		const W = getWindowSize(point);
		if (W === 1) return this.fixedWindowCT(point, n, bits);
		return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
	}
	mulCT(point, scalar, transform) {
		this.validateMulInput(point, scalar);
		return this.runCT(point, scalar, this.bits, transform);
	}
	mulCTBlinded(point, scalar, transform) {
		this.validateMulInput(point, scalar);
		if (this.randomBytes === void 0) throw new Error("randomBytes is required for scalar blinding");
		const bits = this.Point.Fn.BITS + BLIND_BITS;
		const blind = this.randomBytes(BLIND_BYTES);
		if (!isBytes(blind) || blind.length !== BLIND_BYTES) throw new Error("randomBytes returned invalid byte array");
		blind[0] = blind[0] & 63 | 128;
		const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
		return this.runCT(point, n, bits, transform);
	}
	/**
	* Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
	* A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
	* far cheaper to build for a single use. The point-operation sequence is independent of `n`:
	* build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
	* every table entry, and one addition (adds the identity when the window digit is 0 — never
	* skipped).
	*
	* `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
	* add), which holds for the Weierstrass/Edwards point types used here. The table is left in
	* projective form (no normalizeZ): normalizing this small a table costs more than the
	* mixed-add savings it would buy for a single multiply.
	* @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
	* (this path needs no fake accumulator — its op-count is already scalar-independent).
	*/
	fixedWindowCT(point, n, bits) {
		const W = FW_WINDOW;
		const size = 32;
		const mask = bitMask(W);
		const table = new Array(size);
		table[0] = this.ZERO;
		for (let i = 1; i < size; i++) table[i] = table[i - 1].add(point);
		const windows = Math.ceil(bits / W);
		let acc = this.ZERO;
		for (let window = windows - 1; window >= 0; window--) {
			if (window !== windows - 1) for (let d = 0; d < W; d++) acc = acc.double();
			const digit = Number(n >> BigInt(window * W) & mask);
			let sel = table[0];
			for (let i = 1; i < size; i++) sel = i === digit ? table[i] : sel;
			acc = acc.add(sel);
		}
		return {
			p: acc,
			f: acc
		};
	}
	shouldBlind(point, cofactor) {
		if (this.randomBytes === void 0) return false;
		if (cofactor === _1n$3) return true;
		if (point !== this.BASE) return false;
		if (this.baseCanBeBlinded === void 0) this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
		return this.baseCanBeBlinded;
	}
	mulSecret(point, scalar, cofactor, transform) {
		return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
	}
	mulUnsafe(point, scalar, transform) {
		this.assertPoint(point);
		if (!isPosBig(scalar)) throw new Error("invalid scalar");
		const W = getWindowSize(point);
		if (W === 1 || scalar >= this.Point.Fn.ORDER) return mulAddUnsafe(this.Point, [point], [scalar], true);
		const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
		return this.wnafCachedCT(precomputes, scalar).p;
	}
	setWindowSize(point, W) {
		this.assertPoint(point);
		validateW(W, this.bits);
		validateTableBytes((Math.ceil((this.bits + BLIND_BITS) / W) + 1) * 2 ** (W - 1), this.Point.Fp.BYTES);
		pointWindowSizes.set(point, W);
		this.wnafPrecomputes.delete(point);
	}
	hasWindowSize(point) {
		return getWindowSize(point) !== 1;
	}
};
/**
* Combined multi-scalar multiplication `Σ scalars[i]⋅points[i]` via interleaved width-4 wNAF
* (Strauss–Shamir). Every input gets its own table of odd multiples `[1P, 3P, 5P, 7P]` and
* signed-digit recoding, but all walks share one doubling chain, so total cost is
* `~bits` doublings + `L⋅bits/5` additions instead of `L⋅bits` doublings for separate
* multiplications. Intended for the 2-4 point shapes of signature verification
* (`R = u1⋅G + u2⋅P`); use {@link pippenger} for larger batches.
*
* Not constant-time: only for public inputs. Scalars must satisfy `0 <= s < Fn.ORDER`;
* fold negative signs into the points before calling.
* @param c - Point constructor.
* @param points - Array of curve points.
* @param scalars - Array of non-negative scalars, same length as points.
* @param allowOversized - Replace the `s < Fn.ORDER` scalar check with a `Fn.ORDER^4` DoS cap.
*   Off by default. For scalars that must NOT be reduced mod ORDER: torsion checks
*   (`Fn.ORDER⋅P ≟ O`) and cofactor-clearing multiples. Walk length grows with `bitLen(s)`.
* @returns Combined multiplication result; identity for empty input.
* @throws If the point set or scalar set is invalid. {@link Error}
* @example
* Combined multi-scalar multiplication via Strauss–Shamir.
*
* ```ts
* import { mulAddUnsafe } from '@noble/curves/abstract/curve.js';
* import { p256 } from '@noble/curves/nist.js';
* const G = p256.Point.BASE;
* const R = mulAddUnsafe(p256.Point, [G, G.double()], [2n, 3n]); // 2⋅G + 3⋅(2⋅G)
* ```
*/
function mulAddUnsafe(c, points, scalars, allowOversized = false) {
	validatePointCons(c);
	validateMSMPoints(points, c);
	abool(allowOversized, "allowOversized");
	validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n$2 : void 0);
	if (points.length !== scalars.length) throw new Error("arrays of points and scalars must have equal length");
	const tables = points.map((p) => oddMultiples(p, 4));
	const digits = scalars.map((n) => wnafDigits(n, 4));
	return wnafWalk(c.ZERO, tables, digits);
}
function createField(order, field, isLE) {
	if (field) {
		if (field.ORDER !== order) throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
		validateField(field);
		return field;
	} else return Field(order, { isLE });
}
/**
* Validates basic CURVE shape and field membership, then creates fields.
* This does not prove that the generator is on-curve, that subgroup/order data are consistent, or
* that the curve equation itself is otherwise sane.
* @param type - Curve family.
* @param CURVE - Curve parameters.
* @param curveOpts - Optional field overrides. See {@link FpFn}:
*   - `Fp` (optional): Optional base-field override.
*   - `Fn` (optional): Optional scalar-field override.
* @param FpFnLE - Whether field encoding is little-endian.
* @returns Frozen curve parameters and fields.
* @throws If the curve parameters or field overrides are invalid. {@link Error}
* @example
* Build curve fields from raw constants before constructing a curve instance.
*
* ```ts
* const curve = createCurveFields('weierstrass', {
*   p: 17n,
*   n: 19n,
*   h: 1n,
*   a: 2n,
*   b: 2n,
*   Gx: 5n,
*   Gy: 1n,
* });
* ```
*/
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
	if (type !== "weierstrass" && type !== "edwards") throw new Error("expected curve type \"weierstrass\" or \"edwards\"");
	if (FpFnLE === void 0) FpFnLE = type === "edwards";
	if (!CURVE || typeof CURVE !== "object") throw new Error(`expected valid ${type} CURVE object`);
	validateObject(curveOpts);
	for (const p of [
		"p",
		"n",
		"h"
	]) {
		const val = CURVE[p];
		if (!(isPosBig(val) && val !== _0n$3)) throw new Error(`CURVE.${p} must be positive bigint`);
	}
	const Fp = createField(CURVE.p, curveOpts.Fp, FpFnLE);
	const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
	const params = [
		"Gx",
		"Gy",
		"a",
		type === "weierstrass" ? "b" : "d"
	];
	for (const p of params) if (!Fp.isValid(CURVE[p])) throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
	CURVE = Object.freeze(Object.assign({}, CURVE));
	return {
		CURVE,
		Fp,
		Fn
	};
}
/**
* @param randomSecretKey - Secret-key generator.
* @param getPublicKey - Public-key derivation helper.
* @returns Keypair generator.
* @example
* Build a `keygen()` helper from existing secret-key and public-key primitives.
*
* ```ts
* import { createKeygen } from '@noble/curves/abstract/curve.js';
* import { p256 } from '@noble/curves/nist.js';
* const keygen = createKeygen(p256.utils.randomSecretKey, p256.getPublicKey);
* const pair = keygen();
* ```
*/
function createKeygen(randomSecretKey, getPublicKey) {
	return function keygen(seed) {
		const secretKey = randomSecretKey(seed);
		return {
			secretKey,
			publicKey: getPublicKey(secretKey)
		};
	};
}
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/edwards.js
/**
* Twisted Edwards curve. The formula is: ax² + y² = 1 + dx²y².
* For design rationale of types / exports, see weierstrass module documentation.
* Untwisted Edwards curves exist, but they aren't used in real-world protocols.
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const _0n$2 = /* @__PURE__ */ BigInt(0);
const _1n$2 = /* @__PURE__ */ BigInt(1);
const _2n$2 = /* @__PURE__ */ BigInt(2);
const _4n$1 = /* @__PURE__ */ BigInt(4);
const _8n$1 = /* @__PURE__ */ BigInt(8);
function isEdValidXY(Fp, CURVE, x, y) {
	const x2 = Fp.sqr(x);
	const y2 = Fp.sqr(y);
	const left = Fp.add(Fp.mul(CURVE.a, x2), y2);
	const right = Fp.add(Fp.ONE, Fp.mul(CURVE.d, Fp.mul(x2, y2)));
	return Fp.eql(left, right);
}
/**
* @param params - Curve parameters. See {@link EdwardsOpts}.
* @param extraOpts - Optional helpers and overrides. See {@link EdwardsExtraOpts}.
* @returns Edwards point constructor. Generator validation here only checks
*   that `(Gx, Gy)` satisfies the affine Edwards equation.
*   RFC 8032 base-point constraints like `B != (0,1)` and `[L]B = 0`
*   are left to the caller's chosen parameters, since eager subgroup
*   validation here adds about 10-15ms to heavyweight imports like ed448.
*   The returned constructor also eagerly marks `Point.BASE` for W=6
*   precompute caching. Some code paths still assume
*   `Fp.BYTES === Fn.BYTES`, so mismatched byte lengths are not fully audited here.
* @throws If the curve parameters or Edwards overrides are invalid. {@link Error}
* @example
* ```ts
* import { edwards } from '@noble/curves/abstract/edwards.js';
* import { jubjub } from '@noble/curves/misc.js';
* // Build a point constructor from explicit curve parameters, then use its base point.
* const Point = edwards(jubjub.Point.CURVE());
* Point.BASE.toHex();
* ```
*/
function edwards(params, extraOpts = {}) {
	validateObject(extraOpts, {}, {}, "extraOpts");
	const opts = extraOpts;
	const validated = createCurveFields("edwards", params, opts, opts.FpFnLE);
	const { Fp, Fn } = validated;
	let CURVE = validated.CURVE;
	const { h: cofactor } = CURVE;
	if (FpLegendre(Fp, CURVE.a) !== 1) throw new Error("edwards: CURVE.a must be a square in Fp for complete addition formulas");
	if (FpLegendre(Fp, CURVE.d) !== -1) throw new Error("edwards: CURVE.d must be a non-square in Fp for complete addition formulas");
	validateObject(opts, {}, {
		uvRatio: "function",
		randomBytes: "function"
	});
	const randomBytes$4 = opts.randomBytes === void 0 ? randomBytes : opts.randomBytes;
	const MASK = _2n$2 << BigInt(Fp.BYTES * 8) - _1n$2;
	function isOdd(n) {
		if (!Fp.isOdd) throw new Error("Field does not have .isOdd()");
		return Fp.isOdd(n);
	}
	const uvRatio = opts.uvRatio === void 0 ? (u, v) => {
		try {
			return {
				isValid: true,
				value: Fp.sqrt(Fp.div(u, v))
			};
		} catch (e) {
			return {
				isValid: false,
				value: _0n$2
			};
		}
	} : opts.uvRatio;
	if (!isEdValidXY(Fp, CURVE, CURVE.Gx, CURVE.Gy)) throw new Error("bad curve params: generator point");
	const mulA = Fp.eql(CURVE.a, Fp.neg(Fp.ONE)) ? (x) => Fp.neg(x) : Fp.eql(CURVE.a, Fp.ONE) ? (x) => x : (x) => Fp.mul(CURVE.a, x);
	/**
	* Asserts coordinate is valid: 0 <= n < MASK.
	* Coordinates >= Fp.ORDER are allowed for zip215.
	*/
	function acoord(title, n, banZero = false) {
		const min = banZero ? _1n$2 : _0n$2;
		aInRange("coordinate " + title, n, min, MASK);
		return n;
	}
	function aedpoint(other) {
		if (!(other instanceof Point)) throw new Error("EdwardsPoint expected");
	}
	class Point {
		static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE, Fp.mul(CURVE.Gx, CURVE.Gy));
		static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ONE, Fp.ZERO);
		static Fp = Fp;
		static Fn = Fn;
		X;
		Y;
		Z;
		T;
		constructor(X, Y, Z, T) {
			this.X = acoord("x", X);
			this.Y = acoord("y", Y);
			this.Z = acoord("z", Z, true);
			this.T = acoord("t", T);
			Object.freeze(this);
		}
		static CURVE() {
			return CURVE;
		}
		/**
		* Create one extended Edwards point from affine coordinates.
		* Does NOT validate that the point is on-curve or torsion-free.
		* Use `.assertValidity()` on adversarial inputs.
		*/
		static fromAffine(p) {
			if (p instanceof Point) throw new Error("extended point not allowed");
			const { x, y } = p || {};
			acoord("x", x);
			acoord("y", y);
			return new Point(x, y, Fp.ONE, Fp.mul(x, y));
		}
		static fromBytes(bytes, zip215 = false) {
			const len = Fp.BYTES;
			const { a, d } = CURVE;
			bytes = copyBytes(abytes(bytes, len, "point"));
			abool(zip215, "zip215");
			const normed = copyBytes(bytes);
			const lastByte = bytes[len - 1];
			normed[len - 1] = lastByte & -129;
			const y = bytesToNumberLE(normed);
			const max = zip215 ? MASK : Fp.ORDER;
			aInRange("point.y", y, _0n$2, max);
			const y2 = Fp.sqr(y);
			const u = Fp.sub(y2, Fp.ONE);
			const v = Fp.sub(Fp.mulN(d, y2), a);
			let { isValid, value: x } = uvRatio(u, v);
			if (!isValid) throw new Error("bad point: invalid y coordinate");
			const isXOdd = isOdd(x);
			const isLastByteOdd = (lastByte & 128) !== 0;
			if (!zip215 && Fp.is0(x) && isLastByteOdd) throw new Error("bad point: x=0 and x_0=1");
			if (isLastByteOdd !== isXOdd) x = Fp.neg(x);
			return Point.fromAffine({
				x,
				y
			});
		}
		static fromHex(hex, zip215 = false) {
			return Point.fromBytes(hexToBytes(hex), zip215);
		}
		get x() {
			return this.toAffine().x;
		}
		get y() {
			return this.toAffine().y;
		}
		precompute(windowSize = 6, isLazy = true) {
			wnaf.setWindowSize(this, windowSize);
			if (!isLazy) this.multiply(_2n$2);
			return this;
		}
		assertValidity() {
			const p = this;
			const { a, d } = CURVE;
			if (p.is0()) throw new Error("bad point: ZERO");
			const { X, Y, Z, T } = p;
			const X2 = Fp.sqr(X);
			const Y2 = Fp.sqr(Y);
			const Z2 = Fp.sqr(Z);
			const Z4 = Fp.sqr(Z2);
			const aX2 = Fp.mul(X2, a);
			const left = Fp.mul(Fp.add(aX2, Y2), Z2);
			const right = Fp.add(Z4, Fp.mul(d, Fp.mul(X2, Y2)));
			if (!Fp.eql(left, right)) throw new Error("bad point: equation left != right (1)");
			const XY = Fp.mul(X, Y);
			const ZT = Fp.mul(Z, T);
			if (!Fp.eql(XY, ZT)) throw new Error("bad point: equation left != right (2)");
		}
		equals(other) {
			aedpoint(other);
			const { X: X1, Y: Y1, Z: Z1 } = this;
			const { X: X2, Y: Y2, Z: Z2 } = other;
			const X1Z2 = Fp.mul(X1, Z2);
			const X2Z1 = Fp.mul(X2, Z1);
			const Y1Z2 = Fp.mul(Y1, Z2);
			const Y2Z1 = Fp.mul(Y2, Z1);
			return Fp.eql(X1Z2, X2Z1) && Fp.eql(Y1Z2, Y2Z1);
		}
		is0() {
			return this.equals(Point.ZERO);
		}
		negate() {
			return new Point(Fp.neg(this.X), this.Y, this.Z, Fp.neg(this.T));
		}
		double() {
			const { X: X1, Y: Y1, Z: Z1 } = this;
			const A = Fp.sqr(X1);
			const B = Fp.sqr(Y1);
			const C = Fp.mul(Fp.sqr(Z1), _2n$2);
			const D = mulA(A);
			const x1y1 = Fp.addN(X1, Y1);
			const E = Fp.sub(Fp.subN(Fp.sqr(x1y1), A), B);
			const G = Fp.addN(D, B);
			const F = Fp.subN(G, C);
			const H = Fp.subN(D, B);
			const X3 = Fp.mul(E, F);
			const Y3 = Fp.mul(G, H);
			const T3 = Fp.mul(E, H);
			const Z3 = Fp.mul(F, G);
			return new Point(X3, Y3, Z3, T3);
		}
		add(other) {
			aedpoint(other);
			const { d } = CURVE;
			const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
			const { X: X2, Y: Y2, Z: Z2, T: T2 } = other;
			const A = Fp.mul(X1, X2);
			const B = Fp.mul(Y1, Y2);
			const C = Fp.mul(Fp.mulN(T1, d), T2);
			const D = Fp.mul(Z1, Z2);
			const E = Fp.sub(Fp.subN(Fp.mulN(Fp.addN(X1, Y1), Fp.addN(X2, Y2)), A), B);
			const F = Fp.subN(D, C);
			const G = Fp.addN(D, C);
			const H = Fp.sub(B, mulA(A));
			const X3 = Fp.mul(E, F);
			const Y3 = Fp.mul(G, H);
			const T3 = Fp.mul(E, H);
			const Z3 = Fp.mul(F, G);
			return new Point(X3, Y3, Z3, T3);
		}
		subtract(other) {
			aedpoint(other);
			return this.add(other.negate());
		}
		multiply(scalar) {
			if (!Fn.isValidNot0(scalar)) throw new RangeError("invalid scalar: expected 1 <= sc < curve.n");
			const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
			return normalize([p, f])[0];
		}
		multiplyUnsafe(scalar) {
			if (!Fn.isValid(scalar)) throw new RangeError("invalid scalar: expected 0 <= sc < curve.n");
			if (scalar === _0n$2) return Point.ZERO;
			if (this.is0() || scalar === _1n$2) return this;
			return wnaf.mulUnsafe(this, scalar, normalize);
		}
		isSmallOrder() {
			return this.clearCofactor().is0();
		}
		isTorsionFree() {
			return wnaf.mulUnsafe(this, CURVE.n).is0();
		}
		toAffine(invertedZ) {
			const p = this;
			let iz = invertedZ;
			if (iz != null && typeof iz !== "bigint") throw new TypeError("\"invertedZ\" expected bigint, got type=" + typeof iz);
			const { X, Y, Z } = p;
			const is0 = p.is0();
			if (iz == null) iz = is0 ? Fp.create(_8n$1) : Fp.inv(Z);
			const x = Fp.mul(X, iz);
			const y = Fp.mul(Y, iz);
			const zz = Fp.mul(Z, iz);
			if (is0) return {
				x: Fp.ZERO,
				y: Fp.ONE
			};
			if (!Fp.eql(zz, Fp.ONE)) throw new Error("invZ was invalid");
			return {
				x,
				y
			};
		}
		clearCofactor() {
			if (cofactor === _1n$2) return this;
			if (cofactor === _2n$2) return this.double();
			if (cofactor === _4n$1) return this.double().double();
			if (cofactor === _8n$1) return this.double().double().double();
			return this.multiplyUnsafe(cofactor);
		}
		toBytes() {
			const { x, y } = this.toAffine();
			const bytes = Fp.toBytes(y);
			bytes[bytes.length - 1] |= isOdd(x) ? 128 : 0;
			return bytes;
		}
		toHex() {
			return bytesToHex(this.toBytes());
		}
		toString() {
			return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
		}
	}
	const normalize = (points) => normalizeZ(Point, points);
	const wnaf = new ScalarMultiplier(Point, randomBytes$4);
	if (wnaf.bits >= 6) Point.BASE.precompute(6);
	Object.freeze(Point.prototype);
	Object.freeze(Point);
	return Point;
}
/**
* Initializes EdDSA signatures over given Edwards curve.
* @param Point - Edwards point constructor.
* @param cHash - Hash function.
* @param eddsaOpts - Optional signature helpers. See {@link EdDSAOpts}.
* @returns EdDSA helper namespace.
* @throws If the hash function, options, or derived point operations are invalid. {@link Error}
* @example
* Initializes EdDSA signatures over given Edwards curve.
*
* ```ts
* import { eddsa } from '@noble/curves/abstract/edwards.js';
* import { jubjub } from '@noble/curves/misc.js';
* import { sha512 } from '@noble/hashes/sha2.js';
* const sigs = eddsa(jubjub.Point, sha512);
* const { secretKey, publicKey } = sigs.keygen();
* const msg = new TextEncoder().encode('hello noble');
* const sig = sigs.sign(msg, secretKey);
* const isValid = sigs.verify(sig, msg, publicKey);
* ```
*/
function eddsa(Point, cHash, eddsaOpts = {}) {
	validatePointCons(Point);
	if (typeof cHash !== "function") throw new Error("\"hash\" function param is required");
	const hash = cHash;
	const opts = eddsaOpts;
	validateObject(opts, {}, {
		adjustScalarBytes: "function",
		randomBytes: "function",
		domain: "function",
		prehash: "function",
		zip215: "boolean",
		mapToCurve: "function",
		toMontgomery: "function",
		toMontgomerySecret: "function"
	});
	const { prehash } = opts;
	const { BASE, Fp, Fn } = Point;
	const outputLen = hash.outputLen;
	const expectedLen = 2 * Fp.BYTES;
	if (outputLen !== void 0) {
		asafenumber(outputLen, "hash.outputLen");
		if (outputLen !== expectedLen) throw new Error(`hash.outputLen must be ${expectedLen}, got ${outputLen}`);
	}
	const randomBytes$5 = opts.randomBytes === void 0 ? randomBytes : opts.randomBytes;
	const toMontgomery = opts.toMontgomery;
	const toMontgomerySecret = opts.toMontgomerySecret;
	const adjustScalarBytes = opts.adjustScalarBytes === void 0 ? (bytes) => bytes : opts.adjustScalarBytes;
	const domain = opts.domain === void 0 ? (data, ctx, phflag) => {
		abool(phflag, "phflag");
		if (ctx.length || phflag) throw new Error("Contexts/pre-hash are not supported");
		return data;
	} : opts.domain;
	function modN_LE(hash) {
		return Fn.create(bytesToNumberLE(hash));
	}
	function getPrivateScalar(key) {
		const len = lengths.secretKey;
		abytes(key, lengths.secretKey, "secretKey");
		const hashed = abytes(hash(key), 2 * len, "hashedSecretKey");
		const head = adjustScalarBytes(hashed.slice(0, len));
		return {
			head,
			prefix: hashed.slice(len, 2 * len),
			scalar: modN_LE(head)
		};
	}
	/** Convenience method that creates public key from scalar. RFC8032 5.1.5
	* Also exposes the derived scalar/prefix tuple and point form reused by sign().
	*/
	function getExtendedPublicKey(secretKey) {
		const { head, prefix, scalar } = getPrivateScalar(secretKey);
		const point = BASE.multiply(scalar);
		return {
			head,
			prefix,
			scalar,
			point,
			pointBytes: point.toBytes()
		};
	}
	/** Calculates EdDSA pub key. RFC8032 5.1.5. */
	function getPublicKey(secretKey) {
		return getExtendedPublicKey(secretKey).pointBytes;
	}
	function hashDomainToScalar(context = Uint8Array.of(), ...msgs) {
		const msg = concatBytes(...msgs);
		return modN_LE(hash(domain(msg, abytes(context, void 0, "context"), !!prehash)));
	}
	/** Signs message with secret key. RFC8032 5.1.6 */
	function sign(msg, secretKey, options = {}) {
		validateObject(options, {}, {}, "options");
		msg = copyBytes(abytes(msg, void 0, "message"));
		if (prehash) msg = prehash(msg);
		const { prefix, scalar, pointBytes } = getExtendedPublicKey(secretKey);
		const r = hashDomainToScalar(options.context, prefix, msg);
		const R = BASE.multiply(r).toBytes();
		const k = hashDomainToScalar(options.context, R, pointBytes, msg);
		const s = Fn.create(r + k * scalar);
		if (!Fn.isValid(s)) throw new Error("sign failed: invalid s");
		const rs = concatBytes(R, Fn.toBytes(s));
		return abytes(rs, lengths.signature, "result");
	}
	const verifyOpts = { zip215: opts.zip215 };
	/**
	* Verifies EdDSA signature against message and public key. RFC 8032 §§5.1.7 and 5.2.7.
	* A cofactored verification equation is checked.
	*/
	function verify(sig, msg, publicKey, options = verifyOpts) {
		validateObject(options);
		const { context } = options;
		const zip215 = options.zip215 === void 0 ? !!verifyOpts.zip215 : options.zip215;
		const len = lengths.signature;
		sig = abytes(sig, len, "signature");
		msg = abytes(msg, void 0, "message");
		publicKey = abytes(publicKey, lengths.publicKey, "publicKey");
		if (zip215 !== void 0) abool(zip215, "zip215");
		if (prehash) msg = prehash(msg);
		const mid = len / 2;
		const r = sig.subarray(0, mid);
		const s = bytesToNumberLE(sig.subarray(mid, len));
		let A, R, SB;
		try {
			A = Point.fromBytes(publicKey, zip215);
			R = Point.fromBytes(r, zip215);
			SB = BASE.multiplyUnsafe(s);
		} catch (error) {
			return false;
		}
		if (!zip215 && A.isSmallOrder()) return false;
		const k = hashDomainToScalar(context, r, publicKey, msg);
		return R.add(A.multiplyUnsafe(k)).subtract(SB).clearCofactor().is0();
	}
	const _size = Fp.BYTES;
	const lengths = {
		secretKey: _size,
		publicKey: _size,
		signature: 2 * _size,
		seed: _size
	};
	function randomSecretKey(seed) {
		seed = seed === void 0 ? randomBytes$5(lengths.seed) : seed;
		return abytes(seed, lengths.seed, "seed");
	}
	function isValidSecretKey(key) {
		return isBytes(key) && key.length === lengths.secretKey;
	}
	function isValidPublicKey(key, zip215) {
		try {
			return !!Point.fromBytes(key, zip215 === void 0 ? verifyOpts.zip215 : zip215);
		} catch (error) {
			return false;
		}
	}
	const utils = {
		getExtendedPublicKey,
		randomSecretKey,
		isValidSecretKey,
		isValidPublicKey,
		/** Converts an Edwards public key to a companion Montgomery public key. */
		toMontgomery(publicKey) {
			if (toMontgomery === void 0) throw new Error("Montgomery conversion is not supported for this curve");
			return toMontgomery(Point.fromBytes(publicKey));
		},
		toMontgomerySecret(secretKey) {
			if (toMontgomerySecret === void 0) throw new Error("Montgomery conversion is not supported for this curve");
			return toMontgomerySecret(secretKey);
		}
	};
	Object.freeze(lengths);
	Object.freeze(utils);
	return Object.freeze({
		keygen: createKeygen(randomSecretKey, getPublicKey),
		getPublicKey,
		sign,
		verify,
		utils,
		Point,
		lengths
	});
}
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/ed25519.js
/**
* ed25519 Twisted Edwards curve with following addons:
* - X25519 ECDH
* - Ristretto cofactor elimination
* - Elligator hash-to-group / point indistinguishability
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const _1n$1 = /* @__PURE__ */ BigInt(1);
const _2n$1 = /* @__PURE__ */ BigInt(2);
const _5n = /* @__PURE__ */ BigInt(5);
const _8n = /* @__PURE__ */ BigInt(8);
const ed25519_CURVE_p = /* @__PURE__ */ BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
const ed25519_CURVE = /* @__PURE__ */ (() => ({
	p: ed25519_CURVE_p,
	n: BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed"),
	h: _8n,
	a: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec"),
	d: BigInt("0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3"),
	Gx: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
	Gy: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658")
}))();
function ed25519_pow_2_252_3(x) {
	const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
	const P = ed25519_CURVE_p;
	const b2 = x * x % P * x % P;
	const b5 = pow2(pow2(b2, _2n$1, P) * b2 % P, _1n$1, P) * x % P;
	const b10 = pow2(b5, _5n, P) * b5 % P;
	const b20 = pow2(b10, _10n, P) * b10 % P;
	const b40 = pow2(b20, _20n, P) * b20 % P;
	const b80 = pow2(b40, _40n, P) * b40 % P;
	return {
		pow_p_5_8: pow2(pow2(pow2(pow2(b80, _80n, P) * b80 % P, _80n, P) * b80 % P, _10n, P) * b10 % P, _2n$1, P) * x % P,
		b2
	};
}
function adjustScalarBytes(bytes) {
	bytes[0] &= 248;
	bytes[31] &= 127;
	bytes[31] |= 64;
	return bytes;
}
const ED25519_SQRT_M1 = /* @__PURE__ */ BigInt("19681161376707505956807079304988542015446066515923890162744021073123829784752");
function uvRatio(u, v) {
	const P = ed25519_CURVE_p;
	const v3 = mod(v * v * v, P);
	const pow = ed25519_pow_2_252_3(u * mod(v3 * v3 * v, P)).pow_p_5_8;
	let x = mod(u * v3 * pow, P);
	const vx2 = mod(v * x * x, P);
	const root1 = x;
	const root2 = mod(x * ED25519_SQRT_M1, P);
	const useRoot1 = vx2 === u;
	const useRoot2 = vx2 === mod(-u, P);
	const noRoot = vx2 === mod(-u * ED25519_SQRT_M1, P);
	if (useRoot1) x = root1;
	if (useRoot2 || noRoot) x = root2;
	if (isNegativeLE(x, P)) x = mod(-x, P);
	return {
		isValid: useRoot1 || useRoot2,
		value: x
	};
}
const ed25519_Point = /* @__PURE__ */ edwards(ed25519_CURVE, { uvRatio });
const Fp = /* @__PURE__ */ (() => ed25519_Point.Fp)();
function toMontgomery(point) {
	const { y } = point;
	return Fp.toBytes(Fp.div(_1n$1 + y, _1n$1 - y));
}
function toMontgomerySecret(secretKey) {
	const size = ed25519_Point.Fp.BYTES;
	abytes$1(secretKey, size);
	return adjustScalarBytes(sha512(secretKey.subarray(0, size))).subarray(0, size);
}
function ed(opts) {
	return eddsa(ed25519_Point, sha512, Object.assign({
		adjustScalarBytes,
		toMontgomery,
		toMontgomerySecret,
		zip215: true
	}, opts));
}
/**
* ed25519 curve with EdDSA signatures.
* Seeded `keygen(seed)` / `utils.randomSecretKey(seed)` reuse the provided
* 32-byte seed buffer instead of copying it.
* @example
* Generate one Ed25519 keypair, sign a message, and verify it.
*
* ```js
* import { ed25519 } from '@noble/curves/ed25519.js';
* const { secretKey, publicKey } = ed25519.keygen();
* // const publicKey = ed25519.getPublicKey(secretKey);
* const msg = new TextEncoder().encode('hello noble');
* const sig = ed25519.sign(msg, secretKey);
* const isValid = ed25519.verify(sig, msg, publicKey); // ZIP215
* // RFC8032 / FIPS 186-5
* const isValid2 = ed25519.verify(sig, msg, publicKey, { zip215: false });
* ```
*/
const ed25519 = /* @__PURE__ */ ed({});
// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/hmac.js
/**
* HMAC: RFC2104 message authentication code.
* @module
*/
/**
* Internal class for HMAC.
* Accepts any byte key, although RFC 2104 §3 recommends keys at least
* `HashLen` bytes long.
*/
var _HMAC = class {
	oHash;
	iHash;
	blockLen;
	outputLen;
	canXOF = false;
	finished = false;
	destroyed = false;
	constructor(hash, key) {
		ahash(hash);
		abytes$1(key, void 0, "key");
		this.iHash = hash.create();
		if (typeof this.iHash.update !== "function") throw new Error("expected Hash instance");
		this.blockLen = this.iHash.blockLen;
		this.outputLen = this.iHash.outputLen;
		const blockLen = this.blockLen;
		const pad = new Uint8Array(blockLen);
		pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
		for (let i = 0; i < pad.length; i++) pad[i] ^= 54;
		this.iHash.update(pad);
		this.oHash = hash.create();
		for (let i = 0; i < pad.length; i++) pad[i] ^= 106;
		this.oHash.update(pad);
		clean(pad);
	}
	update(buf) {
		aexists(this);
		this.iHash.update(buf);
		return this;
	}
	digestInto(out) {
		aexists(this);
		aoutput(out, this);
		this.finished = true;
		const buf = out.subarray(0, this.outputLen);
		this.iHash.digestInto(buf);
		this.oHash.update(buf);
		this.oHash.digestInto(buf);
		this.destroy();
	}
	digest() {
		const out = new Uint8Array(this.oHash.outputLen);
		this.digestInto(out);
		return out;
	}
	_cloneInto(to) {
		to ||= Object.create(Object.getPrototypeOf(this), {});
		const { oHash, iHash, finished, destroyed, blockLen, outputLen, canXOF } = this;
		to = to;
		to.finished = finished;
		to.destroyed = destroyed;
		to.blockLen = blockLen;
		to.outputLen = outputLen;
		to.canXOF = canXOF;
		to.oHash = oHash._cloneInto(to.oHash);
		to.iHash = iHash._cloneInto(to.iHash);
		return to;
	}
	clone() {
		return this._cloneInto();
	}
	destroy() {
		this.destroyed = true;
		this.oHash.destroy();
		this.iHash.destroy();
	}
};
const hmac = /* @__PURE__ */ (() => {
	const hmac_ = ((hash, key, message) => new _HMAC(hash, key).update(message).digest());
	hmac_.create = (hash, key) => new _HMAC(hash, key);
	return hmac_;
})();
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/der.js
/**
* ASN.1 DER (Distinguished Encoding Rules) helpers for ECDSA signatures.
* Only implements the tiny subset needed for `SEQUENCE(INTEGER r, INTEGER s)`.
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const _0n$1 = /* @__PURE__ */ BigInt(0);
/**
* @param m - Error message.
* @example
* Throw a DER-specific error when signature parsing encounters invalid bytes.
*
* ```ts
* new DERErr('bad der');
* ```
*/
var DERErr = class extends Error {
	constructor(m = "") {
		super(m);
	}
};
const _DER = {
	Err: DERErr,
	_tlv: {
		encode: (tag, data) => {
			const { Err: E } = _DER;
			asafenumber(tag, "tag");
			if (tag < 0 || tag > 255) throw new E("tlv.encode: wrong tag");
			astring(data, "data");
			if (data.length & 1) throw new E("tlv.encode: unpadded data");
			const dataLen = data.length / 2;
			const len = numberToHexUnpadded(dataLen);
			if (len.length / 2 & 128) throw new E("tlv.encode: long form length too big");
			const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
			return numberToHexUnpadded(tag) + lenLen + len + data;
		},
		decode(tag, data) {
			const { Err: E } = _DER;
			data = abytes(data, void 0, "DER data");
			let pos = 0;
			if (tag < 0 || tag > 255) throw new E("tlv.decode: wrong tag");
			if (data.length < 2 || data[pos++] !== tag) throw new E("tlv.decode: wrong tlv");
			const first = data[pos++];
			const isLong = !!(first & 128);
			let length = 0;
			if (!isLong) length = first;
			else {
				const lenLen = first & 127;
				if (!lenLen) throw new E("tlv.decode(long): indefinite length not supported");
				if (lenLen > 4) throw new E("tlv.decode(long): byte length is too big");
				const lengthBytes = data.subarray(pos, pos + lenLen);
				if (lengthBytes.length !== lenLen) throw new E("tlv.decode: length bytes not complete");
				if (lengthBytes[0] === 0) throw new E("tlv.decode(long): zero leftmost byte");
				for (const b of lengthBytes) length = length << 8 | b;
				pos += lenLen;
				if (length < 128) throw new E("tlv.decode(long): not minimal encoding");
			}
			const v = data.subarray(pos, pos + length);
			if (v.length !== length) throw new E("tlv.decode: wrong value length");
			return {
				v,
				l: data.subarray(pos + length)
			};
		}
	},
	_int: {
		encode(num) {
			const { Err: E } = _DER;
			abignumber(num);
			if (num < _0n$1) throw new E("integer: negative integers are not allowed");
			let hex = numberToHexUnpadded(num);
			if (Number.parseInt(hex[0], 16) & 8) hex = "00" + hex;
			if (hex.length & 1) throw new E("unexpected DER parsing assertion: unpadded hex");
			return hex;
		},
		decode(data) {
			const { Err: E } = _DER;
			if (data.length < 1) throw new E("invalid signature integer: empty");
			if (data[0] & 128) throw new E("invalid signature integer: negative");
			if (data.length > 1 && data[0] === 0 && !(data[1] & 128)) throw new E("invalid signature integer: unnecessary leading zero");
			return bytesToNumberBE(data);
		}
	},
	toSig(bytes, maxScalarBytes) {
		const { Err: E, _int: int, _tlv: tlv } = _DER;
		if (maxScalarBytes !== void 0) {
			asafenumber(maxScalarBytes, "maxScalarBytes");
			if (maxScalarBytes < 1) throw new E("invalid signature: maxScalarBytes must be positive");
		}
		const data = abytes(bytes, void 0, "signature");
		const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
		if (seqLeftBytes.length) throw new E("invalid signature: left bytes after parsing");
		const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
		const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
		if (sLeftBytes.length) throw new E("invalid signature: left bytes after parsing");
		if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes)) throw new E("invalid signature: integer too large");
		return {
			r: int.decode(rBytes),
			s: int.decode(sBytes)
		};
	},
	hexFromSig(sig) {
		const { _tlv: tlv, _int: int } = _DER;
		validateObject(sig, {
			r: "bigint",
			s: "bigint"
		}, {}, "sig");
		const seq = tlv.encode(2, int.encode(sig.r)) + tlv.encode(2, int.encode(sig.s));
		return tlv.encode(48, seq);
	}
};
/**
* ASN.1 DER encoding utilities. ASN is very complex & fragile. Format:
*
*     [0x30 (SEQUENCE), bytelength, 0x02 (INTEGER), intLength, R, 0x02 (INTEGER), intLength, S]
*
* Docs: {@link https://letsencrypt.org/docs/a-warm-welcome-to-asn1-and-der/ | Let's Encrypt ASN.1 guide} and
* {@link https://luca.ntop.org/Teaching/Appunti/asn1.html | Luca Deri's ASN.1 notes}.
* @example
* ASN.1 DER encoding utilities.
*
* ```ts
* const der = DER.hexFromSig({ r: 1n, s: 2n });
* ```
*/
const DER = /* @__PURE__ */ (() => {
	Object.freeze(_DER._tlv);
	Object.freeze(_DER._int);
	return Object.freeze(_DER);
})();
// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/weierstrass.js
/**
* Short Weierstrass curve methods. The formula is: y² = x³ + ax + b.
*
* ### Design rationale for types
*
* * Interaction between classes from different curves should fail:
*   `k256.Point.BASE.add(p256.Point.BASE)`
* * For this purpose we want to use `instanceof` operator, which is fast and works during runtime
* * Different calls of `curve()` would return different classes -
*   `curve(params) !== curve(params)`: if somebody decided to monkey-patch their curve,
*   it won't affect others
*
* TypeScript can't infer types for classes created inside a function. Classes is one instance
* of nominative types in TypeScript and interfaces only check for shape, so it's hard to create
* unique type for every function call.
*
* We can use generic types via some param, like curve opts, but that would:
*     1. Enable interaction between `curve(params)` and `curve(params)` (curves of same params)
*     which is hard to debug.
*     2. Params can be generic and we can't enforce them to be constant value:
*     if somebody creates curve from non-constant params,
*     it would be allowed to interact with other curves with non-constant params
*
* @todo https://www.typescriptlang.org/docs/handbook/release-notes/typescript-2-7.html#unique-symbol
* @module
*/
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
const divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n) / den;
/** Splits scalar for GLV endomorphism. */
function _splitEndoScalar(k, basis, n) {
	aInRange("scalar", k, _0n, n);
	const [[a1, b1], [a2, b2]] = basis;
	const c1 = divNearest(b2 * k, n);
	const c2 = divNearest(-b1 * k, n);
	let k1 = k - c1 * a1 - c2 * a2;
	let k2 = -c1 * b1 - c2 * b2;
	const k1neg = k1 < _0n;
	const k2neg = k2 < _0n;
	if (k1neg) k1 = -k1;
	if (k2neg) k2 = -k2;
	const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n;
	if (k1 < _0n || k1 >= MAX_NUM || k2 < _0n || k2 >= MAX_NUM) throw new Error("splitScalar (endomorphism): failed for k");
	return {
		k1neg,
		k1,
		k2neg,
		k2
	};
}
function validateSigFormat(format) {
	if (![
		"compact",
		"recovered",
		"der"
	].includes(format)) throw new Error("Signature format must be \"compact\", \"recovered\", or \"der\"");
	return format;
}
function validateSigOpts(opts, def) {
	validateObject(opts);
	const optsn = {};
	for (let optName of Object.keys(def)) optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
	abool(optsn.lowS, "lowS");
	abool(optsn.prehash, "prehash");
	if (optsn.format !== void 0) validateSigFormat(optsn.format);
	return optsn;
}
const _0n = /* @__PURE__ */ BigInt(0);
const _1n = /* @__PURE__ */ BigInt(1);
const _2n = /* @__PURE__ */ BigInt(2);
const _3n = /* @__PURE__ */ BigInt(3);
const _4n = /* @__PURE__ */ BigInt(4);
/**
* Creates weierstrass Point constructor, based on specified curve options.
*
* See {@link WeierstrassOpts}.
* @param params - Curve parameters. See {@link WeierstrassOpts}.
* @param extraOpts - Optional helpers and overrides. See {@link WeierstrassExtraOpts}.
* @returns Weierstrass point constructor.
* @throws If the curve parameters, overrides, or point codecs are invalid. {@link Error}
*
* @example
* Construct a point type from explicit Weierstrass curve parameters.
*
* ```js
* const opts = {
*   p: 0xfffffffffffffffffffffffffffffffeffffac73n,
*   n: 0x100000000000000000001b8fa16dfab9aca16b6b3n,
*   h: 1n,
*   a: 0n,
*   b: 7n,
*   Gx: 0x3b4c382ce37aa192a4019e763036f4f5dd4d7ebbn,
*   Gy: 0x938cf935318fdced6bc28286531733c3f03c4feen,
* };
* const secp160k1_Point = weierstrass(opts);
* ```
*/
function weierstrass(params, extraOpts = {}) {
	const validated = createCurveFields("weierstrass", params, extraOpts);
	const Fp = validated.Fp;
	const Fn = validated.Fn;
	let CURVE = validated.CURVE;
	const { h: cofactor, n: CURVE_ORDER } = CURVE;
	validateObject(extraOpts, {}, {
		allowInfinityPoint: "boolean",
		clearCofactor: "function",
		isTorsionFree: "function",
		fromBytes: "function",
		toBytes: "function",
		endo: "object",
		randomBytes: "function"
	});
	const { endo: endoOpts, allowInfinityPoint, clearCofactor, isTorsionFree, fromBytes, toBytes } = extraOpts;
	const randomBytes$2 = extraOpts.randomBytes === void 0 ? randomBytes : extraOpts.randomBytes;
	if (endoOpts) {
		if (!Fp.is0(CURVE.a) || typeof endoOpts.beta !== "bigint" || !Array.isArray(endoOpts.basises)) throw new Error("invalid endo: expected \"beta\": bigint and \"basises\": array");
	}
	const endo = endoOpts ? {
		beta: endoOpts.beta,
		basises: endoOpts.basises.map((basis) => [...basis])
	} : void 0;
	const lengths = getWLengths(Fp, Fn);
	function assertCompressionIsSupported() {
		if (!Fp.isOdd) throw new Error("compression is not supported: Field does not have .isOdd()");
	}
	function pointToBytes(_c, point, isCompressed) {
		if (point.is0()) {
			if (!allowInfinityPoint) throw new Error("bad point: ZERO");
			return Uint8Array.of(0);
		}
		const { x, y } = point.toAffine();
		const bx = Fp.toBytes(x);
		abool(isCompressed, "isCompressed");
		if (isCompressed) {
			assertCompressionIsSupported();
			const hasEvenY = !Fp.isOdd(y);
			return concatBytes(pprefix(hasEvenY), bx);
		} else return concatBytes(Uint8Array.of(4), bx, Fp.toBytes(y));
	}
	function pointFromBytes(bytes) {
		abytes(bytes, void 0, "Point");
		const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
		const length = bytes.length;
		const head = bytes[0];
		const tail = bytes.subarray(1);
		if (allowInfinityPoint && length === 1 && head === 0) return {
			x: Fp.ZERO,
			y: Fp.ZERO
		};
		if (length === comp && (head === 2 || head === 3)) {
			const x = Fp.fromBytes(tail);
			if (!Fp.isValid(x)) throw new Error("bad point: is not on curve, wrong x");
			const y2 = weierstrassEquation(x);
			let y;
			try {
				y = Fp.sqrt(y2);
			} catch (sqrtError) {
				const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
				throw new Error("bad point: is not on curve, sqrt error" + err);
			}
			assertCompressionIsSupported();
			const evenY = Fp.isOdd(y);
			if ((head & 1) === 1 !== evenY) y = Fp.neg(y);
			return {
				x,
				y
			};
		} else if (length === uncomp && head === 4) {
			const L = Fp.BYTES;
			const x = Fp.fromBytes(tail.subarray(0, L));
			const y = Fp.fromBytes(tail.subarray(L, L * 2));
			if (!isValidXY(x, y)) throw new Error("bad point: is not on curve");
			return {
				x,
				y
			};
		} else throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
	}
	const encodePoint = toBytes === void 0 ? pointToBytes : toBytes;
	const decodePoint = fromBytes === void 0 ? pointFromBytes : fromBytes;
	const b3 = Fp.mul(CURVE.b, _3n);
	const mulA = Fp.is0(CURVE.a) ? (_) => Fp.ZERO : (x) => Fp.mul(CURVE.a, x);
	function weierstrassEquation(x) {
		const x2 = Fp.sqr(x);
		const x3 = Fp.mul(x2, x);
		return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
	}
	/** Checks whether equation holds for given x, y: y² == x³ + ax + b */
	function isValidXY(x, y) {
		const left = Fp.sqr(y);
		const right = weierstrassEquation(x);
		return Fp.eql(left, right);
	}
	if (!isValidXY(CURVE.Gx, CURVE.Gy)) throw new Error("bad curve params: generator point");
	const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n), _4n);
	const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
	if (Fp.is0(Fp.add(_4a3, _27b2))) throw new Error("bad curve params: a or b");
	/** Asserts coordinate is valid: 0 <= n < Fp.ORDER. */
	function acoord(title, n, banZero = false) {
		if (!Fp.isValid(n) || banZero && Fp.is0(n)) throw new Error(`bad point coordinate ${title}`);
		return typeof n === "object" && n !== null ? Fp.create(n) : n;
	}
	function aprjpoint(other) {
		if (!(other instanceof Point)) throw new Error("Weierstrass Point expected");
	}
	function splitEndoScalarN(k) {
		if (!endo || !endo.basises) throw new Error("no endo");
		return _splitEndoScalar(k, endo.basises, Fn.ORDER);
	}
	/**
	* Appends a (point, scalar) pair to the inputs of a vartime wNAF walk
	* ({@link mulAddUnsafe}). With GLV endomorphism the scalar is split into two half-width
	* pairs against P and ψ(P) = (β⋅x, y), halving the walk's shared doubling chain;
	* split signs fold into the points.
	*/
	function pushWnafPair(points, scalars, p, k) {
		if (!Fn.isValid(k)) throw new RangeError("invalid scalar: out of range");
		if (endo) {
			const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
			const psi = new Point(Fp.mul(p.X, endo.beta), p.Y, p.Z);
			points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
			scalars.push(k1, k2);
		} else {
			points.push(p);
			scalars.push(k);
		}
	}
	const validityCache = /* @__PURE__ */ new WeakSet();
	/**
	* Projective Point works in 3d / projective (homogeneous) coordinates:(X, Y, Z) ∋ (x=X/Z, y=Y/Z).
	* Default Point works in 2d / affine coordinates: (x, y).
	* We're doing calculations in projective, because its operations don't require costly inversion.
	*/
	class Point {
		static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
		static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
		static Fp = Fp;
		static Fn = Fn;
		X;
		Y;
		Z;
		/** Does NOT validate if the point is valid. Use `.assertValidity()`. */
		constructor(X, Y, Z) {
			this.X = acoord("x", X);
			this.Y = acoord("y", Y, true);
			this.Z = acoord("z", Z);
			Object.freeze(this);
		}
		static CURVE() {
			return CURVE;
		}
		/** Does NOT validate if the point is valid. Use `.assertValidity()`. */
		static fromAffine(p) {
			const { x, y } = p || {};
			if (!p || !Fp.isValid(x) || !Fp.isValid(y)) throw new Error("invalid affine point");
			if (p instanceof Point) throw new Error("projective point not allowed");
			if (Fp.is0(x) && Fp.is0(y)) return Point.ZERO;
			return new Point(x, y, Fp.ONE);
		}
		static fromBytes(bytes) {
			const P = Point.fromAffine(decodePoint(abytes(bytes, void 0, "point")));
			P.assertValidity();
			return P;
		}
		static fromHex(hex) {
			return Point.fromBytes(hexToBytes(hex));
		}
		get x() {
			return this.toAffine().x;
		}
		get y() {
			return this.toAffine().y;
		}
		/**
		* @param isLazy - true will defer table computation until the first multiplication
		*/
		precompute(windowSize = 6, isLazy = true) {
			wnaf.setWindowSize(this, windowSize);
			if (!isLazy) this.multiply(_3n);
			return this;
		}
		/** A point on curve is valid if it conforms to equation. */
		assertValidity() {
			const p = this;
			if (p.is0()) {
				if (allowInfinityPoint && Fp.is0(p.X) && Fp.eql(p.Y, Fp.ONE) && Fp.is0(p.Z)) return;
				throw new Error("bad point: ZERO");
			}
			if (validityCache.has(p)) return;
			const { x, y } = p.toAffine();
			if (!Fp.isValid(x) || !Fp.isValid(y)) throw new Error("bad point: x or y not field elements");
			if (!isValidXY(x, y)) throw new Error("bad point: equation left != right");
			if (!p.isTorsionFree()) throw new Error("bad point: not in prime-order subgroup");
			validityCache.add(p);
		}
		hasEvenY() {
			const { y } = this.toAffine();
			if (!Fp.isOdd) throw new Error("Field doesn't support isOdd");
			return !Fp.isOdd(y);
		}
		/** Compare one point to another. */
		equals(other) {
			aprjpoint(other);
			const { X: X1, Y: Y1, Z: Z1 } = this;
			const { X: X2, Y: Y2, Z: Z2 } = other;
			const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
			const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
			return U1 && U2;
		}
		/** Flips point to one corresponding to (x, -y) in Affine coordinates. */
		negate() {
			return new Point(this.X, Fp.neg(this.Y), this.Z);
		}
		double() {
			const { X: X1, Y: Y1, Z: Z1 } = this;
			let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
			let t0 = Fp.mul(X1, X1);
			let t1 = Fp.mul(Y1, Y1);
			let t2 = Fp.mul(Z1, Z1);
			let t3 = Fp.mul(X1, Y1);
			t3 = Fp.add(t3, t3);
			Z3 = Fp.mul(X1, Z1);
			Z3 = Fp.add(Z3, Z3);
			X3 = mulA(Z3);
			Y3 = Fp.mul(b3, t2);
			Y3 = Fp.add(X3, Y3);
			X3 = Fp.sub(t1, Y3);
			Y3 = Fp.add(t1, Y3);
			Y3 = Fp.mul(X3, Y3);
			X3 = Fp.mul(t3, X3);
			Z3 = Fp.mul(b3, Z3);
			t2 = mulA(t2);
			t3 = Fp.sub(t0, t2);
			t3 = mulA(t3);
			t3 = Fp.add(t3, Z3);
			Z3 = Fp.add(t0, t0);
			t0 = Fp.add(Z3, t0);
			t0 = Fp.add(t0, t2);
			t0 = Fp.mul(t0, t3);
			Y3 = Fp.add(Y3, t0);
			t2 = Fp.mul(Y1, Z1);
			t2 = Fp.add(t2, t2);
			t0 = Fp.mul(t2, t3);
			X3 = Fp.sub(X3, t0);
			Z3 = Fp.mul(t2, t1);
			Z3 = Fp.add(Z3, Z3);
			Z3 = Fp.add(Z3, Z3);
			return new Point(X3, Y3, Z3);
		}
		add(other) {
			aprjpoint(other);
			const { X: X1, Y: Y1, Z: Z1 } = this;
			const { X: X2, Y: Y2, Z: Z2 } = other;
			let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
			let t0 = Fp.mul(X1, X2);
			let t1 = Fp.mul(Y1, Y2);
			let t2 = Fp.mul(Z1, Z2);
			let t3 = Fp.add(X1, Y1);
			let t4 = Fp.add(X2, Y2);
			t3 = Fp.mul(t3, t4);
			t4 = Fp.add(t0, t1);
			t3 = Fp.sub(t3, t4);
			t4 = Fp.add(X1, Z1);
			let t5 = Fp.add(X2, Z2);
			t4 = Fp.mul(t4, t5);
			t5 = Fp.add(t0, t2);
			t4 = Fp.sub(t4, t5);
			t5 = Fp.add(Y1, Z1);
			X3 = Fp.add(Y2, Z2);
			t5 = Fp.mul(t5, X3);
			X3 = Fp.add(t1, t2);
			t5 = Fp.sub(t5, X3);
			Z3 = mulA(t4);
			X3 = Fp.mul(b3, t2);
			Z3 = Fp.add(X3, Z3);
			X3 = Fp.sub(t1, Z3);
			Z3 = Fp.add(t1, Z3);
			Y3 = Fp.mul(X3, Z3);
			t1 = Fp.add(t0, t0);
			t1 = Fp.add(t1, t0);
			t2 = mulA(t2);
			t4 = Fp.mul(b3, t4);
			t1 = Fp.add(t1, t2);
			t2 = Fp.sub(t0, t2);
			t2 = mulA(t2);
			t4 = Fp.add(t4, t2);
			t0 = Fp.mul(t1, t4);
			Y3 = Fp.add(Y3, t0);
			t0 = Fp.mul(t5, t4);
			X3 = Fp.mul(t3, X3);
			X3 = Fp.sub(X3, t0);
			t0 = Fp.mul(t3, t1);
			Z3 = Fp.mul(t5, Z3);
			Z3 = Fp.add(Z3, t0);
			return new Point(X3, Y3, Z3);
		}
		subtract(other) {
			aprjpoint(other);
			return this.add(other.negate());
		}
		is0() {
			return this.equals(Point.ZERO);
		}
		/**
		* Constant time multiplication.
		* Uses precomputed tables (signed fixed-window wNAF) when available.
		* Uses scalar blinding and avoids endomorphism splitting in the secret-scalar path.
		* @param scalar - by which the point would be multiplied
		* @returns New point
		*/
		multiply(scalar) {
			if (!Fn.isValidNot0(scalar)) throw new RangeError("invalid scalar: out of range");
			const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
			return normalize([p, f])[0];
		}
		/**
		* Non-constant-time multiplication. Uses width-4 wNAF with GLV endomorphism splitting
		* when available (two half-width scalars sharing one halved doubling chain).
		* It's faster, but should only be used when you don't care about
		* an exposed secret key e.g. sig verification, which works over *public* keys.
		*/
		multiplyUnsafe(scalar) {
			const p = this;
			const sc = scalar;
			if (!Fn.isValid(sc)) throw new RangeError("invalid scalar: out of range");
			if (sc === _0n || p.is0()) return Point.ZERO;
			if (sc === _1n) return p;
			if (wnaf.hasWindowSize(this)) return wnaf.mulUnsafe(p, sc, normalize);
			const points = [];
			const scalars = [];
			pushWnafPair(points, scalars, p, sc);
			return mulAddUnsafe(Point, points, scalars);
		}
		/**
		* Non-constant-time double-scalar multiplication `a⋅this + b⋅other` (Strauss–Shamir).
		* Both walks share one doubling chain via {@link mulAddUnsafe}, and GLV endomorphism
		* (when available) halves the chain again by splitting each scalar into two half-width
		* parts. Used by ECDSA verification and public-key recovery for `R = u1⋅G + u2⋅P`.
		* Only for public scalars.
		*/
		mulAddUnsafe(a, other, b) {
			aprjpoint(other);
			const points = [];
			const scalars = [];
			pushWnafPair(points, scalars, this, a);
			pushWnafPair(points, scalars, other, b);
			return mulAddUnsafe(Point, points, scalars);
		}
		/**
		* Converts Projective point to affine (x, y) coordinates.
		* (X, Y, Z) ∋ (x=X/Z, y=Y/Z).
		* @param invertedZ - Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
		*/
		toAffine(invertedZ) {
			const p = this;
			let iz = invertedZ;
			if (iz != null && !Fp.isValid(iz)) throw new RangeError("\"invertedZ\" expected valid field element");
			const { X, Y, Z } = p;
			if (Fp.eql(Z, Fp.ONE)) return {
				x: X,
				y: Y
			};
			const is0 = p.is0();
			if (iz == null) iz = is0 ? Fp.ONE : Fp.inv(Z);
			const x = Fp.mul(X, iz);
			const y = Fp.mul(Y, iz);
			const zz = Fp.mul(Z, iz);
			if (is0) return {
				x: Fp.ZERO,
				y: Fp.ZERO
			};
			if (!Fp.eql(zz, Fp.ONE)) throw new Error("invZ was invalid");
			return {
				x,
				y
			};
		}
		/**
		* Checks whether Point is free of torsion elements (is in prime subgroup).
		* Always torsion-free for cofactor=1 curves.
		*/
		isTorsionFree() {
			if (cofactor === _1n) return true;
			if (isTorsionFree) return isTorsionFree(Point, this);
			return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
		}
		clearCofactor() {
			if (cofactor === _1n) return this;
			if (clearCofactor) return clearCofactor(Point, this);
			return this.multiplyUnsafe(cofactor);
		}
		isSmallOrder() {
			if (cofactor === _1n) return this.is0();
			return this.clearCofactor().is0();
		}
		toBytes(isCompressed = true) {
			abool(isCompressed, "isCompressed");
			this.assertValidity();
			return encodePoint(Point, this, isCompressed);
		}
		toHex(isCompressed = true) {
			return bytesToHex(this.toBytes(isCompressed));
		}
		toString() {
			return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
		}
	}
	const normalize = (points) => normalizeZ(Point, points);
	const wnaf = new ScalarMultiplier(Point, randomBytes$2);
	if (wnaf.bits >= 6) Point.BASE.precompute(6);
	Object.freeze(Point.prototype);
	Object.freeze(Point);
	return Point;
}
function pprefix(hasEvenY) {
	return Uint8Array.of(hasEvenY ? 2 : 3);
}
function getWLengths(Fp, Fn) {
	return {
		secretKey: Fn.BYTES,
		publicKey: 1 + Fp.BYTES,
		publicKeyUncompressed: 1 + 2 * Fp.BYTES,
		publicKeyHasPrefix: true,
		signature: 2 * Fn.BYTES
	};
}
/**
* Sometimes users only need getPublicKey, getSharedSecret, and secret key handling.
* This helper ensures no signature functionality is present. Less code, smaller bundle size.
* @param Point - Weierstrass point constructor.
* @param ecdhOpts - Optional randomness helpers:
*   - `randomBytes` (optional): Optional RNG override.
* @returns ECDH helper namespace.
* @example
* Sometimes users only need getPublicKey, getSharedSecret, and secret key handling.
*
* ```ts
* import { ecdh } from '@noble/curves/abstract/weierstrass.js';
* import { p256 } from '@noble/curves/nist.js';
* const dh = ecdh(p256.Point);
* const alice = dh.keygen();
* const shared = dh.getSharedSecret(alice.secretKey, alice.publicKey);
* ```
*/
function ecdh(Point, ecdhOpts = {}) {
	validatePointCons(Point);
	const { Fn } = Point;
	const randomBytes_ = ecdhOpts.randomBytes === void 0 ? randomBytes : ecdhOpts.randomBytes;
	const lengths = Object.assign(getWLengths(Point.Fp, Fn), { seed: Math.max(getMinHashLength(Fn.ORDER), 16) });
	function isValidSecretKey(secretKey) {
		try {
			const num = Fn.fromBytes(secretKey);
			return Fn.isValidNot0(num);
		} catch (error) {
			return false;
		}
	}
	function isValidPublicKey(publicKey, isCompressed) {
		const { publicKey: comp, publicKeyUncompressed } = lengths;
		try {
			const l = publicKey.length;
			if (isCompressed === true && l !== comp) return false;
			if (isCompressed === false && l !== publicKeyUncompressed) return false;
			return !Point.fromBytes(publicKey).is0();
		} catch (error) {
			return false;
		}
	}
	/**
	* Produces cryptographically secure secret key from random of size
	* (groupLen + ceil(groupLen / 2)) with modulo bias being negligible.
	*/
	function randomSecretKey(seed) {
		seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
		return mapHashToField(abytes(seed, lengths.seed, "seed"), Fn.ORDER);
	}
	/**
	* Computes public key for a secret key. Checks for validity of the secret key.
	* @param isCompressed - whether to return compact (default), or full key
	* @returns Public key, full when isCompressed=false; short when isCompressed=true
	*/
	function getPublicKey(secretKey, isCompressed = true) {
		return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
	}
	/**
	* Quick and dirty check for item being public key. Does not validate hex, or being on-curve.
	*/
	function isProbPub(item) {
		const { secretKey, publicKey, publicKeyUncompressed } = lengths;
		const allowedLengths = Fn._lengths;
		if (!isBytes(item)) return void 0;
		const l = abytes(item, void 0, "key").length;
		const isPub = l === publicKey || l === publicKeyUncompressed;
		const isSec = l === secretKey || !!allowedLengths?.includes(l);
		if (isPub && isSec) return void 0;
		return isPub;
	}
	/**
	* ECDH (Elliptic Curve Diffie Hellman).
	* Computes encoded shared point from secret key A and public key B.
	* Checks: 1) secret key validity 2) shared key is on-curve.
	* Does NOT hash the result or expose the SEC 1 x-coordinate-only `z`.
	* Returns the encoded shared point on purpose: callers that need `x_P`
	* can derive it from the encoded point, but `x_P` alone cannot recover the
	* point/parity back.
	* This helper only exposes the fully validated public-key path, not cofactor DH.
	* @param isCompressed - whether to return compact (default), or full key
	* @returns shared point encoding
	*/
	function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
		if (isProbPub(secretKeyA) === true) throw new Error("first arg must be private key");
		if (isProbPub(publicKeyB) === false) throw new Error("second arg must be public key");
		const s = Fn.fromBytes(secretKeyA);
		const b = Point.fromBytes(publicKeyB);
		if (b.is0()) throw new Error("invalid public key: point at infinity");
		return b.multiply(s).toBytes(isCompressed);
	}
	const utils = {
		isValidSecretKey,
		isValidPublicKey,
		randomSecretKey
	};
	const keygen = createKeygen(randomSecretKey, getPublicKey);
	Object.freeze(utils);
	Object.freeze(lengths);
	return Object.freeze({
		getPublicKey,
		getSharedSecret,
		keygen,
		Point,
		utils,
		lengths
	});
}
/**
* Creates ECDSA signing interface for given elliptic curve `Point` and `hash` function.
*
* @param Point - created using {@link weierstrass} function
* @param hash - used for 1) message prehash-ing 2) k generation in `sign`, using hmac_drbg(hash)
* @param ecdsaOpts - rarely needed, see {@link ECDSAOpts}:
*   - `lowS`: Default low-S policy.
*   - `hmac`: HMAC implementation used by RFC6979 DRBG.
*   - `randomBytes`: Optional RNG override.
*   - `bits2int`: Optional hash-to-int conversion override.
*   - `bits2int_modN`: Optional hash-to-int-mod-n conversion override.
*
* @returns ECDSA helper namespace.
* @example
* Create an ECDSA signer/verifier bundle for one curve implementation.
*
* ```ts
* import { ecdsa } from '@noble/curves/abstract/weierstrass.js';
* import { p256 } from '@noble/curves/nist.js';
* import { sha256 } from '@noble/hashes/sha2.js';
* const p256ecdsa = ecdsa(p256.Point, sha256);
* const { secretKey, publicKey } = p256ecdsa.keygen();
* const msg = new TextEncoder().encode('hello noble');
* const sig = p256ecdsa.sign(msg, secretKey);
* const isValid = p256ecdsa.verify(sig, msg, publicKey);
* ```
*/
function ecdsa(Point, hash, ecdsaOpts = {}) {
	validatePointCons(Point);
	const hash_ = hash;
	ahash(hash_);
	validateObject(ecdsaOpts, {}, {
		hmac: "function",
		lowS: "boolean",
		randomBytes: "function",
		bits2int: "function",
		bits2int_modN: "function"
	});
	const opts = Object.assign({}, ecdsaOpts);
	const randomBytes$3 = opts.randomBytes === void 0 ? randomBytes : opts.randomBytes;
	const hmac$1 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
	const { Fp, Fn } = Point;
	const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
	const blindLength = getMinHashLength(CURVE_ORDER);
	const csprng = probeRandomBytes(randomBytes$3, blindLength);
	const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
	const defaultSigOpts = {
		prehash: true,
		lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
		format: "compact",
		extraEntropy: false
	};
	const hasLargeRecoveryLifts = CURVE_ORDER * _2n + _1n < Fp.ORDER;
	function isBiggerThanHalfOrder(number) {
		return number > CURVE_ORDER >> _1n;
	}
	function validateRS(title, num) {
		if (!Fn.isValidNot0(num)) throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
		return num;
	}
	function assertFieldSignIsSupported() {
		if (!Fp.isOdd) throw new Error("Field doesn't support isOdd");
	}
	function getRecoveryBit(x, y, r) {
		assertFieldSignIsSupported();
		return (x === r ? 0 : 2) | Number(Fp.isOdd(y));
	}
	function assertRecoverableCurve() {
		if (hasLargeRecoveryLifts) throw new Error("\"recovered\" sig type is not supported for cofactor >2 curves");
	}
	function validateSigLength(bytes, format) {
		validateSigFormat(format);
		const size = lengths.signature;
		const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
		return abytes(bytes, sizer);
	}
	/**
	* ECDSA signature with its (r, s) properties. Supports compact, recovered & DER representations.
	*/
	class Signature {
		r;
		s;
		recovery;
		constructor(r, s, recovery) {
			this.r = validateRS("r", r);
			this.s = validateRS("s", s);
			if (recovery != null) {
				assertRecoverableCurve();
				if (![
					0,
					1,
					2,
					3
				].includes(recovery)) throw new Error("invalid recovery id");
				this.recovery = recovery;
			}
			Object.freeze(this);
		}
		static fromBytes(bytes, format = defaultSigOpts.format) {
			validateSigLength(bytes, format);
			let recid;
			if (format === "der") {
				if (bytes.length > 2 * Fn.BYTES + 16) throw new DER.Err("invalid signature: DER signature too long");
				const { r, s } = DER.toSig(abytes(bytes), Fn.BYTES + 1);
				return new Signature(r, s);
			}
			if (format === "recovered") {
				recid = bytes[0];
				format = "compact";
				bytes = bytes.subarray(1);
			}
			const L = lengths.signature / 2;
			const r = bytes.subarray(0, L);
			const s = bytes.subarray(L, L * 2);
			return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
		}
		static fromHex(hex, format) {
			return this.fromBytes(hexToBytes(hex), format);
		}
		assertRecovery() {
			const { recovery } = this;
			if (recovery == null) throw new Error("invalid recovery id: must be present");
			return recovery;
		}
		addRecoveryBit(recovery) {
			return new Signature(this.r, this.s, recovery);
		}
		recoverPublicKey(messageHash) {
			const { r, s } = this;
			const recovery = this.assertRecovery();
			const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
			if (!Fp.isValid(radj)) throw new Error("invalid recovery id: sig.r+curve.n != R.x");
			const x = Fp.toBytes(radj);
			const R = Point.fromBytes(concatBytes(pprefix((recovery & 1) === 0), x));
			const ir = Fn.inv(radj);
			const h = bits2int_modN(abytes(messageHash, void 0, "msgHash"));
			const u1 = Fn.create(-h * ir);
			const u2 = Fn.create(s * ir);
			const Q = Point.BASE.mulAddUnsafe(u1, R, u2);
			if (Q.is0()) throw new Error("invalid recovery: point at infinify");
			Q.assertValidity();
			return Q;
		}
		hasHighS() {
			return isBiggerThanHalfOrder(this.s);
		}
		toBytes(format = defaultSigOpts.format) {
			validateSigFormat(format);
			if (format === "der") return hexToBytes(DER.hexFromSig(this));
			const { r, s } = this;
			const rb = Fn.toBytes(r);
			const sb = Fn.toBytes(s);
			if (format === "recovered") {
				assertRecoverableCurve();
				return concatBytes(Uint8Array.of(this.assertRecovery()), rb, sb);
			}
			return concatBytes(rb, sb);
		}
		toHex(format) {
			return bytesToHex(this.toBytes(format));
		}
	}
	Object.freeze(Signature.prototype);
	Object.freeze(Signature);
	const bits2int = opts.bits2int === void 0 ? function bits2int_def(bytes) {
		if (bytes.length > 8192) throw new Error("input is too large");
		const num = bytesToNumberBE(bytes);
		const delta = bytes.length * 8 - fnBits;
		return delta > 0 ? num >> BigInt(delta) : num;
	} : opts.bits2int;
	const bits2int_modN = opts.bits2int_modN === void 0 ? function bits2int_modN_def(bytes) {
		return Fn.create(bits2int(bytes));
	} : opts.bits2int_modN;
	const ORDER_MASK = bitMask(fnBits);
	/** Converts to bytes. Checks if num in `[0..ORDER_MASK-1]` e.g.: `[0..2^256-1]`. */
	function int2octets(num) {
		aInRange("num < 2^" + fnBits, num, _0n, ORDER_MASK);
		return Fn.toBytes(num);
	}
	function validateMsgAndHash(message, prehash) {
		abytes(message, void 0, "message");
		return prehash ? abytes(hash_(message), void 0, "prehashed message") : message;
	}
	/**
	* Steps A, D of RFC6979 3.2.
	* Creates RFC6979 seed; converts msg/privKey to numbers.
	* Used only in sign, not in verify.
	*
	* Warning: we cannot assume here that message has same amount of bytes as curve order,
	* this will be invalid at least for P521. Also it can be bigger for P224 + SHA256.
	*/
	function prepSig(message, secretKey, opts) {
		const { lowS, prehash, extraEntropy } = validateSigOpts(opts, defaultSigOpts);
		message = validateMsgAndHash(message, prehash);
		const h1int = bits2int_modN(message);
		const d = Fn.fromBytes(secretKey);
		if (!Fn.isValidNot0(d)) throw new Error("invalid private key");
		const seedArgs = [int2octets(d), int2octets(h1int)];
		if (extraEntropy != null && extraEntropy !== false) {
			const e = extraEntropy === true ? randomBytes$3(lengths.secretKey) : extraEntropy;
			seedArgs.push(abytes(e, void 0, "extraEntropy"));
		}
		const seed = concatBytes(...seedArgs);
		const m = h1int;
		function k2sig(kBytes) {
			const k = bits2int(kBytes);
			if (!Fn.isValidNot0(k)) return;
			const q = Point.BASE.multiply(k).toAffine();
			const r = Fn.create(q.x);
			if (r === _0n) return;
			let s;
			if (csprng !== void 0) {
				const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
				const ibk = Fn.inv(Fn.mul(b, k));
				const bm = Fn.mul(b, m);
				const bd = Fn.mul(b, d);
				s = Fn.create(ibk * Fn.create(bm + bd * r));
			} else {
				const ik = invertCt(k, CURVE_ORDER);
				s = Fn.create(ik * Fn.create(m + r * d));
			}
			if (s === _0n) return;
			let recovery = getRecoveryBit(q.x, q.y, r);
			let normS = s;
			if (lowS && isBiggerThanHalfOrder(s)) {
				normS = Fn.neg(s);
				recovery ^= 1;
			}
			return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
		}
		return {
			seed,
			k2sig
		};
	}
	/**
	* Signs a message or message hash with a secret key.
	* With the default `prehash: true`, raw message bytes are hashed internally;
	* only `{ prehash: false }` expects a caller-supplied digest.
	*
	* ```
	* sign(m, d) where
	*   k = rfc6979_hmac_drbg(m, d)
	*   (x, y) = G × k
	*   r = x mod n
	*   s = (m + dr) / k mod n
	* ```
	*/
	function sign(message, secretKey, opts = {}) {
		const { seed, k2sig } = prepSig(message, secretKey, opts);
		return createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac$1)(seed, k2sig).toBytes(opts.format);
	}
	/**
	* Verifies a signature against message and public key.
	* Rejects lowS signatures by default: see {@link ECDSAVerifyOpts}.
	* Implements section 4.1.4 from https://www.secg.org/sec1-v2.pdf:
	*
	* ```
	* verify(r, s, h, P) where
	*   u1 = hs^-1 mod n
	*   u2 = rs^-1 mod n
	*   R = u1⋅G + u2⋅P
	*   mod(R.x, n) == r
	* ```
	*/
	function verify(signature, message, publicKey, opts = {}) {
		const { lowS, prehash, format } = validateSigOpts(opts, defaultSigOpts);
		publicKey = abytes(publicKey, void 0, "publicKey");
		message = validateMsgAndHash(message, prehash);
		if (!isBytes(signature)) {
			const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
			throw new Error("verify expects Uint8Array signature" + end);
		}
		validateSigLength(signature, format);
		try {
			const sig = Signature.fromBytes(signature, format);
			const P = Point.fromBytes(publicKey);
			if (P.is0()) return false;
			if (lowS && sig.hasHighS()) return false;
			const { r, s } = sig;
			const h = bits2int_modN(message);
			const is = Fn.inv(s);
			const u1 = Fn.create(h * is);
			const u2 = Fn.create(r * is);
			const R = Point.BASE.mulAddUnsafe(u1, P, u2);
			if (R.is0()) return false;
			const q = R.toAffine();
			if (Fn.create(q.x) !== r) return false;
			if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r)) return false;
			return true;
		} catch (e) {
			return false;
		}
	}
	function recoverPublicKey(signature, message, opts = {}) {
		const { prehash } = validateSigOpts(opts, defaultSigOpts);
		message = validateMsgAndHash(message, prehash);
		return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
	}
	return Object.freeze({
		keygen,
		getPublicKey,
		getSharedSecret,
		utils,
		lengths,
		Point,
		sign,
		verify,
		recoverPublicKey,
		Signature,
		hash: hash_
	});
}
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
/**
* NIST P256 (aka secp256r1, prime256v1) curve, ECDSA and ECDH methods.
* Hashes inputs with sha256 by default.
*
* @example
* Generate one P-256 keypair, sign a message, and verify it.
*
* ```js
* import { p256 } from '@noble/curves/nist.js';
* const { secretKey, publicKey } = p256.keygen();
* const recovered = p256.getPublicKey(secretKey);
* const peer = p256.keygen();
* const shared = p256.getSharedSecret(secretKey, peer.publicKey);
* const msg = new TextEncoder().encode('hello noble');
* const sig = p256.sign(msg, secretKey, { lowS: true, prehash: true });
* const isValid = p256.verify(sig, msg, publicKey);
* // const sigKeccak = p256.sign(keccak256(msg), secretKey, { prehash: false });
* ```
*/
const p256 = /* @__PURE__ */ ecdsa(/* @__PURE__ */ weierstrass(/* @__PURE__ */ (() => ({
	p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
	n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
	h: BigInt(1),
	a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
	b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
	Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
	Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
}))()), sha256);
// ../../node_modules/.pnpm/@statewalker+webrun-biscuit@0.3.1/node_modules/@statewalker/webrun-biscuit/dist/index.js
/** URL-safe base64 without padding, the wire form of a Biscuit token.
*  Implemented directly so the library stays runtime-agnostic (no Buffer,
*  no atob/btoa). */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const REVERSE = new Map([...ALPHABET].map((c, i) => [c, i]));
REVERSE.set("+", 62);
REVERSE.set("/", 63);
function toBase64(bytes) {
	let out = "";
	for (let i = 0; i < bytes.length; i += 3) {
		const b0 = bytes[i];
		const b1 = bytes[i + 1];
		const b2 = bytes[i + 2];
		out += ALPHABET[b0 >> 2];
		out += ALPHABET[(b0 & 3) << 4 | (b1 ?? 0) >> 4];
		if (b1 === void 0) break;
		out += ALPHABET[(b1 & 15) << 2 | (b2 ?? 0) >> 6];
		if (b2 === void 0) break;
		out += ALPHABET[b2 & 63];
	}
	return out;
}
function fromBase64(text) {
	const s = text.trim().replace(/=+$/, "");
	const out = new Uint8Array(Math.floor(s.length * 3 / 4));
	let o = 0;
	let acc = 0;
	let bits = 0;
	for (const c of s) {
		const v = REVERSE.get(c);
		if (v === void 0) throw new Error(`invalid base64 character ${JSON.stringify(c)}`);
		acc = acc << 6 | v;
		bits += 6;
		if (bits >= 8) {
			bits -= 8;
			out[o++] = acc >> bits & 255;
		}
	}
	return out.subarray(0, o);
}
/**
* Biscuit cryptography: chained block signatures, sealing, third-party
* (external) signatures. Ed25519 and ECDSA/secp256r1, per SPECIFICATIONS.md.
*/
var SignatureError = class extends Error {};
const ALG_ED25519 = 0;
const ALG_SECP256R1 = 1;
function concat(...parts) {
	const len = parts.reduce((a, p) => a + p.length, 0);
	const out = new Uint8Array(len);
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const bytesEqual = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** little-endian i32, as used for algorithm ids and payload versions */
function le32(n) {
	const b = /* @__PURE__ */ new Uint8Array(4);
	new DataView(b.buffer).setInt32(0, n, true);
	return b;
}
function verifySignature(key, payload, sig) {
	try {
		if (key.algorithm === ALG_ED25519) return ed25519.verify(sig, payload, key.key);
		if (key.algorithm === ALG_SECP256R1) return p256.verify(sig, payload, key.key, {
			format: "der",
			prehash: true,
			lowS: false
		});
		return false;
	} catch {
		return false;
	}
}
function publicKeyFromSecret(secret, algorithm) {
	if (algorithm === ALG_ED25519) return ed25519.getPublicKey(secret);
	if (algorithm === ALG_SECP256R1) return p256.getPublicKey(secret, true);
	throw new SignatureError(`unknown algorithm ${algorithm}`);
}
function blockPayloadV0(data, nextKey, externalSig) {
	return concat(data, externalSig ?? /* @__PURE__ */ new Uint8Array(0), le32(nextKey.algorithm), nextKey.key);
}
function authorityPayloadV1(data, nextKey, version) {
	return concat(ascii("\0BLOCK\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0ALGORITHM\0"), le32(nextKey.algorithm), ascii("\0NEXTKEY\0"), nextKey.key);
}
function blockPayloadV1(data, nextKey, externalSig, previousSignature, version) {
	return concat(ascii("\0BLOCK\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0ALGORITHM\0"), le32(nextKey.algorithm), ascii("\0NEXTKEY\0"), nextKey.key, ascii("\0PREVSIG\0"), previousSignature, ...externalSig ? [ascii("\0EXTERNALSIG\0"), externalSig] : []);
}
function externalPayloadV1(data, previousSignature, version) {
	return concat(ascii("\0EXTERNAL\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0PREVSIG\0"), previousSignature);
}
function sealPayloadV0(block) {
	return concat(block.block, le32(block.nextKey.algorithm), block.nextKey.key, block.signature);
}
function sign(payload, secret, algorithm) {
	if (algorithm === ALG_ED25519) return ed25519.sign(payload, secret);
	if (algorithm === ALG_SECP256R1) return p256.sign(payload, secret, {
		format: "der",
		prehash: true
	});
	throw new SignatureError(`unknown algorithm ${algorithm}`);
}
/** a fresh keypair for the given algorithm */
function generateKeypair(algorithm = 0) {
	const secretKey = algorithm === ALG_ED25519 ? ed25519.utils.randomSecretKey() : p256.utils.randomSecretKey();
	return {
		secretKey,
		publicKey: publicKeyFromSecret(secretKey, algorithm)
	};
}
/**
* Everything verifying a token requires, as data: the signatures to check, in
* chain order, and — for an unsealed token — the proof secret whose public key
* must equal the last block's next key. Structural problems throw here, before
* any signature is looked at. `verifyToken` and `verifyTokenAsync` both consume
* this, so neither can skip a check the other makes.
*/
function chainChecks(token, rootPublicKey, rootAlgorithm) {
	const root = {
		algorithm: rootAlgorithm,
		key: rootPublicKey
	};
	const checks = [];
	if (token.authority.externalSignature) throw new SignatureError("the authority block must not carry an external signature");
	const authVersion = token.authority.version ?? 0;
	const authPayload = authVersion === 0 ? blockPayloadV0(token.authority.block, token.authority.nextKey) : authVersion === 1 ? authorityPayloadV1(token.authority.block, token.authority.nextKey, authVersion) : (() => {
		throw new SignatureError(`unsupported block version ${authVersion}`);
	})();
	checks.push({
		key: root,
		payload: authPayload,
		signature: token.authority.signature,
		error: "invalid authority block signature"
	});
	let currentKey = token.authority.nextKey;
	let previousSignature = token.authority.signature;
	for (const block of token.blocks) {
		const version = block.version ?? 0;
		const externalSig = block.externalSignature?.signature;
		let payload;
		if (version === 0) payload = blockPayloadV0(block.block, block.nextKey, externalSig);
		else if (version === 1) payload = blockPayloadV1(block.block, block.nextKey, externalSig, previousSignature, version);
		else throw new SignatureError(`unsupported block version ${version}`);
		checks.push({
			key: currentKey,
			payload,
			signature: block.signature,
			error: "invalid block signature"
		});
		if (block.externalSignature) {
			if (version !== 1) throw new SignatureError("unsupported third party block version");
			checks.push({
				key: block.externalSignature.publicKey,
				payload: externalPayloadV1(block.block, previousSignature, version),
				signature: block.externalSignature.signature,
				error: "invalid external signature"
			});
		}
		currentKey = block.nextKey;
		previousSignature = block.signature;
	}
	if (token.proof.kind === "nextSecret") return {
		checks,
		proof: {
			secret: token.proof.value,
			key: currentKey
		}
	};
	const last = token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority;
	checks.push({
		key: currentKey,
		payload: sealPayloadV0(last),
		signature: token.proof.value,
		error: "invalid seal signature"
	});
	return { checks };
}
/** Verifies the full signature chain and the proof. Throws on failure. */
function verifyToken$1(token, rootPublicKey, rootAlgorithm = 0) {
	const { checks, proof } = chainChecks(token, rootPublicKey, rootAlgorithm);
	for (const check of checks) if (!verifySignature(check.key, check.payload, check.signature)) throw new SignatureError(check.error);
	if (proof && !bytesEqual(publicKeyFromSecret(proof.secret, proof.key.algorithm), proof.key.key)) throw new SignatureError("the last public key does not match the private key");
}
/**
* `verifyToken`, using the platform's WebCrypto for Ed25519 where it offers it
* — about ten times faster than the pure-JS path in Node and current browsers.
* secp256r1, and any runtime without WebCrypto Ed25519, fall back to
* `@noble/curves`, so the result never depends on where it runs.
*/
async function verifyTokenAsync(token, rootPublicKey, rootAlgorithm = 0) {
	const { checks, proof } = chainChecks(token, rootPublicKey, rootAlgorithm);
	const [verdicts, derived] = await Promise.all([Promise.all(checks.map((c) => verifySignatureAsync(c.key, c.payload, c.signature))), proof ? publicKeyFromSecretAsync(proof.secret, proof.key.algorithm) : void 0]);
	verdicts.forEach((ok, i) => {
		if (!ok) throw new SignatureError(checks[i].error);
	});
	if (proof && !bytesEqual(derived, proof.key.key)) throw new SignatureError("the last public key does not match the private key");
}
const subtle = globalThis.crypto?.subtle;
/** PKCS#8 wrapping of a raw 32-byte Ed25519 seed (RFC 8410) */
const PKCS8_ED25519 = Uint8Array.from([
	48,
	46,
	2,
	1,
	0,
	48,
	5,
	6,
	3,
	43,
	101,
	112,
	4,
	34,
	4,
	32
]);
let ed25519Native;
/** Whether this runtime's WebCrypto verifies Ed25519, and does so correctly. Probed once. */
function nativeEd25519() {
	ed25519Native ??= (async () => {
		if (!subtle) return false;
		try {
			const secret = (/* @__PURE__ */ new Uint8Array(32)).fill(7);
			const message = ascii("webrun-biscuit");
			const signature = ed25519.sign(message, secret);
			const key = await subtle.importKey("raw", ed25519.getPublicKey(secret), { name: "Ed25519" }, false, ["verify"]);
			const forged = signature.slice();
			forged[0] ^= 1;
			return await subtle.verify("Ed25519", key, signature, message) && !await subtle.verify("Ed25519", key, forged, message);
		} catch {
			return false;
		}
	})();
	return ed25519Native;
}
async function verifySignatureAsync(key, payload, sig) {
	if (key.algorithm !== ALG_ED25519 || !subtle || !await nativeEd25519()) return verifySignature(key, payload, sig);
	if (key.key.length !== 32 || sig.length !== 64) return false;
	try {
		const imported = await subtle.importKey("raw", key.key, { name: "Ed25519" }, false, ["verify"]);
		return await subtle.verify("Ed25519", imported, sig, payload);
	} catch {
		return false;
	}
}
async function publicKeyFromSecretAsync(secret, algorithm) {
	if (algorithm !== ALG_ED25519 || secret.length !== 32 || !subtle || !await nativeEd25519()) return publicKeyFromSecret(secret, algorithm);
	try {
		const pkcs8 = new Uint8Array(PKCS8_ED25519.length + 32);
		pkcs8.set(PKCS8_ED25519);
		pkcs8.set(secret, PKCS8_ED25519.length);
		const key = await subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, true, ["sign"]);
		const { x } = await subtle.exportKey("jwk", key);
		if (x === void 0) return publicKeyFromSecret(secret, algorithm);
		return fromBase64(x);
	} catch {
		return publicKeyFromSecret(secret, algorithm);
	}
}
/** Revocation identifier of each block: its signature bytes. */
function revocationIds(token) {
	return [token.authority, ...token.blocks].map((b) => b.signature);
}
/**
* Biscuit Datalog: term model, fact/rule evaluation with origin tracking, and
* the stack-based expression virtual machine.
*/
const AUTHORIZER = 0xffffffff;
const hex$2 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** Canonical string key: JS Map/Set are reference-keyed, so every structural
*  comparison and every de-duplication in the engine goes through this. */
function termKey(t) {
	switch (t.t) {
		case "var": return `v${t.v}`;
		case "int": return `i${t.v}`;
		case "str": return `s${t.v.length}:${t.v}`;
		case "date": return `d${t.v}`;
		case "bytes": return `b${hex$2(t.v)}`;
		case "bool": return t.v ? "T" : "F";
		case "null": return "N";
		case "set": return `S[${t.v.map(termKey).sort().join(",")}]`;
		case "array": return `A[${t.v.map(termKey).join(",")}]`;
		case "map": return `M[${t.v.map(([k, v]) => `${mapKeyKey(k)}=>${termKey(v)}`).sort().join(",")}]`;
	}
}
const mapKeyKey = (k) => k.t === "int" ? `i${k.v}` : `s${k.v.length}:${k.v}`;
const termEq = (a, b) => termKey(a) === termKey(b);
/** de-duplicated, deterministically ordered set contents */
function normalizeSet(items) {
	const seen = /* @__PURE__ */ new Map();
	for (const i of items) seen.set(termKey(i), i);
	return [...seen.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map((e) => e[1]);
}
const factKey = (f) => `${f.predicate.name}/${f.predicate.terms.length}(${f.predicate.terms.map(termKey).join(",")})`;
var Origin = class Origin {
	ids;
	constructor(ids = []) {
		this.ids = ids;
	}
	static of(...ids) {
		return new Origin([...new Set(ids)].sort((a, b) => a - b));
	}
	union(other) {
		return Origin.of(...this.ids, ...other.ids);
	}
	with(id) {
		return Origin.of(...this.ids, id);
	}
	get key() {
		return this.ids.join(",");
	}
};
var TrustedOrigins = class TrustedOrigins {
	set;
	constructor(ids) {
		this.set = new Set(ids);
	}
	static default() {
		return new TrustedOrigins([AUTHORIZER, 0]);
	}
	/** the trusted set is a superset of the fact's origin */
	contains(origin) {
		for (const id of origin.ids) if (!this.set.has(id)) return false;
		return true;
	}
	get key() {
		return [...this.set].sort((a, b) => a - b).join(",");
	}
	/** the trusted block ids, for deriving a new set from this one */
	ids() {
		return this.set;
	}
};
function trustedOriginsFromScopes(ruleScopes, defaults, currentBlock, publicKeyToBlockIds) {
	if (ruleScopes.length === 0) {
		const ids = new Set(defaults.ids());
		ids.add(currentBlock);
		ids.add(AUTHORIZER);
		return new TrustedOrigins(ids);
	}
	const ids = /* @__PURE__ */ new Set([AUTHORIZER, currentBlock]);
	for (const scope of ruleScopes) if (scope.kind === "authority") ids.add(0);
	else if (scope.kind === "previous") {
		if (currentBlock !== 0xffffffff) for (let i = 0; i <= currentBlock; i++) ids.add(i);
	} else for (const id of publicKeyToBlockIds.get(scope.key) ?? []) ids.add(id);
	return new TrustedOrigins(ids);
}
var ExecutionError = class extends Error {
	kind;
	constructor(kind, message) {
		super(message ?? kind);
		this.kind = kind;
	}
};
const U = {
	Negate: 0,
	Parens: 1,
	Length: 2,
	TypeOf: 3,
	Ffi: 4
};
const B = {
	LessThan: 0,
	GreaterThan: 1,
	LessOrEqual: 2,
	GreaterOrEqual: 3,
	Equal: 4,
	Contains: 5,
	Prefix: 6,
	Suffix: 7,
	Regex: 8,
	Add: 9,
	Sub: 10,
	Mul: 11,
	Div: 12,
	And: 13,
	Or: 14,
	Intersection: 15,
	Union: 16,
	BitwiseAnd: 17,
	BitwiseOr: 18,
	BitwiseXor: 19,
	NotEqual: 20,
	HeterogeneousEqual: 21,
	HeterogeneousNotEqual: 22,
	LazyAnd: 23,
	LazyOr: 24,
	All: 25,
	Any: 26,
	Get: 27,
	Ffi: 28,
	TryOr: 29
};
const BinaryOp = B;
const UnaryOp = U;
const I64_MIN$1 = -(2n ** 63n);
const I64_MAX$1 = 2n ** 63n - 1n;
function checkedI64(v) {
	if (v < I64_MIN$1 || v > I64_MAX$1) throw new ExecutionError("Overflow");
	return {
		t: "int",
		v
	};
}
const utf8len = (s) => new TextEncoder().encode(s).length;
function typeName(t) {
	switch (t.t) {
		case "int": return "integer";
		case "str": return "string";
		case "date": return "date";
		case "bytes": return "bytes";
		case "bool": return "bool";
		case "set": return "set";
		case "null": return "null";
		case "array": return "array";
		case "map": return "map";
		default: throw new ExecutionError("InvalidType");
	}
}
function unary(op, ffi, v, externs) {
	switch (op) {
		case U.Negate:
			if (v.t !== "bool") throw new ExecutionError("InvalidType");
			return {
				t: "bool",
				v: !v.v
			};
		case U.Parens: return v;
		case U.Length:
			if (v.t === "str") return {
				t: "int",
				v: BigInt(utf8len(v.v))
			};
			if (v.t === "bytes") return {
				t: "int",
				v: BigInt(v.v.length)
			};
			if (v.t === "set" || v.t === "array" || v.t === "map") return {
				t: "int",
				v: BigInt(v.v.length)
			};
			throw new ExecutionError("InvalidType");
		case U.TypeOf: return {
			t: "str",
			v: typeName(v)
		};
		case U.Ffi: {
			const f = externs.get(ffi);
			if (!f) throw new ExecutionError("UndefinedExtern", ffi);
			return f(v);
		}
		default: throw new ExecutionError("InvalidType");
	}
}
function setContains(set, value) {
	const k = termKey(value);
	return set.some((t) => termKey(t) === k);
}
function binary(op, ffi, l, r, externs) {
	const bool = (v) => ({
		t: "bool",
		v
	});
	const strictEqable = l.t === r.t && l.t !== "var" || l.t === "set" && r.t === "set" || l.t === "map" && r.t === "map";
	switch (op) {
		case B.LessThan:
		case B.GreaterThan:
		case B.LessOrEqual:
		case B.GreaterOrEqual: {
			if (!(l.t === "int" && r.t === "int" || l.t === "date" && r.t === "date")) throw new ExecutionError("InvalidType");
			const a = l.v;
			const b = r.v;
			return bool(op === B.LessThan ? a < b : op === B.GreaterThan ? a > b : op === B.LessOrEqual ? a <= b : a >= b);
		}
		case B.Equal:
		case B.NotEqual: {
			if (!strictEqable) throw new ExecutionError("InvalidType");
			const eq = termEq(l, r);
			return bool(op === B.Equal ? eq : !eq);
		}
		case B.HeterogeneousEqual: return bool(l.t === r.t && termEq(l, r));
		case B.HeterogeneousNotEqual: return bool(!(l.t === r.t && termEq(l, r)));
		case B.Add:
			if (l.t === "int" && r.t === "int") return checkedI64(l.v + r.v);
			if (l.t === "str" && r.t === "str") return {
				t: "str",
				v: l.v + r.v
			};
			throw new ExecutionError("InvalidType");
		case B.Sub:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			return checkedI64(l.v - r.v);
		case B.Mul:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			return checkedI64(l.v * r.v);
		case B.Div:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			if (r.v === 0n) throw new ExecutionError("DivideByZero");
			return checkedI64(l.v / r.v);
		case B.BitwiseAnd:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			return {
				t: "int",
				v: BigInt.asIntN(64, l.v & r.v)
			};
		case B.BitwiseOr:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			return {
				t: "int",
				v: BigInt.asIntN(64, l.v | r.v)
			};
		case B.BitwiseXor:
			if (l.t !== "int" || r.t !== "int") throw new ExecutionError("InvalidType");
			return {
				t: "int",
				v: BigInt.asIntN(64, l.v ^ r.v)
			};
		case B.And:
			if (l.t !== "bool" || r.t !== "bool") throw new ExecutionError("InvalidType");
			return bool(l.v && r.v);
		case B.Or:
			if (l.t !== "bool" || r.t !== "bool") throw new ExecutionError("InvalidType");
			return bool(l.v || r.v);
		case B.Prefix:
			if (l.t === "str" && r.t === "str") return bool(l.v.startsWith(r.v));
			if (l.t === "array" && r.t === "array") return bool(r.v.every((x, i) => i < l.v.length && termEq(l.v[i], x)));
			throw new ExecutionError("InvalidType");
		case B.Suffix:
			if (l.t === "str" && r.t === "str") return bool(l.v.endsWith(r.v));
			if (l.t === "array" && r.t === "array") {
				const off = l.v.length - r.v.length;
				return bool(off >= 0 && r.v.every((x, i) => termEq(l.v[off + i], x)));
			}
			throw new ExecutionError("InvalidType");
		case B.Regex:
			if (l.t !== "str" || r.t !== "str") throw new ExecutionError("InvalidType");
			try {
				return bool(new RegExp(r.v).test(l.v));
			} catch {
				return bool(false);
			}
		case B.Contains:
			if (l.t === "str" && r.t === "str") return bool(l.v.includes(r.v));
			if (l.t === "set" && r.t === "set") return bool(r.v.every((x) => setContains(l.v, x)));
			if (l.t === "set") return bool(setContains(l.v, r));
			if (l.t === "array") return bool(setContains(l.v, r));
			if (l.t === "map") return bool(l.v.some(([k]) => r.t === "int" ? k.t === "int" && k.v === r.v : r.t === "str" && k.t === "str" && k.v === r.v));
			throw new ExecutionError("InvalidType");
		case B.Intersection:
			if (l.t !== "set" || r.t !== "set") throw new ExecutionError("InvalidType");
			return {
				t: "set",
				v: normalizeSet(l.v.filter((x) => setContains(r.v, x)))
			};
		case B.Union:
			if (l.t !== "set" || r.t !== "set") throw new ExecutionError("InvalidType");
			return {
				t: "set",
				v: normalizeSet([...l.v, ...r.v])
			};
		case B.Get:
			if (l.t === "array" && r.t === "int") {
				const i = r.v < 0n || r.v >= BigInt(l.v.length) ? -1 : Number(r.v);
				return i < 0 ? { t: "null" } : l.v[i];
			}
			if (l.t === "map" && (r.t === "int" || r.t === "str")) {
				const found = l.v.find(([k]) => r.t === "int" ? k.t === "int" && k.v === r.v : k.t === "str" && k.v === r.v);
				return found ? found[1] : { t: "null" };
			}
			throw new ExecutionError("InvalidType");
		case B.Ffi: {
			const f = externs.get(ffi);
			if (!f) throw new ExecutionError("UndefinedExtern", ffi);
			return f(l, r);
		}
		default: throw new ExecutionError("InvalidType");
	}
}
function evaluateExpression(ops, values, externs = /* @__PURE__ */ new Map()) {
	const stack = [];
	for (const op of ops) switch (op.kind) {
		case "value":
			if (op.value.t === "var") {
				const bound = values.get(op.value.v);
				if (bound === void 0) throw new ExecutionError("UnknownVariable", String(op.value.v));
				stack.push({
					s: "term",
					v: bound
				});
			} else stack.push({
				s: "term",
				v: op.value
			});
			break;
		case "unary": {
			const a = stack.pop();
			if (!a || a.s !== "term") throw new ExecutionError("InvalidStack");
			stack.push({
				s: "term",
				v: unary(op.op, op.ffi, a.v, externs)
			});
			break;
		}
		case "closure":
			stack.push({
				s: "closure",
				params: op.params,
				ops: op.ops
			});
			break;
		case "binary": {
			const right = stack.pop();
			const left = stack.pop();
			if (!right || !left) throw new ExecutionError("InvalidStack");
			if (right.s === "term" && left.s === "term") stack.push({
				s: "term",
				v: binary(op.op, op.ffi, left.v, right.v, externs)
			});
			else {
				const closure = right.s === "closure" ? right : left.s === "closure" ? left : null;
				const term = right.s === "term" ? right : left.s === "term" ? left : null;
				if (!closure || !term) throw new ExecutionError("InvalidStack");
				for (const p of closure.params) if (values.has(p)) throw new ExecutionError("ShadowedVariable", String(p));
				stack.push({
					s: "term",
					v: evaluateWithClosure(op.op, term.v, closure.ops, closure.params, values, externs)
				});
			}
			break;
		}
	}
	if (stack.length !== 1) throw new ExecutionError("InvalidStack");
	const top = stack[0];
	if (top.s !== "term") throw new ExecutionError("InvalidStack");
	return top.v;
}
function evaluateWithClosure(op, left, ops, params, values, externs) {
	if (op === B.TryOr && params.length === 0) try {
		return evaluateExpression(ops, values, externs);
	} catch {
		return left;
	}
	if ((op === B.LazyOr || op === B.LazyAnd) && params.length === 0) {
		if (left.t !== "bool") throw new ExecutionError("InvalidType");
		if (op === B.LazyOr && left.v) return {
			t: "bool",
			v: true
		};
		if (op === B.LazyAnd && !left.v) return {
			t: "bool",
			v: false
		};
		return evaluateExpression(ops, values, externs);
	}
	if ((op === B.All || op === B.Any) && params.length === 1) {
		const param = params[0];
		let items;
		if (left.t === "set" || left.t === "array") items = left.v;
		else if (left.t === "map") items = left.v.map(([k, v]) => ({
			t: "array",
			v: [k.t === "int" ? {
				t: "int",
				v: k.v
			} : {
				t: "str",
				v: k.v
			}, v]
		}));
		else throw new ExecutionError("InvalidType");
		const wanted = op === B.All;
		for (const item of items) {
			const scoped = new Map(values);
			scoped.set(param, item);
			const res = evaluateExpression(ops, scoped, externs);
			if (res.t !== "bool") throw new ExecutionError("InvalidType");
			if (res.v !== wanted) return {
				t: "bool",
				v: !wanted
			};
		}
		return {
			t: "bool",
			v: wanted
		};
	}
	throw new ExecutionError("InvalidType");
}
/**
* Note the divergence: the reference defaults `max_time` to **1 millisecond**,
* which is unreachably tight for a cold JS engine and would make ordinary
* tokens fail non-deterministically. 1 second is generous by comparison, so a
* caller exposed to untrusted tokens should lower it deliberately rather than
* rely on this default as a denial-of-service bound.
*/
const DEFAULT_LIMITS = {
	maxFacts: 1e3,
	maxIterations: 100,
	maxTimeMs: 1e3
};
function matchPredicate(rule, fact) {
	if (rule.name !== fact.name || rule.terms.length !== fact.terms.length) return false;
	for (let i = 0; i < rule.terms.length; i++) {
		const rt = rule.terms[i];
		const ft = fact.terms[i];
		if (ft.t === "var") return false;
		if (rt.t === "var") continue;
		if (rt.t !== ft.t || !termEq(rt, ft)) return false;
	}
	return true;
}
function variablesOf(rule) {
	const out = /* @__PURE__ */ new Set();
	for (const p of rule.body) for (const t of p.terms) if (t.t === "var") out.add(t.v);
	return out;
}
/** backtracking join over the rule body, mirroring Rust's CombineIt */
function* combine(predicates, facts, bindings, variables, tick) {
	if (predicates.length === 0) {
		for (const v of variables) if (!bindings.has(v)) return;
		yield [Origin.of(), new Map(bindings)];
		return;
	}
	const [head, ...rest] = predicates;
	for (const [origin, fact] of facts.get(`${head.name}/${head.terms.length}`) ?? []) {
		tick();
		if (!matchPredicate(head, fact.predicate)) continue;
		const next = new Map(bindings);
		let ok = true;
		for (let i = 0; i < head.terms.length; i++) {
			const rt = head.terms[i];
			if (rt.t !== "var") continue;
			const existing = next.get(rt.v);
			if (existing === void 0) next.set(rt.v, fact.predicate.terms[i]);
			else if (!termEq(existing, fact.predicate.terms[i])) {
				ok = false;
				break;
			}
		}
		if (!ok) continue;
		for (const [subOrigin, result] of combine(rest, facts, next, variables, tick)) yield [subOrigin.union(origin), result];
	}
}
var World = class {
	/** facts indexed by origin key */
	facts = /* @__PURE__ */ new Map();
	rules = [];
	externs = /* @__PURE__ */ new Map();
	iterations = 0;
	generation = 0;
	indexCache = /* @__PURE__ */ new Map();
	/** wall-clock budget of the evaluation in progress; Infinity outside one */
	deadline = Number.POSITIVE_INFINITY;
	steps = 0;
	/**
	* The time limit, enforced where the work is. Checking only between
	* iterations let one combinatorial rule — or one check that derives nothing —
	* run for seconds whatever `maxTimeMs` said. Polled every 1024 candidate
	* facts, so the clock costs nothing measurable.
	*/
	tick = () => {
		if ((++this.steps & 1023) === 0 && Date.now() >= this.deadline) throw new ExecutionError("Timeout");
	};
	/** Close the budget: queries made after an evaluation are not charged against it. */
	endBudget() {
		this.deadline = Number.POSITIVE_INFINITY;
	}
	addFact(origin, fact) {
		let bucket = this.facts.get(origin.key);
		if (!bucket) {
			bucket = {
				origin,
				items: /* @__PURE__ */ new Map()
			};
			this.facts.set(origin.key, bucket);
		}
		const key = factKey(fact);
		if (!bucket.items.has(key)) {
			bucket.items.set(key, fact);
			this.generation++;
		}
	}
	addRule(origin, trusted, rule) {
		this.rules.push({
			origin,
			trusted,
			rule
		});
	}
	factCount() {
		let n = 0;
		for (const b of this.facts.values()) n += b.items.size;
		return n;
	}
	visible(trusted) {
		const cached = this.indexCache.get(trusted.key);
		if (cached && cached.generation === this.generation) return cached.index;
		const index = /* @__PURE__ */ new Map();
		for (const bucket of this.facts.values()) {
			if (!trusted.contains(bucket.origin)) continue;
			for (const f of bucket.items.values()) {
				const key = `${f.predicate.name}/${f.predicate.terms.length}`;
				const list = index.get(key);
				if (list) list.push([bucket.origin, f]);
				else index.set(key, [[bucket.origin, f]]);
			}
		}
		this.indexCache.set(trusted.key, {
			generation: this.generation,
			index
		});
		return index;
	}
	/** naive fixpoint: apply every rule until no new fact appears */
	run(limits = DEFAULT_LIMITS) {
		const deadline = Date.now() + limits.maxTimeMs;
		this.deadline = deadline;
		let index = 0;
		for (;;) {
			const generated = [];
			const fresh = /* @__PURE__ */ new Set();
			const base = this.factCount();
			const lastIteration = index + 1 === limits.maxIterations;
			for (const { origin, trusted, rule } of this.rules) {
				const facts = this.visible(trusted);
				for (const [o, f] of this.apply(rule, facts, origin)) {
					generated.push([o, f]);
					const key = factKey(f);
					if (this.facts.get(o.key)?.items.has(key)) continue;
					fresh.add(`${o.key}|${key}`);
					if (!lastIteration && base + fresh.size >= limits.maxFacts) throw new ExecutionError("TooManyFacts");
				}
			}
			const before = this.factCount();
			for (const [o, f] of generated) this.addFact(o, f);
			if (this.factCount() === before) break;
			index++;
			if (index === limits.maxIterations) throw new ExecutionError("TooManyIterations");
			if (this.factCount() >= limits.maxFacts) throw new ExecutionError("TooManyFacts");
			if (Date.now() >= deadline) throw new ExecutionError("Timeout");
		}
		this.iterations += index;
	}
	*apply(rule, facts, ruleOrigin) {
		const variables = variablesOf(rule);
		for (const [origin, bindings] of combine(rule.body, facts, /* @__PURE__ */ new Map(), variables, this.tick)) {
			let pass = true;
			for (const ops of rule.expressions) {
				const res = evaluateExpression(ops, bindings, this.externs);
				if (res.t !== "bool") throw new ExecutionError("InvalidType");
				if (!res.v) {
					pass = false;
					break;
				}
			}
			if (!pass) continue;
			const terms = [];
			let complete = true;
			for (const t of rule.head.terms) if (t.t === "var") {
				const bound = bindings.get(t.v);
				if (bound === void 0) {
					complete = false;
					break;
				}
				terms.push(bound);
			} else terms.push(t);
			if (!complete) continue;
			yield [origin.with(ruleOrigin), { predicate: {
				name: rule.head.name,
				terms
			} }];
		}
	}
	/** every distinct fact `rule` derives from the facts `trusted` can see */
	query(rule, trusted) {
		const seen = /* @__PURE__ */ new Map();
		for (const [, fact] of this.apply(rule, this.visible(trusted), AUTHORIZER)) {
			const key = factKey(fact);
			if (!seen.has(key)) seen.set(key, fact.predicate);
		}
		return [...seen.values()];
	}
	/** `check if` / policies: does at least one combination match? */
	queryMatch(rule, origin, trusted) {
		for (const _ of this.apply(rule, this.visible(trusted), origin)) return true;
		return false;
	}
	/** `check all`: every matching combination must satisfy the expressions */
	queryMatchAll(rule, trusted) {
		const variables = variablesOf(rule);
		let found = false;
		for (const [, bindings] of combine(rule.body, this.visible(trusted), /* @__PURE__ */ new Map(), variables, this.tick)) {
			found = true;
			for (const ops of rule.expressions) {
				const res = evaluateExpression(ops, bindings, this.externs);
				if (res.t !== "bool") throw new ExecutionError("InvalidType");
				if (!res.v) return false;
			}
		}
		return found;
	}
};
/**
* Parser for the Biscuit Datalog text syntax (SPECIFICATIONS.md grammar).
* Hand-written recursive descent + precedence climbing; expressions are
* compiled straight to the opcode form the VM executes.
*/
var ParseError = class extends Error {};
const I64_MIN = -(2n ** 63n);
const I64_MAX = 2n ** 63n - 1n;
function paramTerm(name, value) {
	if (typeof value === "string") return {
		t: "str",
		v: value
	};
	if (typeof value === "boolean") return {
		t: "bool",
		v: value
	};
	if (value === null) return { t: "null" };
	if (typeof value === "number") {
		if (!Number.isSafeInteger(value)) throw new ParseError(`parameter {${name}}: ${value} is not a safe integer`);
		return {
			t: "int",
			v: BigInt(value)
		};
	}
	if (typeof value === "bigint") {
		if (value < I64_MIN || value > I64_MAX) throw new ParseError(`parameter {${name}}: ${value} does not fit in i64`);
		return {
			t: "int",
			v: value
		};
	}
	if (value instanceof Date) {
		const ms = value.getTime();
		if (Number.isNaN(ms)) throw new ParseError(`parameter {${name}}: invalid date`);
		return {
			t: "date",
			v: BigInt(Math.floor(ms / 1e3))
		};
	}
	if (value instanceof Uint8Array) return {
		t: "bytes",
		v: value
	};
	if (Array.isArray(value)) return {
		t: "array",
		v: value.map((x) => paramTerm(name, x))
	};
	if (value instanceof Set) return {
		t: "set",
		v: normalizeSet([...value].map((x) => paramTerm(name, x)))
	};
	throw new ParseError(`parameter {${name}}: no Datalog term for this value`);
}
/** `{name}` in term position; `{true}`, `{false}` and `{null}` stay one-element sets */
const PARAMETER = /^\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/;
/**
* A predicate or variable name is one or more of `[A-Za-z0-9_:]`, and any of them
* may come first — ASCII only. That is what the reference parser accepts, measured
* rather than read from the specification (`tests/grammar-cases.ts`): `_m`, `1a`
* and `::` are names, `ärger` is not.
*/
const NAME_CHAR = /[A-Za-z0-9_:]/;
var Parser = class {
	src;
	params;
	i = 0;
	vars;
	usedParams = /* @__PURE__ */ new Set();
	constructor(src, vars, params = {}) {
		this.src = src;
		this.params = params;
		this.vars = vars ?? /* @__PURE__ */ new Map();
	}
	/** names in `params` that the source never referred to */
	unusedParameters() {
		return Object.keys(this.params).filter((name) => !this.usedParams.has(name));
	}
	/** id -> name, for printing rules back out */
	variableNames() {
		const out = /* @__PURE__ */ new Map();
		for (const [name, id] of this.vars) out.set(id, name);
		return out;
	}
	varId(name) {
		let id = this.vars.get(name);
		if (id === void 0) {
			id = this.vars.size + 1;
			this.vars.set(name, id);
		}
		return id;
	}
	ws() {
		for (;;) {
			while (this.i < this.src.length && /\s/.test(this.src[this.i])) this.i++;
			if (this.src.startsWith("//", this.i)) {
				const nl = this.src.indexOf("\n", this.i);
				this.i = nl === -1 ? this.src.length : nl + 1;
				continue;
			}
			if (this.src.startsWith("/*", this.i)) {
				const end = this.src.indexOf("*/", this.i);
				this.i = end === -1 ? this.src.length : end + 2;
				continue;
			}
			return;
		}
	}
	get eof() {
		this.ws();
		return this.i >= this.src.length;
	}
	peek(s) {
		this.ws();
		return this.src.startsWith(s, this.i);
	}
	eat(s) {
		if (!this.peek(s)) return false;
		this.i += s.length;
		return true;
	}
	expect(s) {
		if (!this.eat(s)) throw new ParseError(`expected "${s}" at offset ${this.i}`);
	}
	/** keyword: matches only if not followed by a name character */
	keyword(k) {
		this.ws();
		if (!this.src.startsWith(k, this.i)) return false;
		const after = this.src[this.i + k.length];
		if (after !== void 0 && NAME_CHAR.test(after)) return false;
		this.i += k.length;
		return true;
	}
	/** the name directly after `$` — `$ x` is not a variable, as in the reference */
	variableName() {
		const start = this.i;
		while (this.i < this.src.length && NAME_CHAR.test(this.src[this.i])) this.i++;
		if (this.i === start) throw new ParseError(`expected a variable name at offset ${this.i}`);
		return this.src.slice(start, this.i);
	}
	name() {
		this.ws();
		const start = this.i;
		while (this.i < this.src.length && NAME_CHAR.test(this.src[this.i])) this.i++;
		if (this.i === start) throw new ParseError(`expected a name at offset ${this.i}`);
		return this.src.slice(start, this.i);
	}
	string() {
		this.expect("\"");
		let out = "";
		for (;;) {
			if (this.i >= this.src.length) throw new ParseError("unterminated string");
			const c = this.src[this.i++];
			if (c === "\"") return out;
			if (c !== "\\") {
				out += c;
				continue;
			}
			const e = this.src[this.i++];
			if (e === "n") out += "\n";
			else if (e === "t") out += "	";
			else if (e === "r") out += "\r";
			else if (e === "0") out += "\0";
			else if (e === "\"") out += "\"";
			else if (e === "\\") out += "\\";
			else if (e === "u") {
				const m = /^\{([0-9a-fA-F]+)\}/.exec(this.src.slice(this.i));
				if (m) {
					out += String.fromCodePoint(parseInt(m[1], 16));
					this.i += m[0].length;
				} else {
					out += String.fromCharCode(parseInt(this.src.substr(this.i, 4), 16));
					this.i += 4;
				}
			} else out += e;
		}
	}
	tryDate() {
		this.ws();
		const m = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})/.exec(this.src.slice(this.i));
		if (!m) return null;
		const ms = Date.parse(m[0]);
		if (Number.isNaN(ms)) throw new ParseError(`invalid date ${m[0]}`);
		this.i += m[0].length;
		return BigInt(Math.floor(ms / 1e3));
	}
	/** a term that may be a variable (rule/check context) */
	term(allowVariables = true) {
		this.ws();
		const date = this.tryDate();
		if (date !== null) return {
			t: "date",
			v: date
		};
		if (this.peek("\"")) return {
			t: "str",
			v: this.string()
		};
		if (this.eat("$")) {
			if (!allowVariables) throw new ParseError("variables are not allowed in facts");
			return {
				t: "var",
				v: this.varId(this.variableName())
			};
		}
		if (this.keyword("true")) return {
			t: "bool",
			v: true
		};
		if (this.keyword("false")) return {
			t: "bool",
			v: false
		};
		if (this.keyword("null")) return { t: "null" };
		if (this.peek("hex:")) {
			this.i += 4;
			const start = this.i;
			while (this.i < this.src.length && /[0-9a-fA-F]/.test(this.src[this.i])) this.i++;
			const h = this.src.slice(start, this.i);
			if (h.length % 2) throw new ParseError("odd-length hex literal");
			const bytes = new Uint8Array(h.length / 2);
			for (let j = 0; j < bytes.length; j++) bytes[j] = parseInt(h.substr(j * 2, 2), 16);
			return {
				t: "bytes",
				v: bytes
			};
		}
		if (this.peek("[")) return this.array(allowVariables);
		if (this.peek("{")) return this.parameter() ?? this.setOrMap(allowVariables);
		const m = /^-?\d+/.exec(this.src.slice(this.i));
		if (m) {
			this.i += m[0].length;
			return {
				t: "int",
				v: BigInt(m[0])
			};
		}
		throw new ParseError(`unexpected term at offset ${this.i}: ${this.src.slice(this.i, this.i + 20)}`);
	}
	parameter() {
		const m = PARAMETER.exec(this.src.slice(this.i));
		if (!m || m[1] === "true" || m[1] === "false" || m[1] === "null") return null;
		const name = m[1];
		if (!Object.hasOwn(this.params, name)) throw new ParseError(`unbound parameter {${name}}`);
		this.i += m[0].length;
		this.usedParams.add(name);
		return paramTerm(name, this.params[name]);
	}
	array(allowVariables) {
		this.expect("[");
		const items = [];
		if (this.eat("]")) return {
			t: "array",
			v: items
		};
		do
			items.push(this.term(allowVariables));
		while (this.eat(","));
		this.expect("]");
		return {
			t: "array",
			v: items
		};
	}
	setOrMap(allowVariables) {
		this.expect("{");
		if (this.eat(",")) {
			this.expect("}");
			return {
				t: "set",
				v: []
			};
		}
		if (this.eat("}")) return {
			t: "map",
			v: []
		};
		const first = this.term(allowVariables);
		if (this.eat(":")) {
			const entries = [[this.asMapKey(first), this.term(allowVariables)]];
			while (this.eat(",")) {
				if (this.peek("}")) break;
				const k = this.asMapKey(this.term(allowVariables));
				this.expect(":");
				entries.push([k, this.term(allowVariables)]);
			}
			this.expect("}");
			return {
				t: "map",
				v: entries
			};
		}
		const items = [first];
		while (this.eat(",")) {
			if (this.peek("}")) break;
			items.push(this.term(allowVariables));
		}
		this.expect("}");
		return {
			t: "set",
			v: normalizeSet(items)
		};
	}
	asMapKey(t) {
		if (t.t === "int") return {
			t: "int",
			v: t.v
		};
		if (t.t === "str") return {
			t: "str",
			v: t.v
		};
		throw new ParseError("map keys must be integers or strings");
	}
	predicate(allowVariables = true) {
		const name = this.name();
		this.expect("(");
		if (this.peek(")")) throw new ParseError(`predicate ${name} takes at least one term`);
		const terms = [];
		do
			terms.push(this.term(allowVariables));
		while (this.eat(","));
		this.expect(")");
		return {
			name,
			terms
		};
	}
	/** precedence climbing; each level returns opcodes in postfix order */
	expression() {
		return this.orExpr();
	}
	orExpr() {
		let left = this.andExpr();
		while (this.peek("||")) {
			this.i += 2;
			const right = this.andExpr();
			left = [
				...left,
				{
					kind: "closure",
					params: [],
					ops: right
				},
				{
					kind: "binary",
					op: BinaryOp.LazyOr
				}
			];
		}
		return left;
	}
	andExpr() {
		let left = this.comparison();
		while (this.peek("&&")) {
			this.i += 2;
			const right = this.comparison();
			left = [
				...left,
				{
					kind: "closure",
					params: [],
					ops: right
				},
				{
					kind: "binary",
					op: BinaryOp.LazyAnd
				}
			];
		}
		return left;
	}
	comparison() {
		const left = this.bitXor();
		for (const [tok, op] of [
			["<=", BinaryOp.LessOrEqual],
			[">=", BinaryOp.GreaterOrEqual],
			["===", BinaryOp.Equal],
			["!==", BinaryOp.NotEqual],
			["==", BinaryOp.HeterogeneousEqual],
			["!=", BinaryOp.HeterogeneousNotEqual],
			["<", BinaryOp.LessThan],
			[">", BinaryOp.GreaterThan]
		]) if (this.peekOperator(tok)) {
			this.i += tok.length;
			const right = this.bitXor();
			return [
				...left,
				...right,
				{
					kind: "binary",
					op
				}
			];
		}
		return left;
	}
	/** avoids matching "==" when the source really has "===" */
	peekOperator(tok) {
		this.ws();
		if (!this.src.startsWith(tok, this.i)) return false;
		const next = this.src[this.i + tok.length];
		if ((tok === "==" || tok === "!=") && next === "=") return false;
		if ((tok === "<" || tok === ">") && next === "=") return false;
		return true;
	}
	bitXor() {
		let left = this.bitOr();
		while (this.peekOperator("^")) {
			this.i += 1;
			left = [
				...left,
				...this.bitOr(),
				{
					kind: "binary",
					op: BinaryOp.BitwiseXor
				}
			];
		}
		return left;
	}
	bitOr() {
		let left = this.bitAnd();
		while (this.peek("|") && !this.peek("||")) {
			this.i += 1;
			left = [
				...left,
				...this.bitAnd(),
				{
					kind: "binary",
					op: BinaryOp.BitwiseOr
				}
			];
		}
		return left;
	}
	bitAnd() {
		let left = this.additive();
		while (this.peek("&") && !this.peek("&&")) {
			this.i += 1;
			left = [
				...left,
				...this.additive(),
				{
					kind: "binary",
					op: BinaryOp.BitwiseAnd
				}
			];
		}
		return left;
	}
	additive() {
		let left = this.multiplicative();
		for (;;) if (this.peekSign("+")) {
			this.i += 1;
			left = [
				...left,
				...this.multiplicative(),
				{
					kind: "binary",
					op: BinaryOp.Add
				}
			];
		} else if (this.peekSign("-")) {
			this.i += 1;
			left = [
				...left,
				...this.multiplicative(),
				{
					kind: "binary",
					op: BinaryOp.Sub
				}
			];
		} else return left;
	}
	/** `-` starts a negative literal only when it is not an infix position */
	peekSign(tok) {
		this.ws();
		return this.src.startsWith(tok, this.i);
	}
	multiplicative() {
		let left = this.unary();
		for (;;) if (this.peek("*")) {
			this.i += 1;
			left = [
				...left,
				...this.unary(),
				{
					kind: "binary",
					op: BinaryOp.Mul
				}
			];
		} else if (this.peek("/")) {
			this.i += 1;
			left = [
				...left,
				...this.unary(),
				{
					kind: "binary",
					op: BinaryOp.Div
				}
			];
		} else return left;
	}
	unary() {
		if (this.eat("!")) return [...this.unary(), {
			kind: "unary",
			op: UnaryOp.Negate
		}];
		return this.methods(this.primary());
	}
	primary() {
		this.ws();
		if (this.peek("(")) {
			this.i += 1;
			const inner = this.expression();
			this.expect(")");
			return inner;
		}
		return [{
			kind: "value",
			value: this.term()
		}];
	}
	methods(target) {
		let out = target;
		while (this.peek(".")) {
			this.i += 1;
			if (this.peek("extern::")) {
				this.i += 8;
				const fn = this.name();
				this.expect("(");
				if (this.eat(")")) out = [...out, {
					kind: "unary",
					op: UnaryOp.Ffi,
					ffi: fn
				}];
				else {
					const arg = this.expression();
					this.expect(")");
					out = [
						...out,
						...arg,
						{
							kind: "binary",
							op: BinaryOp.Ffi,
							ffi: fn
						}
					];
				}
				continue;
			}
			const method = this.name();
			this.expect("(");
			switch (method) {
				case "length":
					this.expect(")");
					out = [...out, {
						kind: "unary",
						op: UnaryOp.Length
					}];
					break;
				case "type":
					this.expect(")");
					out = [...out, {
						kind: "unary",
						op: UnaryOp.TypeOf
					}];
					break;
				case "any":
				case "all": {
					const closure = this.closure();
					this.expect(")");
					out = [
						...out,
						closure,
						{
							kind: "binary",
							op: method === "any" ? BinaryOp.Any : BinaryOp.All
						}
					];
					break;
				}
				case "try_or": {
					const fallback = this.expression();
					this.expect(")");
					out = [
						{
							kind: "closure",
							params: [],
							ops: out
						},
						...fallback,
						{
							kind: "binary",
							op: BinaryOp.TryOr
						}
					];
					break;
				}
				default: {
					const arg = this.expression();
					this.expect(")");
					const op = {
						contains: BinaryOp.Contains,
						starts_with: BinaryOp.Prefix,
						ends_with: BinaryOp.Suffix,
						matches: BinaryOp.Regex,
						intersection: BinaryOp.Intersection,
						union: BinaryOp.Union,
						get: BinaryOp.Get
					}[method];
					if (op === void 0) throw new ParseError(`unknown method ${method}`);
					out = [
						...out,
						...arg,
						{
							kind: "binary",
							op
						}
					];
				}
			}
		}
		return out;
	}
	closure() {
		const params = [];
		this.ws();
		if (this.eat("(")) this.expect(")");
		else do {
			this.expect("$");
			params.push(this.varId(this.variableName()));
		} while (this.eat(","));
		this.expect("->");
		return {
			kind: "closure",
			params,
			ops: this.expression()
		};
	}
	scopes() {
		const out = [];
		do {
			this.ws();
			if (this.keyword("authority")) out.push({ kind: "authority" });
			else if (this.keyword("previous")) out.push({ kind: "previous" });
			else {
				const alg = this.name();
				this.expect("/");
				const start = this.i;
				while (this.i < this.src.length && /[0-9a-fA-F]/.test(this.src[this.i])) this.i++;
				out.push({
					kind: "publicKey",
					key: `${alg}/${this.src.slice(start, this.i).toLowerCase()}`
				});
			}
		} while (this.eat(","));
		return out;
	}
	/** body of a rule / check / policy: predicates, expressions, trusting */
	ruleBody() {
		const body = [];
		const expressions = [];
		let scopes = [];
		do {
			this.ws();
			if (this.keyword("trusting")) {
				scopes = this.scopes();
				break;
			}
			const save = this.i;
			const asPredicate = this.tryPredicate();
			if (asPredicate) body.push(asPredicate);
			else {
				this.i = save;
				expressions.push(this.expression());
			}
			this.ws();
			if (this.keyword("trusting")) {
				scopes = this.scopes();
				break;
			}
		} while (this.eat(","));
		return {
			body,
			expressions,
			scopes
		};
	}
	/** a predicate is only a predicate if nothing operator-like follows it */
	tryPredicate() {
		const save = this.i;
		try {
			this.ws();
			if (!NAME_CHAR.test(this.src[this.i] ?? "")) return null;
			const p = this.predicate();
			this.ws();
			const rest = this.src.slice(this.i);
			if (rest === "" || /^[,;)]/.test(rest) || /^(or|trusting)\b/.test(rest)) return p;
			this.i = save;
			return null;
		} catch {
			this.i = save;
			return null;
		}
	}
	queries() {
		const out = [];
		do {
			const { body, expressions, scopes } = this.ruleBody();
			out.push({
				head: {
					name: "query",
					terms: []
				},
				body,
				expressions,
				scopes
			});
		} while (this.keyword("or"));
		return out;
	}
	statement() {
		this.ws();
		if (this.keyword("check")) {
			let kind;
			if (this.keyword("if")) kind = "one";
			else if (this.keyword("all")) kind = "all";
			else throw new ParseError("expected \"if\" or \"all\" after \"check\"");
			return {
				k: "check",
				check: {
					queries: this.queries(),
					kind
				}
			};
		}
		if (this.keyword("reject")) {
			if (!this.keyword("if")) throw new ParseError("expected \"if\" after \"reject\"");
			return {
				k: "check",
				check: {
					queries: this.queries(),
					kind: "reject"
				}
			};
		}
		if (this.keyword("allow")) {
			if (!this.keyword("if")) throw new ParseError("expected \"if\" after \"allow\"");
			return {
				k: "policy",
				kind: "allow",
				queries: this.queries()
			};
		}
		if (this.keyword("deny")) {
			if (!this.keyword("if")) throw new ParseError("expected \"if\" after \"deny\"");
			return {
				k: "policy",
				kind: "deny",
				queries: this.queries()
			};
		}
		if (this.keyword("trusting")) return {
			k: "blockScope",
			scopes: this.scopes()
		};
		const head = this.predicate();
		this.ws();
		if (this.eat("<-")) {
			const { body, expressions, scopes } = this.ruleBody();
			return {
				k: "rule",
				rule: {
					head,
					body,
					expressions,
					scopes
				}
			};
		}
		if (head.terms.some((t) => t.t === "var")) throw new ParseError("a fact cannot contain variables");
		return {
			k: "fact",
			fact: { predicate: head }
		};
	}
	parse() {
		const out = [];
		while (!this.eof) {
			out.push(this.statement());
			this.ws();
			this.expect(";");
		}
		return out;
	}
};
/** Datalog pretty-printer (used for error messages and world snapshots). */
const hex$1 = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
/** Datalog string literal: only the quote and the backslash are escaped.
*  Control characters are emitted raw, unlike JSON.stringify. */
const referenceQuote = (v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
/** Characters a display would render as a line break, hide, or reorder: C0/C1
*  controls, DEL, the Unicode line/paragraph separators and the bidi controls. */
const DISPLAY_UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
const NAMED_ESCAPES = {
	"\n": "\\n",
	"\r": "\\r",
	"	": "\\t",
	"\0": "\\0"
};
/** A string literal safe to show a person: every display-unsafe character is
*  escaped, so one string can never look like more than one statement. The
*  parser reads the escapes back to the same string. */
const displayQuote = (v) => referenceQuote(v).replace(DISPLAY_UNSAFE, (c) => NAMED_ESCAPES[c] ?? `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);
let quote = referenceQuote;
function printTerm(t, varName) {
	switch (t.t) {
		case "var": return `$${varName(t.v)}`;
		case "int": return t.v.toString();
		case "str": return quote(t.v);
		case "date": return (/* @__PURE__ */ new Date(Number(t.v) * 1e3)).toISOString().replace(".000Z", "Z");
		case "bytes": return `hex:${hex$1(t.v)}`;
		case "bool": return t.v ? "true" : "false";
		case "null": return "null";
		case "set": return t.v.length === 0 ? "{,}" : `{${t.v.map((x) => printTerm(x, varName)).join(", ")}}`;
		case "array": return `[${t.v.map((x) => printTerm(x, varName)).join(", ")}]`;
		case "map": return t.v.length === 0 ? "{}" : `{${t.v.map(([k, v]) => `${k.t === "int" ? k.v : quote(k.v)}: ${printTerm(v, varName)}`).join(", ")}}`;
	}
}
const printPredicate = (p, varName) => `${p.name}(${p.terms.map((t) => printTerm(t, varName)).join(", ")})`;
const UNARY = {
	[UnaryOp.Negate]: (a) => `!${a}`,
	[UnaryOp.Parens]: (a) => `(${a})`,
	[UnaryOp.Length]: (a) => `${a}.length()`,
	[UnaryOp.TypeOf]: (a) => `${a}.type()`
};
const BINARY = {
	[BinaryOp.LessThan]: (a, b) => `${a} < ${b}`,
	[BinaryOp.GreaterThan]: (a, b) => `${a} > ${b}`,
	[BinaryOp.LessOrEqual]: (a, b) => `${a} <= ${b}`,
	[BinaryOp.GreaterOrEqual]: (a, b) => `${a} >= ${b}`,
	[BinaryOp.Equal]: (a, b) => `${a} === ${b}`,
	[BinaryOp.NotEqual]: (a, b) => `${a} !== ${b}`,
	[BinaryOp.HeterogeneousEqual]: (a, b) => `${a} == ${b}`,
	[BinaryOp.HeterogeneousNotEqual]: (a, b) => `${a} != ${b}`,
	[BinaryOp.Contains]: (a, b) => `${a}.contains(${b})`,
	[BinaryOp.Prefix]: (a, b) => `${a}.starts_with(${b})`,
	[BinaryOp.Suffix]: (a, b) => `${a}.ends_with(${b})`,
	[BinaryOp.Regex]: (a, b) => `${a}.matches(${b})`,
	[BinaryOp.Add]: (a, b) => `${a} + ${b}`,
	[BinaryOp.Sub]: (a, b) => `${a} - ${b}`,
	[BinaryOp.Mul]: (a, b) => `${a} * ${b}`,
	[BinaryOp.Div]: (a, b) => `${a} / ${b}`,
	[BinaryOp.And]: (a, b) => `${a} &&! ${b}`,
	[BinaryOp.Or]: (a, b) => `${a} ||! ${b}`,
	[BinaryOp.Intersection]: (a, b) => `${a}.intersection(${b})`,
	[BinaryOp.Union]: (a, b) => `${a}.union(${b})`,
	[BinaryOp.BitwiseAnd]: (a, b) => `${a} & ${b}`,
	[BinaryOp.BitwiseOr]: (a, b) => `${a} | ${b}`,
	[BinaryOp.BitwiseXor]: (a, b) => `${a} ^ ${b}`,
	[BinaryOp.LazyAnd]: (a, b) => `${a} && ${b}`,
	[BinaryOp.LazyOr]: (a, b) => `${a} || ${b}`,
	[BinaryOp.All]: (a, b) => `${a}.all(${b})`,
	[BinaryOp.Any]: (a, b) => `${a}.any(${b})`,
	[BinaryOp.Get]: (a, b) => `${a}.get(${b})`,
	[BinaryOp.TryOr]: (a, b) => `${a}.try_or(${b})`
};
function printExpression(ops, varName) {
	const stack = [];
	for (const op of ops) if (op.kind === "value") stack.push(printTerm(op.value, varName));
	else if (op.kind === "closure") stack.push(`${op.params.map((p) => `$${varName(p)}`).join(", ")}${op.params.length ? " -> " : ""}${printExpression(op.ops, varName)}`);
	else if (op.kind === "unary") {
		const a = stack.pop() ?? "";
		stack.push(op.ffi ? `${a}.extern::${op.ffi}()` : UNARY[op.op]?.(a) ?? a);
	} else {
		const b = stack.pop() ?? "";
		const a = stack.pop() ?? "";
		stack.push(op.ffi ? `${a}.extern::${op.ffi}(${b})` : BINARY[op.op]?.(a, b) ?? `${a} ? ${b}`);
	}
	return stack.join(" ");
}
function printScopes(scopes) {
	if (scopes.length === 0) return "";
	return ` trusting ${scopes.map((s) => s.kind === "authority" ? "authority" : s.kind === "previous" ? "previous" : s.key).join(", ")}`;
}
/** the body of a rule, check or policy: predicates, then expressions */
function printQuery(r, varName) {
	return [...r.body.map((p) => printPredicate(p, varName)), ...r.expressions.map((e) => printExpression(e, varName))].join(", ") + printScopes(r.scopes);
}
function printCheck(c, varName) {
	return (c.kind === "all" ? "check all " : c.kind === "reject" ? "reject if " : "check if ") + c.queries.map((q) => printQuery(q, varName)).join(" or ");
}
function printPolicy(kind, queries, varName) {
	return `${kind} if ` + queries.map((q) => printQuery(q, varName)).join(" or ");
}
function printRule(r, varName) {
	const parts = [...r.body.map((p) => printPredicate(p, varName)), ...r.expressions.map((e) => printExpression(e, varName))];
	return `${printPredicate(r.head, varName)} <- ${parts.join(", ")}` + printScopes(r.scopes);
}
/**
* One block as Datalog source: its block-level `trusting` line, then its facts,
* rules and checks, one statement per line, each ending with `;`. The text parses
* back to the same block — show it on an approval screen or in a log. Strings
* have their control, line-separator and bidi characters escaped (`\n`,
* `\u{202e}`), so a value cannot display as extra statements.
*/
function printBlock(block) {
	const varName = (id) => block.varNames?.get(id) ?? String(id);
	const lines = [];
	quote = displayQuote;
	try {
		if (block.scopes.length > 0) lines.push(`${printScopes(block.scopes).trim()};`);
		for (const f of block.facts) lines.push(`${printPredicate(f.predicate, varName)};`);
		for (const r of block.rules) lines.push(`${printRule(r, varName)};`);
		for (const c of block.checks) lines.push(`${printCheck(c, varName)};`);
	} finally {
		quote = referenceQuote;
	}
	return lines.join("\n");
}
/**
* Strict proto2 codec for the Biscuit schema.
*
* Written against src/schema.proto. Unlike a generated codec it: decodes
* int64/uint64 as BigInt, tracks proto2 `optional` presence, validates UTF-8
* strictly, and rejects unknown fields, wrong wire types and missing
* `required` fields.
*/
var ProtoError = class extends Error {};
const utf8 = new TextDecoder("utf-8", { fatal: true });
const utf8enc = new TextEncoder();
var Reader = class Reader {
	buf;
	end;
	pos;
	constructor(buf, pos = 0, end = buf.length) {
		this.buf = buf;
		this.end = end;
		this.pos = pos;
	}
	get done() {
		return this.pos >= this.end;
	}
	byte() {
		if (this.pos >= this.end) throw new ProtoError("unexpected end of buffer");
		return this.buf[this.pos++];
	}
	varint() {
		let result = 0n;
		let shift = 0n;
		let b;
		do {
			if (shift > 63n) throw new ProtoError("varint overflow");
			b = this.byte();
			result |= BigInt(b & 127) << shift;
			shift += 7n;
		} while (b & 128);
		return BigInt.asUintN(64, result);
	}
	varintNum() {
		const v = this.varint();
		if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProtoError("varint too large for a number");
		return Number(v);
	}
	bytes() {
		const len = this.varintNum();
		if (this.pos + len > this.end) throw new ProtoError("length-delimited field overruns buffer");
		const out = this.buf.subarray(this.pos, this.pos + len);
		this.pos += len;
		return out;
	}
	string() {
		try {
			return utf8.decode(this.bytes());
		} catch {
			throw new ProtoError("invalid UTF-8 in string field");
		}
	}
	sub() {
		const b = this.bytes();
		return new Reader(b, 0, b.length);
	}
};
function readFields(r, handler) {
	while (!r.done) {
		const tag = r.varintNum();
		const field = tag >> 3;
		const wire = tag & 7;
		if (field === 0) throw new ProtoError("invalid field number 0");
		handler(field, wire, r);
	}
}
function expect(wire, want, field) {
	if (wire !== want) throw new ProtoError(`wrong wire type ${wire} for field ${field}`);
}
function required(v, name) {
	if (v === void 0) throw new ProtoError(`missing required field ${name}`);
	return v;
}
var Writer = class Writer {
	buf = /* @__PURE__ */ new Uint8Array(256);
	pos = 0;
	grow(n) {
		if (this.pos + n <= this.buf.length) return;
		let len = this.buf.length;
		while (len < this.pos + n) len *= 2;
		const next = new Uint8Array(len);
		next.set(this.buf.subarray(0, this.pos));
		this.buf = next;
	}
	varint(v) {
		let x = BigInt.asUintN(64, BigInt(v));
		this.grow(10);
		do {
			let b = Number(x & 127n);
			x >>= 7n;
			if (x) b |= 128;
			this.buf[this.pos++] = b;
		} while (x);
	}
	tag(field, wire) {
		this.varint(field << 3 | wire);
	}
	varintField(field, v) {
		this.tag(field, 0);
		this.varint(v);
	}
	bytesField(field, v) {
		this.tag(field, 2);
		this.varint(v.length);
		this.grow(v.length);
		this.buf.set(v, this.pos);
		this.pos += v.length;
	}
	stringField(field, v) {
		this.bytesField(field, utf8enc.encode(v));
	}
	messageField(field, write, v) {
		const w = new Writer();
		write(v, w);
		this.bytesField(field, w.finish());
	}
	finish() {
		return this.buf.slice(0, this.pos);
	}
};
function readPublicKey(r) {
	let algorithm;
	let key;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 0, f);
			algorithm = rr.varintNum();
		} else if (f === 2) {
			expect(w, 2, f);
			key = rr.bytes();
		} else throw new ProtoError(`unknown field ${f} in PublicKey`);
	});
	const alg = required(algorithm, "PublicKey.algorithm");
	if (alg !== 0 && alg !== 1) throw new ProtoError(`unknown signature algorithm ${alg}`);
	return {
		algorithm: alg,
		key: required(key, "PublicKey.key")
	};
}
function readExternalSignature(r) {
	let signature;
	let publicKey;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 2, f);
			signature = rr.bytes();
		} else if (f === 2) {
			expect(w, 2, f);
			publicKey = readPublicKey(rr.sub());
		} else throw new ProtoError(`unknown field ${f} in ExternalSignature`);
	});
	return {
		signature: required(signature, "ExternalSignature.signature"),
		publicKey: required(publicKey, "ExternalSignature.publicKey")
	};
}
function readSignedBlock(r) {
	const out = {};
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 2, f);
			out.block = rr.bytes();
		} else if (f === 2) {
			expect(w, 2, f);
			out.nextKey = readPublicKey(rr.sub());
		} else if (f === 3) {
			expect(w, 2, f);
			out.signature = rr.bytes();
		} else if (f === 4) {
			expect(w, 2, f);
			out.externalSignature = readExternalSignature(rr.sub());
		} else if (f === 5) {
			expect(w, 0, f);
			out.version = rr.varintNum();
		} else throw new ProtoError(`unknown field ${f} in SignedBlock`);
	});
	return {
		block: required(out.block, "SignedBlock.block"),
		nextKey: required(out.nextKey, "SignedBlock.nextKey"),
		signature: required(out.signature, "SignedBlock.signature"),
		externalSignature: out.externalSignature,
		version: out.version
	};
}
function decodeBiscuit(buf) {
	const r = new Reader(buf);
	let rootKeyId;
	let authority;
	const blocks = [];
	let proof;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 0, f);
			rootKeyId = rr.varintNum();
		} else if (f === 2) {
			expect(w, 2, f);
			authority = readSignedBlock(rr.sub());
		} else if (f === 3) {
			expect(w, 2, f);
			blocks.push(readSignedBlock(rr.sub()));
		} else if (f === 4) {
			expect(w, 2, f);
			readFields(rr.sub(), (pf, pw, pr) => {
				if (pf === 1) {
					expect(pw, 2, pf);
					proof = {
						kind: "nextSecret",
						value: pr.bytes()
					};
				} else if (pf === 2) {
					expect(pw, 2, pf);
					proof = {
						kind: "finalSignature",
						value: pr.bytes()
					};
				} else throw new ProtoError(`unknown field ${pf} in Proof`);
			});
		} else throw new ProtoError(`unknown field ${f} in Biscuit`);
	});
	return {
		rootKeyId,
		authority: required(authority, "Biscuit.authority"),
		blocks,
		proof: required(proof, "Biscuit.proof")
	};
}
function readTerm(r) {
	let out;
	readFields(r, (f, w, rr) => {
		switch (f) {
			case 1:
				expect(w, 0, f);
				out = {
					kind: "variable",
					value: rr.varintNum()
				};
				break;
			case 2:
				expect(w, 0, f);
				out = {
					kind: "integer",
					value: BigInt.asIntN(64, rr.varint())
				};
				break;
			case 3:
				expect(w, 0, f);
				out = {
					kind: "string",
					value: rr.varintNum()
				};
				break;
			case 4:
				expect(w, 0, f);
				out = {
					kind: "date",
					value: rr.varint()
				};
				break;
			case 5:
				expect(w, 2, f);
				out = {
					kind: "bytes",
					value: rr.bytes()
				};
				break;
			case 6:
				expect(w, 0, f);
				out = {
					kind: "bool",
					value: rr.varintNum() !== 0
				};
				break;
			case 7: {
				expect(w, 2, f);
				const set = [];
				readFields(rr.sub(), (sf, sw, sr) => {
					if (sf !== 1) throw new ProtoError(`unknown field ${sf} in TermSet`);
					expect(sw, 2, sf);
					set.push(readTerm(sr.sub()));
				});
				out = {
					kind: "set",
					value: set
				};
				break;
			}
			case 8:
				expect(w, 2, f);
				rr.bytes();
				out = { kind: "null" };
				break;
			case 9: {
				expect(w, 2, f);
				const arr = [];
				readFields(rr.sub(), (af, aw, ar) => {
					if (af !== 1) throw new ProtoError(`unknown field ${af} in Array`);
					expect(aw, 2, af);
					arr.push(readTerm(ar.sub()));
				});
				out = {
					kind: "array",
					value: arr
				};
				break;
			}
			case 10: {
				expect(w, 2, f);
				const entries = [];
				readFields(rr.sub(), (mf, mw, mr) => {
					if (mf !== 1) throw new ProtoError(`unknown field ${mf} in Map`);
					expect(mw, 2, mf);
					entries.push(readMapEntry(mr.sub()));
				});
				out = {
					kind: "map",
					value: entries
				};
				break;
			}
			default: throw new ProtoError(`unknown field ${f} in Term`);
		}
	});
	return required(out, "Term.Content");
}
function readMapEntry(r) {
	let key;
	let value;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 2, f);
			readFields(rr.sub(), (kf, kw, kr) => {
				if (kf === 1) {
					expect(kw, 0, kf);
					key = {
						kind: "integer",
						value: BigInt.asIntN(64, kr.varint())
					};
				} else if (kf === 2) {
					expect(kw, 0, kf);
					key = {
						kind: "string",
						value: kr.varintNum()
					};
				} else throw new ProtoError(`unknown field ${kf} in MapKey`);
			});
		} else if (f === 2) {
			expect(w, 2, f);
			value = readTerm(rr.sub());
		} else throw new ProtoError(`unknown field ${f} in MapEntry`);
	});
	return {
		key: required(key, "MapEntry.key"),
		value: required(value, "MapEntry.value")
	};
}
function readPredicate(r) {
	let name;
	const terms = [];
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 0, f);
			name = rr.varintNum();
		} else if (f === 2) {
			expect(w, 2, f);
			terms.push(readTerm(rr.sub()));
		} else throw new ProtoError(`unknown field ${f} in Predicate`);
	});
	return {
		name: required(name, "Predicate.name"),
		terms
	};
}
function readOp(r) {
	let out;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 2, f);
			out = {
				kind: "value",
				value: readTerm(rr.sub())
			};
		} else if (f === 2 || f === 3) {
			expect(w, 2, f);
			let op;
			let ffiName;
			readFields(rr.sub(), (of_, ow, or_) => {
				if (of_ === 1) {
					expect(ow, 0, of_);
					op = or_.varintNum();
				} else if (of_ === 2) {
					expect(ow, 0, of_);
					ffiName = or_.varintNum();
				} else throw new ProtoError(`unknown field ${of_} in Op`);
			});
			out = {
				kind: f === 2 ? "unary" : "binary",
				op: required(op, "Op.kind"),
				ffiName
			};
		} else if (f === 4) {
			expect(w, 2, f);
			const params = [];
			const ops = [];
			readFields(rr.sub(), (cf, cw, cr) => {
				if (cf === 1) {
					if (cw === 0) params.push(cr.varintNum());
					else if (cw === 2) {
						const packed = cr.sub();
						while (!packed.done) params.push(packed.varintNum());
					} else throw new ProtoError("bad wire type for OpClosure.params");
				} else if (cf === 2) {
					expect(cw, 2, cf);
					ops.push(readOp(cr.sub()));
				} else throw new ProtoError(`unknown field ${cf} in OpClosure`);
			});
			out = {
				kind: "closure",
				params,
				ops
			};
		} else throw new ProtoError(`unknown field ${f} in Op`);
	});
	return required(out, "Op.Content");
}
function readScope(r) {
	let out;
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 0, f);
			const v = rr.varintNum();
			if (v !== 0 && v !== 1) throw new ProtoError(`unknown scope type ${v}`);
			out = {
				kind: "type",
				value: v
			};
		} else if (f === 2) {
			expect(w, 0, f);
			out = {
				kind: "publicKey",
				value: Number(BigInt.asIntN(64, rr.varint()))
			};
		} else throw new ProtoError(`unknown field ${f} in Scope`);
	});
	return required(out, "Scope.Content");
}
function readRule(r) {
	let head;
	const body = [];
	const expressions = [];
	const scope = [];
	readFields(r, (f, w, rr) => {
		if (f === 1) {
			expect(w, 2, f);
			head = readPredicate(rr.sub());
		} else if (f === 2) {
			expect(w, 2, f);
			body.push(readPredicate(rr.sub()));
		} else if (f === 3) {
			expect(w, 2, f);
			const ops = [];
			readFields(rr.sub(), (ef, ew, er) => {
				if (ef !== 1) throw new ProtoError(`unknown field ${ef} in Expression`);
				expect(ew, 2, ef);
				ops.push(readOp(er.sub()));
			});
			expressions.push(ops);
		} else if (f === 4) {
			expect(w, 2, f);
			scope.push(readScope(rr.sub()));
		} else throw new ProtoError(`unknown field ${f} in Rule`);
	});
	return {
		head: required(head, "Rule.head"),
		body,
		expressions,
		scope
	};
}
function decodeBlock(buf) {
	const out = {
		symbols: [],
		facts: [],
		rules: [],
		checks: [],
		scope: [],
		publicKeys: []
	};
	readFields(new Reader(buf), (f, w, rr) => {
		switch (f) {
			case 1:
				expect(w, 2, f);
				out.symbols.push(rr.string());
				break;
			case 2:
				expect(w, 2, f);
				out.context = rr.string();
				break;
			case 3:
				expect(w, 0, f);
				out.version = rr.varintNum();
				break;
			case 4: {
				expect(w, 2, f);
				let pred;
				readFields(rr.sub(), (ff, fw, fr) => {
					if (ff !== 1) throw new ProtoError(`unknown field ${ff} in Fact`);
					expect(fw, 2, ff);
					pred = readPredicate(fr.sub());
				});
				out.facts.push(required(pred, "Fact.predicate"));
				break;
			}
			case 5:
				expect(w, 2, f);
				out.rules.push(readRule(rr.sub()));
				break;
			case 6: {
				expect(w, 2, f);
				const queries = [];
				let kind;
				readFields(rr.sub(), (cf, cw, cr) => {
					if (cf === 1) {
						expect(cw, 2, cf);
						queries.push(readRule(cr.sub()));
					} else if (cf === 2) {
						expect(cw, 0, cf);
						kind = cr.varintNum();
					} else throw new ProtoError(`unknown field ${cf} in Check`);
				});
				if (kind !== void 0 && kind !== 0 && kind !== 1 && kind !== 2) throw new ProtoError(`unknown check kind ${kind}`);
				out.checks.push({
					queries,
					kind
				});
				break;
			}
			case 7:
				expect(w, 2, f);
				out.scope.push(readScope(rr.sub()));
				break;
			case 8:
				expect(w, 2, f);
				out.publicKeys.push(readPublicKey(rr.sub()));
				break;
			default: throw new ProtoError(`unknown field ${f} in Block`);
		}
	});
	return out;
}
function writePublicKey(v, w) {
	w.varintField(1, v.algorithm);
	w.bytesField(2, v.key);
}
function writeSignedBlock(v, w) {
	w.bytesField(1, v.block);
	w.messageField(2, writePublicKey, v.nextKey);
	w.bytesField(3, v.signature);
	if (v.externalSignature !== void 0) w.messageField(4, (e, ww) => {
		ww.bytesField(1, e.signature);
		ww.messageField(2, writePublicKey, e.publicKey);
	}, v.externalSignature);
	if (v.version !== void 0) w.varintField(5, v.version);
}
function encodeBiscuit(v) {
	const w = new Writer();
	if (v.rootKeyId !== void 0) w.varintField(1, v.rootKeyId);
	w.messageField(2, writeSignedBlock, v.authority);
	for (const b of v.blocks) w.messageField(3, writeSignedBlock, b);
	w.messageField(4, (p, ww) => ww.bytesField(p.kind === "nextSecret" ? 1 : 2, p.value), v.proof);
	return w.finish();
}
function writeTerm(t, w) {
	switch (t.kind) {
		case "variable":
			w.varintField(1, t.value);
			break;
		case "integer":
			w.varintField(2, t.value);
			break;
		case "string":
			w.varintField(3, t.value);
			break;
		case "date":
			w.varintField(4, t.value);
			break;
		case "bytes":
			w.bytesField(5, t.value);
			break;
		case "bool":
			w.varintField(6, t.value ? 1 : 0);
			break;
		case "set":
			w.messageField(7, (items, ww) => {
				for (const i of items) ww.messageField(1, writeTerm, i);
			}, t.value);
			break;
		case "null":
			w.bytesField(8, /* @__PURE__ */ new Uint8Array(0));
			break;
		case "array":
			w.messageField(9, (items, ww) => {
				for (const i of items) ww.messageField(1, writeTerm, i);
			}, t.value);
			break;
		case "map": w.messageField(10, (entries, ww) => {
			for (const e of entries) ww.messageField(1, (en, w3) => {
				w3.messageField(1, (k, w4) => w4.varintField(k.kind === "integer" ? 1 : 2, k.value), en.key);
				w3.messageField(2, writeTerm, en.value);
			}, e);
		}, t.value);
	}
}
function writePredicate(p, w) {
	w.varintField(1, p.name);
	for (const t of p.terms) w.messageField(2, writeTerm, t);
}
function writeOp(op, w) {
	switch (op.kind) {
		case "value":
			w.messageField(1, writeTerm, op.value);
			break;
		case "unary":
		case "binary":
			w.messageField(op.kind === "unary" ? 2 : 3, (o, ww) => {
				ww.varintField(1, o.op);
				if (o.ffiName !== void 0) ww.varintField(2, o.ffiName);
			}, op);
			break;
		case "closure": w.messageField(4, (c, ww) => {
			for (const p of c.params) ww.varintField(1, p);
			for (const o of c.ops) ww.messageField(2, writeOp, o);
		}, op);
	}
}
function writeScope(s, w) {
	w.varintField(s.kind === "type" ? 1 : 2, s.value);
}
function writeRule(r, w) {
	w.messageField(1, writePredicate, r.head);
	for (const p of r.body) w.messageField(2, writePredicate, p);
	for (const e of r.expressions) w.messageField(3, (ops, ww) => {
		for (const o of ops) ww.messageField(1, writeOp, o);
	}, e);
	for (const s of r.scope) w.messageField(4, writeScope, s);
}
function encodeBlock(b) {
	const w = new Writer();
	for (const s of b.symbols) w.stringField(1, s);
	if (b.context !== void 0) w.stringField(2, b.context);
	if (b.version !== void 0) w.varintField(3, b.version);
	for (const f of b.facts) w.messageField(4, (p, ww) => ww.messageField(1, writePredicate, p), f);
	for (const r of b.rules) w.messageField(5, writeRule, r);
	for (const c of b.checks) w.messageField(6, (ch, ww) => {
		for (const q of ch.queries) ww.messageField(1, writeRule, q);
		if (ch.kind !== void 0) ww.varintField(2, ch.kind);
	}, c);
	for (const s of b.scope) w.messageField(7, writeScope, s);
	for (const k of b.publicKeys) w.messageField(8, writePublicKey, k);
	return w.finish();
}
var VersionError = class extends Error {};
/** null, or a set containing null — arrays and maps are deliberately not
*  flagged here, matching the reference implementation */
const isV33Term = (t) => t.t === "null" || t.t === "set" && t.v.some((x) => x.t === "null");
const hasV33Predicate = (p) => p.terms.some(isV33Term);
const hasV31Op = (expressions) => expressions.some((ops) => ops.some((op) => op.kind === "binary" && (op.op === BinaryOp.BitwiseAnd || op.op === BinaryOp.BitwiseOr || op.op === BinaryOp.BitwiseXor || op.op === BinaryOp.NotEqual)));
const hasV33Op = (expressions) => expressions.some((ops) => ops.some((op) => {
	if (op.kind === "value") return isV33Term(op.value);
	if (op.kind === "closure") return true;
	if (op.kind === "unary") return op.op === UnaryOp.TypeOf || op.op === UnaryOp.Ffi;
	return op.op === BinaryOp.HeterogeneousEqual || op.op === BinaryOp.HeterogeneousNotEqual || op.op === BinaryOp.LazyAnd || op.op === BinaryOp.LazyOr || op.op === BinaryOp.All || op.op === BinaryOp.Any || op.op === BinaryOp.Ffi;
}));
function blockFeatures(c) {
	const queries = c.checks.flatMap((ch) => ch.queries);
	const scopes = c.scopes.length > 0 || c.rules.some((r) => r.scopes.length > 0) || queries.some((q) => q.scopes.length > 0);
	const checkAll = c.checks.some((ch) => ch.kind === "all");
	let v33 = c.checks.some((ch) => ch.kind === "reject");
	const v31 = c.rules.some((r) => hasV31Op(r.expressions)) || queries.some((q) => hasV31Op(q.expressions));
	if (!v33) v33 = c.rules.some((r) => hasV33Predicate(r.head) || r.body.some(hasV33Predicate) || hasV33Op(r.expressions)) || queries.some((q) => q.body.some(hasV33Predicate) || hasV33Op(q.expressions));
	if (!v33) v33 = c.facts.some((f) => hasV33Predicate(f.predicate));
	return {
		scopes,
		v31,
		checkAll,
		v33
	};
}
/** the lowest version that can legally carry this block's content */
function requiredVersion(c) {
	const f = blockFeatures(c);
	if (f.v33) return 6;
	if (f.scopes || f.v31 || f.checkAll) return 4;
	return 3;
}
/**
* Rejects a block whose declared version is out of range, or which uses a
* feature newer than that version. `rawChecks` is needed because the gate on
* check kinds distinguishes an absent kind from an explicit `One`.
*/
function validateBlockVersion(declared, rawChecks, hasExternalKey, content) {
	const version = declared ?? 0;
	if (version < 3 || version > 6) throw new VersionError(`unsupported datalog version ${version}: supported versions are 3 to 6`);
	if (version < 6) for (const c of rawChecks) {
		if (version < 4 && c.kind !== void 0) throw new VersionError("check kinds are only supported on datalog v3.1+ blocks");
		if (version < 6 && c.kind === 2) throw new VersionError("reject if is only supported in datalog v3.3+");
	}
	if (version < 5 && hasExternalKey) throw new VersionError("third-party blocks are only supported in datalog v3.2+");
	const f = blockFeatures(content);
	if (version < 4) {
		if (f.scopes) throw new VersionError("scopes are only supported in datalog v3.1+");
		if (f.v31) throw new VersionError("bitwise operators and != are only supported in datalog v3.1+");
		if (f.checkAll) throw new VersionError("check all is only supported in datalog v3.1+");
	} else if (version < 6 && f.v33) throw new VersionError("maps, arrays, null, closures are only supported in datalog v3.3+");
}
/**
* Turns a serialized token plus authorizer code into an authorization result,
* mirroring the evaluation order of the reference implementation.
*/
const DEFAULT_SYMBOLS = [
	"read",
	"write",
	"resource",
	"operation",
	"right",
	"time",
	"role",
	"owner",
	"tenant",
	"namespace",
	"user",
	"team",
	"service",
	"admin",
	"email",
	"group",
	"member",
	"ip_address",
	"client",
	"client_ip",
	"domain",
	"path",
	"version",
	"cluster",
	"node",
	"hostname",
	"nonce",
	"query"
];
const OFFSET$1 = 1024;
var TokenError = class extends Error {
	kind;
	constructor(kind, message) {
		super(message);
		this.kind = kind;
	}
};
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
const keyString = (algorithm, key) => `${algorithm === 0 ? "ed25519" : "secp256r1"}/${hex(key)}`;
var Symbols = class {
	table;
	keys;
	constructor(table, keys) {
		this.table = table;
		this.keys = keys;
	}
	get(index) {
		if (index < OFFSET$1) {
			const s = DEFAULT_SYMBOLS[index];
			if (s === void 0) throw new TokenError("Symbol", `unknown default symbol ${index}`);
			return s;
		}
		const s = this.table[index - OFFSET$1];
		if (s === void 0) throw new TokenError("Symbol", `unknown symbol ${index}`);
		return s;
	}
	publicKey(index) {
		const k = this.keys[index];
		if (k === void 0) throw new TokenError("Symbol", `unknown public key ${index}`);
		return k;
	}
};
function convTerm(t, s) {
	switch (t.kind) {
		case "variable": return {
			t: "var",
			v: t.value
		};
		case "integer": return {
			t: "int",
			v: t.value
		};
		case "string": return {
			t: "str",
			v: s.get(t.value)
		};
		case "date": return {
			t: "date",
			v: t.value
		};
		case "bytes": return {
			t: "bytes",
			v: t.value
		};
		case "bool": return {
			t: "bool",
			v: t.value
		};
		case "null": return { t: "null" };
		case "set": return {
			t: "set",
			v: normalizeSet(t.value.map((x) => convTerm(x, s)))
		};
		case "array": return {
			t: "array",
			v: t.value.map((x) => convTerm(x, s))
		};
		case "map": return {
			t: "map",
			v: t.value.map((e) => [e.key.kind === "integer" ? {
				t: "int",
				v: e.key.value
			} : {
				t: "str",
				v: s.get(e.key.value)
			}, convTerm(e.value, s)])
		};
	}
}
const convPredicate = (p, s) => ({
	name: s.get(p.name),
	terms: p.terms.map((t) => convTerm(t, s))
});
function convOps(ops, s) {
	return ops.map((op) => {
		switch (op.kind) {
			case "value": return {
				kind: "value",
				value: convTerm(op.value, s)
			};
			case "unary": return {
				kind: "unary",
				op: op.op,
				ffi: op.ffiName !== void 0 ? s.get(op.ffiName) : void 0
			};
			case "binary": return {
				kind: "binary",
				op: op.op,
				ffi: op.ffiName !== void 0 ? s.get(op.ffiName) : void 0
			};
			case "closure": return {
				kind: "closure",
				params: op.params,
				ops: convOps(op.ops, s)
			};
			default: throw new ProtoError(`unknown expression op kind ${op.kind}`);
		}
	});
}
const convScope = (sc, s) => sc.kind === "type" ? sc.value === 0 ? { kind: "authority" } : { kind: "previous" } : {
	kind: "publicKey",
	key: s.publicKey(sc.value)
};
const convRule = (r, s) => ({
	head: convPredicate(r.head, s),
	body: r.body.map((p) => convPredicate(p, s)),
	expressions: r.expressions.map((e) => convOps(e, s)),
	scopes: r.scope.map((sc) => convScope(sc, s))
});
function convBlock(b, s, externalKey) {
	const varNames = /* @__PURE__ */ new Map();
	const collectTerm = (t) => {
		if (t.kind === "variable") varNames.set(t.value, s.get(t.value));
		else if (t.kind === "set" || t.kind === "array") t.value.forEach(collectTerm);
		else if (t.kind === "map") t.value.forEach((e) => {
			collectTerm(e.value);
		});
	};
	const collectOps = (ops) => {
		for (const op of ops) if (op.kind === "value") collectTerm(op.value);
		else if (op.kind === "closure") {
			for (const param of op.params) varNames.set(param, s.get(param));
			collectOps(op.ops);
		}
	};
	const collect = (r) => {
		for (const p of [r.head, ...r.body]) p.terms.forEach(collectTerm);
		r.expressions.forEach(collectOps);
	};
	for (const r of b.rules) collect(r);
	for (const c of b.checks) for (const q of c.queries) collect(q);
	return {
		varNames,
		facts: b.facts.map((f) => ({ predicate: convPredicate(f, s) })),
		rules: b.rules.map((r) => convRule(r, s)),
		checks: b.checks.map((c) => ({
			queries: c.queries.map((q) => convRule(q, s)),
			kind: c.kind === 1 ? "all" : c.kind === 2 ? "reject" : "one"
		})),
		scopes: b.scope.map((sc) => convScope(sc, s)),
		externalKey
	};
}
function loadToken(bytes, rootPublicKey, rootAlgorithm = 0) {
	const token = decodeBiscuit(bytes);
	verifyToken$1(token, rootPublicKey, rootAlgorithm);
	return toLoadedToken(token);
}
/**
* `loadToken`, verifying signatures with the platform's WebCrypto Ed25519 where
* available — see `verifyTokenAsync`. Same result, same errors.
*/
async function loadTokenAsync(bytes, rootPublicKey, rootAlgorithm = 0) {
	const token = decodeBiscuit(bytes);
	await verifyTokenAsync(token, rootPublicKey, rootAlgorithm);
	return toLoadedToken(token);
}
function toLoadedToken(token) {
	const signed = [token.authority, ...token.blocks];
	const decoded = signed.map((sb) => decodeBlock(sb.block));
	const globalSymbols = [];
	const globalKeys = [];
	const extend = (list, items) => {
		for (const i of items) if (!list.includes(i)) list.push(i);
	};
	const blocks = [];
	const publicKeyToBlockIds = /* @__PURE__ */ new Map();
	for (let id = 0; id < decoded.length; id++) {
		const raw = decoded[id];
		const ext = signed[id].externalSignature;
		const externalKey = ext ? keyString(ext.publicKey.algorithm, ext.publicKey.key) : void 0;
		const blockKeys = raw.publicKeys.map((k) => keyString(k.algorithm, k.key));
		if (externalKey === void 0) {
			for (const sym of raw.symbols) {
				if (globalSymbols.includes(sym)) throw new TokenError("Format", "symbol table overlap");
				globalSymbols.push(sym);
			}
			extend(globalKeys, blockKeys);
			const block = convBlock(raw, new Symbols(globalSymbols, globalKeys), void 0);
			validateBlockVersion(raw.version, raw.checks, false, block);
			blocks.push(block);
		} else {
			const block = convBlock(raw, new Symbols(raw.symbols, blockKeys), externalKey);
			validateBlockVersion(raw.version, raw.checks, true, block);
			blocks.push(block);
			extend(globalKeys, blockKeys);
			const ids = publicKeyToBlockIds.get(externalKey) ?? [];
			ids.push(id);
			publicKeyToBlockIds.set(externalKey, ids);
		}
	}
	return {
		blocks,
		publicKeyToBlockIds,
		revocationIds: revocationIds(token).map(hex),
		rootKeyId: token.rootKeyId
	};
}
/** a block rule whose head uses a variable the body never binds is invalid */
function headVariablesAreBound(rule) {
	const bound = /* @__PURE__ */ new Set();
	for (const p of rule.body) for (const t of p.terms) if (t.t === "var") bound.add(t.v);
	return rule.head.terms.every((t) => t.t !== "var" || bound.has(t.v));
}
/**
* Parse authorizer (or block) source. `{name}` parameters are bound from
* `params` as terms; an unbound or an unused parameter is a `ParseError`, as it
* is in the reference.
*/
function parseAuthorizer(src, params) {
	const out = {
		facts: [],
		rules: [],
		checks: [],
		policies: [],
		scopes: [],
		varNames: /* @__PURE__ */ new Map()
	};
	const parser = new Parser(src, void 0, params);
	const statements = parser.parse();
	const unused = parser.unusedParameters();
	if (unused.length > 0) throw new ParseError(`unused parameter${unused.length > 1 ? "s" : ""} {${unused.join("}, {")}}`);
	out.varNames = parser.variableNames();
	for (const st of statements) if (st.k === "fact") out.facts.push(st.fact);
	else if (st.k === "rule") out.rules.push(st.rule);
	else if (st.k === "check") out.checks.push(st.check);
	else if (st.k === "policy") out.policies.push({
		kind: st.kind,
		queries: st.queries
	});
	else out.scopes.push(...st.scopes);
	return out;
}
function authorize(token, authorizerSrc, options = {}) {
	return evaluate(token, authorizerSrc, options).result;
}
const EMPTY_WORLD = {
	facts: [],
	rules: [],
	checks: [],
	policies: []
};
const NO_TOKEN = {
	blocks: [],
	publicKeyToBlockIds: /* @__PURE__ */ new Map(),
	revocationIds: []
};
/**
* Run the authorizer against a verified token — or against no token at all,
* for a decision made from the authorizer's own facts and rules.
*/
function evaluate(loadedToken, authorizerSrc, options = {}) {
	const token = loadedToken ?? NO_TOKEN;
	const limits = options.limits ?? DEFAULT_LIMITS;
	let code;
	try {
		code = parseAuthorizer(authorizerSrc, options.params);
	} catch (e) {
		return unusable({
			kind: "format",
			error: e.message
		});
	}
	const world = new World();
	if (options.externs) world.externs = options.externs;
	const keys = token.publicKeyToBlockIds;
	const blockTrusted = [];
	for (let id = 0; id < token.blocks.length; id++) {
		const block = token.blocks[id];
		const trusted = trustedOriginsFromScopes(block.scopes, TrustedOrigins.default(), id, keys);
		blockTrusted.push(trusted);
		const origin = Origin.of(id);
		for (const f of block.facts) world.addFact(origin, f);
		for (const r of block.rules) {
			if (!headVariablesAreBound(r)) return unusable({
				kind: "invalidBlockRule",
				blockId: 0,
				rule: printRule(r, (v) => block.varNames.get(v) ?? String(v))
			});
			world.addRule(id, trustedOriginsFromScopes(r.scopes, trusted, id, keys), r);
		}
	}
	const authorizerTrusted = trustedOriginsFromScopes(code.scopes, TrustedOrigins.default(), AUTHORIZER, keys);
	const authorizerOrigin = Origin.of(AUTHORIZER);
	for (const f of code.facts) world.addFact(authorizerOrigin, f);
	for (const r of code.rules) world.addRule(AUTHORIZER, trustedOriginsFromScopes(r.scopes, authorizerTrusted, AUTHORIZER, keys), r);
	const name = (id) => id === 0xffffffff ? (v) => code.varNames.get(v) ?? String(v) : (v) => token.blocks[id]?.varNames.get(v) ?? String(v);
	const blockId = (id) => id === 0xffffffff ? null : id;
	const AUTHORIZER_U64 = Number(18446744073709551615n);
	const ruleOrigin = (id) => id === 0xffffffff ? AUTHORIZER_U64 : id;
	const snapshot = () => {
		const factGroups = [...world.facts.values()].filter((b) => b.items.size > 0).map((b) => ({
			origin: b.origin.ids.map(blockId).sort((x, y) => (x ?? -1) - (y ?? -1)),
			facts: [...b.items.values()].map((f) => printPredicate(f.predicate, () => "?")).sort()
		})).sort((a, x) => compareOrigins(a.origin, x.origin));
		const ruleGroups = /* @__PURE__ */ new Map();
		for (const { origin, rule } of world.rules) {
			const list = ruleGroups.get(origin) ?? [];
			list.push(printRule(rule, name(origin)));
			ruleGroups.set(origin, list);
		}
		const checkGroups = [];
		code.checks.forEach((c) => {
			const entry = checkGroups.find((g) => g.origin === AUTHORIZER_U64);
			const text = printCheck(c, name(AUTHORIZER));
			if (entry) entry.checks.push(text);
			else checkGroups.push({
				origin: AUTHORIZER_U64,
				checks: [text]
			});
		});
		token.blocks.forEach((b, id) => {
			if (b.checks.length === 0) return;
			checkGroups.push({
				origin: id,
				checks: b.checks.map((c) => printCheck(c, name(id)))
			});
		});
		return {
			facts: factGroups,
			rules: [...ruleGroups.entries()].map(([origin, rules]) => ({
				origin: ruleOrigin(origin),
				rules: rules.sort()
			})).sort((a, b) => (a.origin ?? -1) - (b.origin ?? -1)),
			checks: checkGroups.sort((a, b) => (a.origin ?? -1) - (b.origin ?? -1)),
			policies: code.policies.map((p) => printPolicy(p.kind, p.queries, name(AUTHORIZER)))
		};
	};
	let failure;
	const settled = (result) => {
		world.endBudget();
		return evaluation(result);
	};
	const evaluation = (result) => ({
		result,
		snapshot,
		query(src, queryOptions = {}) {
			if (failure) throw failure;
			const parsed = parseAuthorizer(`${src};`, queryOptions.params);
			if (parsed.facts.length + parsed.rules.length + parsed.checks.length + parsed.policies.length !== 1 || parsed.rules.length !== 1) throw new ParseError("a query must be exactly one rule");
			const rule = parsed.rules[0];
			const trusted = trustedOriginsFromScopes(rule.scopes, authorizerTrusted, AUTHORIZER, keys);
			return world.query(rule, trusted);
		}
	});
	try {
		world.run(limits);
	} catch (e) {
		if (e instanceof ExecutionError) {
			failure = e;
			return settled({
				kind: "execution",
				error: e.kind
			});
		}
		throw e;
	}
	const errors = [];
	const runCheck = (check, blockId, defaults) => {
		for (const query of check.queries) {
			const trusted = trustedOriginsFromScopes(query.scopes, defaults, blockId, keys);
			if (check.kind === "all" ? world.queryMatchAll(query, trusted) : check.kind === "reject" ? !world.queryMatch(query, blockId, trusted) : world.queryMatch(query, blockId, trusted)) return true;
		}
		return false;
	};
	try {
		code.checks.forEach((check, i) => {
			if (!runCheck(check, 0xffffffff, authorizerTrusted)) errors.push({
				source: "authorizer",
				checkId: i,
				rule: printCheck(check, name(AUTHORIZER))
			});
		});
		token.blocks[0]?.checks.forEach((check, j) => {
			if (!runCheck(check, 0, blockTrusted[0])) errors.push({
				source: "block",
				blockId: 0,
				checkId: j,
				rule: printCheck(check, name(0))
			});
		});
		let policyResult = null;
		outer: for (const [i, policy] of code.policies.entries()) for (const query of policy.queries) {
			const trusted = trustedOriginsFromScopes(query.scopes, authorizerTrusted, AUTHORIZER, keys);
			if (world.queryMatch(query, 0xffffffff, trusted)) {
				policyResult = policy.kind === "allow" ? { allow: i } : { deny: i };
				break outer;
			}
		}
		for (let id = 1; id < token.blocks.length; id++) token.blocks[id].checks.forEach((check, j) => {
			if (!runCheck(check, id, blockTrusted[id])) errors.push({
				source: "block",
				blockId: id,
				checkId: j,
				rule: printCheck(check, name(id))
			});
		});
		return settled(policyResult === null ? {
			kind: "noMatchingPolicy",
			checks: errors
		} : "allow" in policyResult && errors.length === 0 ? {
			kind: "ok",
			policy: policyResult.allow
		} : {
			kind: "unauthorized",
			policy: policyResult,
			checks: errors
		});
	} catch (e) {
		if (e instanceof ExecutionError) {
			failure = e;
			return settled({
				kind: "execution",
				error: e.kind
			});
		}
		throw e;
	}
}
/** An evaluation that never produced a world: the result says why, and queries refuse. */
function unusable(result) {
	return {
		result,
		snapshot: () => EMPTY_WORLD,
		query() {
			throw new Error(`cannot query an evaluation that ended in ${result.kind}`);
		}
	};
}
function compareOrigins(a, b) {
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		const x = a[i] === void 0 ? -1e400 : a[i] ?? -1;
		const y = b[i] === void 0 ? -1e400 : b[i] ?? -1;
		if (x !== y) return x - y;
	}
	return 0;
}
/**
* The write path: minting tokens, attenuating them with extra blocks, and
* sealing them. New blocks are signed with signature payload version 1, and
* declare the lowest Datalog version their content legally requires.
*/
const SIGNATURE_VERSION = 1;
const OFFSET = 1024;
var BuilderError = class extends Error {};
var SymbolWriter = class {
	known;
	knownKeys;
	varNames;
	/** symbols added by this block, in insertion order */
	added = [];
	addedKeys = [];
	constructor(known = [], knownKeys = [], varNames = /* @__PURE__ */ new Map()) {
		this.known = known;
		this.knownKeys = knownKeys;
		this.varNames = varNames;
	}
	/** A variable's wire id is the symbol index of its NAME, not the parser's local id. */
	variable(id) {
		return this.insert(this.varNames.get(id) ?? String(id));
	}
	insert(s) {
		const d = DEFAULT_SYMBOLS.indexOf(s);
		if (d >= 0) return d;
		const k = this.known.indexOf(s);
		if (k >= 0) return OFFSET + k;
		let i = this.added.indexOf(s);
		if (i < 0) i = this.added.push(s) - 1;
		return OFFSET + this.known.length + i;
	}
	insertKey(key) {
		const k = this.knownKeys.indexOf(key);
		if (k >= 0) return k;
		let i = this.addedKeys.indexOf(key);
		if (i < 0) i = this.addedKeys.push(key) - 1;
		return this.knownKeys.length + i;
	}
};
const parseKeyString = (key) => {
	const [alg, h] = key.split("/");
	const bytes = new Uint8Array(h.length / 2);
	for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
	return {
		algorithm: alg === "secp256r1" ? 1 : 0,
		key: bytes
	};
};
function toTerm(t, w) {
	switch (t.t) {
		case "var": return {
			kind: "variable",
			value: w.variable(t.v)
		};
		case "int": return {
			kind: "integer",
			value: t.v
		};
		case "str": return {
			kind: "string",
			value: w.insert(t.v)
		};
		case "date": return {
			kind: "date",
			value: t.v
		};
		case "bytes": return {
			kind: "bytes",
			value: t.v
		};
		case "bool": return {
			kind: "bool",
			value: t.v
		};
		case "null": return { kind: "null" };
		case "set": return {
			kind: "set",
			value: t.v.map((x) => toTerm(x, w))
		};
		case "array": return {
			kind: "array",
			value: t.v.map((x) => toTerm(x, w))
		};
		case "map": return {
			kind: "map",
			value: t.v.map((e) => ({
				key: e[0].t === "int" ? {
					kind: "integer",
					value: e[0].v
				} : {
					kind: "string",
					value: w.insert(e[0].v)
				},
				value: toTerm(e[1], w)
			}))
		};
	}
}
const toPredicate = (p, w) => ({
	name: w.insert(p.name),
	terms: p.terms.map((t) => toTerm(t, w))
});
const toOps = (ops, w) => ops.map((op) => {
	switch (op.kind) {
		case "value": return {
			kind: "value",
			value: toTerm(op.value, w)
		};
		case "unary": return {
			kind: "unary",
			op: op.op,
			ffiName: op.ffi ? w.insert(op.ffi) : void 0
		};
		case "binary": return {
			kind: "binary",
			op: op.op,
			ffiName: op.ffi ? w.insert(op.ffi) : void 0
		};
		case "closure": return {
			kind: "closure",
			params: op.params.map((p) => w.variable(p)),
			ops: toOps(op.ops, w)
		};
		default: throw new Error(`unknown expression op kind ${op.kind}`);
	}
});
const toScope = (s, w) => s.kind === "authority" ? {
	kind: "type",
	value: 0
} : s.kind === "previous" ? {
	kind: "type",
	value: 1
} : {
	kind: "publicKey",
	value: w.insertKey(s.key)
};
const toRule = (r, w) => ({
	head: toPredicate(r.head, w),
	body: r.body.map((p) => toPredicate(p, w)),
	expressions: r.expressions.map((e) => toOps(e, w)),
	scope: r.scopes.map((s) => toScope(s, w))
});
function buildBlockMsg(content, knownSymbols = [], knownKeys = [], minVersion = 0) {
	const w = new SymbolWriter(knownSymbols, knownKeys, content.varNames);
	const facts = content.facts.map((f) => toPredicate(f.predicate, w));
	const rules = content.rules.map((r) => toRule(r, w));
	const checks = content.checks.map((c) => ({
		queries: c.queries.map((q) => toRule(q, w)),
		kind: c.kind === "all" ? 1 : c.kind === "reject" ? 2 : void 0
	}));
	const scope = content.scopes.map((s) => toScope(s, w));
	return {
		symbols: w.added,
		version: Math.max(requiredVersion(content), minVersion),
		facts,
		rules,
		checks,
		scope,
		publicKeys: w.addedKeys.map(parseKeyString)
	};
}
const contentFromCode = (code, params) => {
	const parsed = parseAuthorizer(code, params);
	if (parsed.policies.length) throw new BuilderError("allow/deny policies belong to the authorizer, not to a block");
	return {
		facts: parsed.facts,
		rules: parsed.rules,
		checks: parsed.checks,
		scopes: parsed.scopes,
		varNames: parsed.varNames
	};
};
function knownTables(token) {
	const symbols = [];
	const keys = [];
	const signed = [token.authority, ...token.blocks];
	for (const sb of signed) {
		const b = decodeBlock(sb.block);
		if (!sb.externalSignature) symbols.push(...b.symbols);
		for (const k of b.publicKeys) {
			const s = `${k.algorithm === 1 ? "secp256r1" : "ed25519"}/${Array.from(k.key, (x) => x.toString(16).padStart(2, "0")).join("")}`;
			if (!keys.includes(s)) keys.push(s);
		}
	}
	return {
		symbols,
		keys
	};
}
/** Mint a new token whose authority block holds `code`. */
function buildToken(rootSecret, code, options = {}) {
	const algorithm = options.algorithm ?? 0;
	const blockBytes = encodeBlock(buildBlockMsg(typeof code === "string" ? contentFromCode(code, options.params) : code));
	const next = options.nextKeypair ?? generateKeypair(algorithm);
	const nextKey = {
		algorithm,
		key: next.publicKey
	};
	const signature = sign(authorityPayloadV1(blockBytes, nextKey, SIGNATURE_VERSION), rootSecret, algorithm);
	return encodeBiscuit({
		rootKeyId: options.rootKeyId,
		authority: {
			block: blockBytes,
			nextKey,
			signature,
			version: SIGNATURE_VERSION
		},
		blocks: [],
		proof: {
			kind: "nextSecret",
			value: next.secretKey
		}
	});
}
/** Append an attenuation block. Uses the token's own proof secret to sign. */
function attenuate(tokenBytes, code, options = {}) {
	const token = decodeBiscuit(tokenBytes);
	if (token.proof.kind !== "nextSecret") throw new BuilderError("the token is sealed and cannot be attenuated");
	const algorithm = options.algorithm ?? 0;
	const currentSecret = token.proof.value;
	const previous = token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority;
	const currentAlgorithm = previous.nextKey.algorithm;
	const tables = knownTables(token);
	const blockBytes = encodeBlock(buildBlockMsg(typeof code === "string" ? contentFromCode(code, options.params) : code, tables.symbols, tables.keys));
	const next = options.nextKeypair ?? generateKeypair(algorithm);
	const nextKey = {
		algorithm,
		key: next.publicKey
	};
	const signature = sign(blockPayloadV1(blockBytes, nextKey, void 0, previous.signature, SIGNATURE_VERSION), currentSecret, currentAlgorithm);
	token.blocks.push({
		block: blockBytes,
		nextKey,
		signature,
		version: SIGNATURE_VERSION
	});
	token.proof = {
		kind: "nextSecret",
		value: next.secretKey
	};
	return encodeBiscuit(token);
}
/** Seal a token so no further block can be appended. */
function sealToken(tokenBytes) {
	const token = decodeBiscuit(tokenBytes);
	if (token.proof.kind !== "nextSecret") return tokenBytes;
	const last = token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority;
	token.proof = {
		kind: "finalSignature",
		value: sign(sealPayloadV0(last), token.proof.value, last.nextKey.algorithm)
	};
	return encodeBiscuit(token);
}
/** What a token holder sends to a third party that will sign a block. */
function thirdPartyRequest(tokenBytes) {
	const token = decodeBiscuit(tokenBytes);
	return { previousSignature: (token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority).signature };
}
/** The token holder appends a block signed by a third party. */
function appendThirdParty(tokenBytes, response, options = {}) {
	const token = decodeBiscuit(tokenBytes);
	if (token.proof.kind !== "nextSecret") throw new BuilderError("the token is sealed and cannot be attenuated");
	const previous = token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority;
	const algorithm = options.algorithm ?? 0;
	const next = options.nextKeypair ?? generateKeypair(algorithm);
	const nextKey = {
		algorithm,
		key: next.publicKey
	};
	const signature = sign(blockPayloadV1(response.block, nextKey, response.signature, previous.signature, SIGNATURE_VERSION), token.proof.value, previous.nextKey.algorithm);
	token.blocks.push({
		block: response.block,
		nextKey,
		signature,
		externalSignature: {
			signature: response.signature,
			publicKey: response.publicKey
		},
		version: SIGNATURE_VERSION
	});
	token.proof = {
		kind: "nextSecret",
		value: next.secretKey
	};
	return encodeBiscuit(token);
}
/**
* The first of the token's revocation ids found in `revoked`, if any. The
* token's ids are lowercase hex; `revoked` may hold them lowercase or
* uppercase (a set of mixed-case ids should be lowercased by its owner).
*/
function revokedId(token, revoked) {
	return token.revocationIds.find((id) => {
		const lower = id.toLowerCase();
		return revoked.has(lower) || revoked.has(lower.toUpperCase());
	});
}
/** Whether any of the token's revocation ids is in `revoked` (hex ids, either case). */
function isRevoked(token, revoked) {
	return revokedId(token, revoked) !== void 0;
}
var Datalog = class {
	lines = [];
	bound = {};
	next = 0;
	/** Append source. Every `${value}` becomes a `{pN}` parameter — a term, never text. */
	add(strings, ...values) {
		let line = strings[0] ?? "";
		values.forEach((value, i) => {
			const name = `p${this.next++}`;
			this.bound[name] = value;
			line += `{${name}}${strings[i + 1] ?? ""}`;
		});
		this.lines.push(line);
		return this;
	}
	/**
	* Append source that interpolates nothing. Only for text you wrote yourself:
	* a `{name}` in it must not collide with the `{pN}` names `add` generates.
	*/
	raw(source) {
		this.lines.push(source);
		return this;
	}
	/** the source, one `add`/`raw` call per line */
	get source() {
		return this.lines.join("\n");
	}
	/** the values the source's `{pN}` parameters are bound to */
	get params() {
		return this.bound;
	}
};
/** `datalog\`user(${id});\`` — a new `Datalog` holding one parameterised line. */
function datalog(strings, ...values) {
	return new Datalog().add(strings, ...values);
}
/**
* biscuit-ts — pure TypeScript Biscuit tokens.
*
*   const root = generateKeypair();
*   const token = Biscuit.build(root.secretKey, 'user("alice");');
*   const text  = token.toBase64();
*   const ok    = Biscuit.fromBase64(text).verify(root.publicKey).authorize('allow if user("alice");');
*/
/** An unverified token: it can be attenuated and re-serialized. */
var Biscuit = class Biscuit {
	bytes;
	constructor(bytes) {
		this.bytes = bytes;
	}
	static build(rootSecret, code, options) {
		return new Biscuit(buildToken(rootSecret, code, options));
	}
	static fromBytes(bytes) {
		return new Biscuit(bytes);
	}
	static fromBase64(text) {
		return new Biscuit(fromBase64(text));
	}
	attenuate(code, options) {
		return new Biscuit(attenuate(this.bytes, code, options));
	}
	appendThirdParty(response, options) {
		return new Biscuit(appendThirdParty(this.bytes, response, options));
	}
	thirdPartyRequest() {
		return thirdPartyRequest(this.bytes);
	}
	seal() {
		return new Biscuit(sealToken(this.bytes));
	}
	toBase64() {
		return toBase64(this.bytes);
	}
	/** Verify the signature chain. Throws if the token is not authentic. */
	verify(rootPublicKey, rootAlgorithm = 0) {
		return new VerifiedBiscuit(loadToken(this.bytes, rootPublicKey, rootAlgorithm), this.bytes);
	}
	/**
	* `verify`, using WebCrypto Ed25519 where the platform has it — roughly ten
	* times faster than the pure-JS path. Rejects exactly where `verify` throws.
	*/
	async verifyAsync(rootPublicKey, rootAlgorithm = 0) {
		return new VerifiedBiscuit(await loadTokenAsync(this.bytes, rootPublicKey, rootAlgorithm), this.bytes);
	}
};
/** A token whose signature chain has been checked against a root key. */
var VerifiedBiscuit = class {
	token;
	bytes;
	constructor(token, bytes) {
		this.token = token;
		this.bytes = bytes;
	}
	get revocationIds() {
		return this.token.revocationIds;
	}
	/** Whether any block's revocation id is in `revoked` — see `isRevoked`. */
	isRevoked(revoked) {
		return isRevoked(this.token, revoked);
	}
	/** Every block as Datalog source, authority first — see `printBlock`. */
	print() {
		return this.token.blocks.map(printBlock);
	}
	/** the issuer's key identifier, when the token carries one */
	get rootKeyId() {
		return this.token.rootKeyId;
	}
	authorize(authorizerCode, options) {
		return authorize(this.token, authorizerCode, options);
	}
	/** Authorize, keeping the evaluated world available to `query`. */
	evaluate(authorizerCode, options) {
		return evaluate(this.token, authorizerCode, options);
	}
};
// ../../packages/core.access/dist/tokens.js
/** A token that is missing, forged or expired (401), a request the authorizer refuses (403), or a
* resource the caller may not see (404: a hidden path answers as a missing one). */
var AuthError = class extends Error {
	status;
	/** The token's user, when the token held but the request was refused. */
	user;
	constructor(status, message, user) {
		super(message);
		this.status = status;
		this.user = user;
	}
};
const unhex = (text) => Uint8Array.from(text.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
/** A session token for `user`, signed with the root key; `ttl` in milliseconds. `teams`: the
* teams the issuer knows the user is a member of (the identity layer's, HTTPeers teams): a team
* holds a place in an access list like a user, and its membership is never copied into a runtime. */
function issueToken(secretKey, user, { ttl = 36e5, now = Date.now(), teams = [] } = {}) {
	const code = datalog`user(${user});`.add`session(${crypto.randomUUID()});`.add`expires(${new Date(now + ttl)});`;
	for (const team of teams) code.add`team(${team});`;
	code.raw("check if time($t), expires($e), $t < $e;");
	return Biscuit.build(unhex(secretKey), code.source, { params: code.params }).toBase64();
}
/** The id that revokes this token and every token narrowed from it: its last block's. */
function revocationId(token, publicKey) {
	const ids = verifyToken(token, publicKey).verified.revocationIds;
	return ids[ids.length - 1];
}
const read = (verified, rule) => {
	const term = verified.evaluate("allow if true;").query(rule)[0]?.terms[0];
	return term && "v" in term ? term.v : void 0;
};
/** Every value of a one-term rule, from the token's first block and the authorizer only. */
const readAll = (verified, rule) => verified.evaluate("allow if true;").query(rule).map((f) => f.terms[0]).flatMap((t) => t && "v" in t ? [t.v] : []);
/** The token's user and teams, once its signature holds and it has not expired; throws a 401
* otherwise. A team named in a narrowing block counts for nothing. */
function verifyToken(token, publicKey, now = Date.now()) {
	if (!token) throw new AuthError(401, "No token");
	let verified;
	try {
		verified = Biscuit.fromBase64(token).verify(unhex(publicKey));
	} catch {
		throw new AuthError(401, "Not a token of this platform");
	}
	const user = read(verified, "u($u) <- user($u)");
	const expires = read(verified, "e($e) <- expires($e)");
	if (typeof user !== "string") throw new AuthError(401, "A token without a user");
	if (typeof expires !== "bigint") throw new AuthError(401, "A token without an expiry");
	if (Number(expires) * 1e3 <= now) throw new AuthError(401, "The token expired");
	return {
		user,
		teams: readAll(verified, "t($t) <- team($t)").filter((t) => typeof t === "string"),
		verified
	};
}
/** The token of a request: `Authorization: Bearer …`, or `?token=` (a WebSocket's URL). */
const bearer = (request) => /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? new URL(request.url).searchParams.get("token") ?? void 0;
const POLICY = `
holds($u, "admin") <- user($u), owner($u);
holds($u, "admin") <- user($u), team($t), owner($t);
holds($u, $l) <- user($u), runtime($r), right($u, $r, $l);
holds($u, $l) <- user($u), team($t), runtime($r), right($t, $r, $l);
covers("admin", "admin"); covers("admin", "write"); covers("admin", "read");
covers("write", "write"); covers("write", "read"); covers("read", "read");
allow if holds($u, $l), needs($n), covers($l, $n);
`;
const RANK = {
	read: 1,
	write: 2,
	admin: 3
};
/** A principal's level on a runtime, from its owner (a user or a team) and its access list (users
* and teams, by level or role): the highest that names the user or one of their teams. */
function memberLevel(who, owner, rights) {
	const names = [who.user, ...who.teams ?? []];
	if (names.includes(owner)) return "admin";
	let best;
	for (const name of names) {
		const given = rights[name];
		if (!given) continue;
		const level = levelOf(given);
		if (!best || RANK[level] > RANK[best]) best = level;
	}
	return best;
}
/** May `token` write `owner`'s profile (a user-scope setting)? Only a token of that owner: the
* caller's own token, carried with the call on the server (`CommandScope.caller`), never the
* runtime's authority. The fact is `operation("profile-write")`, so a token narrowed to other
* operations (an agent's, a peer's grant) fails its own checks here. Returns the user, or throws
* a 401 (no token, forged, expired, revoked) or a 403. */
function authorizeProfileWrite(token, publicKey, owner, { revoked, now = Date.now() } = {}) {
	if (!token) throw new AuthError(401, `No caller to write ${owner}'s profile`);
	const { user, verified } = verifyToken(token, publicKey, now);
	if (revoked?.length && verified.isRevoked(new Set(revoked))) throw new AuthError(401, "The token was revoked");
	const code = new Datalog().add`operation(${"profile-write"}); profile(${owner});`.add`time(${new Date(now)});`.raw("allow if user($u), profile($u);");
	if (verified.authorize(code.source, { params: code.params }).kind !== "ok") throw new AuthError(403, `${user} may not write ${owner}'s profile`, user);
	return user;
}
/** `authorize`, returning the teams the token names as well (one verification for both). */
function authorized(token, publicKey, facts, now = Date.now()) {
	const { user, teams, verified } = verifyToken(token, publicKey, now);
	if (facts.revoked?.length && verified.isRevoked(new Set(facts.revoked))) throw new AuthError(401, "The token was revoked");
	const code = new Datalog().add`runtime(${facts.runtime}); owner(${facts.owner});`.add`operation(${facts.operation}); needs(${facts.needs}); time(${new Date(now)});`;
	const c = facts.command;
	if (c) {
		code.add`command(${c.id}); class(${c.id}, ${c.access});`;
		for (const e of c.expose) code.add`exposed(${c.id}, ${e});`;
	}
	if (facts.resource) code.add`resource(${facts.resource});`;
	if (facts.peer) code.add`peer(${facts.peer});`;
	for (const [u, l] of Object.entries(facts.rights)) code.add`right(${u}, ${facts.runtime}, ${levelOf(l)});`;
	code.raw(POLICY);
	if (verified.authorize(code.source, { params: code.params }).kind !== "ok") throw new AuthError(403, `${user} may not ${c ? `${facts.operation} ${c.id}` : facts.operation} on ${facts.runtime}`, user);
	return {
		user,
		teams
	};
}
// ../../packages/core.app-runtime/dist/runtime-cell.js
/** Brings a stored document (a configuration, an export) to this platform's format. */
function migrate(doc, what) {
	const version = doc.formatVersion ?? 0;
	if (version > 1) throw new Error(`${what}: format ${version}, newer than this platform's 1`);
	return version === 1 ? doc : {
		...doc,
		formatVersion: 1
	};
}
/** The fields that hold secrets: only `vault:` references may be there. */
const SECRET_FIELD = /^(secret|secrets|password|passphrase|token|apiKey|secretAccessKey|privateKey)$/i;
const onlyRefs = (value) => value == null || isVaultRef(value) || Array.isArray(value) && value.every(onlyRefs) || typeof value === "object" && !Array.isArray(value) && Object.values(value).every(onlyRefs);
/** Throws when a secret field holds a value instead of a `vault:` reference. */
function assertNoSecrets(value, path = []) {
	if (!value || typeof value !== "object") return;
	for (const [key, v] of Object.entries(value)) assertField(key, v, [...path, key]);
}
/** One field: a secret's name (a setting's by its last segment, "<fragment>/apiKey") holds only
* references; its value is checked inside. */
function assertField(name, value, at) {
	if (SECRET_FIELD.test(name.slice(name.lastIndexOf("/") + 1)) && !onlyRefs(value)) throw new Error(`A secret in clear at "${at.join(".")}"`);
	assertNoSecrets(value, at);
}
/** An export's document holds no secret value: its settings (by key, under project names that
* are only names) and its projects' declarations. The instances' `data` is theirs: file bytes and
* what fragments keep, where a project named "secrets" is a name, not a secret. */
function assertDocumentHasNoSecrets(doc) {
	for (const [key, value] of Object.entries(doc.settings?.workspace ?? {})) assertField(key, value, [
		"settings",
		"workspace",
		key
	]);
	for (const [project, values] of Object.entries(doc.settings?.project ?? {})) for (const [key, value] of Object.entries(values ?? {})) assertField(key, value, [
		"settings",
		"project",
		project,
		key
	]);
	assertNoSecrets(doc.projects, ["projects"]);
}
/** A refusal that answers as if the app runtime did not exist (a removed one). */
const notFound = (name) => ({
	status: 404,
	error: `No app runtime ${name}`
});
/** The tokens every app runtime provides itself (#runtimeAdapters). */
const RUNTIME_PROVIDED = /* @__PURE__ */ new Set([
	Settings.id,
	Views.id,
	PageFiles.id,
	Vault.id,
	Access.id
]);
const CONSENTS = [
	"allow",
	"ask",
	"block"
];
const MODES = [
	"hidden",
	"read",
	"write"
];
/** What a public method needs (@statewalker/core.access): its operation's name and level. */
const NEEDS = {
	attach: "read",
	describe: "read",
	commands: "read",
	tools: "read",
	clientModules: "read",
	readContent: "read",
	writeContent: "write",
	create: "admin",
	install: "admin",
	remove: "admin",
	upgrade: "admin",
	removeRuntime: "admin",
	restoreRuntime: "admin",
	exportRuntime: "admin",
	importRuntime: "admin",
	share: "admin",
	revoke: "admin",
	setRules: "admin",
	consent: "admin"
};
/** Methods only the runtime's owner may call, whatever the rights others hold. */
const OWNER_ONLY = /* @__PURE__ */ new Set(["removeRuntime", "restoreRuntime"]);
/** The methods whose URIs and replies the caller's path rules apply to. */
const DATA = /* @__PURE__ */ new Set([
	"run",
	"tool",
	"readContent",
	"writeContent"
]);
const OPERATION = {
	readContent: "read-content",
	writeContent: "write-content"
};
/** The profile setting that holds the user's mounts. */
const USER_MOUNTS = "runtime/mounts";
const nameOf = (p) => typeof p === "string" ? p : p.name;
/** A project on a storage outside this runtime: the user's. A runtime's own database storage
* (sqlite, the default) holds this runtime's files only, so it stays in its configuration. */
const isUserMount = (p) => typeof p !== "string" && !!p.files && p.files.backend !== "sqlite";
var RuntimeCell = class {
	kv;
	wakes;
	#storage;
	#alarms;
	/** fragment id -> calls to its instance since this wake */
	links = {};
	#env;
	#catalog;
	#active;
	#hub;
	/** The hub as soon as it exists, before its snapshot is restored: what fragments reach through
	* `Views` (a view's load may use it while the hub restores that very view). */
	#hubObject;
	/** The user's mounts as last read from their profile; undefined until the first read. */
	#mounts;
	/** Secrets unsealed for this runtime, by vault key: in memory only, gone at sleep. */
	#secrets = /* @__PURE__ */ new Map();
	/** The attached clients' events connections (`serveEvents`): each one's sender, and who it is
	* for (checked again when access is taken back: `share`, `revoke`). */
	#events = /* @__PURE__ */ new Map();
	/** The last entry-point decisions (in memory; a real host ships them to its logs). */
	#audit = [];
	/** Path rules compiled per subject (the rules and the subject are the key). */
	#compiled = /* @__PURE__ */ new Map();
	/** Callers' tokens verified lately: their user and teams, until `until` (then verified again). */
	#verified = /* @__PURE__ */ new Map();
	#runtime = {
		addProject: async (declaration, o) => void await this.addProject(declaration, o?.caller),
		removeProject: async (name, o) => void await this.removeProject(name, o?.caller),
		updateProject: async (name, patch, o) => void await this.updateProject(name, patch, o?.caller),
		run: async (command, args) => await this.run(command.id, args),
		backends: filesBackends,
		principal: (o) => this.principal(o?.caller)
	};
	constructor(storage, env, catalog, alarms) {
		this.#storage = storage;
		this.#alarms = alarms;
		this.kv = sqlKv(storage.sql);
		this.#env = env;
		this.#catalog = catalog;
		this.wakes = (this.kv.get("_wakes") ?? 0) + 1;
		this.kv.put("_wakes", this.wakes);
	}
	create({ id, owner, application, overlay = {}, projects = ["notes"] }) {
		if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
		const app = this.#catalog.applications.get(application);
		if (!app) throw new Error(`No application "${application}"`);
		const config = {
			formatVersion: 1,
			id,
			owner,
			application: {
				id: app.id,
				version: app.version
			},
			overlay: {
				add: overlay.add ?? [],
				exclude: overlay.exclude ?? []
			},
			projects
		};
		this.#commit(config);
		return config;
	}
	get config() {
		const stored = this.kv.get("config");
		if (!stored) throw new Error("App runtime not created");
		const config = migrate(stored, `App runtime ${stored.id}`);
		if (config !== stored) this.kv.put("config", config);
		return config;
	}
	/** Every fragment of the runtime: those included, then those added because they are required. */
	fragmentIds(config = this.config) {
		const r = this.#resolve(config);
		return [...r.included, ...r.required.keys()];
	}
	/** The application at the configuration's version (the newest, if the host dropped it). */
	#application(config) {
		const app = applicationOf(this.#catalog, config.application);
		if (!app) throw new Error(`No application "${config.application.id}"`);
		return app;
	}
	/** Flattens the application, its features and the overlay into fragments, then adds a provider
	* for every token a fragment requires and nothing included provides. Throws on an unknown id,
	* and when the only provider of a required token is excluded. */
	#resolve(config) {
		const catalog = this.#catalog;
		const application = this.#application(config);
		const excluded = new Set(config.overlay.exclude);
		const features = [];
		const included = [];
		const visit = (id) => {
			if (excluded.has(id) || features.includes(id) || included.includes(id)) return;
			const feature = catalog.features.get(id);
			if (feature) {
				features.push(id);
				for (const inner of feature.includes) visit(inner);
			} else if (catalog.fragments.has(id)) included.push(id);
			else throw new Error(`No fragment or feature "${id}"`);
		};
		for (const id of [
			...application.fragments,
			...application.features ?? [],
			...config.overlay.add
		]) visit(id);
		const required = /* @__PURE__ */ new Map();
		const provided = new Set(RUNTIME_PROVIDED);
		const queue = [...included];
		for (const id of included) for (const p of this.#provides(id)) provided.add(p);
		while (queue.length) {
			const id = queue.shift();
			for (const token of catalog.fragments.get(id)?.requires ?? []) {
				if (provided.has(token.id)) {
					const by = required.get(this.#providerAmong(token.id, required) ?? "");
					if (by && !by.includes(id)) by.push(id);
					continue;
				}
				const candidates = this.#providers(token.id);
				const provider = candidates.find((c) => !excluded.has(c));
				if (!provider) {
					if (candidates.length) throw new Error(`Fragment "${candidates[0]}" is required by "${id}"`);
					continue;
				}
				required.set(provider, [id]);
				for (const p of this.#provides(provider)) provided.add(p);
				queue.push(provider);
			}
		}
		return {
			application,
			features,
			included,
			required
		};
	}
	/** The fragment among those `required` that provides `tokenId`, if one does. */
	#providerAmong(tokenId, required) {
		for (const id of required.keys()) if (this.#provides(id).includes(tokenId)) return id;
	}
	#provided = /* @__PURE__ */ new Map();
	/** The adapter and command ids a fragment contributes (read once). */
	#provides(id) {
		let ids = this.#provided.get(id);
		if (!ids) {
			const fragment = this.#catalog.fragments.get(id);
			ids = fragment ? providedIds(fragment) : [];
			this.#provided.set(id, ids);
		}
		return ids;
	}
	/** The catalog's fragments (not sidecars) that contribute `tokenId`, in catalog order. */
	#providers(tokenId) {
		return [...this.#catalog.fragments.values()].filter((f) => !f.sidecarOf && this.#provides(f.id).includes(tokenId)).map((f) => f.id);
	}
	/** The catalog's sidecars of these fragments (their languages), but those the overlay excludes:
	* a runtime has a fragment's sidecars without naming them, and drops one by excluding it. */
	sidecarIds(config = this.config) {
		const main = new Set(this.fragmentIds(config));
		return [...this.#catalog.fragments.values()].filter((f) => f.sidecarOf && main.has(f.sidecarOf) && !config.overlay.exclude.includes(f.id)).map((f) => f.id);
	}
	get #ws() {
		this.#active ??= this.#assemble(this.config);
		return this.#active.workspace;
	}
	/** The registry and workspace a configuration gives; throws if its fragments do not fit. */
	#assemble(config) {
		const registry = new Registry();
		const workspace = new Workspace({
			id: config.id,
			registry,
			projects: [...config.projects, ...this.#userMounts(config)]
		});
		this.#runtimeAdapters(registry, config);
		const runtime = this.#runtime;
		const fragments = [...this.fragmentIds(config), ...this.sidecarIds(config)].map((id) => {
			const fragment = this.#catalog.fragments.get(id);
			if (!fragment) throw new Error(`No fragment "${id}"`);
			return fragment;
		});
		for (const fragment of fragments) contribute(registry, fragment, this.#link(config.id, fragment.id), {
			workspace,
			runtime
		});
		checkRequires(registry, fragments);
		workspace.onChange((uri) => {
			if (this.#active?.workspace !== workspace) return;
			this.#hub?.then((hub) => hub.resourceChanged(uri));
			for (const send of this.#events.keys()) send({
				type: "resource-changed",
				uri
			});
		});
		return {
			registry,
			workspace
		};
	}
	/** Assemble, then save: a configuration that does not fit is never stored. */
	#commit(config) {
		const active = this.#assemble(config);
		this.kv.put("config", config);
		this.#active = active;
		this.#hub?.then(async (hub) => {
			hub.prune();
			for (const id of await hub.list()) hub.reload(id);
		});
	}
	#profile() {
		return this.#env.PROFILE.getByName(this.config.owner);
	}
	/** The user's mounts this runtime shows: not one whose name or mount point its own projects
	* have (its own win). */
	#userMounts(config = this.config) {
		const own = config.projects.map((p) => typeof p === "string" ? { name: p } : p);
		const names = new Set(own.map((p) => p.name));
		const points = new Set(own.map((p) => p.mountPoint ?? p.name));
		return (this.#mounts ?? []).filter((m) => !names.has(m.name) && !points.has(m.mountPoint ?? m.name));
	}
	/** Every project: its own, then the user's. */
	#projects() {
		return [...this.config.projects, ...this.#userMounts()];
	}
	async #readMounts() {
		return await this.#profile().call("getSetting", ["runtime/mounts"]) ?? [];
	}
	async #writeMounts(mounts) {
		await this.#profile().call("setSetting", [USER_MOUNTS, mounts.length ? mounts : null]);
		this.#mounts = mounts;
	}
	/** Reads the user's mounts once a wake (before anything uses the workspace). */
	async #ready() {
		if (!this.#mounts) await this.#refreshMounts();
	}
	/** Reads the user's mounts again (another runtime of theirs may have changed them) and mounts
	* or unmounts what changed; the open views reload. */
	async #refreshMounts() {
		const mounts = await this.#readMounts();
		const before = JSON.stringify(this.#mounts ?? []);
		this.#mounts = mounts;
		if (!this.#active || before === JSON.stringify(mounts)) return;
		const ws = this.#active.workspace;
		const own = new Set(this.config.projects.map(nameOf));
		const wanted = new Map(this.#userMounts().map((m) => [m.name, m]));
		for (const p of ws.projects()) if (!own.has(p.name) && !wanted.has(p.name)) ws.removeProject(p.name);
		for (const m of wanted.values()) {
			const current = ws.projects().find((p) => p.name === m.name);
			if (current && JSON.stringify(current.options) === JSON.stringify(m)) continue;
			if (current) ws.removeProject(m.name);
			ws.addProject(m);
		}
		this.#hub?.then(async (hub) => {
			for (const id of await hub.list()) hub.reload(id);
		});
	}
	/** The hub, reopened from the stored snapshot on first use after a wake. */
	#views() {
		this.#hub ??= (async () => {
			const self = this;
			const hub = new RuntimeViews((type) => this.#active?.registry.viewType(type), {
				get workspace() {
					return self.#ws;
				},
				runtime: this.#runtime
			});
			this.#hubObject = hub;
			await this.#ready();
			this.#ws;
			await hub.restore(this.kv.get("views") ?? []);
			const save = () => this.kv.put("views", hub.snapshot());
			save();
			hub.subscribeSnapshot(save);
			return hub;
		})();
		return this.#hub;
	}
	#hubNow() {
		this.#views();
		return this.#hubObject;
	}
	/** Serves the hub to one subscriber connection; returns the function that stops it. Frames
	* that arrive while the hub reopens wait. */
	serve(port, as) {
		const queued = [];
		let deliver;
		const token = as?.token;
		port.addEventListener("message", (e) => {
			if (token && !this.#mayReceive(token, e.data)) return;
			if (deliver) deliver(e);
			else queued.push(e);
		});
		port.start?.();
		if (this.#mounts) this.#refreshMounts();
		let stop;
		let stopped = false;
		this.#views().then((hub) => {
			if (stopped) return;
			stop = hub.serve({
				postMessage: (data) => {
					const out = token ? this.#redactFrame(token, data) : data;
					if (out !== void 0) port.postMessage(out);
				},
				addEventListener: (_, listener) => {
					deliver = listener;
					for (const e of queued.splice(0)) listener(e);
				},
				removeEventListener: () => {
					deliver = void 0;
				}
			}, as);
		});
		return () => {
			stopped = true;
			stop?.();
		};
	}
	/** What `token`'s user may see, for a view connection's frames: undefined while no rule
	* applies; a refusal (access taken back) sees nothing. */
	#frameAccess(token) {
		try {
			const access = this.#accessOf(this.#callerSubject(token));
			return access && ((uri) => access(uri) !== "hidden");
		} catch {
			return () => false;
		}
	}
	/** A frame to a view connection, without what its user may not read; undefined to drop it (a
	* surface of a hidden resource, an update of one). */
	#redactFrame(token, data) {
		const visible = this.#frameAccess(token);
		if (!visible) return data;
		let frame;
		try {
			frame = JSON.parse(data);
		} catch {
			return data;
		}
		const out = redact(frame, visible);
		if (out === void 0) return void 0;
		if (out === frame || JSON.stringify(out) === data) return data;
		if (frame && typeof frame === "object" && !Array.isArray(frame)) {
			const before = frame;
			const after = out;
			if (Object.keys(before).some((k) => before[k] && typeof before[k] === "object" && after[k] === null)) return void 0;
		}
		return JSON.stringify(out);
	}
	/** Whether a frame from a view connection names only what its user may read. */
	#mayReceive(token, data) {
		const visible = this.#frameAccess(token);
		if (!visible) return true;
		let frame = data;
		try {
			if (typeof data === "string") frame = JSON.parse(data);
		} catch {
			return true;
		}
		return urisIn(frame).every(visible);
	}
	/** The storages pages hold, served over their storage connections. */
	#pageFiles = new PageFilesHub();
	/** Serves a connection of `kind` on `port`, as every host does once it admitted it (`as`:
	* `admit`'s answer, none for the in-process tests' own): the view hub (`runtime`), a page's
	* storages (`storage`) or an attached client's events (`events`; `revoked` ends the connection
	* when its access is taken back). Returns what stops it. */
	connect(kind, port, as, revoked) {
		if (kind === "storage") return this.serveStorage(port);
		if (kind === "events") return this.serveEvents(port, as?.token === void 0 ? void 0 : { token: as.token }, revoked);
		return this.serve(port, as);
	}
	/** Serves one page's storage connection (page-files.ts); returns what stops it. */
	serveStorage(port) {
		return this.#pageFiles.serve(port);
	}
	/** Serves one attached client's events connection: each `RuntimeEvent`, a JSON frame. `as`:
	* whom `admit` let in (its token is checked again when access is taken back); `close`: how to
	* close the connection then. Returns what stops it. Frames from the client are ignored. */
	serveEvents(port, as, close) {
		const send = (event) => {
			try {
				port.postMessage(JSON.stringify(event));
			} catch {
				this.#events.delete(send);
			}
		};
		this.#events.set(send, {
			token: as?.token,
			close
		});
		return () => void this.#events.delete(send);
	}
	/** Access was taken back: the events connections whose token no longer holds are closed. */
	#recheckEvents() {
		const name = this.config.id;
		for (const [send, { token, close }] of this.#events) {
			if (token === void 0) continue;
			try {
				this.#authorize(token, name, "events", "read");
			} catch (e) {
				if (!(e instanceof AuthError)) throw e;
				this.#events.delete(send);
				try {
					close?.();
				} catch {}
			}
		}
	}
	/** What a client builds its Workspace from (@statewalker/core.kernel's `attachWorkspace`): the
	* projects, the registry's providers and commands as data, the client halves. */
	async attach() {
		await this.#ready();
		return snapshotOf(this.#ws.registry, {
			id: this.config.id,
			projects: this.#projects(),
			clients: this.clientModules()
		});
	}
	/** The surfaces the hub serves (for logs and checks). */
	async views() {
		return (await this.#views()).snapshot();
	}
	/** A fragment's link to its instance. With a caller, the envelope names the principal this
	* runtime verified (the instance trusts it: only the host routes to it). */
	#link(runtimeId, fragmentId) {
		return (method, args, caller) => {
			if (!this.links[fragmentId]) this.#instance(fragmentId);
			this.links[fragmentId] = (this.links[fragmentId] ?? 0) + 1;
			const envelope = { appRuntime: runtimeId };
			if (caller) {
				const s = this.#callerSubject(caller);
				Object.assign(envelope, {
					principal: s.user,
					teams: s.teams,
					role: roleOf(s.level)
				});
			}
			return this.#env.FRAGMENT.getByName(`${runtimeId}/${fragmentId}`).call("invoke", [
				runtimeId,
				fragmentId,
				method,
				args,
				envelope
			]);
		};
	}
	#known(id) {
		if (!this.#catalog.fragments.has(id) && !this.#catalog.features.has(id)) throw new Error(`No fragment or feature "${id}"`);
	}
	/** Whether the configuration includes `id` (a feature, or a fragment not only required). */
	#includes(config, id) {
		const r = this.#resolve(config);
		return r.features.includes(id) || r.included.includes(id);
	}
	/** Adds a fragment or a feature (with everything it includes). One the user had excluded comes
	* back; one only required becomes the user's own, so it stays when nothing requires it. */
	/** Records that this runtime has an instance of `fragmentId`: what its removal deletes. */
	#instance(fragmentId) {
		const instances = this.kv.get("instances") ?? [];
		if (!instances.includes(fragmentId)) this.kv.put("instances", [...instances, fragmentId]);
	}
	install(id) {
		this.#known(id);
		const config = structuredClone(this.config);
		if (config.consent?.[id] === "block") throw new AuthError(403, `"${id}" is blocked in ${config.id}`);
		if (this.#includes(config, id)) return this.fragmentIds(config);
		config.overlay.exclude = config.overlay.exclude.filter((x) => x !== id);
		if (!this.#includes(config, id) && !this.sidecarIds(config).includes(id)) config.overlay.add.push(id);
		const blocked = this.fragmentIds(config).filter((f) => config.consent?.[f] === "block");
		if (blocked.length) throw new AuthError(403, `"${blocked.join("\", \"")}" is blocked in ${config.id}`);
		if (this.#catalog.fragments.has(id)) config.consent = {
			...config.consent,
			[id]: "allow"
		};
		this.#commit(config);
		return this.fragmentIds(config);
	}
	/** Removes a fragment or a feature: one the overlay added leaves it; any other is excluded, so
	* a later application version does not bring it back either. A fragment still required is
	* refused. The instances' data is kept (ADR fragment-lifecycle), unless `deleteData`: then the
	* instances of the fragments that left are purged, and a later install starts empty (T4). The
	* person's confirmation is the caller's: this is an admin operation. */
	async remove(id, options = {}) {
		this.#known(id);
		const named = this.#named(id);
		const present = this.fragmentIds();
		const fragments = options.deleteData && !this.#catalog.features.has(id) && !present.includes(id) ? present : this.#removeFromConfig(id);
		if (options.deleteData) for (const f of named.filter((f) => !fragments.includes(f))) {
			if (!(this.kv.get("instances") ?? []).includes(f)) continue;
			await this.#env.FRAGMENT.getByName(`${this.config.id}/${f}`).call("purge", []);
			this.kv.put("instances", (this.kv.get("instances") ?? []).filter((x) => x !== f));
			delete this.links[f];
		}
		return fragments;
	}
	/** The fragments `id` names: itself, or a feature's own includes (its features' too). */
	#named(id, seen = /* @__PURE__ */ new Set()) {
		if (seen.has(id)) return [];
		seen.add(id);
		const feature = this.#catalog.features.get(id);
		return feature ? feature.includes.flatMap((x) => this.#named(x, seen)) : [id];
	}
	#removeFromConfig(id) {
		const config = structuredClone(this.config);
		const added = config.overlay.add.includes(id);
		config.overlay.add = config.overlay.add.filter((x) => x !== id);
		if ((!added || this.#includes(config, id) || this.sidecarIds(config).includes(id)) && !config.overlay.exclude.includes(id)) config.overlay.exclude.push(id);
		const required = this.#resolve(config).required.get(id);
		if (required) throw new Error(`Fragment "${id}" is required by "${required.join("\", \"")}"`);
		this.#commit(config);
		return this.fragmentIds(config);
	}
	/** Accepts the newest version of the application the host has: the same overlay over its new
	* baseline, so its new features come in unless excluded. Wakes the fragments anew (#commit). */
	upgrade() {
		const config = structuredClone(this.config);
		const from = config.application.version;
		const newest = this.#catalog.applications.get(config.application.id);
		if (!newest || compareVersions(newest.version, from) <= 0) return {
			from,
			to: from
		};
		config.application = {
			id: newest.id,
			version: newest.version
		};
		this.#commit(config);
		return {
			from,
			to: newest.version
		};
	}
	/** The newer application version the host offers, if any. */
	#upgrade(config) {
		const newest = this.#catalog.applications.get(config.application.id);
		return newest && compareVersions(newest.version, config.application.version) > 0 ? {
			from: config.application.version,
			to: newest.version
		} : void 0;
	}
	/** Hides the runtime (`entry` and `admit` answer 404 but the owner's `restoreRuntime`) and sets
	* the alarm that deletes it when the window closes. */
	removeRuntime() {
		const config = this.config;
		if (config.removed) return config.removed;
		const policy = Number(this.#env.RUNTIME_REMOVAL_DAYS);
		const days = Number.isFinite(policy) && policy >= 0 ? Math.min(30, policy) : 30;
		const at = Date.now();
		const purgeAt = at + days * 24 * 60 * 60 * 1e3;
		config.removed = {
			at: new Date(at).toISOString(),
			purgeAt: new Date(purgeAt).toISOString()
		};
		this.kv.put("config", config);
		this.#alarms?.set(purgeAt);
		return config.removed;
	}
	/** Brings a removed runtime back while its window is open. */
	restoreRuntime() {
		const config = this.config;
		if (!config.removed) return config;
		if (Date.now() >= Date.parse(config.removed.purgeAt)) throw new Error(`App runtime ${config.id}: the removal window has closed`);
		delete config.removed;
		this.kv.put("config", config);
		this.#alarms?.delete();
		return config;
	}
	/** The host's alarm: deletes a removed runtime whose window has closed (an early alarm is set
	* again for the right time). */
	async alarm() {
		const config = this.kv.get("config");
		if (!config?.removed) return;
		const due = Date.parse(config.removed.purgeAt);
		if (Date.now() < due) return void this.#alarms?.set(due);
		const instances = new Set(this.kv.get("instances") ?? []);
		for (const id of instances) await this.#env.FRAGMENT.getByName(`${config.id}/${id}`).call("purge", []);
		dropTables(this.#storage);
		this.kv = sqlKv(this.#storage.sql);
		this.#active = void 0;
		this.#hub = void 0;
		this.#hubObject = void 0;
		this.#mounts = void 0;
		this.#secrets.clear();
	}
	/** The runtime as a document others can import: no owner, members, revocations or secret
	* values. With `data`, each fragment instance's `export` too. */
	async exportRuntime(options = {}) {
		const config = this.config;
		const workspace = {};
		const project = {};
		for (const [k, v] of this.kv.list("settings/workspace/")) workspace[k.slice(19)] = v;
		for (const [k, v] of this.kv.list("settings/project/")) {
			const rest = k.slice(17);
			const slash = rest.indexOf("/");
			const name = rest.slice(0, slash);
			project[name] = {
				...project[name],
				[rest.slice(slash + 1)]: v
			};
		}
		const doc = {
			formatVersion: 1,
			application: config.application,
			overlay: config.overlay,
			projects: config.projects,
			settings: {
				workspace,
				project
			}
		};
		if (options.data) {
			doc.data = {};
			for (const id of this.#withServer(config, "export")) doc.data[id] = await this.#link(config.id, id)("export", [{ projects: config.projects }]);
		}
		assertDocumentHasNoSecrets(doc);
		return doc;
	}
	/** Creates this runtime, `id`, from an export: its document, then its instances' data. */
	async importRuntime({ id, owner, bundle }) {
		if (this.kv.get("config")) throw new Error(`App runtime ${id} exists`);
		const doc = migrate(bundle, "Import");
		assertDocumentHasNoSecrets(doc);
		const config = {
			formatVersion: 1,
			id,
			owner,
			application: doc.application,
			overlay: {
				add: [...doc.overlay.add],
				exclude: [...doc.overlay.exclude]
			},
			projects: doc.projects
		};
		this.#commit(config);
		for (const [key, value] of Object.entries(doc.settings?.workspace ?? {})) this.kv.put(`settings/workspace/${key}`, value);
		for (const [name, values] of Object.entries(doc.settings?.project ?? {})) for (const [key, value] of Object.entries(values)) this.kv.put(`settings/project/${name}/${key}`, value);
		const fragments = new Set(this.#withServer(config, "import"));
		for (const [fragmentId, data] of Object.entries(doc.data ?? {})) if (fragments.has(fragmentId)) await this.#link(id, fragmentId)("import", [data, { projects: config.projects }]);
		return config;
	}
	/** The runtime's fragments whose instance answers `method`. */
	#withServer(config, method) {
		return this.fragmentIds(config).filter((id) => typeof this.#catalog.fragments.get(id)?.server?.[method] === "function");
	}
	/** A write of the owner's profile (a user mount, a setting, the vault): only under the
	* owner's own token, `caller` (#185, #187). Throws a 401 or 403. */
	#profileWrite(caller) {
		authorizeProfileWrite(caller, this.#env.AUTH_PUBLIC_KEY, this.config.owner, { revoked: this.config.revoked });
	}
	/** While path rules exist, only an owner changes the mounts: another mount of the same storage,
	* or a project moved to another mount point, would show protected data at URIs no rule names.
	* Without a caller (the runtime's own work), allowed. */
	#mountChange(caller) {
		if (!caller || !this.#rules().length) return;
		const { user, level } = this.#callerSubject(caller);
		if (level !== "admin") throw new AuthError(403, `Only an owner changes the mounts of ${this.config.id}`, user);
	}
	async addProject(declaration, caller) {
		await this.#ready();
		this.#mountChange(caller);
		const name = nameOf(declaration);
		if (isUserMount(declaration)) {
			this.#profileWrite(caller);
			const mounts = await this.#readMounts();
			if (!mounts.some((m) => m.name === name)) await this.#writeMounts([...mounts, declaration]);
		} else {
			const config = this.config;
			if (!config.projects.some((p) => nameOf(p) === name)) {
				config.projects.push(declaration);
				this.kv.put("config", config);
			}
		}
		this.#ws.addProject(declaration);
		return this.#projects();
	}
	async updateProject(name, patch, caller) {
		await this.#ready();
		this.#mountChange(caller);
		if (this.#userMounts().some((m) => m.name === name)) this.#profileWrite(caller);
		const before = this.#ws.projects().find((p) => p.name === name)?.root;
		const project = this.#ws.updateProject(name, patch);
		const after = project.root;
		if (before && before !== after) {
			const config = this.config;
			if (config.rules?.length) {
				config.rules = config.rules.map((r) => {
					const path = resourceOf(r.path);
					return path === before || path.startsWith(`${before}/`) ? {
						...r,
						path: `${after}${path.slice(before.length)}`
					} : r;
				});
				this.kv.put("config", config);
			}
		}
		if (this.#userMounts().some((m) => m.name === name)) {
			const mounts = await this.#readMounts();
			await this.#writeMounts(mounts.map((m) => m.name === name ? project.options : m));
		} else {
			const config = this.config;
			config.projects = config.projects.map((p) => nameOf(p) === name ? project.options : p);
			this.kv.put("config", config);
		}
		return this.#projects();
	}
	async removeProject(name, caller) {
		await this.#ready();
		this.#mountChange(caller);
		if (this.#userMounts().some((m) => m.name === name)) {
			this.#profileWrite(caller);
			const mounts = await this.#readMounts();
			await this.#writeMounts(mounts.filter((m) => m.name !== name));
		} else {
			const config = this.config;
			config.projects = config.projects.filter((p) => nameOf(p) !== name);
			this.kv.put("config", config);
		}
		this.#ws.removeProject(name);
		return this.#projects();
	}
	/** Decides one request of `token` on this runtime (`name`: the runtime the edge routed to);
	* writes its audit line. Returns the user, or throws an AuthError. */
	#authorize(token, name, operation, needs, extra = {}) {
		const config = this.kv.get("config");
		const line = {
			id: crypto.randomUUID(),
			at: (/* @__PURE__ */ new Date()).toISOString(),
			runtime: name,
			operation,
			...extra.command ? { command: extra.command.id } : {},
			...extra.resource ? { resource: extra.resource } : {},
			...extra.peer ? { peer: extra.peer } : {}
		};
		try {
			const who = authorized(token, this.#env.AUTH_PUBLIC_KEY, {
				runtime: name,
				owner: extra.owner ?? config?.owner ?? "",
				operation,
				needs,
				command: extra.command,
				resource: extra.resource,
				rights: config?.access ?? {},
				peer: extra.peer,
				revoked: config?.revoked
			});
			this.#log({
				...line,
				user: who.user,
				decision: "allow"
			});
			return who;
		} catch (e) {
			const user = e.user;
			this.#log({
				...line,
				...user ? { user } : {},
				decision: "deny",
				reason: e.message
			});
			throw e;
		}
	}
	#log(line) {
		this.#audit.push(line);
		if (this.#audit.length > 500) this.#audit.shift();
	}
	/** The public API's one entry (core.edge): authorizes `method` for the token's user,
	* then runs it. A refusal is a reply, not an error: it keeps its status over RPC. */
	async entry(token, name, method, args, peer) {
		try {
			const removed = this.kv.get("config")?.removed;
			let who;
			if (method === "create" || method === "importRuntime") {
				const options = args[0];
				if (options?.id !== name) throw new Error(`${method}: the id is "${name}"`);
				who = this.#authorize(token, name, method, "admin", {
					owner: options.owner,
					peer
				});
			} else if (removed && method !== "restoreRuntime") return notFound(name);
			else if (method === "run" || method === "tool") {
				const command = method === "tool" ? this.#tool(String(args[0])) : this.kv.get("config") ? this.#ws.registry.command(String(args[0])) : void 0;
				if (method === "tool" && !command) return {
					status: 404,
					error: `Unknown tool "${String(args[0])}"`
				};
				const id = command?.id ?? String(args[0]);
				who = this.#authorize(token, name, "run", command?.access ?? "write", {
					command: {
						id,
						access: command?.access ?? "write",
						expose: command?.expose ?? []
					},
					peer
				});
			} else {
				const needs = NEEDS[method];
				if (!needs) throw new Error(`No method "${method}" on a runtime's API`);
				const resource = method.endsWith("Content") ? String(args[0]) : void 0;
				who = this.#authorize(token, name, OPERATION[method] ?? method, needs, {
					resource,
					peer
				});
				const owner = this.config.owner;
				if (OWNER_ONLY.has(method) && who.user !== owner && !who.teams.includes(owner)) return removed ? notFound(name) : {
					status: 403,
					error: `Only the owner of ${name} may ${method}`
				};
			}
			const access = DATA.has(method) && this.kv.get("config") ? this.#accessFor(who) : void 0;
			if (access) {
				const named = method === "run" || method === "tool" ? args[1] : args[0];
				const need = method === "writeContent" ? "write" : "read";
				for (const uri of urisIn(named)) this.#check(access, uri, need, who.user);
			}
			const fn = this[method];
			const callArgs = method === "run" || method === "tool" ? [
				args[0],
				args[1],
				token
			] : args;
			const value = await fn.apply(this, callArgs);
			if (!access) return { value };
			const out = redact(value, (uri) => access(uri) !== "hidden");
			if (out === void 0 && value !== void 0) return {
				status: 404,
				error: "Not found"
			};
			return { value: out };
		} catch (e) {
			if (e instanceof AuthError) return {
				status: e.status,
				error: e.message
			};
			throw e;
		}
	}
	/** A connection's admission: "runtime" (the view hub) needs read, and only reads without
	* write; "events" (an attached client's events) needs read; "storage" (the page's storages and
	* vault) is the owner's. `token` comes back for `serve`, which keeps it on the server for the
	* connection's actions; never send it on. */
	admit(token, name, kind) {
		try {
			if (this.kv.get("config")?.removed) return notFound(name);
			const { user, teams } = this.#authorize(token, name, kind === "runtime" ? "view" : kind, kind === "storage" ? "admin" : "read");
			const config = this.kv.get("config");
			return {
				user,
				readOnly: (config && memberLevel({
					user,
					teams
				}, config.owner, config.access ?? {})) === "read",
				token
			};
		} catch (e) {
			if (e instanceof AuthError) return {
				status: e.status,
				error: e.message
			};
			throw e;
		}
	}
	/** The caller's user and level here (`RuntimeApi.principal`). No caller is refused, never
	* taken for the owner: a view action whose connection id holds different tokens has none
	* (runtime-views.ts, `#callerOf`). */
	principal(caller) {
		const { user, teams, level } = this.#callerSubject(caller);
		return {
			user,
			teams: [...teams ?? []],
			level
		};
	}
	/** Every path rule: the runtime's, then each project's, its paths under its root. */
	#rules(config = this.config) {
		const projects = [...config.projects, ...this.#userMounts(config)];
		return [...config.rules ?? [], ...projects.flatMap((p) => typeof p === "string" ? [] : (p.rules ?? []).map((r) => ({
			...r,
			path: `resource://${p.mountPoint ?? p.name}/${r.path.replace(/^\/+/, "")}`
		})))];
	}
	/** A member's subject here: their user, teams and level; a 403 for anyone else. */
	#subject(user, teams, config = this.config) {
		const level = memberLevel({
			user,
			teams
		}, config.owner, config.access ?? {});
		if (!level) throw new AuthError(403, `${user} is not a member of ${config.id}`, user);
		return {
			user,
			teams: [...teams],
			level
		};
	}
	/** The subject's path rules, compiled once; undefined while no rule exists anywhere here. */
	#accessOf(subject) {
		const rules = this.#rules();
		if (!rules.length) return void 0;
		const key = JSON.stringify([rules, subject]);
		let compiled = this.#compiled.get(key);
		if (!compiled) {
			if (this.#compiled.size > 200) this.#compiled.clear();
			compiled = pathAccess(rules, subject);
			this.#compiled.set(key, compiled);
		}
		return compiled;
	}
	/** What an authorized caller may do where: undefined while no rule exists anywhere here. */
	#accessFor(who) {
		return this.#accessOf(this.#subject(who.user, who.teams));
	}
	/** A caller's token as a member's subject: a 401 if it does not hold (or was revoked), a 403 for
	* a non-member. A token holds for a minute without being verified again. */
	#callerSubject(caller) {
		if (!caller) throw new AuthError(401, "No caller");
		const config = this.config;
		let known = this.#verified.get(caller);
		if (!known || known.until < Date.now()) {
			const { user, teams, verified } = verifyToken(caller, this.#env.AUTH_PUBLIC_KEY);
			if (config.revoked?.length && verified.isRevoked(new Set(config.revoked))) throw new AuthError(401, "The token was revoked");
			if (this.#verified.size > 200) this.#verified.clear();
			known = {
				user,
				teams,
				until: Date.now() + 6e4
			};
			this.#verified.set(caller, known);
		}
		return this.#subject(known.user, known.teams, config);
	}
	/** What the caller may do at a URI (their level wherever no rule applies). */
	#callerAccess(caller) {
		const subject = this.#callerSubject(caller);
		return this.#accessOf(subject) ?? (() => subject.level);
	}
	/** Throws unless `access` allows `need` at `uri`: hidden is a 404 (as missing), read-only a 403
	* for a write. */
	#check(access, uri, need, user) {
		const at = access(uri);
		if (at === "hidden") throw new AuthError(404, `No ${uri}`, user);
		if (need === "write" && at === "read") throw new AuthError(403, `${user ?? "The caller"} may not write ${uri}`, user);
	}
	/** An instance's batched `access/check` (`ServerContext.access`): what the envelope's principal
	* may do at each URI. Without a principal (the runtime's own work), everything. */
	accessCheck(envelope, uris) {
		if (!envelope?.principal) return Object.fromEntries(uris.map((u) => [u, "admin"]));
		const subject = this.#subject(envelope.principal, envelope.teams ?? []);
		const access = this.#accessOf(subject);
		return Object.fromEntries(uris.map((u) => [u, access ? access(u) : subject.level]));
	}
	/** Replaces the runtime's path rules (a project's own are on its declaration). */
	setRules(rules) {
		if (!Array.isArray(rules)) throw new Error("setRules: a list of path rules");
		const clean = rules.map((r) => {
			if (typeof r?.path !== "string" || !r.path || !MODES.includes(r.mode)) throw new Error(`Not a path rule: ${JSON.stringify(r)}`);
			if (r.role !== void 0) levelOf(r.role);
			return {
				path: r.path,
				mode: r.mode,
				...r.user !== void 0 ? { user: String(r.user) } : {},
				...r.role !== void 0 ? { role: r.role } : {}
			};
		});
		const config = this.config;
		config.rules = clean;
		this.kv.put("config", config);
		return clean;
	}
	/** The owner's consent to a fragment in this runtime only; Block also removes it if installed
	* (its data is kept). */
	async consent(fragmentId, decision) {
		if (!this.#catalog.fragments.has(fragmentId)) throw new Error(`No fragment "${fragmentId}"`);
		if (!CONSENTS.includes(decision)) throw new Error(`Not a consent: "${String(decision)}" (allow, ask, block)`);
		const config = this.config;
		config.consent = {
			...config.consent,
			[fragmentId]: decision
		};
		this.kv.put("config", config);
		if (decision === "block" && this.fragmentIds(config).includes(fragmentId)) await this.remove(fragmentId);
		return this.config.consent;
	}
	/** Gives `user` (a user or a team) a role (or a level) on this runtime, or (null) takes it
	* back. */
	share(user, role) {
		const config = this.config;
		const access = { ...config.access };
		if (role) access[user] = levelOf(role);
		else delete access[user];
		config.access = access;
		this.kv.put("config", config);
		if (!role) this.#recheckEvents();
		return access;
	}
	/** Revokes `token` (a grant, an agent's token) and every token narrowed from it. */
	revoke(token) {
		const config = this.config;
		config.revoked = [...config.revoked ?? [], revocationId(token, this.#env.AUTH_PUBLIC_KEY)];
		this.kv.put("config", config);
		this.#verified.clear();
		this.#recheckEvents();
		return config.revoked.length;
	}
	/** The last entry-point decisions (debug). */
	audit() {
		return this.#audit;
	}
	#handle(uri) {
		const handle = this.#ws.resolve(uri);
		if (handle instanceof ResourceView) throw new Error(`A view URI has no adapters: ${uri}`);
		return handle;
	}
	async call(uri, adapter, method, args = []) {
		await this.#ready();
		const target = this.#handle(uri).getById(adapter);
		if (!target) throw new Error(`No adapter "${adapter}" on ${uri}`);
		const fn = target[method];
		if (typeof fn !== "function") throw new Error(`"${adapter}" has no method "${method}"`);
		return await fn.apply(target, args);
	}
	async open(viewUri) {
		await this.#ready();
		const view = this.#ws.resolve(viewUri);
		if (!(view instanceof ResourceView)) throw new Error(`Not a view URI: ${viewUri}`);
		return view.open();
	}
	/** A resource's bytes and MIME type, for the content route (core.edge); undefined when
	* it has none. */
	async readContent(uri) {
		await this.#ready();
		const resource = this.#ws.resource(uri);
		const bytes = await resource.require(Content).bytes();
		return bytes && {
			bytes,
			mime: resource.mime ?? "application/octet-stream"
		};
	}
	/** Writes a resource's bytes, from the content route. */
	async writeContent(uri, bytes) {
		await this.#ready();
		await this.#ws.resource(uri).require(Content).write(bytes);
	}
	/** Runs a command a fragment contributed; its reply is JSON (A2UI messages for UI commands). */
	async run(command, args = {}, caller) {
		await this.#ready();
		const c = this.#ws.registry.command(command);
		if (!c) throw new Error(`No command "${command}"`);
		return await c.run(args, caller);
	}
	commands() {
		return this.#ws.registry.commands();
	}
	/** The commands exposed to "mcp". */
	#mcpCommands() {
		const registry = this.#ws.registry;
		return registry.commands().flatMap(({ id }) => {
			const c = registry.command(id);
			return c?.expose.includes("mcp") ? [c] : [];
		});
	}
	/** The `mcp`-exposed command a tool name stands for, if any. */
	#tool(name) {
		if (!this.kv.get("config")) return void 0;
		const id = commandOfTool(name);
		return this.#mcpCommands().find((c) => c.id === id);
	}
	/** The MCP tools, each with its arguments' schema. */
	tools() {
		return this.#mcpCommands().map((c) => ({
			name: toolName(c.id),
			title: c.title,
			description: c.title ?? c.id,
			inputSchema: c.input ?? { type: "object" }
		}));
	}
	/** Runs a tool: the arguments are checked against its schema before `run`. */
	async tool(name, args = {}, caller) {
		await this.#ready();
		const command = this.#tool(name);
		if (!command) throw new Error(`Unknown tool "${name}"`);
		const errors = command.input ? validate(command.input, args) : [];
		if (errors.length) throw new Error(`Invalid arguments: ${errors.join("; ")}`);
		return await command.run(args, caller);
	}
	/** The client halves of this runtime's fragments: what the page imports (scripts/build.ts). */
	clientModules() {
		return this.fragmentIds().map((id) => this.#catalog.fragments.get(id)).flatMap((f) => f?.client ? [{
			id: f.id,
			module: `fragments/${f.id}.js`,
			components: f.client.components
		}] : []);
	}
	async adapters(uri) {
		await this.#ready();
		const handle = this.#ws.resolve(uri);
		return (handle instanceof ResourceView ? handle.resource : handle).list();
	}
	async setting(uri, key) {
		await this.#ready();
		return this.#handle(uri).require(Settings).resolve(key);
	}
	async setSetting(uri, key, value) {
		await this.#ready();
		return this.#handle(uri).require(Settings).set(key, value);
	}
	async describe() {
		await this.#ready();
		const config = this.config;
		const resolved = this.#resolve(config);
		const upgrade = this.#upgrade(config);
		return {
			...config,
			projects: this.#projects(),
			fragments: this.fragmentIds(config),
			features: resolved.features,
			required: Object.fromEntries(resolved.required),
			...upgrade ? { upgrade } : {},
			sidecars: this.sidecarIds(config),
			backends: filesBackends(),
			wakes: this.wakes,
			links: this.links
		};
	}
	/** Everything stored, as the host's disk holds it (debug: the checks that no secret is kept). */
	dump() {
		return Object.fromEntries(this.kv.list());
	}
	#runtimeAdapters(registry, config) {
		const kv = this.kv;
		const catalog = this.#catalog;
		const profile = () => this.#env.PROFILE.getByName(config.owner);
		const profileWrite = (caller) => this.#profileWrite(caller);
		const resolved = this.#resolve(config);
		const app = resolved.application;
		const features = resolved.features.map((id) => catalog.features.get(id));
		const fragmentDefault = (key) => {
			const slash = key.indexOf("/");
			return catalog.fragments.get(key.slice(0, slash))?.settings?.[key.slice(slash + 1)];
		};
		const setUser = (key, value) => profile().call("setSetting", [key, value]);
		const put = (kvKey, value) => value == null ? kv.delete(kvKey) : kv.put(kvKey, value);
		const workspaceSettings = {
			async resolve(key) {
				const own = kv.get(`settings/workspace/${key}`);
				if (own !== void 0) return {
					value: own,
					from: "workspace"
				};
				const fromProfile = await profile().call("getSetting", [key]);
				if (fromProfile !== void 0) return {
					value: fromProfile,
					from: "profile"
				};
				if (app.settings?.[key] !== void 0) return {
					value: app.settings[key],
					from: "application"
				};
				const feature = features.find((f) => f.settings?.[key] !== void 0);
				if (feature) return {
					value: feature.settings?.[key],
					from: "feature"
				};
				return {
					value: fragmentDefault(key),
					from: "fragment"
				};
			},
			get: async (key) => (await workspaceSettings.resolve(key)).value,
			async set(key, value, scope = "workspace", options) {
				if (scope === "user") {
					profileWrite(options?.caller);
					return setUser(key, value);
				}
				if (scope !== "workspace") throw new Error(`No ${scope} here: set it on a project`);
				put(`settings/workspace/${key}`, value);
			},
			async inspect(key) {
				return {
					default: fragmentDefault(key),
					application: app.settings?.[key],
					feature: features.find((f) => f.settings?.[key] !== void 0)?.settings?.[key],
					user: await profile().call("getSetting", [key]),
					workspace: kv.get(`settings/workspace/${key}`)
				};
			}
		};
		registry.add({
			id: Settings.id,
			level: "workspace",
			source: "runtime",
			create: () => workspaceSettings
		});
		registry.add({
			id: Settings.id,
			level: "project",
			source: "runtime",
			create: (handle) => {
				const name = handle.name;
				const settings = {
					async resolve(key) {
						const own = kv.get(`settings/project/${name}/${key}`);
						return own !== void 0 ? {
							value: own,
							from: "project"
						} : workspaceSettings.resolve(key);
					},
					get: async (key) => (await settings.resolve(key)).value,
					async set(key, value, scope = "project", options) {
						if (scope === "project") put(`settings/project/${name}/${key}`, value);
						else await workspaceSettings.set(key, value, scope, options);
					},
					async inspect(key) {
						return {
							...await workspaceSettings.inspect(key),
							project: kv.get(`settings/project/${name}/${key}`)
						};
					}
				};
				return settings;
			}
		});
		registry.add({
			id: Views.id,
			level: "workspace",
			source: "runtime",
			create: () => ({
				open: async (ref) => this.#hubNow().open(ref),
				reload: async (id) => this.#hubNow().reload(id),
				close: (id) => this.#hubNow().remove(id),
				list: async () => this.#hubNow().list(),
				get: async (id) => this.#hubNow().get(id),
				update: async (id, fields) => this.#hubNow().update(id, fields),
				connections: () => this.#hubObject?.connections ?? 0
			})
		});
		registry.add({
			id: PageFiles.id,
			level: "workspace",
			source: "runtime",
			create: () => ({ call: (spec, method, args) => this.#pageFiles.call(spec, method, args) })
		});
		const secret = (key) => {
			let value = this.#secrets.get(key);
			if (!value) {
				value = (async () => {
					const header = await profile().call("vaultHeader", []);
					const sealed = await profile().call("vaultGet", [key]);
					if (!header || !sealed) throw new Error(`No secret "${key}" in the vault`);
					return (await this.#pageFiles.vault({
						op: "unseal",
						header,
						sealed
					})).value;
				})();
				this.#secrets.set(key, value);
				value.catch(() => this.#secrets.delete(key));
			}
			return value;
		};
		const fill = async (value) => {
			if (isVaultRef(value)) return secret(value.slice(6));
			if (Array.isArray(value)) return Promise.all(value.map(fill));
			if (value && typeof value === "object") return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await fill(v)])));
			return value;
		};
		const vault = {
			keys: async () => await profile().call("vaultKeys", []),
			sealed: (key) => profile().call("vaultGet", [key]),
			put: async (key, value, options) => {
				profileWrite(options?.caller);
				const header = await profile().call("vaultHeader", []) ?? void 0;
				const answer = await this.#pageFiles.vault({
					op: "seal",
					header,
					value
				});
				if (answer.header) await profile().call("vaultCreate", [answer.header]);
				await profile().call("vaultPut", [key, answer.sealed]);
				this.#secrets.set(key, Promise.resolve(value));
				return vaultRef(key);
			},
			fill: (value) => fill(value),
			remove: async (key, options) => {
				profileWrite(options?.caller);
				this.#secrets.delete(key);
				await profile().call("vaultDelete", [key]);
			}
		};
		registry.add({
			id: Vault.id,
			level: "workspace",
			source: "runtime",
			create: () => vault
		});
		const access = {
			of: ({ caller }) => this.#callerAccess(caller),
			assert: (uri, need, { caller }) => {
				if (caller) this.#check(this.#callerAccess(caller), uri, need);
			}
		};
		registry.add({
			id: Access.id,
			level: "workspace",
			source: "runtime",
			create: () => access
		});
	}
};
// ../../node_modules/.pnpm/@statewalker+webrun-files-node@0.12.1/node_modules/@statewalker/webrun-files-node/dist/esm/index.js
/** Windows refuses to replace a file another process holds open; such holds are brief. */
const WIN32_RETRY_CODES = /* @__PURE__ */ new Set([
	"EPERM",
	"EACCES",
	"EBUSY"
]);
const WIN32_RETRIES = 7;
/**
* A rename cannot replace a mount point (a bind-mounted file: EBUSY on POSIX) or cross
* devices (EXDEV). On Windows EBUSY is a sharing violation, retried above, not a mount.
*/
const COPY_CODES = /* @__PURE__ */ new Set(["EBUSY", "EXDEV"]);
const WIN32_COPY_CODES = /* @__PURE__ */ new Set(["EXDEV"]);
const COPY_CHUNK = 65536;
const codeOf = (error) => error?.code;
/**
* Move `tmp` over `target`. Normally a rename, so readers see the old file or the new one.
* On Windows a rename refused because the file is open elsewhere is retried for about a
* second. A rename refused because `target` is a mount point or on another device (EBUSY,
* EXDEV) falls back to copying `tmp` into `target` in place, as an in-place write would:
* the target keeps its inode, owner and mode (no chmod, no unlink), and a failure part way
* leaves it partial. Then `tmp` is removed (best effort). Any other failure is thrown and
* `tmp` is left to the caller.
*/
async function replaceFile(tmp, target, options = {}) {
	const rename = options.rename ?? fs.rename;
	const win32 = (options.platform ?? process.platform) === "win32";
	let delay = options.retryDelayMs ?? 10;
	for (let attempt = 0;; attempt++) try {
		await rename(tmp, target);
		return;
	} catch (error) {
		const code = codeOf(error);
		if (win32 && code && WIN32_RETRY_CODES.has(code) && attempt < WIN32_RETRIES) {
			await new Promise((resolve) => setTimeout(resolve, delay));
			delay *= 2;
			continue;
		}
		if (code && (win32 ? WIN32_COPY_CODES : COPY_CODES).has(code)) {
			await copyInto(tmp, target);
			await fs.rm(tmp, { force: true }).catch(() => {});
			return;
		}
		throw error;
	}
}
/** Overwrite `target` in place with `source` (not `fs.copyFile`, which chmods and unlinks). */
async function copyInto(source, target) {
	const from = await fs.open(source, "r");
	try {
		const to = await fs.open(target, "r+");
		try {
			const buffer = new Uint8Array(COPY_CHUNK);
			let position = 0;
			for (;;) {
				const { bytesRead } = await from.read(buffer, 0, buffer.length, position);
				if (bytesRead === 0) break;
				let offset = 0;
				while (offset < bytesRead) {
					const { bytesWritten } = await to.write(buffer, offset, bytesRead - offset, position + offset);
					offset += bytesWritten;
				}
				position += bytesRead;
			}
			await to.truncate(position);
		} finally {
			await to.close();
		}
	} finally {
		await from.close();
	}
}
/** Small chunks are gathered up to this size before each write call. */
const WRITE_BATCH = 65536;
/** Temporaries of writes in flight: hidden from `list`, left behind only by a crash. */
const TMP_PREFIX = ".webrun-tmp-";
const TMP_NAME = /^\.webrun-tmp-[0-9a-f]{16}$/;
const tmpName = () => TMP_PREFIX + Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");
/**
* Node.js FilesApi implementation using fs/promises.
* Maps virtual paths (starting with /) to the filesystem rooted at rootDir.
*/
var NodeFilesApi = class {
	rootDir;
	constructor(options) {
		this.rootDir = nodePath.resolve(options?.rootDir ?? process.cwd());
	}
	/**
	* The real path of a virtual one. `normalizePath` already refuses a `..` that climbs above the
	* root; the containment check stays as defence in depth. Symlinks are not resolved: one inside
	* rootDir that points outside it is followed (see the README).
	*/
	resolvePath(virtualPath) {
		const real = nodePath.resolve(this.rootDir, `.${normalizePath(virtualPath)}`);
		const prefix = this.rootDir.endsWith(nodePath.sep) ? this.rootDir : this.rootDir + nodePath.sep;
		if (real !== this.rootDir && !real.startsWith(prefix)) throw new Error(`NodeFilesApi: path is outside rootDir: ${virtualPath}`);
		return real;
	}
	async *read(path, options) {
		const realPath = this.resolvePath(path);
		try {
			const stat = await fs.stat(realPath);
			if (!stat.isFile()) return;
			const handle = await fs.open(realPath, "r");
			try {
				const start = options?.start ?? 0;
				const length = options?.length;
				const end = length !== void 0 ? start + length : stat.size;
				if (start >= stat.size) return;
				const bufferSize = 8192;
				let position = start;
				const actualEnd = Math.min(end, stat.size);
				while (position < actualEnd) {
					const remaining = actualEnd - position;
					const toRead = Math.min(bufferSize, remaining);
					const buffer = new Uint8Array(toRead);
					const { bytesRead } = await handle.read(buffer, 0, toRead, position);
					if (bytesRead === 0) break;
					yield buffer.subarray(0, bytesRead);
					position += bytesRead;
				}
			} finally {
				await handle.close();
			}
		} catch {
			return;
		}
	}
	async write(path, content) {
		const resolved = this.resolvePath(path);
		if (resolved === this.rootDir) throw Object.assign(/* @__PURE__ */ new Error(`EISDIR: cannot write the root directory: ${path}`), { code: "EISDIR" });
		const normalized = normalizePath(path);
		const dir = this.resolvePath(dirname(normalized));
		await fs.mkdir(dir, { recursive: true });
		let realPath = resolved;
		let mode;
		let existing;
		try {
			if ((await fs.lstat(resolved)).isSymbolicLink()) realPath = await fs.realpath(resolved);
			existing = await fs.stat(realPath);
		} catch {}
		if (existing) {
			if (existing.isDirectory()) throw Object.assign(/* @__PURE__ */ new Error(`EISDIR: illegal operation on a directory: ${path}`), { code: "EISDIR" });
			await fs.access(realPath, fs.constants.W_OK);
			mode = existing.mode & 511;
		}
		const tmp = nodePath.join(nodePath.dirname(realPath), tmpName());
		const handle = await fs.open(tmp, "wx");
		let done = false;
		try {
			await writeBatched(handle, content);
			if (mode !== void 0) await handle.chmod(mode);
			await handle.close();
			await replaceFile(tmp, realPath);
			done = true;
		} finally {
			if (!done) {
				await handle.close().catch(() => {});
				await fs.rm(tmp, { force: true }).catch(() => {});
			}
		}
	}
	/**
	* `open(path, "wx")` — `O_CREAT | O_EXCL` — so the operating system decides: exclusive
	* against every process on the machine using the same filesystem, and on most network
	* filesystems (NFSv3 and later) across machines too. Anything at the path counts as
	* existing, a symbolic link included, even a dangling one. The file is visible, growing,
	* while its content is streamed in (64 KiB batches), as git's lock files are; a source
	* that fails removes it again.
	*/
	async createExclusive(path, content) {
		const resolved = this.resolvePath(path);
		if (resolved === this.rootDir) return false;
		await fs.mkdir(this.resolvePath(dirname(normalizePath(path))), { recursive: true });
		let handle;
		try {
			handle = await fs.open(resolved, "wx");
		} catch (error) {
			if (error.code === "EEXIST") return false;
			throw error;
		}
		let done = false;
		try {
			await writeBatched(handle, content);
			await handle.close();
			done = true;
			return true;
		} finally {
			if (!done) {
				await handle.close().catch(() => {});
				await fs.unlink(resolved).catch(() => {});
			}
		}
	}
	async mkdir(path) {
		const realPath = this.resolvePath(path);
		await fs.mkdir(realPath, { recursive: true });
	}
	/** `readdir` order is unspecified, so the tree is walked in `comparePaths` order. */
	async *list(path, options) {
		yield* listInPathOrder(normalizePath(path), (dir) => this.readChildren(dir), options);
	}
	/** A directory's direct entries, in `readdir` order; none if it cannot be read. */
	async readChildren(dir) {
		let entries;
		try {
			entries = await fs.readdir(this.resolvePath(dir), { withFileTypes: true });
		} catch {
			return [];
		}
		const infos = [];
		for (const entry of entries) {
			if (entry.isFile() && TMP_NAME.test(entry.name)) continue;
			const entryPath = joinPath(dir, entry.name);
			let stat;
			try {
				stat = await fs.stat(this.resolvePath(entryPath));
			} catch {
				continue;
			}
			infos.push(entry.isDirectory() ? {
				name: entry.name,
				path: entryPath,
				kind: "directory"
			} : {
				name: entry.name,
				path: entryPath,
				kind: "file",
				size: stat.size,
				lastModified: stat.mtimeMs
			});
		}
		return infos;
	}
	async stats(path) {
		const realPath = this.resolvePath(path);
		try {
			const stat = await fs.stat(realPath);
			if (stat.isDirectory()) return { kind: "directory" };
			return {
				kind: "file",
				size: stat.size,
				lastModified: stat.mtimeMs
			};
		} catch {
			return;
		}
	}
	async exists(path) {
		const realPath = this.resolvePath(path);
		try {
			await fs.access(realPath);
			return true;
		} catch {
			return false;
		}
	}
	async remove(path) {
		const realPath = this.resolvePath(path);
		try {
			if ((await fs.stat(realPath)).isDirectory()) await fs.rm(realPath, {
				recursive: true,
				force: true
			});
			else await fs.unlink(realPath);
			return true;
		} catch {
			return false;
		}
	}
	/**
	* `fs.rename` (POSIX `rename(2)`), after creating the target's parent directories:
	* atomic within one filesystem, so a reader sees the old target or the new one, never
	* a missing or partial file, and a failed rename changes nothing. An existing file is
	* replaced, and so is an empty directory when the source is a directory. A file onto
	* a directory (EISDIR), a directory onto a file (ENOTDIR) or a non-empty directory
	* (ENOTEMPTY), a directory into its own subtree (EINVAL), and any other failed rename
	* return false, the target untouched. The target's parent directories are created
	* before the rename, so they may be left behind even when `move` returns false.
	*/
	async move(source, target) {
		const sourcePath = this.resolvePath(source);
		const targetPath = this.resolvePath(target);
		const normalizedTarget = normalizePath(target);
		try {
			await fs.access(sourcePath);
		} catch {
			return false;
		}
		try {
			const targetDir = this.resolvePath(dirname(normalizedTarget));
			await fs.mkdir(targetDir, { recursive: true });
			await fs.rename(sourcePath, targetPath);
			return true;
		} catch {
			return false;
		}
	}
	async copy(source, target) {
		const sourcePath = this.resolvePath(source);
		const targetPath = this.resolvePath(target);
		const normalizedTarget = normalizePath(target);
		try {
			await fs.access(sourcePath);
		} catch {
			return false;
		}
		try {
			const targetDir = this.resolvePath(dirname(normalizedTarget));
			await fs.mkdir(targetDir, { recursive: true });
			await fs.cp(sourcePath, targetPath, { recursive: true });
			return true;
		} catch {
			return false;
		}
	}
};
/** Write the content to the handle, small chunks gathered into {@link WRITE_BATCH} writes. */
async function writeBatched(handle, content) {
	const batch = [];
	let batched = 0;
	const flush = async () => {
		if (batched === 0) return;
		const bytes = batch.length === 1 ? batch[0] : Buffer.concat(batch);
		let offset = 0;
		while (offset < bytes.length) {
			const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset);
			offset += bytesWritten;
		}
		batch.length = 0;
		batched = 0;
	};
	for await (const chunk of content) {
		if (chunk.length === 0) continue;
		batch.push(chunk);
		batched += chunk.length;
		if (batched >= WRITE_BATCH) await flush();
	}
	await flush();
}
// ../../packages/core.host.node/dist/backends.js
registerFilesBackend("node", ({ root }) => {
	if (!root) throw new Error("The \"node\" backend needs a root directory");
	return new NodeFilesApi({ rootDir: root });
});
// ../../packages/core.host.workerd/dist/cloudflare.js
/** The app runtime Worker's binding to a fragment's Worker. */
const fragmentBinding = (id) => `FRAGMENT__${id.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
/**
* The app runtime's FRAGMENT namespace when its instances live in other Workers: an instance
* "<app runtime>/<fragment id>" is reached through the service binding of its fragment's Worker.
* A fragment id holds no "/", so the id is the name's last segment.
*/
function fragmentsOverServices(env) {
	const bindings = env;
	return { getByName(name) {
		const id = name.slice(name.lastIndexOf("/") + 1);
		return {
			call: (async (method, args) => {
				const service = bindings[fragmentBinding(id)];
				if (!service) throw new Error(`No Worker for fragment "${id}" in this deployment`);
				return service.call(name, method, args);
			}),
			fetch: async () => new Response("Not found", { status: 404 })
		};
	} };
}
/** The env a cell and the edge see: the Worker's own, with FRAGMENT over the service bindings when
* the Worker has no FragmentDO namespace (the app runtime's Worker on Cloudflare). On workerd and
* CellB the one Worker binds FRAGMENT itself, and its env is used as it is. */
function cellEnv(env) {
	return env.FRAGMENT ? env : {
		...env,
		FRAGMENT: fragmentsOverServices(env)
	};
}
// ../../packages/core.edge/dist/mcp.js
const PROTOCOL = "2025-06-18";
const text$1 = (value) => [{
	type: "text",
	text: JSON.stringify(value ?? null)
}];
const failure = (message) => ({
	content: [{
		type: "text",
		text: message
	}],
	isError: true
});
async function answer(message, enter) {
	const { method, params = {} } = message;
	if (method === "initialize") return {
		protocolVersion: params.protocolVersion ?? PROTOCOL,
		capabilities: { tools: {} },
		serverInfo: {
			name: "statewalker-platform-model",
			version: "0.0.0"
		}
	};
	if (method === "ping") return {};
	if (method === "tools/list") {
		const reply = await enter("tools", []);
		if ("status" in reply) throw Object.assign(new Error(reply.error), { code: -32001 });
		return { tools: reply.value };
	}
	if (method === "tools/call") {
		let reply;
		try {
			reply = await enter("tool", [params.name, params.arguments ?? {}]);
		} catch (e) {
			return failure(e.message);
		}
		if ("status" in reply && reply.status === 404) throw Object.assign(new Error(reply.error), { code: -32602 });
		if ("status" in reply) return failure(reply.error);
		const value = reply.value;
		return {
			content: text$1(value),
			...value && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value } : {}
		};
	}
	throw Object.assign(/* @__PURE__ */ new Error(`Method not found: ${method}`), { code: -32601 });
}
/** Answers one MCP request; `enter` runs a public method of the runtime under the token. */
async function mcp(request, enter) {
	if (request.method !== "POST") return new Response(null, { status: 405 });
	let message;
	try {
		message = await request.json();
	} catch {
		return Response.json({
			jsonrpc: "2.0",
			id: null,
			error: {
				code: -32700,
				message: "Parse error"
			}
		}, { status: 400 });
	}
	if (message.id === void 0) return new Response(null, { status: 202 });
	try {
		return Response.json({
			jsonrpc: "2.0",
			id: message.id,
			result: await answer(message, enter)
		});
	} catch (e) {
		const { code = -32603, message: text } = e;
		return Response.json({
			jsonrpc: "2.0",
			id: message.id,
			error: {
				code,
				message: text
			}
		});
	}
}
// ../../packages/core.edge/dist/edge.js
const BINDINGS = {
	runtime: "RUNTIME",
	fragment: "FRAGMENT",
	profile: "PROFILE"
};
const failed = (e, status = 500) => Response.json({ error: String(e?.message ?? e) }, { status });
const stub = (env, kind, name) => env[BINDINGS[kind]].getByName(name);
/** Runs a public method through the runtime's `entry`: its value, or the refusal's status. */
async function enter(env, caller, name, method, args) {
	return await stub(env, "runtime", name).call("entry", [
		caller.token,
		name,
		method,
		args,
		caller.peer
	]);
}
async function api(request, env, caller, method) {
	const { name, args = [] } = await request.json();
	try {
		const reply = await enter(env, caller, name, method, args);
		if ("status" in reply) return failed(reply.error, reply.status);
		return Response.json({ value: reply.value ?? null });
	} catch (e) {
		return failed(e);
	}
}
async function debug(request, env, kind, method) {
	const { name, args = [] } = await request.json();
	try {
		return Response.json({ value: await stub(env, kind, name).call(method, args) ?? null });
	} catch (e) {
		return failed(e);
	}
}
async function content(request, url, env, caller) {
	const name = url.searchParams.get("name");
	const uri = url.searchParams.get("uri");
	if (!name || !uri) return failed("content: name and uri", 400);
	try {
		if (request.method === "GET") {
			const reply = await enter(env, caller, name, "readContent", [uri]);
			if ("status" in reply) return failed(reply.error, reply.status);
			const found = reply.value;
			if (!found) return failed(`No content at ${uri}`, 404);
			return new Response(found.bytes, { headers: { "content-type": found.mime } });
		}
		if (request.method === "PUT") {
			const reply = await enter(env, caller, name, "writeContent", [uri, new Uint8Array(await request.arrayBuffer())]);
			if ("status" in reply) return failed(reply.error, reply.status);
			return new Response(null, { status: 204 });
		}
	} catch (e) {
		return failed(e);
	}
	return failed(`content: ${request.method}`, 405);
}
async function devLogin(request, env) {
	const { user } = await request.json();
	if (typeof user !== "string" || !/^[a-z0-9-]+$/.test(user)) return failed("dev-login: user", 400);
	if (!env.AUTH_SECRET_KEY) return failed("dev-login: no signing key", 500);
	return Response.json({ token: issueToken(env.AUTH_SECRET_KEY, user) });
}
/** Answers one request. `peer`: the peer HTTPeers proved (@statewalker/core.edge-peers), never read from
* the request itself; a request over plain HTTP has none. */
async function edge(request, env, peer) {
	const url = new URL(request.url);
	const [, root, kind = "", method = ""] = url.pathname.split("/");
	if (request.method === "POST" && url.pathname === "/auth/dev-login" && env.AUTH_DEV === "1") return devLogin(request, env);
	if (request.method === "POST" && root === "debug" && env.DEBUG_API === "1" && isKind(kind)) return debug(request, env, kind, method);
	const api_ = root === "api" && kind === "runtime";
	const ws = connectionOf(url.pathname);
	const tools = root === "mcp" && !!kind && !!method;
	if (!api_ && !ws && !tools) return failed(`No route ${request.method} ${url.pathname}`, 404);
	const token = bearer(request);
	try {
		verifyToken(token, env.AUTH_PUBLIC_KEY);
	} catch (e) {
		if (e instanceof AuthError) return failed(e, e.status);
		throw e;
	}
	const caller = {
		token,
		peer
	};
	if (ws && peer) return failed("No WebSocket across peers", 404);
	if (ws) return stub(env, "runtime", ws.name).fetch(request);
	if (tools) {
		const name = url.pathname.split("/").slice(2).map(decodeURIComponent).join("/");
		return mcp(request, (m, args) => enter(env, caller, name, m, args));
	}
	if (method === "content") return content(request, url, env, caller);
	if (request.method === "POST" && isPublic(method)) return api(request, env, caller, method);
	return failed(`No route ${request.method} ${url.pathname}`, 404);
}
// ../../packages/core.host.workerd/dist/worker.js
/** The app runtime's Worker for `catalog`: its three Durable Object classes and its fetch (the
* edge). An application's entry binds its catalog and exports these under their names, as
* workerd and wrangler expect (`export const { AppRuntimeDO, … } = runtimeWorker(catalog)`). */
function runtimeWorker(catalog) {
	class Cell extends DurableObject {
		call(method, args = []) {
			return dispatch(this.kind, this.cell, method, args);
		}
	}
	class AppRuntimeDO extends Cell {
		kind = "runtime";
		cell = new RuntimeCell(this.ctx.storage, cellEnv(this.env), catalog, {
			set: (at) => void this.ctx.storage.setAlarm(at),
			delete: () => void this.ctx.storage.deleteAlarm()
		});
		/** The Durable Object's alarm: a removed runtime's window closing (runtime-cell.ts). */
		alarm() {
			return this.cell.alarm();
		}
		/** A subscriber connection to the view hub (/ws/runtime/…), or a page's storage connection
		* (/ws/storage/…: the storages it holds, @statewalker/core.app-runtime's page-files.ts). */
		fetch(request) {
			if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("expected a WebSocket upgrade", { status: 426 });
			const at = connectionOf(new URL(request.url).pathname);
			if (!at) return new Response("expected /ws/<kind>/<runtime>", { status: 404 });
			const admitted = this.cell.admit(bearer(request) ?? "", at.name, at.kind);
			if ("status" in admitted) return Response.json({ error: admitted.error }, admitted);
			const pair = new WebSocketPair();
			const [client, server] = [pair[0], pair[1]];
			server.accept();
			const stop = this.cell.connect(at.kind, socketPort(server), admitted, () => server.close(1008, "access taken back"));
			server.addEventListener("close", () => stop());
			server.addEventListener("error", () => stop());
			return new Response(null, {
				status: 101,
				webSocket: client
			});
		}
	}
	class FragmentDO extends Cell {
		kind = "fragment";
		cell = new FragmentCell(this.ctx.storage, catalog, this.env.RUNTIME);
	}
	class ProfileDO extends Cell {
		kind = "profile";
		cell = new ProfileCell(this.ctx.storage);
	}
	return {
		AppRuntimeDO,
		FragmentDO,
		ProfileDO,
		default: { fetch: (request, env) => edge(request, cellEnv(env)) }
	};
}
// ../../fragments/org.statewalker.hello/dist/api.js
const ID$2 = "org.statewalker.hello";
/** Greets `name` with the greeting setting ("Hello" by default) and counts it. */
const Greet = commandToken(`${ID$2}/greet`, {
	expose: ["agent", "mcp"],
	input: {
		type: "object",
		properties: { name: {
			type: "string",
			description: "Who to greet (1 to 100 characters)"
		} },
		required: ["name"],
		additionalProperties: false
	}
});
/** The count of greetings and the last name, kept by the server half. */
const CountGreetings = commandToken(`${ID$2}/greetings`, {
	access: "read",
	expose: ["agent", "mcp"],
	input: {
		type: "object",
		properties: {},
		additionalProperties: false
	}
});
/** Opens the Hello view. */
const ShowHello = commandToken(`${ID$2}/show`, { access: "read" });
/** The Hello view's object (one per runtime) and its type. */
const HELLO_VIEW = "hello";
const HELLO_TYPE = `${ID$2}/hello`;
// ../../fragments/system.l10n/dist/api.js
const ID$1 = "system.l10n";
/** The interface language's setting: a BCP 47 tag ("fr", "pt-BR"). */
const LOCALE_SETTING = `${ID$1}/locale`;
const L10n = adapterToken(`${ID$1}/api`);
// ../../fragments/org.statewalker.hello/dist/commands.js
const textsOf = (workspace) => workspace.require(L10n).translator(ID$2);
const commands = (f) => [
	command(Greet, async (scope, { name }) => {
		const t = await textsOf(scope.workspace);
		const who = String(name ?? "").trim();
		if (!who || who.length > 100) throw new Error(t("error.name", "A name of 1 to {max} characters", { max: String(100) }));
		const count = await f.server.greet(who);
		const greeting = String(await f.setting(scope.workspace, "greeting") ?? "Hello");
		const views = scope.workspace.require(Views);
		if ((await views.list()).includes("hello")) views.reload(HELLO_VIEW).catch(() => {});
		return {
			message: `${greeting}, ${who}!`,
			count
		};
	}, "Greet"),
	command(CountGreetings, async () => f.server.greetings(), "Greetings"),
	command(ShowHello, async (scope) => ({ surfaceId: await scope.workspace.require(Views).open({
		id: HELLO_VIEW,
		type: HELLO_TYPE
	}) }), "Hello")
];
const menus = () => [menu(ShowHello, {
	menu: "view",
	title: "Hello",
	group: "5",
	icon: "info"
})];
// ../../fragments/org.statewalker.hello/dist/server.js
const server = defineServer({
	greetings: ({ kv }) => ({
		count: kv.get("count") ?? 0,
		last: kv.get("last") ?? null
	}),
	greet: ({ kv }, name) => {
		const count = (kv.get("count") ?? 0) + 1;
		kv.put("count", count);
		kv.put("last", name);
		return count;
	}
});
// ../../packages/core.a2ui/dist/messages.js
/** Text. A2UI 1.0's Text is `body` or `caption` only: `h1`…`h5` give a `Heading` (an app
* component the page registers, core.workbench.view-shadcn/src/components.tsx). */
const text = (id, value, variant = "body") => variant.startsWith("h") ? ui.component(id, "Heading", {
	text: value,
	level: Number(variant.slice(1))
}) : ui.text(id, value, { variant });
const column = (id, children, extra = {}) => ui.column(id, children, { ...extra });
const row = (id, children, extra = {}) => ui.row(id, children, {
	align: "center",
	...extra
});
const field = (id, label, value, variant = "shortText") => ui.component(id, "TextField", {
	label,
	value,
	variant
});
/** A button that runs an action of the view object whose surface it is on (src/views): its name
* is the action's, its context the action's input. Every object has the action "close". */
const act = (id, label, action, context = {}, variant = "default") => ui.button(id, label, action, {
	variant,
	context,
	base: false
});
// ../../fragments/org.statewalker.hello/dist/views.js
const views$1 = (f) => [viewType({
	type: HELLO_TYPE,
	fields: ["name"],
	data: [
		"title",
		"labels",
		"message",
		"count"
	],
	async load(object, { workspace }) {
		const t = await textsOf(workspace);
		const { count } = await f.server.greetings();
		object.data.title = t("view.title", "Hello");
		object.data.labels = {
			name: t("view.name", "Your name"),
			greet: t("view.greet", "Greet")
		};
		object.data.count = t("view.count", "Greetings so far: {count}", { count: String(count) });
		object.data.message ??= "";
		object.fields.name ??= "";
	},
	components: () => [
		column("root", [
			"title",
			"form",
			"message",
			"count"
		]),
		text("title", bind("/title"), "h4"),
		row("form", ["name", "greet"]),
		field("name", bind("/labels/name"), bind("/name")),
		...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
		text("message", bind("/message")),
		text("count", bind("/count"), "caption")
	],
	actions: { 
	/** Greets the name in the field; a refused name shows why. */
async greet({ object, scope }) {
		try {
			const { message } = await scope.runtime.run(Greet, { name: String(object.fields.name) });
			object.data.message = message;
		} catch (e) {
			object.data.message = String(e.message ?? e);
		}
	} }
})];
// ../../fragments/org.statewalker.hello/dist/index.js
var src_default$8 = defineFragment({
	id: ID$2,
	version: "1.0.0",
	title: "Hello",
	settings: { greeting: "Hello" },
	requires: [L10n, Views],
	server,
	contributes: (f) => [
		...views$1(f),
		...commands(f),
		...menus(),
		settingsGroup({
			id: `${ID$2}/hello`,
			title: "Hello",
			order: 30
		}),
		setting({
			key: "greeting",
			group: `${ID$2}/hello`,
			title: "Greeting",
			description: "The word a greeting starts with",
			type: "string"
		})
	]
});
// ../../fragments/system.l10n/dist/format.js
/**
* `text` with each `{name}` replaced by `params.name`, formatted for `locale` with `Intl`: a
* number by `Intl.NumberFormat`, a `Date` by `Intl.DateTimeFormat`, an array of strings by
* `Intl.ListFormat`, anything else as a string. A placeholder without a value stays as written.
*/
function formatMessage(text, params = {}, locale) {
	return text.replace(/\{([\w.-]+)\}/g, (whole, name) => {
		const value = params[name];
		if (value === void 0) return whole;
		return formatValue(value, locale);
	});
}
/** One value as `formatMessage` writes it. */
function formatValue(value, locale) {
	try {
		if (typeof value === "number" || typeof value === "bigint") return new Intl.NumberFormat(locale).format(value);
		if (value instanceof Date) return new Intl.DateTimeFormat(locale).format(value);
		if (Array.isArray(value) && value.every((v) => typeof v === "string")) return new Intl.ListFormat(locale).format(value);
	} catch {}
	return String(value);
}
/** `fr-ca` → `fr-CA`; undefined when it is not a language tag. */
function canonicalLocale(locale) {
	try {
		return Intl.getCanonicalLocales(locale)[0];
	} catch {
		return;
	}
}
/** `fr-CA` → `["fr-CA", "fr"]`: the locale, then each shorter prefix. */
function localeChain(locale) {
	const parts = locale.split("-");
	const chain = [];
	for (let n = parts.length; n > 0; n--) chain.push(parts.slice(0, n).join("-"));
	return chain;
}
/** A locale's name in `inLocale` ("fr" in "fr": "Français"), capitalised; the tag when unknown.
* After apps/files fragments/system.files/client/language.ts `languageName`. */
function languageName(tag, inLocale = tag) {
	try {
		const name = new Intl.DisplayNames([inLocale], { type: "language" }).of(tag) ?? tag;
		return name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1);
	} catch {
		return tag;
	}
}
// ../../fragments/system.l10n/dist/l10n.js
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
/** `namespace`'s texts in `locale`, from `bundles`. */
function translator(bundles, namespace, locale) {
	const chain = [...localeChain(locale), "en"].filter((l, i, all) => all.findIndex((x) => same(x, l)) === i);
	const ours = bundles.filter((b) => b.namespace === namespace);
	const tiers = chain.flatMap((l) => {
		const here = ours.filter((b) => same(b.locale, l));
		return [...here.filter((b) => b.owner).sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0)), ...here.filter((b) => !b.owner)];
	});
	const find = (key) => tiers.find((b) => key in b.messages)?.messages[key];
	const plural = new Intl.PluralRules(locale);
	const t = (key, english, params) => {
		const count = params?.count;
		return formatMessage((typeof count === "number" ? find(`${key}.${plural.select(count)}`) : void 0) ?? find(key) ?? english, params, locale);
	};
	return Object.assign(t, { locale });
}
/** The URL (relative to the page) of `namespace`'s asset `file` in `locale`: the file of a
* sidecar for a locale of the chain (`fr-CA`, then `fr`), else the fragment's own. */
function assetUrl(assets, namespace, file, locale) {
	const ours = assets.filter((a) => a.namespace === namespace && a.files.includes(file));
	const found = localeChain(locale).map((l) => ours.find((a) => a.locale && same(a.locale, l))).find(Boolean) ?? ours.find((a) => !a.locale);
	return found && `fragments/${found.source}/assets/${file}`;
}
var WorkspaceL10n = class {
	#workspace;
	constructor(workspace) {
		this.#workspace = workspace;
	}
	async locale() {
		const value = await this.#workspace.require(Settings).get(LOCALE_SETTING);
		return canonicalLocale(String(value ?? "")) ?? "en";
	}
	locales() {
		const tags = ["en"];
		for (const b of this.#workspace.registry.bundles()) {
			const tag = canonicalLocale(b.locale);
			if (tag && !tags.some((t) => same(t, tag))) tags.push(tag);
		}
		return tags;
	}
	async translator(namespace) {
		return translator(this.#workspace.registry.bundles(), namespace, await this.locale());
	}
	async asset(namespace, file) {
		return assetUrl(this.#workspace.registry.assets(), namespace, file, await this.locale());
	}
	canonical(tag) {
		return canonicalLocale(tag);
	}
	languageName(tag) {
		return languageName(tag);
	}
	async menus(items) {
		const locale = await this.locale();
		const bundles = this.#workspace.registry.bundles();
		const assets = this.#workspace.registry.assets();
		const bySource = /* @__PURE__ */ new Map();
		const t = (source) => {
			const found = bySource.get(source) ?? translator(bundles, source, locale);
			bySource.set(source, found);
			return found;
		};
		return items.map((item) => ({
			...item,
			title: t(item.source)(`menus.${item.menu}.${item.command}`, item.title),
			...item.icon?.startsWith("asset:") ? { icon: assetUrl(assets, item.source, item.icon.slice(6), locale) } : {}
		}));
	}
};
// ../../fragments/system.l10n/dist/index.js
var src_default$7 = defineFragment({
	id: ID$1,
	version: "1.0.0",
	title: "Language",
	settings: { locale: "en" },
	requires: [Settings],
	contributes: () => [provide(L10n, {
		level: "workspace",
		create: (ws) => new WorkspaceL10n(ws)
	}), setting({
		key: "locale",
		group: "appearance",
		order: -1,
		title: "Display language",
		description: "The language of menus, views and dialogs",
		type: "choice",
		choices: async (workspace) => workspace.require(L10n).locales().map((tag) => ({
			value: tag,
			label: languageName(tag)
		}))
	})]
});
// ../../fragments/system.l10n.l10n-de/dist/index.js
var src_default$6 = defineSidecar({
	of: ID$1,
	locale: "de",
	messages: {
		"settings.locale.title": "Anzeigesprache",
		"settings.locale.description": "Die Sprache von Menüs, Ansichten und Dialogen"
	}
});
// ../../fragments/system.l10n.l10n-fr/dist/index.js
var src_default$5 = defineSidecar({
	of: ID$1,
	locale: "fr",
	messages: {
		"settings.locale.title": "Langue d'affichage",
		"settings.locale.description": "La langue des menus, des vues et des dialogues"
	}
});
// ../../fragments/system.l10n.l10n-ru/dist/index.js
var src_default$4 = defineSidecar({
	of: ID$1,
	locale: "ru",
	messages: {
		"settings.locale.title": "Язык интерфейса",
		"settings.locale.description": "Язык меню, видов и диалогов"
	}
});
// ../../fragments/system.workbench/dist/api.js
const ID = "system.workbench";
/** The page's theme, "light" or "dark": a setting, set in the User scope (the profile). */
const THEME_SETTING = `${ID}/theme`;
/** The workbench's view object: menus, the current dialog, notifications. One per workspace. */
const WORKBENCH_VIEW = "workbench";
/** The settings dialog's view object: open while the dialog shows. */
const SETTINGS_VIEW = "settings";
const Workbench = adapterToken(`${ID}/api`);
/** Publishes the workbench (menus, dialogs, notifications) or finds it open. */
const ShowWorkbench = commandToken(`${ID}/show`);
/** Opens the settings dialog (the settings every fragment registered, by group). */
const ShowSettings = commandToken(`${ID}/settings`);
/**
* Sets a setting: `key` is "<fragment-id>/<key>"; `scope` "workspace" (this runtime, the default)
* or "user" (the profile, every runtime of the user's). A `value` of null resets it there.
*/
const SetSetting = commandToken(`${ID}/set-setting`);
/** Sets the interface language (the User scope unless told), or asks it in a dialog. */
const SetLanguage = commandToken(`${ID}/set-language`);
/** Switches the theme between light and dark, for the user (the User scope). */
const ToggleTheme = commandToken(`${ID}/toggle-theme`);
/** A notification, from anyone (an agent, say). */
const Notify = commandToken(`${ID}/notify`);
// ../../fragments/system.workbench/dist/state.js
const WORKBENCH_TYPE = `${ID}/workbench`;
var WorkbenchState = class {
	#workspace;
	#dialogs = [];
	#next = 0;
	notifications = [];
	/** The view last brought to the front, and a count the page tells one request from the next by. */
	focused = null;
	active = null;
	#onActive = /* @__PURE__ */ new Set();
	constructor(workspace) {
		this.#workspace = workspace;
	}
	/** The workbench object reloads, so every connection sees the change. */
	#show() {
		const views = this.#workspace.require(Views);
		views.open({
			id: WORKBENCH_VIEW,
			type: WORKBENCH_TYPE
		}).then(() => {
			views.reload(WORKBENCH_VIEW);
		});
	}
	/** Shows the dialog on every connection; the first answer wins. With no connection, nobody
	* can answer: it fails "unavailable" at once (an agent passes the answer as an argument). */
	ask(spec) {
		if (!this.#workspace.require(Views).connections()) return Promise.reject(/* @__PURE__ */ new Error(`unavailable: no page to ask "${spec.title}"`));
		return new Promise((resolve) => {
			this.#dialogs.push({
				id: `dialog-${++this.#next}`,
				spec,
				resolve
			});
			this.#show();
		});
	}
	notify(level, message) {
		this.notifications = [...this.notifications, {
			id: `note-${++this.#next}`,
			level,
			message,
			at: Date.now()
		}].slice(-20);
		this.#show();
	}
	focus(surfaceId) {
		this.focused = {
			id: surfaceId,
			n: ++this.#next
		};
		this.#show();
	}
	onActive(listener) {
		this.#onActive.add(listener);
		return () => this.#onActive.delete(listener);
	}
	/** A page shows `surfaceId` in front (a tab clicked, a view focused). */
	activate(surfaceId) {
		if (surfaceId === this.active) return;
		this.active = surfaceId;
		for (const listener of this.#onActive) listener(surfaceId);
	}
	/** The dialog on show: the oldest waiting. */
	current() {
		const d = this.#dialogs[0];
		return d ? {
			id: d.id,
			...d.spec
		} : null;
	}
	answer(id, answer) {
		const i = this.#dialogs.findIndex((d) => d.id === id);
		if (i < 0) throw new Error(`No dialog ${id} (answered already?)`);
		const [dialog] = this.#dialogs.splice(i, 1);
		dialog?.resolve(answer);
	}
	dismiss(id) {
		this.notifications = this.notifications.filter((n) => n.id !== id);
	}
};
// ../../fragments/system.workbench/dist/views.js
const SETTINGS_TYPE = `${ID}/settings`;
/** The menu bar's menus, in this order; other menus without a "/" follow. */
const BAR = {
	file: "File",
	edit: "Edit",
	view: "View",
	help: "Help"
};
/** The `page.*` keys of the workbench's bundles: the page's texts. */
const pageKeys = (workspace) => workspace.registry.bundles().filter((b) => b.namespace === ID).flatMap((b) => Object.keys(b.messages).filter((k) => k.startsWith("page.")));
const stateOf = (workspace) => workspace.require(Workbench);
const message = (e) => String(e?.message ?? e);
const views = () => [viewType({
	type: WORKBENCH_TYPE,
	data: [
		"menus",
		"dialog",
		"notifications",
		"focus",
		"locale",
		"texts",
		"theme"
	],
	async load(object, { workspace }) {
		const l10n = workspace.require(L10n);
		const t = await l10n.translator(ID);
		const items = await l10n.menus(workspace.registry.menus());
		const names = [...new Set(items.map((m) => m.menu))];
		const bar = [...Object.keys(BAR), ...names.filter((n) => !(n in BAR) && !n.includes("/") && n !== "settings")];
		object.data.menus = {
			bar: bar.map((id) => ({
				id,
				title: t(`menus.${id}.title`, BAR[id] ?? id[0]?.toUpperCase() + id.slice(1)),
				items: items.filter((m) => m.menu === id).sort((a, b) => (a.group ?? "").localeCompare(b.group ?? ""))
			})).filter((m) => m.items.length),
			context: items.filter((m) => m.menu.includes("/"))
		};
		const state = stateOf(workspace);
		object.data.dialog = state.current();
		object.data.notifications = state.notifications;
		object.data.focus = state.focused;
		object.data.locale = t.locale;
		object.data.texts = Object.fromEntries([...new Set(pageKeys(workspace))].flatMap((key) => {
			const text = t(key, "");
			return text ? [[key, text]] : [];
		}));
		object.data.theme = await workspace.require(Settings).get("system.workbench/theme") ?? "light";
	},
	components: () => [{
		id: "root",
		component: "Workbench"
	}],
	actions: {
		async run({ input, scope }) {
			const command = String(input.command);
			const state = stateOf(scope.workspace);
			scope.runtime.run(commandToken(command), input.args ?? {}).catch((e) => state.notify("error", message(e)));
		},
		async answer({ input, scope }) {
			stateOf(scope.workspace).answer(String(input.id), {
				choice: String(input.choice ?? "cancel"),
				values: input.values ?? {}
			});
		},
		async dismiss({ input, scope }) {
			stateOf(scope.workspace).dismiss(String(input.id));
		},
		/** The page shows this view in front (`{ id }`). */
		async activate({ input, scope }) {
			if (input.id) stateOf(scope.workspace).activate(String(input.id));
		}
	}
}), viewType({
	type: SETTINGS_TYPE,
	data: [
		"groups",
		"settings",
		"pages"
	],
	async load(object, { workspace }) {
		const settings = workspace.require(Settings);
		const l10n = workspace.require(L10n);
		const { groups, settings: specs } = workspace.registry.settings();
		const texts = /* @__PURE__ */ new Map();
		const tOf = async (source = ID) => {
			const t = texts.get(source) ?? await l10n.translator(source);
			texts.set(source, t);
			return t;
		};
		object.data.groups = await Promise.all(groups.map(async (g) => {
			const t = await tOf(g.source);
			const key = `settingsGroups.${g.id}`;
			return {
				...g,
				title: t(`${key}.title`, g.title),
				...g.description ? { description: t(`${key}.description`, g.description) } : {}
			};
		}));
		object.data.settings = await Promise.all(specs.map(async (spec) => {
			const { value, from } = await settings.resolve(spec.key);
			const scopes = await settings.inspect(spec.key);
			const t = await tOf(spec.source);
			const key = `settings.${spec.key.slice(spec.source.length + 1)}`;
			const choices = typeof spec.choices === "function" ? await spec.choices(workspace) : spec.choices;
			return {
				...spec,
				title: t(`${key}.title`, spec.title),
				...spec.description ? { description: t(`${key}.description`, spec.description) } : {},
				...choices ? { choices: choices.map((c) => ({
					...c,
					label: t(`${key}.choices.${c.value}`, c.label)
				})) } : {},
				value: value ?? null,
				from,
				default: scopes.default ?? null,
				user: scopes.user ?? null,
				workspace: scopes.workspace ?? null
			};
		}));
		object.data.pages = await l10n.menus(workspace.registry.menus("settings"));
		const views = workspace.require(Views);
		for (const g of groups) if (g.view) views.open(g.view);
	},
	components: () => [{
		id: "root",
		component: "SettingsDialog"
	}],
	actions: {
		async set({ input, scope }) {
			await scope.runtime.run(SetSetting, {
				key: String(input.key),
				value: input.value ?? null,
				scope: input.scope === "user" ? "user" : "workspace"
			});
		},
		async run({ input, scope }) {
			const state = stateOf(scope.workspace);
			scope.runtime.run(commandToken(String(input.command)), {}).catch((e) => state.notify("error", message(e)));
		}
	}
})];
// ../../fragments/system.workbench/dist/index.js
var src_default$3 = defineFragment({
	id: ID,
	version: "1.0.0",
	title: "Workbench",
	settings: { theme: "light" },
	assets: ["language.svg"],
	requires: [
		Views,
		Settings,
		L10n
	],
	contributes: () => [
		provide(Workbench, {
			level: "workspace",
			create: (ws) => new WorkbenchState(ws)
		}),
		...views(),
		command(ShowWorkbench, async ({ workspace }) => ({ surfaceId: await workspace.require(Views).open({
			id: WORKBENCH_VIEW,
			type: WORKBENCH_TYPE
		}) }), "Show the workbench"),
		command(ShowSettings, async ({ workspace }) => ({ surfaceId: await workspace.require(Views).open({
			id: SETTINGS_VIEW,
			type: SETTINGS_TYPE
		}) }), "Settings"),
		command(SetSetting, async ({ workspace, caller }, { key, value, scope = "workspace" }) => {
			if (!/^[^/]+\/[^/]+$/.test(key)) throw new Error(`Not a setting key: ${key}`);
			if (scope !== "workspace" && scope !== "user") throw new Error(`No scope ${scope}`);
			await workspace.require(Settings).set(key, value, scope, { caller });
			const views = workspace.require(Views);
			for (const id of await views.list()) views.reload(id);
			return { key };
		}, "Set a setting"),
		command(Notify, async ({ workspace }, { level = "info", message }) => {
			workspace.require(Workbench).notify(level, message);
			return { ok: true };
		}, "Notify"),
		command(ToggleTheme, async ({ workspace, runtime }) => {
			const theme = await workspace.require(Settings).get("system.workbench/theme") === "dark" ? "light" : "dark";
			await runtime.run(SetSetting, {
				key: THEME_SETTING,
				value: theme,
				scope: "user"
			});
			return { theme };
		}, "Toggle dark mode"),
		settingsGroup({
			id: "appearance",
			title: "Appearance",
			description: "How the workbench looks and speaks",
			order: 5
		}),
		setting({
			key: "theme",
			group: "appearance",
			title: "Theme",
			type: "choice",
			choices: [{
				value: "light",
				label: "Light"
			}, {
				value: "dark",
				label: "Dark"
			}]
		}),
		command(SetLanguage, async ({ workspace, runtime }, { locale, scope = "user" }) => {
			const l10n = workspace.require(L10n);
			let chosen = locale;
			if (chosen === void 0) {
				const current = await l10n.locale();
				const t = await l10n.translator(ID);
				const { choice } = await workspace.require(Workbench).ask({
					title: t("language.title", "Display Language"),
					message: t("language.message", "Menus, views and dialogs follow at once. Now: {current}.", { current: l10n.languageName(current) }),
					choices: [...l10n.locales().map((tag) => ({
						id: tag,
						label: l10n.languageName(tag),
						variant: tag === current ? "primary" : void 0
					})), {
						id: "cancel",
						label: t("language.cancel", "Cancel")
					}]
				});
				if (choice === "cancel") return { locale: current };
				chosen = choice;
			}
			const tag = l10n.canonical(chosen);
			if (!tag) throw new Error(`Not a language tag: ${chosen}`);
			await runtime.run(SetSetting, {
				key: LOCALE_SETTING,
				value: tag,
				scope
			});
			return { locale: tag };
		}, "Set the display language"),
		menu(SetLanguage, {
			menu: "view",
			title: "Display Language…",
			group: "9",
			icon: "asset:language.svg"
		}),
		menu(ToggleTheme, {
			menu: "view",
			title: "Toggle Dark Mode",
			group: "8"
		}),
		menu(ShowSettings, {
			menu: "view",
			title: "Settings",
			group: "9",
			key: "Ctrl+,"
		})
	]
});
// ../../fragments/system.workbench.l10n-de/dist/index.js
var src_default$2 = defineSidecar({
	of: ID,
	locale: "de",
	messages: {
		"menus.file.title": "Datei",
		"menus.edit.title": "Bearbeiten",
		"menus.view.title": "Ansicht",
		"menus.help.title": "Hilfe",
		"menus.view.system.workbench/settings": "Einstellungen",
		"menus.view.system.workbench/toggle-theme": "Dunkelmodus umschalten",
		"settingsGroups.appearance.title": "Darstellung",
		"settingsGroups.appearance.description": "Wie die Arbeitsfläche aussieht und spricht",
		"settings.theme.title": "Farbschema",
		"settings.theme.choices.light": "Hell",
		"settings.theme.choices.dark": "Dunkel",
		"page.dialog.ok": "OK",
		"page.dialog.cancel": "Abbrechen",
		"page.notifications": "Benachrichtigungen",
		"page.notifications.dismiss": "Schließen",
		"page.menu.bar": "Menüleiste",
		"page.menu.context": "Kontextmenü",
		"page.menu.mountLocal": "Lokalen Ordner einhängen…",
		"page.menu.grantAgain": "Ordnerzugriff erneut erteilen",
		"page.views": "Ansichten",
		"page.stack.files": "Dateien",
		"page.host.browser": "CellB in diesem Tab",
		"page.host.server": "Server",
		"page.panel.explorer": "Explorer",
		"page.panel.properties": "Eigenschaften",
		"page.panel.storages": "S3-Speicher",
		"page.panel.files": "Fenster {n}",
		"page.panel.breadcrumb": "Pfad",
		"page.panel.column.name": "Name",
		"page.panel.column.size": "Größe",
		"page.panel.column.modified": "Geändert",
		"page.panel.column.type": "Typ",
		"page.settings.title": "Einstellungen",
		"page.settings.search": "Einstellungen durchsuchen",
		"page.settings.found": "{count} gefunden",
		"page.settings.close": "Schließen",
		"page.settings.scope": "Bereich",
		"page.settings.scope.user": "Benutzer",
		"page.settings.scope.workspace": "Arbeitsbereich",
		"page.settings.groups": "Einstellungsgruppen",
		"page.settings.none": "Keine Einstellungen gefunden",
		"page.settings.overridden": "Auch im Arbeitsbereich gesetzt: dort gilt es",
		"page.settings.alsoUser": "Auch beim Benutzer gesetzt",
		"page.settings.reset": "{title} zurücksetzen",
		"page.settings.resetIn": "Zurücksetzen ({scope})",
		"menus.view.system.workbench/set-language": "Anzeigesprache…",
		"language.title": "Anzeigesprache",
		"language.message": "Menüs, Ansichten und Dialoge folgen sofort. Jetzt: {current}.",
		"language.cancel": "Abbrechen"
	},
	assets: ["language.svg"]
});
// ../../fragments/system.workbench.l10n-fr/dist/index.js
var src_default$1 = defineSidecar({
	of: ID,
	locale: "fr",
	messages: {
		"menus.file.title": "Fichier",
		"menus.edit.title": "Édition",
		"menus.view.title": "Affichage",
		"menus.help.title": "Aide",
		"menus.view.system.workbench/settings": "Paramètres",
		"menus.view.system.workbench/toggle-theme": "Basculer le mode sombre",
		"settingsGroups.appearance.title": "Apparence",
		"settingsGroups.appearance.description": "L'aspect et la langue de l'atelier",
		"settings.theme.title": "Thème",
		"settings.theme.choices.light": "Clair",
		"settings.theme.choices.dark": "Sombre",
		"page.dialog.ok": "OK",
		"page.dialog.cancel": "Annuler",
		"page.notifications": "Notifications",
		"page.notifications.dismiss": "Fermer",
		"page.menu.bar": "Barre de menus",
		"page.menu.context": "Menu contextuel",
		"page.menu.mountLocal": "Monter un dossier local…",
		"page.menu.grantAgain": "Accorder à nouveau l'accès aux dossiers",
		"page.views": "Vues",
		"page.stack.files": "Fichiers",
		"page.host.browser": "CellB dans cet onglet",
		"page.host.server": "serveur",
		"page.panel.explorer": "Explorateur",
		"page.panel.properties": "Propriétés",
		"page.panel.storages": "Stockages S3",
		"page.panel.files": "Panneau {n}",
		"page.panel.breadcrumb": "Fil d'Ariane",
		"page.panel.column.name": "Nom",
		"page.panel.column.size": "Taille",
		"page.panel.column.modified": "Modifié",
		"page.panel.column.type": "Type",
		"page.settings.title": "Paramètres",
		"page.settings.search": "Rechercher dans les paramètres",
		"page.settings.found": "{count} trouvés",
		"page.settings.close": "Fermer",
		"page.settings.scope": "Portée",
		"page.settings.scope.user": "Utilisateur",
		"page.settings.scope.workspace": "Espace de travail",
		"page.settings.groups": "Groupes de paramètres",
		"page.settings.none": "Aucun paramètre trouvé",
		"page.settings.overridden": "L'espace de travail le définit aussi : c'est lui qui l'emporte",
		"page.settings.alsoUser": "Défini aussi pour l'utilisateur",
		"page.settings.reset": "Réinitialiser {title}",
		"page.settings.resetIn": "Réinitialiser ({scope})",
		"menus.view.system.workbench/set-language": "Langue d'affichage…",
		"language.title": "Langue d'affichage",
		"language.message": "Menus, vues et dialogues suivent aussitôt. Actuellement : {current}.",
		"language.cancel": "Annuler"
	},
	assets: ["language.svg"]
});
// ../../fragments/system.workbench.l10n-ru/dist/index.js
var src_default = defineSidecar({
	of: ID,
	locale: "ru",
	messages: {
		"menus.file.title": "Файл",
		"menus.edit.title": "Правка",
		"menus.view.title": "Вид",
		"menus.help.title": "Справка",
		"menus.view.system.workbench/settings": "Настройки",
		"menus.view.system.workbench/toggle-theme": "Тёмная тема вкл./выкл.",
		"settingsGroups.appearance.title": "Внешний вид",
		"settingsGroups.appearance.description": "Как выглядит и на каком языке говорит приложение",
		"settings.theme.title": "Тема",
		"settings.theme.choices.light": "Светлая",
		"settings.theme.choices.dark": "Тёмная",
		"page.dialog.ok": "ОК",
		"page.dialog.cancel": "Отмена",
		"page.notifications": "Уведомления",
		"page.notifications.dismiss": "Закрыть",
		"page.menu.bar": "Строка меню",
		"page.menu.context": "Контекстное меню",
		"page.menu.mountLocal": "Подключить локальную папку…",
		"page.menu.grantAgain": "Снова разрешить доступ к папкам",
		"page.views": "Виды",
		"page.stack.files": "Файлы",
		"page.host.browser": "CellB в этой вкладке",
		"page.host.server": "сервер",
		"page.panel.explorer": "Проводник",
		"page.panel.properties": "Свойства",
		"page.panel.storages": "Хранилища S3",
		"page.panel.files": "Панель {n}",
		"page.panel.breadcrumb": "Путь",
		"page.panel.column.name": "Имя",
		"page.panel.column.size": "Размер",
		"page.panel.column.modified": "Изменён",
		"page.panel.column.type": "Тип",
		"page.settings.title": "Настройки",
		"page.settings.search": "Поиск настроек",
		"page.settings.found": "Найдено: {count}",
		"page.settings.close": "Закрыть",
		"page.settings.scope": "Область",
		"page.settings.scope.user": "Пользователь",
		"page.settings.scope.workspace": "Рабочее пространство",
		"page.settings.groups": "Группы настроек",
		"page.settings.none": "Настройки не найдены",
		"page.settings.overridden": "Задано и в рабочем пространстве: там оно важнее",
		"page.settings.alsoUser": "Задано и для пользователя",
		"page.settings.reset": "Сбросить: {title}",
		"page.settings.resetIn": "Сбросить ({scope})",
		"menus.view.system.workbench/set-language": "Язык интерфейса…",
		"language.title": "Язык интерфейса",
		"language.message": "Меню, виды и диалоги переключатся сразу. Сейчас: {current}.",
		"language.cancel": "Отмена"
	},
	assets: ["language.svg"]
});
// src/hosts/entry-workerd.ts
const worker = runtimeWorker(newCatalog([{
	id: "org.statewalker.app.template",
	version: "1.0.0",
	title: "Template",
	fragments: [
		ID$1,
		ID,
		ID$2
	],
	branding: {
		title: "Template",
		accent: "#0f766e"
	},
	settings: {}
}], [
	src_default$7,
	src_default$3,
	src_default$8,
	src_default$6,
	src_default$5,
	src_default$4,
	src_default$2,
	src_default$1,
	src_default
]));
const { AppRuntimeDO, FragmentDO, ProfileDO } = worker;
var entry_workerd_default = worker.default;
export { AppRuntimeDO, FragmentDO, ProfileDO, entry_workerd_default as default };
