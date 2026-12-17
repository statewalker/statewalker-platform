var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// cells:cells:globals
var Request = globalThis.__cellsGlobals.Request;
var Response = globalThis.__cellsGlobals.Response;
var WebSocketPair = globalThis.__cellsGlobals.WebSocketPair;
var caches = globalThis.__cellsGlobals.caches;
var HTMLRewriter = globalThis.__cellsGlobals.HTMLRewriter;
var WebSocketRequestResponsePair = globalThis.__cellsGlobals.WebSocketRequestResponsePair;
var WebSocket = globalThis.__cellsGlobals.WebSocket;

// ../../packages/core.host.browser/dist/folder-handles.js
var request = /* @__PURE__ */ __name((req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
}), "request");
var db = /* @__PURE__ */ __name(() => {
  const req = indexedDB.open("platform-model-handles", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("handles");
  return request(req);
}, "db");
var folderHandles = {
  async get(key) {
    return request((await db()).transaction("handles").objectStore("handles").get(key));
  },
  async keys() {
    return (await request((await db()).transaction("handles").objectStore("handles").getAllKeys())).map(String);
  },
  async put(key, handle) {
    const tx = (await db()).transaction("handles", "readwrite");
    tx.objectStore("handles").put(handle, key);
    await new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
};

// ../../node_modules/.pnpm/@statewalker+db-sqlite@0.1.4/node_modules/@statewalker/db-sqlite/dist/index.mjs
function newDbCallQueue(name, closeEngine) {
  let tail = Promise.resolve();
  let closing;
  const enqueue = /* @__PURE__ */ __name((fn) => {
    const result = tail.then(fn);
    tail = result.catch(() => void 0);
    return result;
  }, "enqueue");
  return {
    run: /* @__PURE__ */ __name((fn) => closing ? Promise.reject(/* @__PURE__ */ new Error(`${name}: the database is closed`)) : enqueue(fn), "run"),
    close: /* @__PURE__ */ __name(() => {
      closing ??= enqueue(closeEngine);
      return closing;
    }, "close")
  };
}
__name(newDbCallQueue, "newDbCallQueue");
var MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);
var MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
var isPlainObject = /* @__PURE__ */ __name((value) => {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}, "isPlainObject");
function safeInteger(value) {
  if (typeof value === "bigint") return value >= MIN_SAFE && value <= MAX_SAFE ? Number(value) : value;
  if (Array.isArray(value)) for (let i = 0; i < value.length; i++) value[i] = safeInteger(value[i]);
  else if (value !== null && typeof value === "object" && isPlainObject(value)) {
    const record = value;
    for (const key in record) record[key] = safeInteger(record[key]);
  }
  return value;
}
__name(safeInteger, "safeInteger");
function toSafeIntegers(rows) {
  for (const row2 of rows) {
    const record = row2;
    for (const key in record) record[key] = safeInteger(record[key]);
  }
  return rows;
}
__name(toSafeIntegers, "toSafeIntegers");
var SEMI = 0;
var WS = 1;
var OTHER = 2;
var EXPLAIN = 3;
var CREATE = 4;
var TEMP = 5;
var TRIGGER = 6;
var END = 7;
var TRANS = [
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
var KEYWORDS = {
  create: CREATE,
  temp: TEMP,
  temporary: TEMP,
  trigger: TRIGGER,
  end: END,
  explain: EXPLAIN
};
var isIdChar = /* @__PURE__ */ __name((c2) => /[A-Za-z0-9_$]/.test(c2) || c2.charCodeAt(0) >= 128, "isIdChar");
var isSpace = /* @__PURE__ */ __name((c2) => c2 === " " || c2 === "	" || c2 === "\n" || c2 === "\v" || c2 === "\f" || c2 === "\r", "isSpace");
function variableEnd(sql, i) {
  let j = i + 1;
  let n = 0;
  while (j < sql.length) {
    const c2 = sql[j];
    if (isIdChar(c2)) {
      n++;
      j++;
    } else if (c2 === "(" && n > 0) {
      j++;
      while (j < sql.length && !isSpace(sql[j]) && sql[j] !== ")") j++;
      if (sql[j] === ")") j++;
      break;
    } else if (c2 === ":" && sql[j + 1] === ":") j += 2;
    else break;
  }
  return j;
}
__name(variableEnd, "variableEnd");
function countSqlStatements(sql) {
  return scanSqlStatements(sql).count;
}
__name(countSqlStatements, "countSqlStatements");
function firstSqlStatement(sql) {
  const { firstEnd } = scanSqlStatements(sql);
  return firstEnd < 0 ? sql : sql.slice(0, firstEnd);
}
__name(firstSqlStatement, "firstSqlStatement");
function sqlStatementHeads(sql) {
  return scanSqlStatements(sql).heads;
}
__name(sqlStatementHeads, "sqlStatementHeads");
function splitSqlStatements(sql) {
  return scanSqlStatements(sql).statements;
}
__name(splitSqlStatements, "splitSqlStatements");
function scanSqlStatements(sql) {
  const heads = [];
  const statements = [];
  let start = 0;
  let firstEnd = -1;
  let state = 0;
  let inStatement = false;
  let i = 0;
  const n = sql.length;
  const result = /* @__PURE__ */ __name(() => ({
    count: heads.length === 0 ? "empty" : heads.length === 1 ? "one" : "many",
    firstEnd,
    heads,
    statements: inStatement ? [...statements, sql.slice(start)] : statements
  }), "result");
  while (i < n) {
    const c2 = sql[i];
    const tokenStart = i;
    let token;
    let word = "";
    if (c2 === ";") token = SEMI;
    else if (isSpace(c2)) token = WS;
    else if (c2 === "/" && sql[i + 1] === "*") {
      const close = sql.indexOf("*/", i + 2);
      if (close < 0) break;
      i = close + 1;
      token = WS;
    } else if (c2 === "-" && sql[i + 1] === "-") {
      const eol = sql.indexOf("\n", i);
      if (eol < 0) break;
      i = eol;
      token = WS;
    } else if (c2 === "[" || c2 === "`" || c2 === '"' || c2 === "'") {
      const close = sql.indexOf(c2 === "[" ? "]" : c2, i + 1);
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
    } else if (c2 === "$" || c2 === ":" || c2 === "@" || c2 === "#") {
      i = variableEnd(sql, i) - 1;
      token = OTHER;
    } else if (isIdChar(c2)) {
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
__name(scanSqlStatements, "scanSqlStatements");
var SQLITE_TRANSACTION = /* @__PURE__ */ Symbol.for("@statewalker/db-sqlite:transaction");
var SQLITE_READ_ONLY_TRANSACTION = /* @__PURE__ */ Symbol.for("@statewalker/db-sqlite:read-only-transaction");
var NO_HOOK = "inTransaction: this Db has no SQLite transaction hook. It is not a @statewalker/db-sqlite* Db, or it wraps one (a wrapper object loses the hook - pass the driver's Db itself), or it is the handle of a running transaction (nesting is not supported).";
function inTransaction(db2, cb) {
  const hook = db2[SQLITE_TRANSACTION];
  if (typeof hook !== "function") return Promise.reject(/* @__PURE__ */ new Error(NO_HOOK));
  return hook(cb);
}
__name(inTransaction, "inTransaction");
var EMPTY_SQL = "db-sqlite: the SQL is empty (only whitespace, comments or semicolons)";
var MANY_STATEMENTS = "db-sqlite: query runs one statement, and this SQL has more after the first; run them one query at a time, or use exec (no parameters, no rows)";
function checkSql(sql, one) {
  if (typeof sql !== "string") throw new TypeError("db-sqlite: the SQL must be a string");
  const count = countSqlStatements(sql);
  if (count === "empty") throw new Error(EMPTY_SQL);
  if (one && count === "many") throw new Error(MANY_STATEMENTS);
}
__name(checkSql, "checkSql");
function typeName(value) {
  if (typeof value !== "object" || value === null) return typeof value;
  const name = value.constructor?.name;
  return typeof name === "string" && name ? name : "Object";
}
__name(typeName, "typeName");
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
  throw new TypeError(`db-sqlite: parameter ${index + 1} has type ${typeName(value)}, which SQLite cannot bind; pass null, undefined, a boolean, number, bigint, string, Date, ArrayBuffer or ArrayBuffer view${hint}`);
}
__name(toSqliteParam, "toSqliteParam");
function runAll(engine, sql, params) {
  checkSql(sql, true);
  return toSafeIntegers(engine.all(firstSqlStatement(sql), params.map(toSqliteParam)));
}
__name(runAll, "runAll");
function runExec(engine, sql) {
  checkSql(sql, false);
  engine.exec(sql);
}
__name(runExec, "runExec");
var READ_ONLY_REFUSED = /* @__PURE__ */ new Set([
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
__name(checkReadOnly, "checkReadOnly");
var READ_ONLY_FAILED = "db-sqlite: a statement of this read-only transaction failed, so it refuses later calls (SQLite may have ended the transaction)";
var ROLLBACK_ON_PURPOSE = "db-sqlite: the read-only transaction is rolled back";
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
      } catch {
      }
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
    const rollback = /* @__PURE__ */ __name(() => {
      try {
        engine.exec("ROLLBACK");
      } catch (error) {
        if (!/no transaction is active/i.test(String(error?.message))) throw error;
      }
    }, "rollback");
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
  const newTransactionHook = /* @__PURE__ */ __name((readOnly) => (cb) => queue.run(async () => {
    let finished = false;
    let failed2 = false;
    const run = /* @__PURE__ */ __name((fn) => {
      if (finished) throw new Error("db-sqlite: the transaction is finished; use the outer Db");
      if (!readOnly) return fn();
      if (failed2) throw new Error(READ_ONLY_FAILED);
      try {
        return fn();
      } catch (error) {
        failed2 = true;
        throw error;
      }
    }, "run");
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
  }), "newTransactionHook");
  return {
    query: /* @__PURE__ */ __name((sql, params = []) => queue.run(() => runAll(engine, sql, params)), "query"),
    exec: /* @__PURE__ */ __name((sql) => queue.run(() => runExec(engine, sql)), "exec"),
    close: /* @__PURE__ */ __name(() => queue.close(), "close"),
    [SQLITE_TRANSACTION]: newTransactionHook(false),
    [SQLITE_READ_ONLY_TRANSACTION]: newTransactionHook(true)
  };
}
__name(newSerialisedSqliteDb, "newSerialisedSqliteDb");

// ../../node_modules/.pnpm/@statewalker+db-sqlite-do@0.1.4/node_modules/@statewalker/db-sqlite-do/dist/index.mjs
var toDoValue = /* @__PURE__ */ __name((value) => ArrayBuffer.isView(value) ? value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) : value, "toDoValue");
var fromDoRow = /* @__PURE__ */ __name((row2) => Object.fromEntries(Object.entries(row2).map(([key, value]) => [key, value instanceof ArrayBuffer ? new Uint8Array(value) : value])), "fromDoRow");
function newDoSqliteDb(storage) {
  return newSerialisedSqliteDb({
    all: /* @__PURE__ */ __name((sql, params) => storage.sql.exec(sql, ...params.map(toDoValue)).toArray().map(fromDoRow), "all"),
    exec: /* @__PURE__ */ __name((sql) => {
      storage.sql.exec(sql).toArray();
    }, "exec"),
    close: /* @__PURE__ */ __name(() => {
    }, "close"),
    transaction: /* @__PURE__ */ __name((fn) => storage.transaction(fn), "transaction")
  });
}
__name(newDoSqliteDb, "newDoSqliteDb");

// ../../node_modules/.pnpm/@statewalker+webrun-files@0.12.1/node_modules/@statewalker/webrun-files/dist/esm/index.js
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
__name(comparePaths, "comparePaths");
function subtreeMayFollow(dir, after) {
  return after === void 0 || comparePaths(after, `${dir === "/" ? "" : dir}0`) < 0;
}
__name(subtreeMayFollow, "subtreeMayFollow");
async function* listInPathOrder(dir, children2, options = {}) {
  const { recursive = false, after } = options;
  const heap = new PathHeap((entry) => entry.path);
  if (!subtreeMayFollow(dir, after)) return;
  for (const entry of await children2(dir)) heap.push(entry);
  for (let entry = heap.pop(); entry; entry = heap.pop()) {
    if (after === void 0 || comparePaths(entry.path, after) > 0) yield entry;
    if (recursive && entry.kind === "directory" && subtreeMayFollow(entry.path, after)) for (const child of await children2(entry.path)) heap.push(child);
  }
}
__name(listInPathOrder, "listInPathOrder");
var PathHeap = class {
  static {
    __name(this, "PathHeap");
  }
  #items = [];
  #key;
  constructor(key) {
    this.#key = key;
  }
  push(item) {
    const items = this.#items;
    items.push(item);
    for (let i = items.length - 1; i > 0; ) {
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
      for (let i = 0; ; ) {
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
var MoveIncompleteError = class extends Error {
  static {
    __name(this, "MoveIncompleteError");
  }
  source;
  target;
  name = "MoveIncompleteError";
  constructor(source, target, options) {
    super(`move ${source} -> ${target}: the target was replaced, but the source could not be removed`, options);
    this.source = source;
    this.target = target;
  }
};
async function removeMovedSource(files, source, target) {
  let cause;
  for (let attempt = 0; attempt < 2; attempt++) try {
    if (await files.remove(source) || !await files.exists(source)) return;
  } catch (error) {
    cause = error;
  }
  throw new MoveIncompleteError(source, target, { cause });
}
__name(removeMovedSource, "removeMovedSource");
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
__name(normalizePath, "normalizePath");
function joinPath(...segments) {
  return normalizePath(segments.join("/"));
}
__name(joinPath, "joinPath");
function dirname(path) {
  const normalized = normalizePath(path);
  const lastSlash = normalized.lastIndexOf("/");
  if (lastSlash <= 0) return "/";
  return normalized.substring(0, lastSlash);
}
__name(dirname, "dirname");
function basename(path, ext) {
  const normalized = normalizePath(path);
  const lastSlash = normalized.lastIndexOf("/");
  const name = lastSlash === -1 ? normalized : normalized.substring(lastSlash + 1);
  if (ext && name.endsWith(ext)) return name.substring(0, name.length - ext.length);
  return name;
}
__name(basename, "basename");

// ../../node_modules/.pnpm/@statewalker+webrun-files-sqlite@0.13.3/node_modules/@statewalker/webrun-files-sqlite/dist/esm/index.js
var MAX_ATTEMPTS = 60;
var MAX_DELAY_MS = 100;
async function inBusyRetriedTransaction(db2, fn) {
  for (let attempt = 1; ; attempt++) {
    let started = false;
    try {
      return await inTransaction(db2, (tx) => {
        started = true;
        return fn(tx);
      });
    } catch (error) {
      if (started || attempt >= MAX_ATTEMPTS || !isBusy(error)) throw error;
      const delay = Math.min(MAX_DELAY_MS, 2 ** attempt) * (0.5 + Math.random() / 2);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
__name(inBusyRetriedTransaction, "inBusyRetriedTransaction");
function inBusyRetriedStatement(db2, sql, params = []) {
  if (!hasTransactionHook(db2)) return db2.query(sql, params);
  return inBusyRetriedTransaction(db2, (tx) => tx.query(sql, params));
}
__name(inBusyRetriedStatement, "inBusyRetriedStatement");
function hasTransactionHook(db2) {
  return typeof db2[SQLITE_TRANSACTION] === "function";
}
__name(hasTransactionHook, "hasTransactionHook");
function isBusy(error) {
  const { errcode, message: message2 } = error ?? {};
  if (typeof errcode === "number" && (errcode & 255) === 5) return true;
  return typeof message2 === "string" && /database is locked|SQLITE_BUSY/.test(message2);
}
__name(isBusy, "isBusy");
function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return new TextEncoder().encode(value);
  return /* @__PURE__ */ new Uint8Array(0);
}
__name(toBytes, "toBytes");
async function runStatements(tx, statements) {
  const counts = [];
  for (const { sql, params = [] } of statements) {
    await tx.query(sql, params);
    const [row2] = await tx.query("SELECT changes() AS n");
    counts.push(Number(row2.n));
  }
  return counts;
}
__name(runStatements, "runStatements");
var ByteReader = class {
  static {
    __name(this, "ByteReader");
  }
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
__name(collectBlock, "collectBlock");
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var Sha256 = class {
  static {
    __name(this, "Sha256");
  }
  #state = new Uint32Array([
    1779033703,
    3144134277,
    1013904242,
    2773480762,
    1359893119,
    2600822924,
    528734635,
    1541459225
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
    let hex3 = "";
    for (const word of this.#state) hex3 += word.toString(16).padStart(8, "0");
    return hex3;
  }
  #compress(bytes, at) {
    const w = this.#words;
    for (let i = 0; i < 16; i++) {
      const j = at + i * 4;
      w[i] = bytes[j] << 24 | bytes[j + 1] << 16 | bytes[j + 2] << 8 | bytes[j + 3];
    }
    for (let i = 16; i < 64; i++) {
      const a2 = w[i - 15];
      const b2 = w[i - 2];
      const s0 = (a2 >>> 7 | a2 << 25) ^ (a2 >>> 18 | a2 << 14) ^ a2 >>> 3;
      const s1 = (b2 >>> 17 | b2 << 15) ^ (b2 >>> 19 | b2 << 13) ^ b2 >>> 10;
      w[i] = s1 + w[i - 7] + s0 + w[i - 16] | 0;
    }
    const h = this.#state;
    let a = h[0], b = h[1], c2 = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = k + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const t2 = ((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c2 ^ b & c2) | 0;
      k = g;
      g = f;
      f = e;
      e = d + t1 | 0;
      d = c2;
      c2 = b;
      b = a;
      a = t1 + t2 | 0;
    }
    h[0] += a;
    h[1] += b;
    h[2] += c2;
    h[3] += d;
    h[4] += e;
    h[5] += f;
    h[6] += g;
    h[7] += k;
  }
};
function webDeflateCodec() {
  if (typeof CompressionStream === "undefined") throw new Error("webDeflateCodec: CompressionStream is not available in this runtime");
  return {
    name: "deflate",
    compress: /* @__PURE__ */ __name((input) => iterate(pullStream(input).pipeThrough(asPair(new CompressionStream("deflate")))), "compress"),
    decompress: /* @__PURE__ */ __name((input) => iterate(pullStream(input).pipeThrough(asPair(new DecompressionStream("deflate")))), "decompress")
  };
}
__name(webDeflateCodec, "webDeflateCodec");
function asPair(transform) {
  return transform;
}
__name(asPair, "asPair");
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
__name(pullStream, "pullStream");
async function* iterate(stream) {
  const reader = stream.getReader();
  let finished = false;
  try {
    for (; ; ) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return;
      }
      yield value;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {
    });
    reader.releaseLock();
  }
}
__name(iterate, "iterate");
var MiB = 1048576;
var MAX_BLOCK_SIZE_LIMIT = 1.5 * MiB;
var LIST_PAGE = 256;
var SqliteFilesApi = class {
  static {
    __name(this, "SqliteFilesApi");
  }
  #db;
  #codec;
  #blockSize;
  #paths;
  #files;
  #blocks;
  #prefix;
  constructor(db2, opts = {}) {
    const prefix = opts.tablePrefix ?? "fs_";
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(prefix)) throw new Error(`SqliteFilesApi: tablePrefix must be a plain SQL identifier, got ${prefix}`);
    this.#blockSize = opts.blockSize ?? MiB;
    if (!Number.isInteger(this.#blockSize) || this.#blockSize < 1 || this.#blockSize > MAX_BLOCK_SIZE_LIMIT) throw new Error(`SqliteFilesApi: blockSize must be an integer from 1 to ${MAX_BLOCK_SIZE_LIMIT}, got ${this.#blockSize}`);
    this.#db = db2;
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
  async write(path, content2) {
    await this.#writeContent(normalizePath(path), content2, false);
  }
  /**
  * Streams the content exactly as {@link write} does, into a content no path shows, then
  * points the path at it in one transaction with `INSERT ... ON CONFLICT DO NOTHING`:
  * exclusive against every connection to the database, since SQLite serializes write
  * transactions. Nothing is visible until the content is complete. A path that already
  * exists is turned away before the content is read; one created meanwhile makes the
  * final insert change nothing, and the content is collected in that same transaction.
  */
  async createExclusive(path, content2) {
    const name = normalizePath(path);
    if (name === "/" || await this.#entry(name)) return false;
    return this.#writeContent(name, content2, true);
  }
  /** {@link write}, or with `exclusive` {@link createExclusive}; whether the path was set. */
  async #writeContent(name, content2, exclusive) {
    const compression = this.#codec?.name ?? "none";
    const fid = await inBusyRetriedTransaction(this.#db, async (tx) => (await tx.query(`INSERT INTO ${this.#files}(size, compression, block_size, hash, updated)
             VALUES (NULL, ?, ?, NULL, ?) RETURNING fid`, [
      compression,
      this.#blockSize,
      Date.now()
    ]))[0].fid);
    const limit = this.#blockSize;
    const reader = new ByteReader(content2);
    const hash = new Sha256();
    try {
      let size = 0;
      for (; ; ) {
        const first = await reader.read(limit);
        if (!first) break;
        let raw = 0;
        const pieces = /* @__PURE__ */ __name(async function* () {
          let piece = first;
          while (piece) {
            hash.update(piece);
            raw += piece.length;
            yield piece;
            if (raw === limit) return;
            piece = await reader.read(limit - raw);
          }
        }, "pieces");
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
      } catch {
      }
      try {
        await this.#transaction([{
          sql: `DELETE FROM ${this.#files} WHERE fid = ? AND size IS NULL`,
          params: [fid]
        }, ...this.#deleteBlocksOfMissing(fid)]);
      } catch {
      }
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
    const range2 = descendants$1(base);
    const prefixLength = base === "/" ? 1 : [...base].length + 1;
    const directOnly = options.recursive ? "" : "AND instr(substr(p.path, ?), '/') = 0";
    let cursor = options.after ?? "";
    for (; ; ) {
      const params = [...range2.params, cursor];
      if (!options.recursive) params.push(prefixLength + 1);
      const rows = await this.#db.query(`SELECT p.path, p.fid, p.mtime, f.size, f.compression, f.block_size
         FROM ${this.#paths} p LEFT JOIN ${this.#files} f ON f.fid = p.fid
         WHERE ${range2.where} AND p.path > ? ${directOnly}
         ORDER BY p.path LIMIT ${LIST_PAGE}`, params);
      for (const row2 of rows) {
        const stats = toStats$1(row2);
        if (stats) yield {
          ...stats,
          name: row2.path.slice(row2.path.lastIndexOf("/") + 1),
          path: row2.path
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
    const range2 = selfAndDescendants$1(from, "p");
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
                  SELECT ? || substr(p.path, ?), p.fid, ? FROM ${this.#paths} p WHERE ${range2.where}`,
        params: [
          to,
          rest,
          now,
          ...range2.params
        ]
      } : {
        sql: `UPDATE ${this.#paths} AS p SET path = ? || substr(p.path, ?), mtime = ?
                  WHERE ${range2.where}`,
        params: [
          to,
          rest,
          now,
          ...range2.params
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
var NO_GUARD = {
  sql: "",
  params: []
};
function sweptDuringWrite(name) {
  return /* @__PURE__ */ new Error(`sqlite-files: ${name} content was swept during write`);
}
__name(sweptDuringWrite, "sweptDuringWrite");
function corruptBlock(name, shift, holds, expected) {
  return /* @__PURE__ */ new Error(`sqlite-files: ${name} block at ${shift} holds ${holds} bytes, expected ${expected}`);
}
__name(corruptBlock, "corruptBlock");
function availableWebCodec() {
  return typeof CompressionStream === "undefined" ? null : webDeflateCodec();
}
__name(availableWebCodec, "availableWebCodec");
function toStats$1(row2) {
  if (row2.fid === null) return { kind: "directory" };
  if (row2.size === null) return void 0;
  return {
    kind: "file",
    size: row2.size,
    lastModified: row2.mtime
  };
}
__name(toStats$1, "toStats$1");
async function* once(bytes) {
  yield bytes;
}
__name(once, "once");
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
__name(descendants$1, "descendants$1");
function selfAndDescendants$1(path, alias = "p") {
  if (path === "/") return descendants$1(path, alias);
  const range2 = descendants$1(path, alias);
  return {
    where: `(${alias}.path = ? OR ${range2.where})`,
    params: [path, ...range2.params]
  };
}
__name(selfAndDescendants$1, "selfAndDescendants$1");
function isInside$1(path, ancestor) {
  return ancestor === "/" ? path !== "/" : path.startsWith(`${ancestor}/`);
}
__name(isInside$1, "isInside$1");
function parentOf(path) {
  const i = path.lastIndexOf("/");
  return i <= 0 ? "/" : path.slice(0, i);
}
__name(parentOf, "parentOf");
function ancestorsAndSelf$1(path) {
  const parts = path.split("/").filter(Boolean);
  return parts.map((_, i) => `/${parts.slice(0, i + 1).join("/")}`);
}
__name(ancestorsAndSelf$1, "ancestorsAndSelf$1");

// ../../packages/core.app-runtime/dist/files-backends.js
var backends = /* @__PURE__ */ new Map();
function registerFilesBackend(name, open) {
  backends.set(name, open);
}
__name(registerFilesBackend, "registerFilesBackend");
var filesBackends = /* @__PURE__ */ __name(() => [...backends.keys()], "filesBackends");
async function openFiles(spec, ctx) {
  const open = backends.get(spec.backend);
  if (!open) throw new Error(`No files backend "${spec.backend}" on this host (have: ${filesBackends().join(", ")})`);
  return open(spec, ctx);
}
__name(openFiles, "openFiles");
registerFilesBackend("sqlite", async ({ root = "files" }, { storage }) => {
  const files = new SqliteFilesApi(newDoSqliteDb(storage), { tablePrefix: `fs_${root.replace(/[^A-Za-z0-9]/g, "_")}_` });
  await files.init();
  return files;
});

// ../../packages/core.app-runtime/dist/kv.js
function sqlKv(sql) {
  sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
  return {
    get: /* @__PURE__ */ __name((k) => {
      const row2 = sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray()[0];
      return row2 ? JSON.parse(String(row2.v)) : void 0;
    }, "get"),
    put: /* @__PURE__ */ __name((k, v) => {
      sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v));
    }, "put"),
    delete: /* @__PURE__ */ __name((k) => {
      sql.exec("DELETE FROM kv WHERE k = ?", k);
    }, "delete"),
    list: /* @__PURE__ */ __name((prefix = "") => sql.exec("SELECT k, v FROM kv WHERE k >= ? AND k < ? ORDER BY k", prefix, `${prefix}\uFFFF`).toArray().map((r) => [String(r.k), JSON.parse(String(r.v))]), "list")
  };
}
__name(sqlKv, "sqlKv");

// ../../packages/core.app-runtime/dist/purge.js
function dropTables(storage) {
  const { sql } = storage;
  const tables = sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().map((r) => String(r.name)).filter((t) => !t.startsWith("sqlite_") && !t.startsWith("_cf_"));
  for (const t of tables) sql.exec(`DROP TABLE IF EXISTS "${t.replaceAll('"', '""')}"`);
}
__name(dropTables, "dropTables");

// ../../packages/core.app-runtime/dist/fragment-cell.js
var FragmentCell = class {
  static {
    __name(this, "FragmentCell");
  }
  kv;
  wakes;
  #storage;
  #catalog;
  #files = /* @__PURE__ */ new Map();
  #runtimes;
  /** `runtimes`: the app runtimes' namespace, for the batched `access/check` (none: every check
  * answers as the runtime's own work would). */
  constructor(storage, catalog2, runtimes) {
    this.#storage = storage;
    this.#catalog = catalog2;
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
      access: { check: /* @__PURE__ */ __name(async (uris) => envelope.principal && runtimes ? await runtimes.getByName(appRuntime).call("accessCheck", [envelope, [...uris]]) : Object.fromEntries(uris.map((u) => [u, "admin"])), "check") },
      files: /* @__PURE__ */ __name((spec) => this.#open(spec), "files")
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
    return Object.fromEntries(tables.map((t) => [t, sql.exec(`SELECT * FROM "${t}"`).toArray().map((row2) => Object.values(row2).map((v) => v instanceof Uint8Array ? `<${v.length} bytes>` : v))]));
  }
};

// ../../packages/core.kernel/dist/adaptable.js
var Adaptable = class {
  static {
    __name(this, "Adaptable");
  }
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
  getById(id2) {
    const hit = this.#cache.get(id2);
    if (hit && hit.revision === this.registry.revision) return hit.value;
    let value;
    for (const p of this.registry.match(this, id2)) {
      value = p.create(this);
      if (value !== void 0) break;
    }
    value ??= this.parent?.getById(id2);
    this.#cache.set(id2, {
      revision: this.registry.revision,
      value
    });
    return value;
  }
  /** What this handle offers now: "Open with…", agents, debugging. */
  list() {
    return this.registry.match(this).map(({ id: id2, source, priority = 0, view }) => ({
      id: id2,
      source,
      priority,
      view
    }));
  }
};

// ../../packages/core.kernel/dist/base64.js
var toBase64 = /* @__PURE__ */ __name((bytes) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
}, "toBase64");
var fromBase64 = /* @__PURE__ */ __name((text3) => Uint8Array.from(atob(text3), (c2) => c2.charCodeAt(0)), "fromBase64");

// ../../packages/core.kernel/dist/catalog.js
function compareVersions(a, b) {
  const parts = /* @__PURE__ */ __name((v) => (v.split("-")[0] ?? "").split(".").map(Number), "parts");
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return Math.sign(d);
  }
  return 0;
}
__name(compareVersions, "compareVersions");
var newCatalog = /* @__PURE__ */ __name((applications, fragments, features = []) => {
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
}, "newCatalog");
var applicationOf = /* @__PURE__ */ __name((catalog2, ref) => ref.version && catalog2.releases.get(`${ref.id}@${ref.version}`) || catalog2.applications.get(ref.id), "applicationOf");

// ../../packages/core.kernel/dist/registry.js
var Registry = class {
  static {
    __name(this, "Registry");
  }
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
  addCommand(command2) {
    if (this.#commands.has(command2.id)) throw new Error(`Command "${command2.id}" is taken`);
    this.#commands.set(command2.id, command2);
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
  menus(menu2) {
    return this.#menus.filter((m2) => (!menu2 || m2.menu === menu2) && this.#commands.has(m2.command)).map(({ kind: _, ...item }) => item);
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
  addSetting(setting2) {
    if (this.#settings.some((s) => s.key === setting2.key)) throw new Error(`Setting "${setting2.key}" is taken`);
    this.#settings.push(setting2);
  }
  /**
  * The settings and their groups: every group a setting names and that group's parents, the
  * first declaration of an id winning, else titled after its last segment. Groups by order, then
  * title (parents before children); settings by order within a group, then contribution order.
  */
  settings() {
    const strip = /* @__PURE__ */ __name((o) => {
      const { kind: _, ...rest } = o;
      return rest;
    }, "strip");
    const settings = this.#settings.map((s, i) => ({
      s: strip(s),
      i
    })).sort((a, b) => (a.s.order ?? 0) - (b.s.order ?? 0) || a.i - b.i).map(({ s }) => s);
    const ids = /* @__PURE__ */ new Set();
    for (const group of [...settings.map((s) => s.group), ...this.#settingsGroups.filter((g) => g.view).map((g) => g.id)]) group.split(".").forEach((_, i, parts) => {
      ids.add(parts.slice(0, i + 1).join("."));
    });
    const groups = [...ids].map((id2) => {
      const declared2 = this.#settingsGroups.find((g) => g.id === id2);
      const last = id2.slice(id2.lastIndexOf(".") + 1);
      const dot = id2.lastIndexOf(".");
      return {
        ...declared2 ? strip(declared2) : {
          id: id2,
          title: last[0]?.toUpperCase() + last.slice(1)
        },
        ...dot > 0 ? { parent: id2.slice(0, dot) } : {}
      };
    });
    const sorted = /* @__PURE__ */ __name((parent) => groups.filter((g) => g.parent === parent).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title)).flatMap((g) => [g, ...sorted(g.id)]), "sorted");
    return {
      groups: sorted(),
      settings
    };
  }
  viewType(type) {
    return this.#viewTypes.get(type);
  }
  command(id2) {
    return this.#commands.get(id2);
  }
  commands() {
    return [...this.#commands.values()].map(({ id: id2, source, title }) => ({
      id: id2,
      source,
      title
    }));
  }
  /** Every provider, in registration order. */
  providers() {
    return this.#providers;
  }
  /** Is anything registered under this adapter or command id (at any level, any MIME)? */
  has(id2) {
    return this.#commands.has(id2) || this.#providers.some((p) => p.id === id2);
  }
  removeSource(source) {
    this.#providers = this.#providers.filter((p) => p.source !== source);
    for (const [id2, c2] of this.#commands) if (c2.source === source) this.#commands.delete(id2);
    for (const [id2, t] of this.#viewTypes) if (t.source === source) this.#viewTypes.delete(id2);
    this.#menus = this.#menus.filter((m2) => m2.source !== source);
    this.#settingsGroups = this.#settingsGroups.filter((g) => g.source !== source);
    this.#settings = this.#settings.filter((s) => s.source !== source);
    this.#bundles = this.#bundles.filter((b) => b.source !== source);
    this.#assets = this.#assets.filter((a) => a.source !== source);
    this.revision++;
  }
  /** Providers serving `handle`, best first; every id when `id` is omitted. */
  match(handle, id2) {
    return this.#match(handle, (p) => !id2 || p.id === id2, /* @__PURE__ */ new Set());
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
function takes(p, handle) {
  if (!p.mime && !p.extensions) return true;
  const name = (handle.path ?? "").toLowerCase();
  return !!p.mime && mimeMatches(p.mime, handle.mime) || !!p.extensions && p.extensions.some((e) => name.endsWith(e.toLowerCase()));
}
__name(takes, "takes");
function mimeMatches(patterns, mime) {
  if (!patterns) return true;
  return patterns.some((p) => p === mime || p.endsWith("/*") && !!mime?.startsWith(p.slice(0, -1)));
}
__name(mimeMatches, "mimeMatches");

// ../../packages/core.kernel/dist/tokens.js
var adapterToken = /* @__PURE__ */ __name((id2) => ({
  kind: "adapter",
  id: id2
}), "adapterToken");
var commandToken = /* @__PURE__ */ __name((id2, meta = {}) => ({
  kind: "command",
  id: id2,
  ...meta
}), "commandToken");

// ../../packages/core.kernel/dist/runtime-api.js
var vaultRef = /* @__PURE__ */ __name((key) => `vault:${key}`, "vaultRef");
var isVaultRef = /* @__PURE__ */ __name((value) => typeof value === "string" && value.startsWith("vault:"), "isVaultRef");
var Settings = adapterToken("runtime/settings");
var Vault = adapterToken("runtime/vault");
var Content = adapterToken("runtime/content");
var Views = adapterToken("runtime/views");
var Access = adapterToken("runtime/access");
var PageFiles = adapterToken("runtime/page-files");

// ../../packages/core.kernel/dist/workspace.js
function mountPointOf(value) {
  const segments = value.trim().replace(/^\/+|\/+$/g, "").split("/");
  const [host, ...rest] = segments;
  if (!host || !/^[a-z0-9][a-z0-9-]*$/.test(host) || rest.some((s) => !/^[^/\\]+$/.test(s.trim()))) throw new Error(`Not a mount point: "${value}" (segments like "notes" or "cloud/team"; the first in lower case, digits and "-")`);
  return segments.map((s) => s.trim()).join("/");
}
__name(mountPointOf, "mountPointOf");
var MIME = {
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
function mimeOfName(name) {
  const dot = name.lastIndexOf(".");
  const ext = dot > name.lastIndexOf("/") && dot >= 0 ? name.slice(dot + 1).toLowerCase() : "";
  return Object.hasOwn(MIME, ext) && MIME[ext] || "application/octet-stream";
}
__name(mimeOfName, "mimeOfName");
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
__name(parseUri, "parseUri");
var Workspace = class extends Adaptable {
  static {
    __name(this, "Workspace");
  }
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
  static {
    __name(this, "Project");
  }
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
  static {
    __name(this, "Resource");
  }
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
var ResourceView = class {
  static {
    __name(this, "ResourceView");
  }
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
      const names2 = [...chain.slice(chain.indexOf(key)), key].map((k) => k.replace(/\?$/, ""));
      return Promise.reject(/* @__PURE__ */ new Error(`View cycle on ${resource.uri}: ${names2.join(" -> ")}`));
    }
    for (const provider of resource.registry.views(resource, this.name)) {
      if (only && provider.id !== only) continue;
      const adapter = provider.create(resource);
      if (adapter === void 0) continue;
      const context = { open: /* @__PURE__ */ __name((view, params = {}) => {
        const child = resource.view(view, params);
        const loop = child.key === key || chain.includes(child.key) ? void 0 : resource.waitPath(child.key, key);
        if (loop) return Promise.reject(/* @__PURE__ */ new Error(`View cycle on ${resource.uri}: ${[key, ...loop].map((k) => k.replace(/\?$/, "")).join(" -> ")}`));
        const done = resource.waitFor(key, child.key);
        return child.#open([...chain, key], void 0).finally(done);
      }, "open") };
      const run = /* @__PURE__ */ __name(() => adapter.open(this.params, context), "run");
      return provider.cache ? resource.cached(`${provider.id}|${key}`, run) : run();
    }
    return Promise.reject(/* @__PURE__ */ new Error(`No view "${this.name}"${only ? ` by ${only}` : ""} for ${resource.uri} (${resource.mime})`));
  }
};

// ../../packages/core.kernel/dist/client.js
function snapshotOf(registry, o) {
  const defined = /* @__PURE__ */ __name((value) => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== void 0)), "defined");
  return {
    id: o.id,
    projects: o.projects,
    providers: registry.providers().map(({ create: _, ...info }) => defined(info)),
    commands: registry.commands().map(({ id: id2, source, title }) => defined({
      id: id2,
      source,
      title,
      access: registry.command(id2)?.access ?? "write"
    })),
    clients: o.clients
  };
}
__name(snapshotOf, "snapshotOf");

// ../../packages/core.kernel/dist/keys.js
var PART = "[a-z][a-z0-9-]*";
var ID = new RegExp(`^${PART}(?:\\.${PART})*$`);
var LOCAL = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/;
var isId = /* @__PURE__ */ __name((id2) => ID.test(id2), "isId");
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
__name(splitKey, "splitKey");
var ownsKey = /* @__PURE__ */ __name((owner, key) => splitKey(key)?.owner === owner, "ownsKey");
var toolName = /* @__PURE__ */ __name((command2) => command2.replaceAll("/", "__").replaceAll(".", "_"), "toolName");
var commandOfTool = /* @__PURE__ */ __name((tool) => tool.replaceAll("__", "/").replaceAll("_", "."), "commandOfTool");
var TOOL_EXPOSURES = ["agent", "mcp"];

// ../../packages/core.kernel/dist/fragment.js
var defineServer = /* @__PURE__ */ __name((server2) => server2, "defineServer");
function withCaller(scope, caller) {
  if (!caller) return scope;
  const run = /* @__PURE__ */ __name(async (command2, args) => {
    const c2 = scope.workspace.registry.command(command2.id);
    if (!c2) throw new Error(`No command "${command2.id}"`);
    return await c2.run(args, caller);
  }, "run");
  const { runtime } = scope;
  return {
    ...scope,
    caller,
    runtime: {
      ...runtime,
      run,
      addProject: /* @__PURE__ */ __name((declaration) => runtime.addProject(declaration, { caller }), "addProject"),
      updateProject: /* @__PURE__ */ __name((name, patch) => runtime.updateProject(name, patch, { caller }), "updateProject"),
      removeProject: /* @__PURE__ */ __name((name) => runtime.removeProject(name, { caller }), "removeProject"),
      principal: /* @__PURE__ */ __name(() => runtime.principal({ caller }), "principal")
    }
  };
}
__name(withCaller, "withCaller");
var menu = /* @__PURE__ */ __name((token, item) => ({
  kind: "menu",
  command: token.id,
  ...item
}), "menu");
var settingsGroup = /* @__PURE__ */ __name((group) => ({
  kind: "settingsGroup",
  ...group
}), "settingsGroup");
var setting = /* @__PURE__ */ __name((spec) => ({
  kind: "setting",
  ...spec
}), "setting");
var messages = /* @__PURE__ */ __name((locale, texts, namespace) => ({
  kind: "messages",
  locale,
  messages: texts,
  namespace
}), "messages");
var viewType = /* @__PURE__ */ __name((type) => ({
  kind: "viewType",
  ...type
}), "viewType");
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
__name(provide, "provide");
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
__name(command, "command");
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
    contributes: /* @__PURE__ */ __name(() => [messages(o.locale, o.messages ?? {})], "contributes")
  };
  const locales = o.locales ?? {};
  return {
    ...base,
    id: `${o.of}.l10n`,
    contributes: /* @__PURE__ */ __name(() => Object.entries(locales).map(([locale, m2]) => messages(locale, m2)), "contributes")
  };
}
__name(defineSidecar, "defineSidecar");
var defineFragment = /* @__PURE__ */ __name((fragment) => fragment, "defineFragment");
function contribute(registry, fragment, link, scope) {
  const remote = /* @__PURE__ */ __name((caller) => new Proxy({}, { get: /* @__PURE__ */ __name((_, method) => (...args) => link(String(method), args, caller), "get") }), "remote");
  const server2 = remote();
  const f = {
    id: fragment.id,
    server: server2,
    for: /* @__PURE__ */ __name((caller) => ({ server: caller ? remote(caller) : server2 }), "for"),
    setting: /* @__PURE__ */ __name((handle, key) => handle.require(Settings).get(`${fragment.id}/${key}`), "setting")
  };
  const contributions = fragment.contributes?.(f) ?? [];
  if (fragment.assets?.length) registry.addAssets({
    namespace: fragment.sidecarOf ?? fragment.id,
    source: fragment.id,
    locale: fragment.locale,
    files: fragment.assets
  });
  checkKeys(fragment, contributions);
  for (const c2 of contributions) {
    if (c2.kind === "command" && registry.command(c2.id)) throw new Error(`Fragment "${fragment.id}": command "${c2.id}" is taken`);
    if (c2.kind === "viewType" && registry.viewType(c2.type)) throw new Error(`Fragment "${fragment.id}": view type "${c2.type}" is taken`);
    if (c2.kind === "setting" && !(c2.key in (fragment.settings ?? {}))) throw new Error(`Fragment "${fragment.id}": setting "${c2.key}" has no default`);
  }
  for (const c2 of contributions) if (c2.kind === "adapter") registry.add({
    ...c2,
    source: fragment.id
  });
  else if (c2.kind === "menu") registry.addMenu({
    ...c2,
    source: fragment.id
  });
  else if (c2.kind === "viewType") registry.addViewType({
    ...c2,
    source: fragment.id
  });
  else if (c2.kind === "settingsGroup") registry.addSettingsGroup({
    ...c2,
    source: fragment.id
  });
  else if (c2.kind === "messages") registry.addMessages({
    locale: c2.locale,
    namespace: c2.namespace ?? fragment.sidecarOf ?? fragment.id,
    messages: c2.messages,
    source: fragment.id,
    owner: (c2.namespace ?? fragment.sidecarOf ?? fragment.id) === (fragment.sidecarOf ?? fragment.id),
    rank: fragment.sidecarOf ? fragment.locale ? 2 : 1 : 0
  });
  else if (c2.kind === "setting") registry.addSetting({
    ...c2,
    key: `${fragment.id}/${c2.key}`,
    source: fragment.id
  });
  else registry.addCommand({
    id: c2.id,
    source: fragment.id,
    title: c2.title,
    access: c2.access ?? "write",
    expose: c2.expose ?? [],
    input: c2.input,
    run: /* @__PURE__ */ __name((args, caller) => c2.run(withCaller(scope, caller), args), "run")
  });
}
__name(contribute, "contribute");
var WELL_KNOWN_VIEWS = [
  "text",
  "html",
  "thumb",
  "meta",
  "ast",
  "editor"
];
var isViewName = /* @__PURE__ */ __name((owner, name) => WELL_KNOWN_VIEWS.includes(name) || name.startsWith(`${owner}.`) && /^[a-z][a-z0-9-]*$/.test(name.slice(owner.length + 1)), "isViewName");
function checkKeys(fragment, contributions) {
  const where = `Fragment "${fragment.id}"`;
  if (!isId(fragment.id)) throw new Error(`${where}: not a well-formed id`);
  if (fragment.sidecarOf) {
    const own = contributions.find((c2) => c2.kind !== "messages");
    if (own) throw new Error(`${where}: a sidecar declares no ${own.kind}, only texts`);
    const other = contributions.find((c2) => c2.kind === "messages" && c2.namespace && c2.namespace !== fragment.sidecarOf);
    if (other?.kind === "messages") throw new Error(`${where}: a sidecar gives only the texts of "${fragment.sidecarOf}", not of "${other.namespace}"`);
    return;
  }
  for (const key of Object.keys(fragment.settings ?? {})) if (!ownsKey(fragment.id, `${fragment.id}/${key}`)) throw new Error(`${where}: setting "${key}" is not a local key ([a-z0-9-] parts)`);
  for (const c2 of contributions) if (c2.kind === "adapter" && c2.view !== void 0 && !isViewName(fragment.id, c2.view)) throw new Error(`${where}: view "${c2.view}" is neither well-known (${WELL_KNOWN_VIEWS.join(", ")}) nor "${fragment.id}.<name>"`);
  for (const c2 of contributions) {
    const key = c2.kind === "command" ? c2.id : c2.kind === "viewType" ? c2.type : void 0;
    if (key === void 0) continue;
    if (!ownsKey(fragment.id, key)) throw new Error(`${where}: ${c2.kind} "${key}" is not under "${fragment.id}/"`);
    if (c2.kind === "command" && (c2.expose ?? []).some((e) => TOOL_EXPOSURES.includes(e)) && toolName(key).length > 64) throw new Error(`${where}: command "${key}" is too long as a tool name (more than 64)`);
  }
}
__name(checkKeys, "checkKeys");
function providedIds(fragment) {
  const unused = /* @__PURE__ */ __name(() => Promise.reject(/* @__PURE__ */ new Error("providedIds: no instance")), "unused");
  const server2 = new Proxy({}, { get: /* @__PURE__ */ __name(() => unused, "get") });
  const f = {
    id: fragment.id,
    server: server2,
    for: /* @__PURE__ */ __name(() => ({ server: server2 }), "for"),
    setting: unused
  };
  return (fragment.contributes?.(f) ?? []).flatMap((c2) => c2.kind === "adapter" || c2.kind === "command" ? [c2.id] : []);
}
__name(providedIds, "providedIds");
function checkRequires(registry, fragments) {
  for (const fragment of fragments) for (const token of fragment.requires ?? []) if (token.kind === "view" ? !registry.providers().some((p) => p.view === token.id) : !registry.has(token.id)) throw new Error(`Fragment "${fragment.id}" requires ${token.kind} "${token.id}", which nothing in this runtime provides`);
}
__name(checkRequires, "checkRequires");

// ../../packages/core.kernel/dist/json-schema.js
var typeOf = /* @__PURE__ */ __name((value) => Array.isArray(value) ? "array" : value === null ? "null" : Number.isInteger(value) ? "integer" : typeof value, "typeOf");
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
__name(validate, "validate");

// ../../packages/core.app-runtime/dist/page-protocol.js
var encode = /* @__PURE__ */ __name((value) => JSON.stringify(value, (_, v) => v instanceof Uint8Array ? { $bytes: toBase64(v) } : ArrayBuffer.isView(v) && !(v instanceof DataView) ? { $bytes: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v), "encode");
var decode = /* @__PURE__ */ __name((text3) => JSON.parse(text3, (_, v) => v && typeof v === "object" && typeof v.$bytes === "string" ? fromBase64(v.$bytes) : v), "decode");
var socketPort = /* @__PURE__ */ __name((ws) => ({
  postMessage: /* @__PURE__ */ __name((data) => ws.send(data), "postMessage"),
  addEventListener: /* @__PURE__ */ __name((type, l) => ws.addEventListener(type, l), "addEventListener"),
  removeEventListener: /* @__PURE__ */ __name((type, l) => ws.removeEventListener(type, l), "removeEventListener")
}), "socketPort");

// ../../packages/core.app-runtime/dist/page-files.js
var PageFilesHub = class {
  static {
    __name(this, "PageFilesHub");
  }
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
  vault(request2) {
    return this.#send({ vault: request2 }, 3e5, "The vault is locked: open the app in a browser and unlock it", "The vault was not unlocked in time");
  }
  #send(message2, timeout, none, late) {
    const page = this.#pages.at(-1);
    if (!page) return Promise.reject(new Error(none));
    const id2 = this.#next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id2);
        reject(new Error(late));
      }, timeout);
      this.#pending.set(id2, {
        resolve,
        reject,
        timer
      });
      page.postMessage(encode({
        id: id2,
        ...message2
      }));
    });
  }
};

// ../../packages/core.app-runtime/dist/profile-cell.js
var ProfileCell = class {
  static {
    __name(this, "ProfileCell");
  }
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
var METHODS = {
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
var isKind = /* @__PURE__ */ __name((kind) => Object.hasOwn(METHODS, kind), "isKind");
var listed = /* @__PURE__ */ __name((kind, list2, method) => METHODS[kind][list2].includes(method), "listed");
var isPublic = /* @__PURE__ */ __name((method) => listed("runtime", "public", method), "isPublic");
function dispatch(kind, cell, method, args) {
  const answered = Object.keys(METHODS[kind]).some((list2) => listed(kind, list2, method));
  const fn = cell[method];
  if (!answered || typeof fn !== "function") throw new Error(`No method "${method}" on a ${kind}`);
  return fn.apply(cell, args);
}
__name(dispatch, "dispatch");
function connectionOf(pathname) {
  const [, root, kind = "", name = ""] = pathname.split("/");
  if (root !== "ws" || !name) return void 0;
  if (kind !== "runtime" && kind !== "events" && kind !== "storage") return void 0;
  return {
    kind,
    name: decodeURIComponent(name)
  };
}
__name(connectionOf, "connectionOf");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/paths.js
var escapeKey = /* @__PURE__ */ __name((key) => key.replace(/~/g, "~0").replace(/\//g, "~1"), "escapeKey");
var pathParts = /* @__PURE__ */ __name((path) => path.split("/").filter(Boolean).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~")), "pathParts");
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
__name(setPath, "setPath");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/profile.js
var PROFILE_KEY = "sw_views";
var VERSION_PATH = "/meta/version";
function parseCallId(callId) {
  const m2 = /^(.+)-(\d+)$/.exec(callId);
  return m2?.[1] && m2[2] ? {
    session: m2[1],
    n: Number(m2[2])
  } : void 0;
}
__name(parseCallId, "parseCallId");
var actionStatusPath = /* @__PURE__ */ __name((event) => `/meta/actions/${escapeKey(event)}`, "actionStatusPath");
var bind = /* @__PURE__ */ __name((path) => ({ "@path": path }), "bind");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/ui.js
var ID_START = /^[\p{XID_Start}_]$/u;
var ID_CONTINUE = /^\p{XID_Continue}$/u;
function id(raw) {
  const chars = Array.from(raw, (ch) => ID_CONTINUE.test(ch) ? ch : "_");
  const first = chars[0];
  if (first === void 0 || !ID_START.test(first)) chars.unshift("_");
  return chars.join("");
}
__name(id, "id");
var c = /* @__PURE__ */ __name((componentId, component, props) => ({
  id: id(componentId),
  component,
  ...props
}), "c");
var children = /* @__PURE__ */ __name((list2) => Array.isArray(list2) ? list2.map(id) : {
  ...list2,
  componentId: id(list2.componentId)
}, "children");
var ui = {
  id,
  /** Any component by type, an app's own included (a TreeRow, a map). */
  component: /* @__PURE__ */ __name((componentId, type, props = {}) => c(componentId, type, props), "component"),
  card: /* @__PURE__ */ __name((cardId, child) => c(cardId, "Card", { child: id(child) }), "card"),
  /** A Column; `props` are its layout (`align`, `justify`). */
  column: /* @__PURE__ */ __name((columnId, list2, props = {}) => c(columnId, "Column", {
    children: children(list2),
    ...props
  }), "column"),
  /** A Row; `props` are its layout (`align`, `justify`). */
  row: /* @__PURE__ */ __name((rowId, list2, props = {}) => c(rowId, "Row", {
    children: children(list2),
    ...props
  }), "row"),
  divider: /* @__PURE__ */ __name((dividerId) => c(dividerId, "Divider", {}), "divider"),
  image: /* @__PURE__ */ __name((imageId, url, props = {}) => c(imageId, "Image", {
    url,
    ...props
  }), "image"),
  /** Text is Markdown in A2UI 1.0 (headings with `##`). */
  text: /* @__PURE__ */ __name((textId, text3, props = {}) => c(textId, "Text", {
    text: text3,
    ...props
  }), "text"),
  /** A caption renderers show as a notice line (an error tone in the component's metadata). */
  notice: /* @__PURE__ */ __name((noticeId, path) => c(noticeId, "Text", {
    text: bind(path),
    variant: "caption",
    metadata: { extensions: { [PROFILE_KEY]: { tone: "error" } } }
  }), "notice"),
  /** A TextField bound to a field's path, the field's schema turned into A2UI `checks`. */
  textField: /* @__PURE__ */ __name((fieldId, path, label, schema, opts = {}) => c(fieldId, "TextField", {
    label,
    value: bind(path),
    variant: opts.long ? "longText" : schema.type === "number" || schema.type === "integer" ? "number" : "shortText",
    ...opts.placeholder ? { placeholder: opts.placeholder } : {},
    checks: checksFor(path, label, schema, opts.required)
  }), "textField"),
  /** A ChoicePicker bound to a field holding a list of strings (A2UI 1.0's value of a choice):
  * one of the options (a list of one), or several with `multiple`. */
  choicePicker: /* @__PURE__ */ __name((pickerId, path, label, options, opts = {}) => c(pickerId, "ChoicePicker", {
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
  }), "choicePicker"),
  /** A CheckBox bound to a boolean field. */
  checkBox: /* @__PURE__ */ __name((boxId, path, label) => c(boxId, "CheckBox", {
    label,
    value: bind(path)
  }), "checkBox"),
  /** An A2UI action running `event` with `context` (an app component's `action`). */
  action: /* @__PURE__ */ __name((event, context = {}) => ({ event: {
    name: event,
    context
  } }), "action"),
  /** A Button and its label (two components); its event carries `context` and, unless `base` is
  * false, the object version it was pressed on, as `base` (a view object's action checks it). */
  button: /* @__PURE__ */ __name((buttonId, label, event, opts = {}) => {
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
  }, "button"),
  /** A Button whose action calls one of the profile's client functions (`openFile`,
  * `uploadFile`) with `args`, and its label (two components). */
  callButton: /* @__PURE__ */ __name((buttonId, label, call, args) => {
    const labelId = id(`${id(buttonId)}Label`);
    return [c(buttonId, "Button", {
      child: labelId,
      action: { functionCall: {
        call,
        args
      } }
    }), c(labelId, "Text", { text: label })];
  }, "callButton")
};
function checksFor(path, label, schema, required2) {
  const value = bind(path);
  const checks = [];
  if (required2) checks.push({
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
__name(checksFor, "checksFor");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/objects/schema.js
function kindOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
__name(kindOf, "kindOf");
var SCALARS = /* @__PURE__ */ new Set([
  "string",
  "number",
  "integer",
  "boolean"
]);
function draftProblem(schema, value) {
  if (value === void 0) return "no value";
  const kind = kindOf(value);
  const want = schema.type;
  if (!want || kind === "null") return void 0;
  if (kind === "string" && SCALARS.has(want)) return void 0;
  if (kind === want || want === "integer" && kind === "number") return void 0;
  return `must be ${want === "integer" ? "a number" : `${/^[aeiou]/.test(want) ? "an" : "a"} ${want}`}`;
}
__name(draftProblem, "draftProblem");
var isEmptyValue = /* @__PURE__ */ __name((value) => value === void 0 || value === null || value === "", "isEmptyValue");
function asNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : void 0;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : void 0;
  }
}
__name(asNumber, "asNumber");
function range(min, max) {
  if (min === void 0) return `up to ${max}`;
  if (max === void 0) return `from ${min}`;
  return `from ${min} to ${max}`;
}
__name(range, "range");
function submitProblem(schema, value, required2 = false) {
  if (isEmptyValue(value)) return required2 ? "is required" : void 0;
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
    case void 0:
      return;
    default:
      return kindOf(value) === schema.type ? void 0 : `must be ${article(schema.type)}`;
  }
}
__name(submitProblem, "submitProblem");
var article = /* @__PURE__ */ __name((word) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`, "article");
function continuousProblem(schema, value) {
  return wholeProblem(schema, value, "");
}
__name(continuousProblem, "continuousProblem");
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
__name(wholeProblem, "wholeProblem");

// ../../node_modules/.pnpm/@statewalker+shared-baseclass@0.1.6/node_modules/@statewalker/shared-baseclass/dist/notifier.js
var Notifier = class {
  static {
    __name(this, "Notifier");
  }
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
var UNSAFE_KEYS = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype"
]);
var BaseClass = class {
  static {
    __name(this, "BaseClass");
  }
  _notifier = new Notifier({ dedupe: true });
  /**
  * Registers `callback` and returns its disposer. Listeners are deduplicated by reference:
  * registering the same function twice keeps one entry, and either disposer removes it. Wrap
  * the callback (`() => cb()`) for independent subscriptions. A disposer is idempotent and never
  * removes a later registration of the same function.
  */
  onUpdate = /* @__PURE__ */ __name((callback) => this._notifier.add(callback), "onUpdate");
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
      if (UNSAFE_KEYS.has(key) || key.startsWith("_")) continue;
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
var Field = class extends BaseClass {
  static {
    __name(this, "Field");
  }
  name = "";
  label = "";
  schema = {};
  policy = "draft";
  /** Whether a submit needs a value (not empty, null or absent). */
  required = false;
  value = null;
};
var Action = class extends BaseClass {
  static {
    __name(this, "Action");
  }
  name = "";
  label = "";
  enabled = true;
  /** A submit: it runs only when every field's value fits the field's full schema (required,
  * ranges, lengths), not only a draft's check. */
  submit = false;
};
var ViewObject = class extends BaseClass {
  static {
    __name(this, "ViewObject");
  }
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
  constructor(id2 = "") {
    super();
    this.id = id2;
  }
  addField(name, schema, value = null, policy = "draft", options = {}) {
    if (!name) throw new Error("a field name must not be empty");
    const field2 = new Field();
    const required2 = options.required ?? false;
    Object.assign(field2, {
      name,
      label: schema.title ?? name,
      schema,
      value,
      policy,
      required: required2
    });
    this.fields[name] = field2;
    return field2;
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
  value(field2) {
    return this.fields[field2]?.value;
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
      if (UNSAFE_KEYS2.has(key) || key.startsWith("_") || typeof self[key] === "function") continue;
      self[key] = value;
    }
    for (const [name, f] of entries(fields)) {
      const field2 = Object.hasOwn(this.fields, name) ? this.fields[name] : void 0;
      this.fields[name] = assign(field2 ?? new Field(), f, name);
    }
    for (const [name, a] of entries(actions)) {
      const action = Object.hasOwn(this.actions, name) ? this.actions[name] : void 0;
      this.actions[name] = assign(action ?? new Action(), a, name);
    }
    this.notify();
    return this;
  }
};
var UNSAFE_KEYS2 = /* @__PURE__ */ new Set([
  "__proto__",
  "constructor",
  "prototype"
]);
var isPlain = /* @__PURE__ */ __name((v) => typeof v === "object" && v !== null && !Array.isArray(v), "isPlain");
function entries(map) {
  if (!isPlain(map)) return [];
  return Object.entries(map).filter((e) => !UNSAFE_KEYS2.has(e[0]) && isPlain(e[1]));
}
__name(entries, "entries");
function assign(target, json, name) {
  const self = target;
  for (const [key, value] of Object.entries(json)) {
    if (!Object.hasOwn(self, key) || key.startsWith("_") || typeof self[key] === "function") continue;
    self[key] = value;
  }
  target.name = name;
  return target;
}
__name(assign, "assign");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/hub/view-hub.js
var CHANGE_LOG_MAX_ENTRIES = 1e3;
var CHANGE_LOG_MAX_AGE_MS = 9e5;
var HUB_SNAPSHOT_FORMAT = "statewalker.webrun-views.hub";
var HUB_SNAPSHOT_VERSION = 1;
var ViewHub = class ViewHub2 {
  static {
    __name(this, "ViewHub");
  }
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
  get(id2) {
    return this.objects.get(id2);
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
  canWrite(clientId, object, field2) {
    return this.access.canWrite?.(clientId, object, field2) ?? true;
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
  remove(id2) {
    if (!this.objects.delete(id2)) return false;
    this.emit({
      seq: ++this.seq,
      kind: "removed",
      id: id2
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
    const field2 = Object.hasOwn(object.fields, w.field) ? object.fields[w.field] : void 0;
    if (!field2) return {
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
    if (field2.policy === "versioned" && w.base === void 0 && w.requireBase) return {
      accepted: false,
      refusal: "stale",
      detail: "no base version"
    };
    if (field2.policy === "versioned" && w.base !== void 0) {
      const by = this.changedByOthers(object, w.base, writer ?? w.by);
      if (by !== void 0) return {
        accepted: false,
        refusal: "stale",
        detail: `changed by ${by} since ${w.base}`
      };
    }
    const problem = this.check(field2, w.value);
    if (problem) return {
      accepted: false,
      refusal: "invalid",
      detail: `${w.field} ${problem}`
    };
    const seq = ++this.seq;
    field2.value = structuredClone(w.value);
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
      const { id: id2, field: name, by, session } = w;
      const value = field2.value;
      this.emit({
        seq,
        kind: "field",
        id: id2,
        field: name,
        value,
        by,
        ...session !== void 0 ? { session } : {}
      });
    } finally {
      field2.notify();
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
  static restore(text3, types = {}, options = {}) {
    const snapshot = parseSnapshot(text3);
    const hub = new ViewHub2(types, options);
    for (const json of snapshot.objects) {
      const id2 = json.id;
      const object = types[json.type]?.create(id2) ?? new ViewObject(id2);
      object.fromJSON(json);
      object.id = id2;
      if (hub.objects.has(id2)) throw new Error(`hub snapshot: object ${id2} appears twice`);
      hub.objects.set(id2, object);
    }
    hub.seq = snapshot.seq;
    hub.floor = snapshot.log.floor;
    for (const entry of snapshot.log.entries) hub.append({ ...entry });
    return hub;
  }
  /** What is wrong with `value` for `field`, by its policy: a continuous value is checked whole
  * against the schema; the others take a draft's check for now. */
  check(field2, value) {
    if (field2.policy === "continuous") return continuousProblem(field2.schema, value);
    return draftProblem(field2.schema, value);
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
function parseSnapshot(text3) {
  let parsed;
  try {
    parsed = JSON.parse(text3);
  } catch (error) {
    throw new Error(`hub snapshot: not JSON (${error.message})`);
  }
  const s = parsed ?? {};
  if (s.format !== HUB_SNAPSHOT_FORMAT) throw new Error(`hub snapshot: unknown format ${JSON.stringify(s.format)}`);
  if (s.formatVersion !== HUB_SNAPSHOT_VERSION) throw new Error(`hub snapshot: unknown format version ${JSON.stringify(s.formatVersion)} (this hub reads version ${HUB_SNAPSHOT_VERSION})`);
  if (!(typeof s.seq === "number" && Array.isArray(s.objects) && s.objects.every((o) => o && typeof o === "object" && typeof o.id === "string") && typeof s.log?.floor === "number" && Array.isArray(s.log.entries))) throw new Error("hub snapshot: malformed (seq, objects or log missing)");
  return s;
}
__name(parseSnapshot, "parseSnapshot");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/wire/port.js
var frameText = /* @__PURE__ */ __name((frame) => JSON.stringify(frame), "frameText");
function parseFrameText(text3) {
  try {
    return JSON.parse(text3);
  } catch {
    return;
  }
}
__name(parseFrameText, "parseFrameText");
function sendFrame(port, frame) {
  port.postMessage(frameText(frame));
}
__name(sendFrame, "sendFrame");
function onFrames(port, handle) {
  const listener = /* @__PURE__ */ __name((event) => {
    const data = event.data;
    if (typeof data !== "string") return handle(data);
    const frame = parseFrameText(data);
    if (frame !== void 0) handle(frame);
  }, "listener");
  port.addEventListener("message", listener);
  port.start?.();
  return () => port.removeEventListener?.("message", listener);
}
__name(onFrames, "onFrames");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/a2ui/form.js
function surfaceDataModel(form, object) {
  let model = structuredClone(form.data?.(object) ?? {});
  for (const [path, field2] of Object.entries(form.fields)) model = setPath(model, path, object.fields[field2]?.value ?? null);
  return setPath(model, VERSION_PATH, object.version);
}
__name(surfaceDataModel, "surfaceDataModel");
function fieldAt(form, path) {
  const normal = `/${pathParts(path).map(escapeKey).join("/")}`;
  return Object.hasOwn(form.fields, normal) ? form.fields[normal] : void 0;
}
__name(fieldAt, "fieldAt");
function pathOf(form, field2) {
  return Object.entries(form.fields).find(([, name]) => name === field2)?.[0];
}
__name(pathOf, "pathOf");
function actionFor(form, object, event) {
  if (form.events) return Object.hasOwn(form.events, event) ? form.events[event] : void 0;
  return Object.hasOwn(object.actions, event) ? event : void 0;
}
__name(actionFor, "actionFor");
function surfaceMetadata(form, object, writable = () => true) {
  const policies = {};
  for (const [path, name] of Object.entries(form.fields)) {
    const field2 = object.fields[name];
    if (field2 && writable(name)) policies[path] = field2.policy;
  }
  const profile = {
    policies,
    versionPath: VERSION_PATH
  };
  return { extensions: { [PROFILE_KEY]: profile } };
}
__name(surfaceMetadata, "surfaceMetadata");
function markReadOnly(components, paths) {
  if (!paths.size) return components;
  const normal = /* @__PURE__ */ __name((path) => `/${pathParts(path).map(escapeKey).join("/")}`, "normal");
  const bound = /* @__PURE__ */ __name((value) => !!value && typeof value === "object" && typeof value["@path"] === "string" && paths.has(normal(value["@path"])), "bound");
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
__name(markReadOnly, "markReadOnly");
function genericFormFor(object) {
  const fieldNames = Object.keys(object.fields);
  return {
    fields: Object.fromEntries(fieldNames.map((name) => [`/fields/${escapeKey(name)}`, name])),
    data: /* @__PURE__ */ __name((o) => ({ data: o.data }), "data"),
    components(o) {
      const ids = uniqueIds();
      const out = [];
      const children2 = [];
      if (o.title) {
        children2.push(ids("title"));
        out.push(ui.text("title", `## ${o.title}`));
      }
      for (const key of Object.keys(o.data)) {
        if (!key) continue;
        const id2 = ids(`data_${key}`);
        children2.push(id2);
        out.push(ui.text(id2, bind(`/data/${escapeKey(key)}`), { variant: "caption" }));
      }
      for (const [name, field2] of Object.entries(o.fields)) {
        const id2 = ids(`field_${name}`);
        children2.push(id2);
        out.push(ui.textField(id2, `/fields/${escapeKey(name)}`, field2.label, field2.schema, { required: field2.required }));
      }
      const buttons = [];
      for (const action of Object.values(o.actions)) {
        const id2 = ids(`action_${action.name}`);
        buttons.push(id2);
        out.push(...ui.button(id2, action.label, action.name));
      }
      if (buttons.length) {
        children2.push(ids("actions"));
        out.push(ui.row("actions", buttons));
      }
      return [
        ui.card("root", "body"),
        ui.column("body", children2),
        ...out
      ];
    }
  };
}
__name(genericFormFor, "genericFormFor");
function uniqueIds() {
  const used = /* @__PURE__ */ new Set(["root", "body"]);
  return (raw) => {
    const base = ui.id(raw);
    let id2 = base;
    for (let n = 2; used.has(id2) || used.has(`${id2}Label`); n++) id2 = `${base}_${n}`;
    used.add(id2);
    used.add(`${id2}Label`);
    return id2;
  };
}
__name(uniqueIds, "uniqueIds");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/wire/serve.js
function serve(hub, port, options = {}) {
  const version = "1.0";
  const shown = /* @__PURE__ */ new Set();
  const runs = /* @__PURE__ */ new Map();
  let clientId = "";
  let offHub;
  let refused = false;
  const send = /* @__PURE__ */ __name((frame) => {
    options.onFrame?.("out", frame);
    sendFrame(port, frame);
  }, "send");
  const formOf = /* @__PURE__ */ __name((object) => hub.types[object.type]?.a2ui ?? genericFormFor(object), "formOf");
  const open = /* @__PURE__ */ __name((object, resume = false) => {
    const form = formOf(object);
    const surfaceId = object.id;
    shown.add(surfaceId);
    const writable = /* @__PURE__ */ __name((field2) => hub.canWrite(clientId, object, field2), "writable");
    const readOnly = new Set(Object.entries(form.fields).filter(([, field2]) => !writable(field2)).map(([path]) => path));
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
  }, "open");
  const close = /* @__PURE__ */ __name((surfaceId) => {
    runs.delete(surfaceId);
    if (shown.delete(surfaceId)) send({
      version,
      deleteSurface: { surfaceId }
    });
  }, "close");
  const onEvent = /* @__PURE__ */ __name((event) => {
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
  }, "onEvent");
  const respond = /* @__PURE__ */ __name((functionCallId, outcome) => send({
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
  }), "respond");
  const call = /* @__PURE__ */ __name(({ callAgentFunction: c2 }) => {
    const id2 = c2.functionCallId;
    const fn = c2.callFunction ?? {};
    const name = fn["@call"] ?? fn.call;
    const args = fn.args ?? {};
    const object = hub.get(c2.surfaceId);
    if (name !== "setData" || typeof args.path !== "string" || !("value" in args)) {
      const detail = name === "setData" ? "setData needs a path and a value" : `no function ${name}`;
      return respond(id2, {
        accepted: false,
        refusal: "invalid",
        detail
      });
    }
    if (!object || !shown.has(c2.surfaceId) || !hub.canSee(clientId, object)) return respond(id2, {
      accepted: false,
      refusal: "gone"
    });
    const field2 = fieldAt(formOf(object), args.path);
    if (!field2) return respond(id2, {
      accepted: false,
      refusal: "not-writable",
      detail: args.path
    });
    const callId = parseCallId(id2);
    const before = hub.seq;
    let outcome;
    try {
      outcome = hub.write({
        id: c2.surfaceId,
        field: field2,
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
      if (hub.seq > before) respond(id2, {
        accepted: true,
        seq: before + 1
      });
      throw error;
    }
    respond(id2, outcome);
  }, "call");
  const act2 = /* @__PURE__ */ __name(async ({ action: a }) => {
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
  }, "act");
  const offFrames = onFrames(port, (raw) => {
    options.onFrame?.("in", raw);
    const frame = raw;
    if (refused || !frame || typeof frame !== "object") return;
    if ("callAgentFunction" in frame) return call(frame);
    if ("action" in frame) return void act2(frame);
    if ("hello" in frame) {
      const id2 = options.clientId ? options.clientId(frame.hello.clientId) : frame.hello.clientId;
      offHub?.();
      offHub = void 0;
      if (typeof id2 !== "string" || !id2) {
        refused = true;
        clientId = "";
        return;
      }
      clientId = id2;
      const known = new Set(Array.isArray(frame.hello.knownSurfaces) ? frame.hello.knownSurfaces.filter((id3) => typeof id3 === "string") : []);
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
__name(serve, "serve");

// ../../node_modules/.pnpm/@statewalker+webrun-views@0.3.0/node_modules/@statewalker/webrun-views/dist/declarative/index.js
var DeclaredObject = class extends ViewObject {
  static {
    __name(this, "DeclaredObject");
  }
  params = {};
  declareField(name, value, policy) {
    this.addField(name, {}, value ?? null, policy);
  }
  declareAction(name) {
    this.addAction(name, name);
  }
};
var APP = "app";
var same = /* @__PURE__ */ __name((a, b) => JSON.stringify(a) === JSON.stringify(b), "same");
var DeclarativeViews = class {
  static {
    __name(this, "DeclarativeViews");
  }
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
    const readOnly = /* @__PURE__ */ __name((id2) => options.readOnly?.(id2) ?? false, "readOnly");
    const forms = new Proxy({}, { get: /* @__PURE__ */ __name((_, name) => {
      const type = typeof name === "string" ? options.types(name) : void 0;
      return type && {
        type: type.type,
        create: /* @__PURE__ */ __name(() => new DeclaredObject(), "create"),
        a2ui: this.#form(type)
      };
    }, "get") });
    this.hub = new ViewHub(forms, { access: {
      canWrite: /* @__PURE__ */ __name((clientId, object, field2) => clientId === APP || !readOnly(clientId) && !!options.types(object.type)?.fields?.includes(field2), "canWrite"),
      canRun: /* @__PURE__ */ __name((clientId) => !readOnly(clientId), "canRun")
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
        components: /* @__PURE__ */ __name((o) => type.components(this.#copy(o)).flat(), "components")
      };
      this.#forms.set(type, form);
    }
    return form;
  }
  #copy(o) {
    const type = this.#o.types(o.type);
    const pick = /* @__PURE__ */ __name((keys = []) => Object.fromEntries(keys.map((k) => [k, structuredClone(o.fields[k]?.value ?? void 0)])), "pick");
    return {
      id: o.id,
      type: o.type,
      params: o.params ?? {},
      data: pick(type?.data),
      fields: pick(type?.fields)
    };
  }
  /** Runs `work` after the object's earlier loads and actions. */
  #serial(id2, work) {
    const next = (this.#chains.get(id2) ?? Promise.resolve()).then(work, work);
    this.#chains.set(id2, next.catch(() => {
    }));
    return next;
  }
  /** Writes back what changed in `view` since `before`, as the app. */
  #sync(view, before, cause) {
    for (const part of ["data", "fields"]) for (const [field2, value] of Object.entries(view[part])) if (!same(value, before[part][field2])) this.hub.write({
      id: view.id,
      field: field2,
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
  #edited(id2) {
    const object = this.hub.get(id2);
    const save = object && this.#o.types(object.type)?.autosave;
    if (!object || !save) return;
    const edits = this.#edits.get(id2) ?? {
      n: 0,
      saved: 0
    };
    this.#edits.set(id2, edits);
    edits.n++;
    if (edits.n === edits.saved + 1) this.#snapshotChanged();
    clearTimeout(edits.timer);
    edits.timer = setTimeout(() => {
      this.#serial(id2, async () => {
        if (this.hub.get(id2) !== object || edits.saved >= edits.n) return;
        await this.#act(object, save, {}, APP);
      }).catch((e) => console.warn(`autosave ${id2}: ${e?.message ?? e}`));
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
  remove(id2) {
    this.hub.remove(id2);
  }
  /** An open object's current values (a plain copy). */
  get(id2) {
    const object = this.hub.get(id2);
    return object && this.#copy(object);
  }
  /** Reloads an object's data from its params; unsaved typing stays. A failing load keeps what
  * the object showed. */
  reload(id2) {
    return this.#serial(id2, async () => {
      const object = this.hub.get(id2);
      const type = object && this.#o.types(object.type);
      if (!object || !type) return;
      const view = this.#copy(object);
      const before = structuredClone(view);
      const edits = this.#edits.get(id2);
      const typed = edits && edits.n > edits.saved ? before.fields : void 0;
      try {
        await type.load(view, this.#o.context);
        if (typed) view.fields = structuredClone(typed);
      } catch (e) {
        console.warn(`reload ${id2}: ${e?.message ?? e}`);
        return;
      }
      if (this.hub.get(id2) === object) this.#sync(view, before);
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
      await this.open(ref, drafts).catch(() => {
      });
    }
  }
};

// ../../packages/core.app-runtime/dist/runtime-views.js
function identifiers(components) {
  const id2 = /* @__PURE__ */ __name((v) => typeof v === "string" ? v.replaceAll(".", "_") : v, "id");
  return components.map((c2) => {
    const out = {
      ...c2,
      id: id2(c2.id)
    };
    if ("child" in c2) out.child = id2(c2.child);
    if (Array.isArray(c2.children)) out.children = c2.children.map(id2);
    else if (c2.children && typeof c2.children === "object") {
      const t = c2.children;
      out.children = {
        ...t,
        componentId: id2(t.componentId)
      };
    }
    return out;
  });
}
__name(identifiers, "identifiers");
var declared = /* @__PURE__ */ new WeakMap();
function declarative(type) {
  let out = declared.get(type);
  if (!out) {
    const actions = type.actions;
    out = {
      ...type,
      components: /* @__PURE__ */ __name((view) => identifiers(type.components(view).flat()), "components"),
      actions: actions && Object.fromEntries(Object.entries(actions).map(([name, run]) => [name, ({ context, ...rest }) => run({
        ...rest,
        scope: context
      })]))
    };
    declared.set(type, out);
  }
  return out;
}
__name(declarative, "declarative");
function callerOf(tokens, client) {
  const held = new Set(tokens.get(client)?.values());
  return held.size === 1 ? [...held][0] : void 0;
}
__name(callerOf, "callerOf");
var RuntimeViews = class extends DeclarativeViews {
  static {
    __name(this, "RuntimeViews");
  }
  /** The subscriber connections served now. */
  connections = 0;
  /** The connections that only read (a user given "read" on the runtime), by client id. */
  #readOnly;
  #tokens;
  constructor(types, scope) {
    const readOnly = /* @__PURE__ */ new Set();
    const tokens = /* @__PURE__ */ new Map();
    super({
      types: /* @__PURE__ */ __name((name) => {
        const type = types(name);
        return type && declarative(type);
      }, "types"),
      context: scope,
      actionContext: /* @__PURE__ */ __name((by) => withCaller(scope, callerOf(tokens, by)), "actionContext"),
      readOnly: /* @__PURE__ */ __name((clientId) => readOnly.has(clientId), "readOnly")
    });
    this.#readOnly = readOnly;
    this.#tokens = tokens;
  }
  /** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
  update(id2, fields) {
    if (!this.hub.get(id2)) return;
    for (const [field2, value] of Object.entries(fields)) this.hub.write({
      id: id2,
      field: field2,
      value: value ?? null,
      by: "app"
    });
    this.reload(id2);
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
    const stop = serve(this.hub, port, as && { clientId: /* @__PURE__ */ __name((claimed) => {
      const id2 = `${as.user}/${claimed}`;
      if (as.readOnly) this.#readOnly.add(id2);
      else this.#readOnly.delete(id2);
      for (const other of ids) this.#forget(other, connection);
      ids.clear();
      ids.add(id2);
      const held = this.#tokens.get(id2) ?? /* @__PURE__ */ new Map();
      held.set(connection, as.token);
      this.#tokens.set(id2, held);
      return id2;
    }, "clientId") });
    let stopped = false;
    return () => {
      if (!stopped) this.connections--;
      if (!stopped) for (const id2 of ids) this.#forget(id2, connection);
      stopped = true;
      stop();
    };
  }
};

// ../../packages/core.access/dist/paths.js
var ROLE_LEVEL = {
  owner: "admin",
  editor: "write",
  viewer: "read"
};
var LEVEL_ROLE = {
  admin: "owner",
  write: "editor",
  read: "viewer"
};
function levelOf(roleOrLevel) {
  if (roleOrLevel in ROLE_LEVEL) return ROLE_LEVEL[roleOrLevel];
  if (roleOrLevel in LEVEL_ROLE) return roleOrLevel;
  throw new Error(`Not a role: "${String(roleOrLevel)}" (owner, editor, viewer)`);
}
__name(levelOf, "levelOf");
var roleOf = /* @__PURE__ */ __name((level) => LEVEL_ROLE[level], "roleOf");
var RANK = {
  hidden: 0,
  read: 1,
  write: 2,
  admin: 3
};
var lower = /* @__PURE__ */ __name((a, b) => RANK[a] <= RANK[b] ? a : b, "lower");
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
__name(resourceOf, "resourceOf");
var escapeRegExp = /* @__PURE__ */ __name((s) => s.replace(/[.+^${}()|[\]\\]/g, "\\$&"), "escapeRegExp");
function matcher(pattern) {
  const base = resourceOf(pattern);
  if (!base.includes("*")) return (uri) => uri === base || uri.startsWith(base.endsWith("/") ? base : `${base}/`);
  const re = new RegExp(`^${base.split("**").map((part) => part.split("*").map(escapeRegExp).join("[^/]*")).join(".*")}$`);
  return (uri) => {
    for (let at = uri.length; at > 0; at = uri.lastIndexOf("/", at - 1)) if (re.test(uri.slice(0, at))) return true;
    return false;
  };
}
__name(matcher, "matcher");
function pathAccess(rules, subject) {
  const role = roleOf(subject.level);
  const mine = rules.filter((r) => (r.user === void 0 || r.user === subject.user || !!subject.teams?.includes(r.user)) && (r.role === void 0 || r.role === role)).map((r) => ({
    length: resourceOf(r.path).length,
    mode: r.mode,
    test: matcher(r.path)
  })).sort((a, b) => b.length - a.length || RANK[a.mode] - RANK[b.mode]);
  return (uri) => {
    const resource = resourceOf(uri);
    const rule = mine.find((r) => r.test(resource));
    return rule ? lower(subject.level, rule.mode) : subject.level;
  };
}
__name(pathAccess, "pathAccess");
function uriIn(text3) {
  if (/\s/.test(text3)) return void 0;
  return /resource(?:\+[\w.-]+)?:\/\/[^\s#?"]*/.exec(text3)?.[0];
}
__name(uriIn, "uriIn");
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
__name(urisIn, "urisIn");
var GONE = /* @__PURE__ */ Symbol("gone");
function names(value, visible) {
  const refused = /* @__PURE__ */ __name((v) => {
    const uri = typeof v === "string" ? uriIn(v) : void 0;
    return uri !== void 0 && !visible(uri);
  }, "refused");
  if (typeof value === "string") return refused(value);
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const o = value;
    return refused(o.uri) || refused(o.id) || refused(o.surfaceId);
  }
  return false;
}
__name(names, "names");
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
__name(walk, "walk");
function redact(value, visible) {
  const out = walk(value, visible);
  return out === GONE ? void 0 : out;
}
__name(redact, "redact");

// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_u64.js
var U32_MASK64 = /* @__PURE__ */ (() => BigInt(2 ** 32 - 1))();
var _32n = /* @__PURE__ */ BigInt(32);
function fromBig(n, le = false) {
  if (le)
    return { h: Number(n & U32_MASK64), l: Number(n >> _32n & U32_MASK64) };
  return { h: Number(n >> _32n & U32_MASK64) | 0, l: Number(n & U32_MASK64) | 0 };
}
__name(fromBig, "fromBig");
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
__name(split, "split");
var fromNumH = /* @__PURE__ */ __name((n) => n / 2 ** 32 | 0, "fromNumH");
var fromNumL = /* @__PURE__ */ __name((n) => n >>> 0, "fromNumL");
function setU64FromNum(view, byteOffset, n, isLE) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE ? l : h, isLE);
  view.setUint32(byteOffset + 4, isLE ? h : l, isLE);
}
__name(setU64FromNum, "setU64FromNum");
var shrSH = /* @__PURE__ */ __name((h, _l, s) => h >>> s, "shrSH");
var shrSL = /* @__PURE__ */ __name((h, l, s) => h << 32 - s | l >>> s, "shrSL");
var rotrSH = /* @__PURE__ */ __name((h, l, s) => h >>> s | l << 32 - s, "rotrSH");
var rotrSL = /* @__PURE__ */ __name((h, l, s) => h << 32 - s | l >>> s, "rotrSL");
var rotrBH = /* @__PURE__ */ __name((h, l, s) => h << 64 - s | l >>> s - 32, "rotrBH");
var rotrBL = /* @__PURE__ */ __name((h, l, s) => h >>> s - 32 | l << 64 - s, "rotrBL");
function add(Ah, Al, Bh, Bl) {
  const l = (Al >>> 0) + (Bl >>> 0);
  return { h: Ah + Bh + (l / 2 ** 32 | 0) | 0, l: l | 0 };
}
__name(add, "add");
var add3L = /* @__PURE__ */ __name((Al, Bl, Cl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0), "add3L");
var add3H = /* @__PURE__ */ __name((low, Ah, Bh, Ch) => Ah + Bh + Ch + (low / 2 ** 32 | 0) | 0, "add3H");
var add4L = /* @__PURE__ */ __name((Al, Bl, Cl, Dl) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0), "add4L");
var add4H = /* @__PURE__ */ __name((low, Ah, Bh, Ch, Dh) => Ah + Bh + Ch + Dh + (low / 2 ** 32 | 0) | 0, "add4H");
var add5L = /* @__PURE__ */ __name((Al, Bl, Cl, Dl, El) => (Al >>> 0) + (Bl >>> 0) + (Cl >>> 0) + (Dl >>> 0) + (El >>> 0), "add5L");
var add5H = /* @__PURE__ */ __name((low, Ah, Bh, Ch, Dh, Eh) => Ah + Bh + Ch + Dh + Eh + (low / 2 ** 32 | 0) | 0, "add5H");

// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
__name(isBytes, "isBytes");
var atitle = /* @__PURE__ */ __name((title) => title ? `"${title}" ` : "", "atitle");
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
__name(anumber, "anumber");
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message2 = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message2);
  throw new RangeError(message2);
}
__name(abytes, "abytes");
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new TypeError("expected hash wrapped by utils.createHasher");
  anumber(h.outputLen);
  anumber(h.blockLen);
  if (h.outputLen < 1 || h.blockLen < 1)
    throw new Error("hash blockLen / outputLen must be >= 1");
}
__name(ahash, "ahash");
var aobject = /* @__PURE__ */ __name((value, label) => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError((label === "object" ? "" : `"${label}" `) + "expected object, got type=" + typeof value);
}, "aobject");
var aopts = /* @__PURE__ */ __name((value, label) => {
  aobject(value, label);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null)
    throw new TypeError(`"${label}" expected plain object`);
  if (Object.hasOwn(value, "__proto__"))
    throw new TypeError(`"${label}.__proto__" is not allowed`);
}, "aopts");
function aexists(instance, checkFinished = true) {
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
__name(aexists, "aexists");
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
__name(aoutput, "aoutput");
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
__name(clean, "clean");
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
__name(createView, "createView");
function rotr(word, shift) {
  return word << 32 - shift | word >>> shift;
}
__name(rotr, "rotr");
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function bytesToHex(bytes) {
  abytes(bytes);
  if (hasHexBuiltin)
    return bytes.toHex();
  let hex3 = "";
  for (let i = 0; i < bytes.length; i++) {
    hex3 += hexes[bytes[i]];
  }
  return hex3;
}
__name(bytesToHex, "bytesToHex");
function asciiToBase16(ch) {
  return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
}
__name(asciiToBase16, "asciiToBase16");
function hexToBytes(hex3) {
  if (typeof hex3 !== "string")
    throw new TypeError("hex string expected, got " + typeof hex3);
  if (hasHexBuiltin) {
    try {
      return Uint8Array.fromHex(hex3);
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new RangeError(error.message);
      throw error;
    }
  }
  const hl = hex3.length;
  const al = hl / 2;
  if (hl % 2)
    throw new RangeError("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex3.charCodeAt(hi));
    const n2 = asciiToBase16(hex3.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex3[hi] + hex3[hi + 1];
      throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
__name(hexToBytes, "hexToBytes");
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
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
__name(concatBytes, "concatBytes");
function checkOpts(defaults, opts, title = "opts") {
  aopts(defaults, "defaults");
  if (opts !== void 0)
    aopts(opts, title);
  const merged = Object.assign(/* @__PURE__ */ Object.create(null), defaults, opts);
  return merged;
}
__name(checkOpts, "checkOpts");
function createHasher(hashCons, info = {}) {
  if (typeof hashCons !== "function")
    throw new TypeError('"hashCons" expected function, got type=' + typeof hashCons);
  info = checkOpts({}, info, "info");
  const hashC = /* @__PURE__ */ __name((msg, opts) => hashCons(opts).update(msg).digest(), "hashC");
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  Object.assign(hashC, info);
  return Object.freeze(hashC);
}
__name(createHasher, "createHasher");
function randomBytes(bytesLength = 32) {
  anumber(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
__name(randomBytes, "randomBytes");
var oidNist = /* @__PURE__ */ __name((suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
}), "oidNist");

// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/_md.js
function Chi(a, b, c2) {
  return a & b ^ ~a & c2;
}
__name(Chi, "Chi");
function Maj(a, b, c2) {
  return a & b ^ a & c2 ^ b & c2;
}
__name(Maj, "Maj");
var HashMD = class {
  static {
    __name(this, "HashMD");
  }
  blockLen;
  outputLen;
  canXOF = false;
  padOffset;
  isLE;
  // For partial updates less than block size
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
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    let processed = false;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        const dataView = createView(data);
        for (; blockLen <= len - pos; pos += blockLen)
          this.process(dataView, pos);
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
    if (processed)
      this.roundClean();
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
    if (len % 4 || outLen > state.length)
      throw new Error("invalid outputLen");
    for (let i = 0; i < outLen; i++)
      oview.setUint32(4 * i, state[i], isLE);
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
    if (pos)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
};
var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  3144134277,
  1013904242,
  2773480762,
  1359893119,
  2600822924,
  528734635,
  1541459225
]);
var SHA512_IV = /* @__PURE__ */ Uint32Array.from([
  1779033703,
  4089235720,
  3144134277,
  2227873595,
  1013904242,
  4271175723,
  2773480762,
  1595750129,
  1359893119,
  2917565137,
  2600822924,
  725511199,
  528734635,
  4215389547,
  1541459225,
  327033209
]);

// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/sha2.js
var SHA256_K = /* @__PURE__ */ Uint32Array.from([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
var SHA2_32B = class extends HashMD {
  static {
    __name(this, "SHA2_32B");
  }
  // We cannot use array here since array allows indexing by variable
  // which means optimizer/compiler cannot use registers.
  // Numeric initializers matter: starting the fields as `undefined` changes
  // V8's field representation and makes sha256 3x slower (measured).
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
    const { A, B: B2, C, D, E, F, G, H } = this;
    return [A, B2, C, D, E, F, G, H];
  }
  // prettier-ignore
  set(A, B2, C, D, E, F, G, H) {
    this.A = A | 0;
    this.B = B2 | 0;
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
    for (let i = 0; i < 16; i++, offset += 4)
      SHA256_W[i] = view.getUint32(offset, false);
    for (let i = 16; i < 64; i++) {
      const W15 = SHA256_W[i - 15];
      const W2 = SHA256_W[i - 2];
      const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
      const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
      SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
    }
    let { A, B: B2, C, D, E, F, G, H } = this;
    for (let i = 0; i < 64; i++) {
      const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
      const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
      const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
      const T2 = sigma0 + Maj(A, B2, C) | 0;
      H = G;
      G = F;
      F = E;
      E = D + T1 | 0;
      D = C;
      C = B2;
      B2 = A;
      A = T1 + T2 | 0;
    }
    A = A + this.A | 0;
    B2 = B2 + this.B | 0;
    C = C + this.C | 0;
    D = D + this.D | 0;
    E = E + this.E | 0;
    F = F + this.F | 0;
    G = G + this.G | 0;
    H = H + this.H | 0;
    this.set(A, B2, C, D, E, F, G, H);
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
var _SHA256 = class extends SHA2_32B {
  static {
    __name(this, "_SHA256");
  }
  constructor() {
    super(32, SHA256_IV);
  }
};
var K512 = /* @__PURE__ */ (() => split([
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
var SHA512_Kh = /* @__PURE__ */ (() => K512[0])();
var SHA512_Kl = /* @__PURE__ */ (() => K512[1])();
var SHA512_W_H = /* @__PURE__ */ new Uint32Array(80);
var SHA512_W_L = /* @__PURE__ */ new Uint32Array(80);
var SHA2_64B = class extends HashMD {
  static {
    __name(this, "SHA2_64B");
  }
  // We cannot use array here since array allows indexing by variable
  // which means optimizer/compiler cannot use registers.
  // h -- high 32 bits, l -- low 32 bits
  // Numeric initializers matter: starting the fields as `undefined` changes
  // V8's field representation and slows hashing down (measured on sha256).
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
  // prettier-ignore
  get() {
    const { Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl } = this;
    return [Ah, Al, Bh, Bl, Ch, Cl, Dh, Dl, Eh, El, Fh, Fl, Gh, Gl, Hh, Hl];
  }
  // prettier-ignore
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
      ({ h: Eh, l: El } = add(Dh | 0, Dl | 0, T1h | 0, T1l | 0));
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
    ({ h: Ah, l: Al } = add(this.Ah | 0, this.Al | 0, Ah | 0, Al | 0));
    ({ h: Bh, l: Bl } = add(this.Bh | 0, this.Bl | 0, Bh | 0, Bl | 0));
    ({ h: Ch, l: Cl } = add(this.Ch | 0, this.Cl | 0, Ch | 0, Cl | 0));
    ({ h: Dh, l: Dl } = add(this.Dh | 0, this.Dl | 0, Dh | 0, Dl | 0));
    ({ h: Eh, l: El } = add(this.Eh | 0, this.El | 0, Eh | 0, El | 0));
    ({ h: Fh, l: Fl } = add(this.Fh | 0, this.Fl | 0, Fh | 0, Fl | 0));
    ({ h: Gh, l: Gl } = add(this.Gh | 0, this.Gl | 0, Gh | 0, Gl | 0));
    ({ h: Hh, l: Hl } = add(this.Hh | 0, this.Hl | 0, Hh | 0, Hl | 0));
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
var _SHA512 = class extends SHA2_64B {
  static {
    __name(this, "_SHA512");
  }
  constructor() {
    super(64, SHA512_IV);
  }
};
var sha256 = /* @__PURE__ */ createHasher(
  () => new _SHA256(),
  /* @__PURE__ */ oidNist(1)
);
var sha512 = /* @__PURE__ */ createHasher(
  () => new _SHA512(),
  /* @__PURE__ */ oidNist(3)
);

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/utils.js
function aarray(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
__name(aarray, "aarray");
var abytes2 = /* @__PURE__ */ __name((value, length, title) => abytes(value, length, title), "abytes");
var anumber2 = anumber;
function astring(value, title = "") {
  if (typeof value !== "string") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected string, got type=" + typeof value);
  }
  return value;
}
__name(astring, "astring");
function aobject2(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
__name(aobject2, "aobject");
function afunction(value, title) {
  if (typeof value !== "function")
    throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
  return value;
}
__name(afunction, "afunction");
var bytesToHex2 = bytesToHex;
var concatBytes2 = /* @__PURE__ */ __name((...arrays) => concatBytes(...arrays), "concatBytes");
var hexToBytes2 = /* @__PURE__ */ __name((hex3) => hexToBytes(hex3), "hexToBytes");
var isBytes2 = isBytes;
var randomBytes2 = /* @__PURE__ */ __name((bytesLength) => randomBytes(bytesLength), "randomBytes");
var _0n = /* @__PURE__ */ BigInt(0);
var _1n = /* @__PURE__ */ BigInt(1);
var atitle2 = /* @__PURE__ */ __name((title) => title ? `"${title}" ` : "", "atitle");
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
  return value;
}
__name(abool, "abool");
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new RangeError("positive bigint expected, got " + n);
  } else
    anumber2(n);
  return n;
}
__name(abignumber, "abignumber");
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
__name(asafenumber, "asafenumber");
function numberToHexUnpadded(num) {
  const hex3 = abignumber(num).toString(16);
  return hex3.length & 1 ? "0" + hex3 : hex3;
}
__name(numberToHexUnpadded, "numberToHexUnpadded");
function hexToNumber(hex3) {
  if (typeof hex3 !== "string")
    throw new TypeError("hex string expected, got " + typeof hex3);
  return hex3 === "" ? _0n : BigInt("0x" + hex3);
}
__name(hexToNumber, "hexToNumber");
function bytesToNumberBE(bytes) {
  return hexToNumber(bytesToHex(bytes));
}
__name(bytesToNumberBE, "bytesToNumberBE");
function bytesToNumberLE(bytes) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
}
__name(bytesToNumberLE, "bytesToNumberLE");
function numberToBytesBE(n, len) {
  anumber(len);
  if (len === 0)
    throw new Error("zero output length is invalid");
  n = abignumber(n);
  const expectedLen = len * 2;
  const hex3 = n.toString(16);
  if (hex3.length > expectedLen)
    throw new RangeError("number is too large");
  return hexToBytes(hex3.padStart(expectedLen, "0"));
}
__name(numberToBytesBE, "numberToBytesBE");
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
__name(numberToBytesLE, "numberToBytesLE");
function copyBytes(bytes) {
  return Uint8Array.from(abytes2(bytes));
}
__name(copyBytes, "copyBytes");
function isPosBig(n) {
  return typeof n === "bigint" && _0n <= n;
}
__name(isPosBig, "isPosBig");
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
__name(inRange, "inRange");
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
__name(aInRange, "aInRange");
function bitLen(n) {
  if (n < _0n)
    throw new Error("expected non-negative bigint, got " + n);
  return n === _0n ? 0 : n.toString(2).length;
}
__name(bitLen, "bitLen");
var bitMask = /* @__PURE__ */ __name((n) => {
  asafenumber(n, "n");
  return (_1n << BigInt(n)) - _1n;
}, "bitMask");
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  anumber(hashLen, "hashLen");
  anumber(qByteLen, "qByteLen");
  if (typeof hmacFn !== "function")
    throw new TypeError("hmacFn must be a function");
  const u8n = /* @__PURE__ */ __name((len) => new Uint8Array(len), "u8n");
  const NULL = Uint8Array.of();
  const byte0 = Uint8Array.of(0);
  const byte1 = Uint8Array.of(1);
  const _maxDrbgIters = 1e3;
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = /* @__PURE__ */ __name(() => {
    v.fill(1);
    k.fill(0);
    i = 0;
  }, "reset");
  const h = /* @__PURE__ */ __name((...msgs) => hmacFn(k, concatBytes2(v, ...msgs)), "h");
  const reseed = /* @__PURE__ */ __name((seed = NULL) => {
    k = h(byte0, seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(byte1, seed);
    v = h();
  }, "reseed");
  const gen = /* @__PURE__ */ __name(() => {
    if (i++ >= _maxDrbgIters)
      throw new Error("drbg: tried max amount of iterations");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes2(...out);
  }, "gen");
  const genUntil = /* @__PURE__ */ __name((seed, pred) => {
    reset();
    reseed(seed);
    let res = void 0;
    while ((res = pred(gen())) === void 0)
      reseed();
    reset();
    return res;
  }, "genUntil");
  return genUntil;
}
__name(createHmacDrbg, "createHmacDrbg");
function validateObject(object, fields = {}, optFields = {}, title = "object") {
  aobject2(object, title);
  aobject2(fields, "fields");
  aobject2(optFields, "optFields");
  function checkField(fieldName, expectedType, isOpt) {
    const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
    const val = object[fieldName];
    if (!Object.hasOwn(object, fieldName) && (isOpt ? val !== void 0 : expectedType !== "function")) {
      throw new TypeError(`${label} is invalid: expected own property`);
    }
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
  }
  __name(checkField, "checkField");
  const iter = /* @__PURE__ */ __name((f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt)), "iter");
  iter(fields, false);
  iter(optFields, true);
}
__name(validateObject, "validateObject");

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/modular.js
var _0n2 = /* @__PURE__ */ BigInt(0);
var _1n2 = /* @__PURE__ */ BigInt(1);
var _2n = /* @__PURE__ */ BigInt(2);
var _3n = /* @__PURE__ */ BigInt(3);
var _4n = /* @__PURE__ */ BigInt(4);
var _5n = /* @__PURE__ */ BigInt(5);
var _7n = /* @__PURE__ */ BigInt(7);
var _8n = /* @__PURE__ */ BigInt(8);
var _9n = /* @__PURE__ */ BigInt(9);
var _15n = /* @__PURE__ */ BigInt(15);
var _16n = /* @__PURE__ */ BigInt(16);
var POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
function mod(a, b) {
  if (b <= _0n2)
    throw new Error("mod: expected positive modulus, got " + b);
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
__name(mod, "mod");
function pow(num, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow: expected modulus > 1, got " + modulo);
  if (typeof power !== "bigint")
    throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return _1n2;
  if (power === _1n2)
    return num;
  let d = num % modulo;
  if (d < _0n2)
    d += modulo;
  if (power < POW_WINDOWED_MIN) {
    let p2 = _1n2;
    while (power > _0n2) {
      if (power & _1n2)
        p2 = p2 * d % modulo;
      d = d * d % modulo;
      power >>= _1n2;
    }
    return p2;
  }
  const digits = [];
  while (power > _0n2) {
    digits.push(Number(power & _15n));
    power >>= _4n;
  }
  const table = new Array(16);
  table[0] = _1n2;
  table[1] = d;
  for (let i = 2; i < 16; i++)
    table[i] = table[i - 1] * d % modulo;
  let p = table[digits[digits.length - 1]];
  for (let w = digits.length - 2; w >= 0; w--) {
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    const digit = digits[w];
    if (digit !== 0)
      p = p * table[digit] % modulo;
  }
  return p;
}
__name(pow, "pow");
function pow2(x, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow2: expected modulus > 1, got " + modulo);
  if (power < _0n2)
    throw new Error("pow2: expected non-negative exponent, got " + power);
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
__name(pow2, "pow2");
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _1n2)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, u = _1n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b - a * q;
    const m2 = x - u * q;
    b = a, a = r, x = u, u = m2;
  }
  const gcd = b;
  if (gcd !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
__name(invert, "invert");
function invertCt(a, prime) {
  if (prime <= _1n2)
    throw new Error("invertCt: expected prime modulus > 1, got " + prime);
  const an = mod(a, prime);
  if (an === _0n2)
    throw new Error("invertCt: expected non-zero number");
  const inverse = pow(an, prime - _2n, prime);
  if (mod(an * inverse, prime) !== _1n2)
    throw new Error("invertCt: does not exist");
  return inverse;
}
__name(invertCt, "invertCt");
function assertIsSquare(Fp2, root, n) {
  const F = Fp2;
  if (!F.eql(F.sqr(root), n))
    throw new Error("Cannot find square root");
}
__name(assertIsSquare, "assertIsSquare");
function aoddModulus(order, fnName) {
  if ((order & _1n2) === _0n2)
    throw new Error(fnName + ": expected odd modulus, got " + order);
}
__name(aoddModulus, "aoddModulus");
function sqrt3mod4(Fp2, n) {
  const F = Fp2;
  const p1div4 = (F.ORDER + _1n2) / _4n;
  const root = F.pow(n, p1div4);
  assertIsSquare(F, root, n);
  return root;
}
__name(sqrt3mod4, "sqrt3mod4");
function sqrt5mod8(Fp2, n) {
  const F = Fp2;
  const p5div8 = (F.ORDER - _5n) / _8n;
  const n2 = F.mul(n, _2n);
  const v = F.pow(n2, p5div8);
  const nv = F.mul(n, v);
  const i = F.mul(F.mul(nv, _2n), v);
  const root = F.mul(nv, F.sub(i, F.ONE));
  assertIsSquare(F, root, n);
  return root;
}
__name(sqrt5mod8, "sqrt5mod8");
function sqrt9mod16(P) {
  const Fp_ = Field2(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return ((Fp2, n) => {
    const F = Fp2;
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
__name(sqrt9mod16, "sqrt9mod16");
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  aoddModulus(P, "tonelliShanks");
  let Q = P - _1n2;
  let S = 0;
  while (Q % _2n === _0n2) {
    Q /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field2(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n2) / _2n;
  return /* @__PURE__ */ __name(function tonelliSlow(Fp2, n) {
    const F = Fp2;
    if (F.is0(n))
      return n;
    if (FpLegendre(F, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c2 = F.mul(F.ONE, cc);
    let t = F.pow(n, Q);
    let R = F.pow(n, Q1div2);
    while (!F.eql(t, F.ONE)) {
      if (F.is0(t))
        throw new Error("Cannot find square root: probably non-prime P");
      let i = 1;
      let t_tmp = F.sqr(t);
      while (!F.eql(t_tmp, F.ONE)) {
        i++;
        t_tmp = F.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = F.pow(c2, exponent);
      M = i;
      c2 = F.sqr(b);
      t = F.mul(t, c2);
      R = F.mul(R, b);
    }
    return R;
  }, "tonelliSlow");
}
__name(tonelliShanks, "tonelliShanks");
function FpSqrt(P) {
  aoddModulus(P, "Fp.sqrt");
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
__name(FpSqrt, "FpSqrt");
var isNegativeLE = /* @__PURE__ */ __name((num, modulo) => (mod(num, modulo) & _1n2) === _1n2, "isNegativeLE");
var FIELD_FIELDS = [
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
function validateField(field2) {
  aobject2(field2, "field");
  if (typeof field2.ORDER !== "bigint")
    throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field2.ORDER);
  asafenumber(field2.BYTES, "BYTES");
  asafenumber(field2.BITS, "BITS");
  for (const name of FIELD_FIELDS)
    afunction(field2[name], "field." + name);
  if (field2.BYTES < 1 || field2.BITS < 1)
    throw new Error("invalid field: expected BYTES/BITS > 0");
  if (field2.ORDER <= _1n2)
    throw new Error("invalid field: expected ORDER > 1, got " + field2.ORDER);
  return field2;
}
__name(validateField, "validateField");
function FpInvertBatch(Fp2, nums, passZero = false) {
  validateField(Fp2);
  aarray(nums, "nums");
  abool(passZero, "passZero");
  const F = Fp2;
  const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = acc;
    return F.mul(acc, num);
  }, F.ONE);
  const invertedAcc = F.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = F.mul(acc, inverted[i]);
    return F.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
__name(FpInvertBatch, "FpInvertBatch");
function FpLegendre(Fp2, n) {
  validateField(Fp2);
  const F = Fp2;
  aoddModulus(F.ORDER, "FpLegendre");
  const p1mod2 = (F.ORDER - _1n2) / _2n;
  const powered = F.pow(n, p1mod2);
  const yes = F.eql(powered, F.ONE);
  const zero = F.eql(powered, F.ZERO);
  const no = F.eql(powered, F.neg(F.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
__name(FpLegendre, "FpLegendre");
function nLength(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber2(nBitLength);
  if (n <= _0n2)
    throw new Error("invalid n length: expected positive n, got " + n);
  if (nBitLength !== void 0 && nBitLength < 1)
    throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
  const bits = bitLen(n);
  if (nBitLength !== void 0 && nBitLength < bits)
    throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
__name(nLength, "nLength");
var FIELD_SQRT = /* @__PURE__ */ new WeakMap();
var _Field = class {
  static {
    __name(this, "_Field");
  }
  ORDER;
  BITS;
  BYTES;
  isLE;
  ZERO = _0n2;
  ONE = _1n2;
  _lengths;
  _mod;
  constructor(ORDER, opts = {}) {
    if (ORDER <= _1n2)
      throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
    let _nbitLength = void 0;
    this.isLE = false;
    if (opts != null && typeof opts === "object") {
      if (typeof opts.BITS === "number")
        _nbitLength = opts.BITS;
      if (typeof opts.sqrt === "function")
        Object.defineProperty(this, "sqrt", { value: opts.sqrt, enumerable: true });
      if (typeof opts.isLE === "boolean")
        this.isLE = opts.isLE;
      if (opts.allowedLengths)
        this._lengths = Object.freeze(opts.allowedLengths.slice());
      if (typeof opts.modFromBytes === "boolean")
        this._mod = opts.modFromBytes;
    }
    const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
    if (nByteLength > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    this.ORDER = ORDER;
    this.BITS = nBitLength;
    this.BYTES = nByteLength;
    Object.freeze(this);
  }
  create(num) {
    return mod(num, this.ORDER);
  }
  isValid(num) {
    if (typeof num !== "bigint")
      throw new TypeError("invalid field element: expected bigint, got " + typeof num);
    return _0n2 <= num && num < this.ORDER;
  }
  is0(num) {
    return num === _0n2;
  }
  // is valid and invertible
  isValidNot0(num) {
    return !this.is0(num) && this.isValid(num);
  }
  isOdd(num) {
    return (num & _1n2) === _1n2;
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
  // Same as above, but doesn't normalize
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
    if (!sqrt)
      FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
    return sqrt(this, num);
  }
  toBytes(num) {
    return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
  }
  fromBytes(bytes, skipValidation = false) {
    abytes2(bytes);
    const { _lengths: allowedLengths, BYTES, isLE, ORDER, _mod: modFromBytes } = this;
    if (allowedLengths) {
      if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
        throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
      }
      const padded = new Uint8Array(BYTES);
      padded.set(bytes, isLE ? 0 : padded.length - bytes.length);
      bytes = padded;
    }
    if (bytes.length !== BYTES)
      throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
    let scalar = isLE ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
    if (modFromBytes)
      scalar = mod(scalar, ORDER);
    if (!skipValidation) {
      if (!this.isValid(scalar))
        throw new Error("invalid field element: outside of range 0..ORDER");
    }
    return scalar;
  }
  // TODO: we don't need it here, move out to separate fn
  invertBatch(lst) {
    return FpInvertBatch(this, lst, true);
  }
  // We can't move this out because Fp6, Fp12 implement it
  // and it's unclear what to return in there.
  cmov(a, b, condition) {
    abool(condition, "condition");
    return condition ? b : a;
  }
};
function Field2(ORDER, opts = {}) {
  Object.freeze(_Field.prototype);
  return new _Field(ORDER, opts);
}
__name(Field2, "Field");
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  if (fieldOrder <= _1n2)
    throw new Error("field order must be greater than 1");
  const bitLength = bitLen(fieldOrder - _1n2);
  return Math.ceil(bitLength / 8);
}
__name(getFieldBytesLength, "getFieldBytesLength");
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
__name(getMinHashLength, "getMinHashLength");
function mapHashToField(key, fieldOrder, isLE = false) {
  abytes2(key);
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = Math.max(getMinHashLength(fieldOrder), 16);
  if (len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num = isLE ? bytesToNumberLE(key) : bytesToNumberBE(key);
  const reduced = mod(num, fieldOrder - _1n2) + _1n2;
  return isLE ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}
__name(mapHashToField, "mapHashToField");

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/curve.js
var _0n3 = /* @__PURE__ */ BigInt(0);
var _1n3 = /* @__PURE__ */ BigInt(1);
var _4n2 = /* @__PURE__ */ BigInt(4);
var BLIND_BYTES = 16;
var BLIND_BITS = 128;
var FW_WINDOW = 5;
var TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
function validatePointCons(Point) {
  const pc = Point;
  if (typeof pc !== "function")
    throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
  afunction(pc.fromAffine, "Point.fromAffine");
  afunction(pc.fromBytes, "Point.fromBytes");
  afunction(pc.fromHex, "Point.fromHex");
  aobject2(pc.BASE, "Point.BASE");
  aobject2(pc.ZERO, "Point.ZERO");
  validateField(pc.Fp);
  validateField(pc.Fn);
}
__name(validatePointCons, "validatePointCons");
function normalizeZ(c2, points) {
  validatePointCons(c2);
  validateMSMPoints(points, c2);
  const invertedZs = FpInvertBatch(c2.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c2.fromAffine(p.toAffine(invertedZs[i])));
}
__name(normalizeZ, "normalizeZ");
function validateW(W, bits, min = 1) {
  if (!Number.isSafeInteger(W) || W < min || W > bits)
    throw new Error("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
}
__name(validateW, "validateW");
function validateTableBytes(numPoints, fpBytes) {
  const bytes = numPoints * (4 * fpBytes + 128);
  if (bytes > TABLE_BYTES_MAX)
    throw new Error("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
}
__name(validateTableBytes, "validateTableBytes");
function probeRandomBytes(randomBytes3, length) {
  if (randomBytes3 === void 0)
    return void 0;
  afunction(randomBytes3, "randomBytes");
  try {
    const probe = randomBytes3(length);
    if (!isBytes2(probe) || probe.length !== length)
      return void 0;
  } catch {
    return void 0;
  }
  return randomBytes3;
}
__name(probeRandomBytes, "probeRandomBytes");
function validateMSMPoints(points, c2) {
  aarray(points, "points");
  points.forEach((p, i) => {
    if (!(p instanceof c2))
      throw new Error("invalid point at index " + i);
  });
}
__name(validateMSMPoints, "validateMSMPoints");
function validateMSMScalars(scalars, field2, maxScalar) {
  if (!Array.isArray(scalars))
    throw new Error("array of scalars expected");
  scalars.forEach((s, i) => {
    const ok = maxScalar === void 0 ? field2.isValid(s) : isPosBig(s) && s < maxScalar;
    if (!ok)
      throw new Error("invalid scalar at index " + i);
  });
}
__name(validateMSMScalars, "validateMSMScalars");
var pointWindowSizes = /* @__PURE__ */ new WeakMap();
function getWindowSize(P) {
  return pointWindowSizes.get(P) || 1;
}
__name(getWindowSize, "getWindowSize");
function oddMultiples(p, size) {
  const dbl = p.double();
  const t = [p];
  for (let j = 1; j < size; j++)
    t.push(t[j - 1].add(dbl));
  return t;
}
__name(oddMultiples, "oddMultiples");
function wnafDigits(n, W) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const d = [];
  while (n > _0n3) {
    let w = 0;
    if (n & _1n3) {
      w = Number(n & mask);
      if (w >= half)
        w -= size;
      n -= BigInt(w);
    }
    d.push(w);
    n >>= _1n3;
  }
  return d;
}
__name(wnafDigits, "wnafDigits");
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
      n += _1n3;
    }
    d.push(v);
  }
  if (n !== _0n3)
    throw new Error("invalid wnaf");
  return d;
}
__name(signedWindowDigits, "signedWindowDigits");
function wnafWalk(zero, tables, digits) {
  let max = 0;
  for (const d of digits)
    max = Math.max(max, d.length);
  let acc = zero;
  for (let bit = max - 1; bit >= 0; bit--) {
    if (bit !== max - 1)
      acc = acc.double();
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
__name(wnafWalk, "wnafWalk");
var ScalarMultiplier = class {
  static {
    __name(this, "ScalarMultiplier");
  }
  Point;
  BASE;
  ZERO;
  randomBytes;
  wnafPrecomputes = /* @__PURE__ */ new WeakMap();
  baseCanBeBlinded;
  bits;
  // Parametrized with a given Point class (not individual point)
  constructor(Point, randomBytes3) {
    validatePointCons(Point);
    this.randomBytes = probeRandomBytes(randomBytes3, BLIND_BYTES);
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
    return { W, bits, windows, comp };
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
      for (let i = 1; i < half; i++)
        sel = i === idx ? comp[start + i] : sel;
      const neg = sel.negate();
      if (digit === 0)
        f = f.add(comp[start]);
      else
        p = p.add(digit < 0 ? neg : sel);
    }
    return { p, f };
  }
  // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
  // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
  // incompatible `transform(...)` layouts and expect a separate cache entry.
  getWnafPrecomputes(W, point, bits, transform) {
    let entries2 = this.wnafPrecomputes.get(point);
    let comp = entries2?.find((entry) => entry.W === W && entry.bits === bits);
    if (!comp) {
      comp = this.buildWnafTable(point, W, bits);
      if (typeof transform === "function")
        comp = { ...comp, comp: transform(comp.comp) };
      if (!entries2) {
        entries2 = [];
        this.wnafPrecomputes.set(point, entries2);
      }
      entries2.push(comp);
    }
    return comp;
  }
  assertPoint(point) {
    if (!(point instanceof this.Point))
      throw new TypeError('"point" expected Point instance, got type=' + typeof point);
  }
  // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
  // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
  // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
  validateMulInput(point, scalar) {
    this.assertPoint(point);
    if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
      throw new Error("invalid scalar");
  }
  // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
  // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
  // multiply. `n` must be < 2^bits.
  runCT(point, n, bits, transform) {
    const W = getWindowSize(point);
    if (W === 1)
      return this.fixedWindowCT(point, n, bits);
    return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
  }
  mulCT(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    return this.runCT(point, scalar, this.bits, transform);
  }
  mulCTBlinded(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    if (this.randomBytes === void 0)
      throw new Error("randomBytes is required for scalar blinding");
    const bits = this.Point.Fn.BITS + BLIND_BITS;
    const blind = this.randomBytes(BLIND_BYTES);
    if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
      throw new Error("randomBytes returned invalid byte array");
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
    const size = 1 << W;
    const mask = bitMask(W);
    const table = new Array(size);
    table[0] = this.ZERO;
    for (let i = 1; i < size; i++)
      table[i] = table[i - 1].add(point);
    const windows = Math.ceil(bits / W);
    let acc = this.ZERO;
    for (let window = windows - 1; window >= 0; window--) {
      if (window !== windows - 1)
        for (let d = 0; d < W; d++)
          acc = acc.double();
      const digit = Number(n >> BigInt(window * W) & mask);
      let sel = table[0];
      for (let i = 1; i < size; i++)
        sel = i === digit ? table[i] : sel;
      acc = acc.add(sel);
    }
    return { p: acc, f: acc };
  }
  shouldBlind(point, cofactor) {
    if (this.randomBytes === void 0)
      return false;
    if (cofactor === _1n3)
      return true;
    if (point !== this.BASE)
      return false;
    if (this.baseCanBeBlinded === void 0)
      this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
    return this.baseCanBeBlinded;
  }
  mulSecret(point, scalar, cofactor, transform) {
    return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
  }
  mulUnsafe(point, scalar, transform) {
    this.assertPoint(point);
    if (!isPosBig(scalar))
      throw new Error("invalid scalar");
    const W = getWindowSize(point);
    if (W === 1 || scalar >= this.Point.Fn.ORDER)
      return mulAddUnsafe(this.Point, [point], [scalar], true);
    const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
    return this.wnafCachedCT(precomputes, scalar).p;
  }
  // Remembers the window size used for precomputed wNAF multiplication of the given point
  // and drops any previously built tables. Usually only the base point is precomputed.
  // W=1 resets the point to the un-precomputed (table-less) paths.
  // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
  setWindowSize(point, W) {
    this.assertPoint(point);
    validateW(W, this.bits);
    const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
    validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
    pointWindowSizes.set(point, W);
    this.wnafPrecomputes.delete(point);
  }
  // True when a window size is set: tables themselves are built lazily on first multiply.
  hasWindowSize(point) {
    return getWindowSize(point) !== 1;
  }
};
function mulAddUnsafe(c2, points, scalars, allowOversized = false) {
  validatePointCons(c2);
  validateMSMPoints(points, c2);
  abool(allowOversized, "allowOversized");
  validateMSMScalars(scalars, c2.Fn, allowOversized ? c2.Fn.ORDER ** _4n2 : void 0);
  if (points.length !== scalars.length)
    throw new Error("arrays of points and scalars must have equal length");
  const tables = points.map((p) => oddMultiples(p, 4));
  const digits = scalars.map((n) => wnafDigits(n, 4));
  return wnafWalk(c2.ZERO, tables, digits);
}
__name(mulAddUnsafe, "mulAddUnsafe");
function createField(order, field2, isLE) {
  if (field2) {
    if (field2.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field2);
    return field2;
  } else {
    return Field2(order, { isLE });
  }
}
__name(createField, "createField");
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (type !== "weierstrass" && type !== "edwards")
    throw new Error('expected curve type "weierstrass" or "edwards"');
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  validateObject(curveOpts);
  for (const p of ["p", "n", "h"]) {
    const val = CURVE[p];
    if (!(isPosBig(val) && val !== _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp2 = createField(CURVE.p, curveOpts.Fp, FpFnLE);
  const Fn = createField(CURVE.n, curveOpts.Fn, FpFnLE);
  const _b = type === "weierstrass" ? "b" : "d";
  const params = ["Gx", "Gy", "a", _b];
  for (const p of params) {
    if (!Fp2.isValid(CURVE[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze(Object.assign({}, CURVE));
  return { CURVE, Fp: Fp2, Fn };
}
__name(createCurveFields, "createCurveFields");
function createKeygen(randomSecretKey, getPublicKey) {
  return /* @__PURE__ */ __name(function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  }, "keygen");
}
__name(createKeygen, "createKeygen");

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/edwards.js
var _0n4 = /* @__PURE__ */ BigInt(0);
var _1n4 = /* @__PURE__ */ BigInt(1);
var _2n2 = /* @__PURE__ */ BigInt(2);
var _4n3 = /* @__PURE__ */ BigInt(4);
var _8n2 = /* @__PURE__ */ BigInt(8);
function isEdValidXY(Fp2, CURVE, x, y) {
  const x2 = Fp2.sqr(x);
  const y2 = Fp2.sqr(y);
  const left = Fp2.add(Fp2.mul(CURVE.a, x2), y2);
  const right = Fp2.add(Fp2.ONE, Fp2.mul(CURVE.d, Fp2.mul(x2, y2)));
  return Fp2.eql(left, right);
}
__name(isEdValidXY, "isEdValidXY");
function edwards(params, extraOpts = {}) {
  validateObject(extraOpts, {}, {}, "extraOpts");
  const opts = extraOpts;
  const validated = createCurveFields("edwards", params, opts, opts.FpFnLE);
  const { Fp: Fp2, Fn } = validated;
  let CURVE = validated.CURVE;
  const { h: cofactor } = CURVE;
  if (FpLegendre(Fp2, CURVE.a) !== 1)
    throw new Error("edwards: CURVE.a must be a square in Fp for complete addition formulas");
  if (FpLegendre(Fp2, CURVE.d) !== -1)
    throw new Error("edwards: CURVE.d must be a non-square in Fp for complete addition formulas");
  validateObject(opts, {}, { uvRatio: "function", randomBytes: "function" });
  const randomBytes3 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const MASK = _2n2 << BigInt(Fp2.BYTES * 8) - _1n4;
  function isOdd(n) {
    if (!Fp2.isOdd)
      throw new Error("Field does not have .isOdd()");
    return Fp2.isOdd(n);
  }
  __name(isOdd, "isOdd");
  const uvRatio2 = opts.uvRatio === void 0 ? (u, v) => {
    try {
      return { isValid: true, value: Fp2.sqrt(Fp2.div(u, v)) };
    } catch (e) {
      return { isValid: false, value: _0n4 };
    }
  } : opts.uvRatio;
  if (!isEdValidXY(Fp2, CURVE, CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const mulA = Fp2.eql(CURVE.a, Fp2.neg(Fp2.ONE)) ? (x) => Fp2.neg(x) : Fp2.eql(CURVE.a, Fp2.ONE) ? (x) => x : (x) => Fp2.mul(CURVE.a, x);
  function acoord(title, n, banZero = false) {
    const min = banZero ? _1n4 : _0n4;
    aInRange("coordinate " + title, n, min, MASK);
    return n;
  }
  __name(acoord, "acoord");
  function aedpoint(other) {
    if (!(other instanceof Point))
      throw new Error("EdwardsPoint expected");
  }
  __name(aedpoint, "aedpoint");
  class Point {
    static {
      __name(this, "Point");
    }
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE, Fp2.mul(CURVE.Gx, CURVE.Gy));
    static ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ONE, Fp2.ZERO);
    static Fp = Fp2;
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
      if (p instanceof Point)
        throw new Error("extended point not allowed");
      const { x, y } = p || {};
      acoord("x", x);
      acoord("y", y);
      return new Point(x, y, Fp2.ONE, Fp2.mul(x, y));
    }
    // Uses algo from RFC8032 5.1.3.
    static fromBytes(bytes, zip215 = false) {
      const len = Fp2.BYTES;
      const { a, d } = CURVE;
      bytes = copyBytes(abytes2(bytes, len, "point"));
      abool(zip215, "zip215");
      const normed = copyBytes(bytes);
      const lastByte = bytes[len - 1];
      normed[len - 1] = lastByte & ~128;
      const y = bytesToNumberLE(normed);
      const max = zip215 ? MASK : Fp2.ORDER;
      aInRange("point.y", y, _0n4, max);
      const y2 = Fp2.sqr(y);
      const u = Fp2.sub(y2, Fp2.ONE);
      const v = Fp2.sub(Fp2.mulN(d, y2), a);
      let { isValid, value: x } = uvRatio2(u, v);
      if (!isValid)
        throw new Error("bad point: invalid y coordinate");
      const isXOdd = isOdd(x);
      const isLastByteOdd = (lastByte & 128) !== 0;
      if (!zip215 && Fp2.is0(x) && isLastByteOdd)
        throw new Error("bad point: x=0 and x_0=1");
      if (isLastByteOdd !== isXOdd)
        x = Fp2.neg(x);
      return Point.fromAffine({ x, y });
    }
    static fromHex(hex3, zip215 = false) {
      return Point.fromBytes(hexToBytes2(hex3), zip215);
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    precompute(windowSize = 6, isLazy = true) {
      wnaf.setWindowSize(this, windowSize);
      if (!isLazy)
        this.multiply(_2n2);
      return this;
    }
    // Useful in fromAffine() - not for fromBytes(), which always created valid points.
    assertValidity() {
      const p = this;
      const { a, d } = CURVE;
      if (p.is0())
        throw new Error("bad point: ZERO");
      const { X, Y, Z, T } = p;
      const X2 = Fp2.sqr(X);
      const Y2 = Fp2.sqr(Y);
      const Z2 = Fp2.sqr(Z);
      const Z4 = Fp2.sqr(Z2);
      const aX2 = Fp2.mul(X2, a);
      const left = Fp2.mul(Fp2.add(aX2, Y2), Z2);
      const right = Fp2.add(Z4, Fp2.mul(d, Fp2.mul(X2, Y2)));
      if (!Fp2.eql(left, right))
        throw new Error("bad point: equation left != right (1)");
      const XY = Fp2.mul(X, Y);
      const ZT = Fp2.mul(Z, T);
      if (!Fp2.eql(XY, ZT))
        throw new Error("bad point: equation left != right (2)");
    }
    // Compare one point to another.
    equals(other) {
      aedpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const X1Z2 = Fp2.mul(X1, Z2);
      const X2Z1 = Fp2.mul(X2, Z1);
      const Y1Z2 = Fp2.mul(Y1, Z2);
      const Y2Z1 = Fp2.mul(Y2, Z1);
      return Fp2.eql(X1Z2, X2Z1) && Fp2.eql(Y1Z2, Y2Z1);
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    negate() {
      return new Point(Fp2.neg(this.X), this.Y, this.Z, Fp2.neg(this.T));
    }
    // Fast algo for doubling Extended Point.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#doubling-dbl-2008-hwcd
    // Cost: 4M + 4S + 1*a + 6add + 1*2.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const A = Fp2.sqr(X1);
      const B2 = Fp2.sqr(Y1);
      const C = Fp2.mul(Fp2.sqr(Z1), _2n2);
      const D = mulA(A);
      const x1y1 = Fp2.addN(X1, Y1);
      const E = Fp2.sub(Fp2.subN(Fp2.sqr(x1y1), A), B2);
      const G = Fp2.addN(D, B2);
      const F = Fp2.subN(G, C);
      const H = Fp2.subN(D, B2);
      const X3 = Fp2.mul(E, F);
      const Y3 = Fp2.mul(G, H);
      const T3 = Fp2.mul(E, H);
      const Z3 = Fp2.mul(F, G);
      return new Point(X3, Y3, Z3, T3);
    }
    // Fast algo for adding 2 Extended Points.
    // https://hyperelliptic.org/EFD/g1p/auto-twisted-extended.html#addition-add-2008-hwcd
    // Cost: 9M + 1*a + 1*d + 7add.
    add(other) {
      aedpoint(other);
      const { d } = CURVE;
      const { X: X1, Y: Y1, Z: Z1, T: T1 } = this;
      const { X: X2, Y: Y2, Z: Z2, T: T2 } = other;
      const A = Fp2.mul(X1, X2);
      const B2 = Fp2.mul(Y1, Y2);
      const C = Fp2.mul(Fp2.mulN(T1, d), T2);
      const D = Fp2.mul(Z1, Z2);
      const E = Fp2.sub(Fp2.subN(Fp2.mulN(Fp2.addN(X1, Y1), Fp2.addN(X2, Y2)), A), B2);
      const F = Fp2.subN(D, C);
      const G = Fp2.addN(D, C);
      const H = Fp2.sub(B2, mulA(A));
      const X3 = Fp2.mul(E, F);
      const Y3 = Fp2.mul(G, H);
      const T3 = Fp2.mul(E, H);
      const Z3 = Fp2.mul(F, G);
      return new Point(X3, Y3, Z3, T3);
    }
    subtract(other) {
      aedpoint(other);
      return this.add(other.negate());
    }
    // Constant-time multiplication.
    multiply(scalar) {
      if (!Fn.isValidNot0(scalar))
        throw new RangeError("invalid scalar: expected 1 <= sc < curve.n");
      const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
      return normalize([p, f])[0];
    }
    // Non-constant-time multiplication. Uses double-and-add algorithm.
    // It's faster, but should only be used when you don't care about
    // an exposed private key e.g. sig verification.
    // Keeps the same subgroup-scalar contract: 0 is allowed for public-scalar callers, but
    // n and larger values are rejected instead of being reduced mod n to the identity point.
    multiplyUnsafe(scalar) {
      if (!Fn.isValid(scalar))
        throw new RangeError("invalid scalar: expected 0 <= sc < curve.n");
      if (scalar === _0n4)
        return Point.ZERO;
      if (this.is0() || scalar === _1n4)
        return this;
      return wnaf.mulUnsafe(this, scalar, normalize);
    }
    // Checks if point is of small order.
    // If you add something to small order point, you will have "dirty"
    // point with torsion component.
    // Clears cofactor and checks if the result is 0.
    isSmallOrder() {
      return this.clearCofactor().is0();
    }
    // Multiplies point by curve order and checks if the result is 0.
    // Returns `false` is the point is dirty.
    isTorsionFree() {
      return wnaf.mulUnsafe(this, CURVE.n).is0();
    }
    // Converts Extended point to default (x, y) coordinates.
    // Can accept precomputed Z^-1 - for example, from invertBatch.
    toAffine(invertedZ) {
      const p = this;
      let iz = invertedZ;
      if (iz != null && typeof iz !== "bigint")
        throw new TypeError('"invertedZ" expected bigint, got type=' + typeof iz);
      const { X, Y, Z } = p;
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.create(_8n2) : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ONE };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    clearCofactor() {
      if (cofactor === _1n4)
        return this;
      if (cofactor === _2n2)
        return this.double();
      if (cofactor === _4n3)
        return this.double().double();
      if (cofactor === _8n2)
        return this.double().double().double();
      return this.multiplyUnsafe(cofactor);
    }
    toBytes() {
      const { x, y } = this.toAffine();
      const bytes = Fp2.toBytes(y);
      bytes[bytes.length - 1] |= isOdd(x) ? 128 : 0;
      return bytes;
    }
    toHex() {
      return bytesToHex2(this.toBytes());
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = /* @__PURE__ */ __name((points) => normalizeZ(Point, points), "normalize");
  const wnaf = new ScalarMultiplier(Point, randomBytes3);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
__name(edwards, "edwards");
function eddsa(Point, cHash, eddsaOpts = {}) {
  validatePointCons(Point);
  if (typeof cHash !== "function")
    throw new Error('"hash" function param is required');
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
  const { BASE, Fp: Fp2, Fn } = Point;
  const outputLen = hash.outputLen;
  const expectedLen = 2 * Fp2.BYTES;
  if (outputLen !== void 0) {
    asafenumber(outputLen, "hash.outputLen");
    if (outputLen !== expectedLen)
      throw new Error(`hash.outputLen must be ${expectedLen}, got ${outputLen}`);
  }
  const randomBytes3 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const toMontgomery2 = opts.toMontgomery;
  const toMontgomerySecret2 = opts.toMontgomerySecret;
  const adjustScalarBytes2 = opts.adjustScalarBytes === void 0 ? (bytes) => bytes : opts.adjustScalarBytes;
  const domain = opts.domain === void 0 ? (data, ctx, phflag) => {
    abool(phflag, "phflag");
    if (ctx.length || phflag)
      throw new Error("Contexts/pre-hash are not supported");
    return data;
  } : opts.domain;
  function modN_LE(hash2) {
    return Fn.create(bytesToNumberLE(hash2));
  }
  __name(modN_LE, "modN_LE");
  function getPrivateScalar(key) {
    const len = lengths.secretKey;
    abytes2(key, lengths.secretKey, "secretKey");
    const hashed = abytes2(hash(key), 2 * len, "hashedSecretKey");
    const head = adjustScalarBytes2(hashed.slice(0, len));
    const prefix = hashed.slice(len, 2 * len);
    const scalar = modN_LE(head);
    return { head, prefix, scalar };
  }
  __name(getPrivateScalar, "getPrivateScalar");
  function getExtendedPublicKey(secretKey) {
    const { head, prefix, scalar } = getPrivateScalar(secretKey);
    const point = BASE.multiply(scalar);
    const pointBytes = point.toBytes();
    return { head, prefix, scalar, point, pointBytes };
  }
  __name(getExtendedPublicKey, "getExtendedPublicKey");
  function getPublicKey(secretKey) {
    return getExtendedPublicKey(secretKey).pointBytes;
  }
  __name(getPublicKey, "getPublicKey");
  function hashDomainToScalar(context = Uint8Array.of(), ...msgs) {
    const msg = concatBytes2(...msgs);
    return modN_LE(hash(domain(msg, abytes2(context, void 0, "context"), !!prehash)));
  }
  __name(hashDomainToScalar, "hashDomainToScalar");
  function sign2(msg, secretKey, options = {}) {
    validateObject(options, {}, {}, "options");
    msg = copyBytes(abytes2(msg, void 0, "message"));
    if (prehash)
      msg = prehash(msg);
    const { prefix, scalar, pointBytes } = getExtendedPublicKey(secretKey);
    const r = hashDomainToScalar(options.context, prefix, msg);
    const R = BASE.multiply(r).toBytes();
    const k = hashDomainToScalar(options.context, R, pointBytes, msg);
    const s = Fn.create(r + k * scalar);
    if (!Fn.isValid(s))
      throw new Error("sign failed: invalid s");
    const rs = concatBytes2(R, Fn.toBytes(s));
    return abytes2(rs, lengths.signature, "result");
  }
  __name(sign2, "sign");
  const verifyOpts = {
    zip215: opts.zip215
  };
  function verify(sig, msg, publicKey, options = verifyOpts) {
    validateObject(options);
    const { context } = options;
    const zip215 = options.zip215 === void 0 ? !!verifyOpts.zip215 : options.zip215;
    const len = lengths.signature;
    sig = abytes2(sig, len, "signature");
    msg = abytes2(msg, void 0, "message");
    publicKey = abytes2(publicKey, lengths.publicKey, "publicKey");
    if (zip215 !== void 0)
      abool(zip215, "zip215");
    if (prehash)
      msg = prehash(msg);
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
    if (!zip215 && A.isSmallOrder())
      return false;
    const k = hashDomainToScalar(context, r, publicKey, msg);
    const RkA = R.add(A.multiplyUnsafe(k));
    return RkA.subtract(SB).clearCofactor().is0();
  }
  __name(verify, "verify");
  const _size = Fp2.BYTES;
  const lengths = {
    secretKey: _size,
    publicKey: _size,
    signature: 2 * _size,
    seed: _size
  };
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes3(lengths.seed) : seed;
    return abytes2(seed, lengths.seed, "seed");
  }
  __name(randomSecretKey, "randomSecretKey");
  function isValidSecretKey(key) {
    return isBytes2(key) && key.length === lengths.secretKey;
  }
  __name(isValidSecretKey, "isValidSecretKey");
  function isValidPublicKey(key, zip215) {
    try {
      return !!Point.fromBytes(key, zip215 === void 0 ? verifyOpts.zip215 : zip215);
    } catch (error) {
      return false;
    }
  }
  __name(isValidPublicKey, "isValidPublicKey");
  const utils = {
    getExtendedPublicKey,
    randomSecretKey,
    isValidSecretKey,
    isValidPublicKey,
    /** Converts an Edwards public key to a companion Montgomery public key. */
    toMontgomery(publicKey) {
      if (toMontgomery2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomery2(Point.fromBytes(publicKey));
    },
    toMontgomerySecret(secretKey) {
      if (toMontgomerySecret2 === void 0)
        throw new Error("Montgomery conversion is not supported for this curve");
      return toMontgomerySecret2(secretKey);
    }
  };
  Object.freeze(lengths);
  Object.freeze(utils);
  return Object.freeze({
    keygen: createKeygen(randomSecretKey, getPublicKey),
    getPublicKey,
    sign: sign2,
    verify,
    utils,
    Point,
    lengths
  });
}
__name(eddsa, "eddsa");

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/ed25519.js
var _1n5 = /* @__PURE__ */ BigInt(1);
var _2n3 = /* @__PURE__ */ BigInt(2);
var _5n2 = /* @__PURE__ */ BigInt(5);
var _8n3 = /* @__PURE__ */ BigInt(8);
var ed25519_CURVE_p = /* @__PURE__ */ BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffed");
var ed25519_CURVE = /* @__PURE__ */ (() => ({
  p: ed25519_CURVE_p,
  n: BigInt("0x1000000000000000000000000000000014def9dea2f79cd65812631a5cf5d3ed"),
  h: _8n3,
  a: BigInt("0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffec"),
  d: BigInt("0x52036cee2b6ffe738cc740797779e89800700a4d4141d8ab75eb4dca135978a3"),
  Gx: BigInt("0x216936d3cd6e53fec0a4e231fdd6dc5c692cc7609525a7b2c9562d608f25d51a"),
  Gy: BigInt("0x6666666666666666666666666666666666666666666666666666666666666658")
}))();
function ed25519_pow_2_252_3(x) {
  const _10n = BigInt(10), _20n = BigInt(20), _40n = BigInt(40), _80n = BigInt(80);
  const P = ed25519_CURVE_p;
  const x2 = x * x % P;
  const b2 = x2 * x % P;
  const b4 = pow2(b2, _2n3, P) * b2 % P;
  const b5 = pow2(b4, _1n5, P) * x % P;
  const b10 = pow2(b5, _5n2, P) * b5 % P;
  const b20 = pow2(b10, _10n, P) * b10 % P;
  const b40 = pow2(b20, _20n, P) * b20 % P;
  const b80 = pow2(b40, _40n, P) * b40 % P;
  const b160 = pow2(b80, _80n, P) * b80 % P;
  const b240 = pow2(b160, _80n, P) * b80 % P;
  const b250 = pow2(b240, _10n, P) * b10 % P;
  const pow_p_5_8 = pow2(b250, _2n3, P) * x % P;
  return { pow_p_5_8, b2 };
}
__name(ed25519_pow_2_252_3, "ed25519_pow_2_252_3");
function adjustScalarBytes(bytes) {
  bytes[0] &= 248;
  bytes[31] &= 127;
  bytes[31] |= 64;
  return bytes;
}
__name(adjustScalarBytes, "adjustScalarBytes");
var ED25519_SQRT_M1 = /* @__PURE__ */ BigInt("19681161376707505956807079304988542015446066515923890162744021073123829784752");
function uvRatio(u, v) {
  const P = ed25519_CURVE_p;
  const v3 = mod(v * v * v, P);
  const v7 = mod(v3 * v3 * v, P);
  const pow3 = ed25519_pow_2_252_3(u * v7).pow_p_5_8;
  let x = mod(u * v3 * pow3, P);
  const vx2 = mod(v * x * x, P);
  const root1 = x;
  const root2 = mod(x * ED25519_SQRT_M1, P);
  const useRoot1 = vx2 === u;
  const useRoot2 = vx2 === mod(-u, P);
  const noRoot = vx2 === mod(-u * ED25519_SQRT_M1, P);
  if (useRoot1)
    x = root1;
  if (useRoot2 || noRoot)
    x = root2;
  if (isNegativeLE(x, P))
    x = mod(-x, P);
  return { isValid: useRoot1 || useRoot2, value: x };
}
__name(uvRatio, "uvRatio");
var ed25519_Point = /* @__PURE__ */ edwards(ed25519_CURVE, { uvRatio });
var Fp = /* @__PURE__ */ (() => ed25519_Point.Fp)();
function toMontgomery(point) {
  const { y } = point;
  return Fp.toBytes(Fp.div(_1n5 + y, _1n5 - y));
}
__name(toMontgomery, "toMontgomery");
function toMontgomerySecret(secretKey) {
  const size = ed25519_Point.Fp.BYTES;
  abytes(secretKey, size);
  return adjustScalarBytes(sha512(secretKey.subarray(0, size))).subarray(0, size);
}
__name(toMontgomerySecret, "toMontgomerySecret");
function ed(opts) {
  return eddsa(ed25519_Point, sha512, Object.assign({ adjustScalarBytes, toMontgomery, toMontgomerySecret, zip215: true }, opts));
}
__name(ed, "ed");
var ed25519 = /* @__PURE__ */ ed({});

// ../../node_modules/.pnpm/@noble+hashes@2.4.0/node_modules/@noble/hashes/hmac.js
var _HMAC = class {
  static {
    __name(this, "_HMAC");
  }
  oHash;
  iHash;
  blockLen;
  outputLen;
  canXOF = false;
  finished = false;
  destroyed = false;
  constructor(hash, key) {
    ahash(hash);
    abytes(key, void 0, "key");
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function")
      throw new Error("expected Hash instance");
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    pad.set(key.length > blockLen ? hash.create().update(key).digest() : key);
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54;
    this.iHash.update(pad);
    this.oHash = hash.create();
    for (let i = 0; i < pad.length; i++)
      pad[i] ^= 54 ^ 92;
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
var hmac = /* @__PURE__ */ (() => {
  const hmac_ = /* @__PURE__ */ __name(((hash, key, message2) => new _HMAC(hash, key).update(message2).digest()), "hmac_");
  hmac_.create = (hash, key) => new _HMAC(hash, key);
  return hmac_;
})();

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/der.js
var _0n5 = /* @__PURE__ */ BigInt(0);
var DERErr = class extends Error {
  static {
    __name(this, "DERErr");
  }
  constructor(m2 = "") {
    super(m2);
  }
};
var _DER = {
  // asn.1 DER encoding utils
  Err: DERErr,
  // Basic building block is TLV (Tag-Length-Value)
  _tlv: {
    encode: /* @__PURE__ */ __name((tag, data) => {
      const { Err: E } = _DER;
      asafenumber(tag, "tag");
      if (tag < 0 || tag > 255)
        throw new E("tlv.encode: wrong tag");
      astring(data, "data");
      if (data.length & 1)
        throw new E("tlv.encode: unpadded data");
      const dataLen = data.length / 2;
      const len = numberToHexUnpadded(dataLen);
      if (len.length / 2 & 128)
        throw new E("tlv.encode: long form length too big");
      const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
      const t = numberToHexUnpadded(tag);
      return t + lenLen + len + data;
    }, "encode"),
    // v - value, l - left bytes (unparsed)
    decode(tag, data) {
      const { Err: E } = _DER;
      data = abytes2(data, void 0, "DER data");
      let pos = 0;
      if (tag < 0 || tag > 255)
        throw new E("tlv.decode: wrong tag");
      if (data.length < 2 || data[pos++] !== tag)
        throw new E("tlv.decode: wrong tlv");
      const first = data[pos++];
      const isLong = !!(first & 128);
      let length = 0;
      if (!isLong)
        length = first;
      else {
        const lenLen = first & 127;
        if (!lenLen)
          throw new E("tlv.decode(long): indefinite length not supported");
        if (lenLen > 4)
          throw new E("tlv.decode(long): byte length is too big");
        const lengthBytes = data.subarray(pos, pos + lenLen);
        if (lengthBytes.length !== lenLen)
          throw new E("tlv.decode: length bytes not complete");
        if (lengthBytes[0] === 0)
          throw new E("tlv.decode(long): zero leftmost byte");
        for (const b of lengthBytes)
          length = length << 8 | b;
        pos += lenLen;
        if (length < 128)
          throw new E("tlv.decode(long): not minimal encoding");
      }
      const v = data.subarray(pos, pos + length);
      if (v.length !== length)
        throw new E("tlv.decode: wrong value length");
      return { v, l: data.subarray(pos + length) };
    }
  },
  // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
  // since we always use positive integers here. It must always be empty:
  // - add zero byte if exists
  // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
  _int: {
    encode(num) {
      const { Err: E } = _DER;
      abignumber(num);
      if (num < _0n5)
        throw new E("integer: negative integers are not allowed");
      let hex3 = numberToHexUnpadded(num);
      if (Number.parseInt(hex3[0], 16) & 8)
        hex3 = "00" + hex3;
      if (hex3.length & 1)
        throw new E("unexpected DER parsing assertion: unpadded hex");
      return hex3;
    },
    decode(data) {
      const { Err: E } = _DER;
      if (data.length < 1)
        throw new E("invalid signature integer: empty");
      if (data[0] & 128)
        throw new E("invalid signature integer: negative");
      if (data.length > 1 && data[0] === 0 && !(data[1] & 128))
        throw new E("invalid signature integer: unnecessary leading zero");
      return bytesToNumberBE(data);
    }
  },
  toSig(bytes, maxScalarBytes) {
    const { Err: E, _int: int, _tlv: tlv } = _DER;
    if (maxScalarBytes !== void 0) {
      asafenumber(maxScalarBytes, "maxScalarBytes");
      if (maxScalarBytes < 1)
        throw new E("invalid signature: maxScalarBytes must be positive");
    }
    const data = abytes2(bytes, void 0, "signature");
    const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
    if (seqLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
    const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
    if (sLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes))
      throw new E("invalid signature: integer too large");
    return { r: int.decode(rBytes), s: int.decode(sBytes) };
  },
  hexFromSig(sig) {
    const { _tlv: tlv, _int: int } = _DER;
    validateObject(sig, { r: "bigint", s: "bigint" }, {}, "sig");
    const rs = tlv.encode(2, int.encode(sig.r));
    const ss = tlv.encode(2, int.encode(sig.s));
    const seq = rs + ss;
    return tlv.encode(48, seq);
  }
};
var DER = /* @__PURE__ */ (() => {
  Object.freeze(_DER._tlv);
  Object.freeze(_DER._int);
  return Object.freeze(_DER);
})();

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/abstract/weierstrass.js
var divNearest = /* @__PURE__ */ __name((num, den) => (num + (num >= 0 ? den : -den) / _2n4) / den, "divNearest");
function _splitEndoScalar(k, basis, n) {
  aInRange("scalar", k, _0n6, n);
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n6;
  const k2neg = k2 < _0n6;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n6;
  if (k1 < _0n6 || k1 >= MAX_NUM || k2 < _0n6 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed for k");
  }
  return { k1neg, k1, k2neg, k2 };
}
__name(_splitEndoScalar, "_splitEndoScalar");
function validateSigFormat(format) {
  if (!["compact", "recovered", "der"].includes(format))
    throw new Error('Signature format must be "compact", "recovered", or "der"');
  return format;
}
__name(validateSigFormat, "validateSigFormat");
function validateSigOpts(opts, def) {
  validateObject(opts);
  const optsn = {};
  for (let optName of Object.keys(def)) {
    optsn[optName] = opts[optName] === void 0 ? def[optName] : opts[optName];
  }
  abool(optsn.lowS, "lowS");
  abool(optsn.prehash, "prehash");
  if (optsn.format !== void 0)
    validateSigFormat(optsn.format);
  return optsn;
}
__name(validateSigOpts, "validateSigOpts");
var _0n6 = /* @__PURE__ */ BigInt(0);
var _1n6 = /* @__PURE__ */ BigInt(1);
var _2n4 = /* @__PURE__ */ BigInt(2);
var _3n2 = /* @__PURE__ */ BigInt(3);
var _4n4 = /* @__PURE__ */ BigInt(4);
function weierstrass(params, extraOpts = {}) {
  const validated = createCurveFields("weierstrass", params, extraOpts);
  const Fp2 = validated.Fp;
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
  const { endo: endoOpts, allowInfinityPoint, clearCofactor, isTorsionFree, fromBytes, toBytes: toBytes2 } = extraOpts;
  const randomBytes3 = extraOpts.randomBytes === void 0 ? randomBytes2 : extraOpts.randomBytes;
  if (endoOpts) {
    if (!Fp2.is0(CURVE.a) || typeof endoOpts.beta !== "bigint" || !Array.isArray(endoOpts.basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
  }
  const endo = endoOpts ? {
    beta: endoOpts.beta,
    basises: endoOpts.basises.map((basis) => [...basis])
  } : void 0;
  const lengths = getWLengths(Fp2, Fn);
  function assertCompressionIsSupported() {
    if (!Fp2.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  __name(assertCompressionIsSupported, "assertCompressionIsSupported");
  function pointToBytes(_c, point, isCompressed) {
    if (point.is0()) {
      if (!allowInfinityPoint)
        throw new Error("bad point: ZERO");
      return Uint8Array.of(0);
    }
    const { x, y } = point.toAffine();
    const bx = Fp2.toBytes(x);
    abool(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp2.isOdd(y);
      return concatBytes2(pprefix(hasEvenY), bx);
    } else {
      return concatBytes2(Uint8Array.of(4), bx, Fp2.toBytes(y));
    }
  }
  __name(pointToBytes, "pointToBytes");
  function pointFromBytes(bytes) {
    abytes2(bytes, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes.length;
    const head = bytes[0];
    const tail = bytes.subarray(1);
    if (allowInfinityPoint && length === 1 && head === 0)
      return { x: Fp2.ZERO, y: Fp2.ZERO };
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp2.fromBytes(tail);
      if (!Fp2.isValid(x))
        throw new Error("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp2.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new Error("bad point: is not on curve, sqrt error" + err);
      }
      assertCompressionIsSupported();
      const evenY = Fp2.isOdd(y);
      const evenH = (head & 1) === 1;
      if (evenH !== evenY)
        y = Fp2.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp2.BYTES;
      const x = Fp2.fromBytes(tail.subarray(0, L));
      const y = Fp2.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new Error("bad point: is not on curve");
      return { x, y };
    } else {
      throw new Error(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  __name(pointFromBytes, "pointFromBytes");
  const encodePoint = toBytes2 === void 0 ? pointToBytes : toBytes2;
  const decodePoint = fromBytes === void 0 ? pointFromBytes : fromBytes;
  const b3 = Fp2.mul(CURVE.b, _3n2);
  const mulA = Fp2.is0(CURVE.a) ? (_) => Fp2.ZERO : (x) => Fp2.mul(CURVE.a, x);
  function weierstrassEquation(x) {
    const x2 = Fp2.sqr(x);
    const x3 = Fp2.mul(x2, x);
    return Fp2.add(Fp2.add(x3, Fp2.mul(x, CURVE.a)), CURVE.b);
  }
  __name(weierstrassEquation, "weierstrassEquation");
  function isValidXY(x, y) {
    const left = Fp2.sqr(y);
    const right = weierstrassEquation(x);
    return Fp2.eql(left, right);
  }
  __name(isValidXY, "isValidXY");
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp2.mul(Fp2.pow(CURVE.a, _3n2), _4n4);
  const _27b2 = Fp2.mul(Fp2.sqr(CURVE.b), BigInt(27));
  if (Fp2.is0(Fp2.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp2.isValid(n) || banZero && Fp2.is0(n))
      throw new Error(`bad point coordinate ${title}`);
    return typeof n === "object" && n !== null ? Fp2.create(n) : n;
  }
  __name(acoord, "acoord");
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("Weierstrass Point expected");
  }
  __name(aprjpoint, "aprjpoint");
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  __name(splitEndoScalarN, "splitEndoScalarN");
  function pushWnafPair(points, scalars, p, k) {
    if (!Fn.isValid(k))
      throw new RangeError("invalid scalar: out of range");
    if (endo) {
      const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
      const psi = new Point(Fp2.mul(p.X, endo.beta), p.Y, p.Z);
      points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
      scalars.push(k1, k2);
    } else {
      points.push(p);
      scalars.push(k);
    }
  }
  __name(pushWnafPair, "pushWnafPair");
  const validityCache = /* @__PURE__ */ new WeakSet();
  class Point {
    static {
      __name(this, "Point");
    }
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp2.ONE);
    static ZERO = new Point(Fp2.ZERO, Fp2.ONE, Fp2.ZERO);
    static Fp = Fp2;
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
      if (!p || !Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp2.is0(x) && Fp2.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp2.ONE);
    }
    static fromBytes(bytes) {
      const P = Point.fromAffine(decodePoint(abytes2(bytes, void 0, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex3) {
      return Point.fromBytes(hexToBytes2(hex3));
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
      if (!isLazy)
        this.multiply(_3n2);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      const p = this;
      if (p.is0()) {
        if (allowInfinityPoint && Fp2.is0(p.X) && Fp2.eql(p.Y, Fp2.ONE) && Fp2.is0(p.Z))
          return;
        throw new Error("bad point: ZERO");
      }
      if (validityCache.has(p))
        return;
      const { x, y } = p.toAffine();
      if (!Fp2.isValid(x) || !Fp2.isValid(y))
        throw new Error("bad point: x or y not field elements");
      if (!isValidXY(x, y))
        throw new Error("bad point: equation left != right");
      if (!p.isTorsionFree())
        throw new Error("bad point: not in prime-order subgroup");
      validityCache.add(p);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp2.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp2.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp2.eql(Fp2.mul(X1, Z2), Fp2.mul(X2, Z1));
      const U2 = Fp2.eql(Fp2.mul(Y1, Z2), Fp2.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp2.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
      let t0 = Fp2.mul(X1, X1);
      let t1 = Fp2.mul(Y1, Y1);
      let t2 = Fp2.mul(Z1, Z1);
      let t3 = Fp2.mul(X1, Y1);
      t3 = Fp2.add(t3, t3);
      Z3 = Fp2.mul(X1, Z1);
      Z3 = Fp2.add(Z3, Z3);
      X3 = mulA(Z3);
      Y3 = Fp2.mul(b3, t2);
      Y3 = Fp2.add(X3, Y3);
      X3 = Fp2.sub(t1, Y3);
      Y3 = Fp2.add(t1, Y3);
      Y3 = Fp2.mul(X3, Y3);
      X3 = Fp2.mul(t3, X3);
      Z3 = Fp2.mul(b3, Z3);
      t2 = mulA(t2);
      t3 = Fp2.sub(t0, t2);
      t3 = mulA(t3);
      t3 = Fp2.add(t3, Z3);
      Z3 = Fp2.add(t0, t0);
      t0 = Fp2.add(Z3, t0);
      t0 = Fp2.add(t0, t2);
      t0 = Fp2.mul(t0, t3);
      Y3 = Fp2.add(Y3, t0);
      t2 = Fp2.mul(Y1, Z1);
      t2 = Fp2.add(t2, t2);
      t0 = Fp2.mul(t2, t3);
      X3 = Fp2.sub(X3, t0);
      Z3 = Fp2.mul(t2, t1);
      Z3 = Fp2.add(Z3, Z3);
      Z3 = Fp2.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    // Renes-Costello-Batina exception-free addition formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 1
    // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      let X3 = Fp2.ZERO, Y3 = Fp2.ZERO, Z3 = Fp2.ZERO;
      let t0 = Fp2.mul(X1, X2);
      let t1 = Fp2.mul(Y1, Y2);
      let t2 = Fp2.mul(Z1, Z2);
      let t3 = Fp2.add(X1, Y1);
      let t4 = Fp2.add(X2, Y2);
      t3 = Fp2.mul(t3, t4);
      t4 = Fp2.add(t0, t1);
      t3 = Fp2.sub(t3, t4);
      t4 = Fp2.add(X1, Z1);
      let t5 = Fp2.add(X2, Z2);
      t4 = Fp2.mul(t4, t5);
      t5 = Fp2.add(t0, t2);
      t4 = Fp2.sub(t4, t5);
      t5 = Fp2.add(Y1, Z1);
      X3 = Fp2.add(Y2, Z2);
      t5 = Fp2.mul(t5, X3);
      X3 = Fp2.add(t1, t2);
      t5 = Fp2.sub(t5, X3);
      Z3 = mulA(t4);
      X3 = Fp2.mul(b3, t2);
      Z3 = Fp2.add(X3, Z3);
      X3 = Fp2.sub(t1, Z3);
      Z3 = Fp2.add(t1, Z3);
      Y3 = Fp2.mul(X3, Z3);
      t1 = Fp2.add(t0, t0);
      t1 = Fp2.add(t1, t0);
      t2 = mulA(t2);
      t4 = Fp2.mul(b3, t4);
      t1 = Fp2.add(t1, t2);
      t2 = Fp2.sub(t0, t2);
      t2 = mulA(t2);
      t4 = Fp2.add(t4, t2);
      t0 = Fp2.mul(t1, t4);
      Y3 = Fp2.add(Y3, t0);
      t0 = Fp2.mul(t5, t4);
      X3 = Fp2.mul(t3, X3);
      X3 = Fp2.sub(X3, t0);
      t0 = Fp2.mul(t3, t1);
      Z3 = Fp2.mul(t5, Z3);
      Z3 = Fp2.add(Z3, t0);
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
      if (!Fn.isValidNot0(scalar))
        throw new RangeError("invalid scalar: out of range");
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
      if (!Fn.isValid(sc))
        throw new RangeError("invalid scalar: out of range");
      if (sc === _0n6 || p.is0())
        return Point.ZERO;
      if (sc === _1n6)
        return p;
      if (wnaf.hasWindowSize(this))
        return wnaf.mulUnsafe(p, sc, normalize);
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
      if (iz != null && !Fp2.isValid(iz))
        throw new RangeError('"invertedZ" expected valid field element');
      const { X, Y, Z } = p;
      if (Fp2.eql(Z, Fp2.ONE))
        return { x: X, y: Y };
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp2.ONE : Fp2.inv(Z);
      const x = Fp2.mul(X, iz);
      const y = Fp2.mul(Y, iz);
      const zz = Fp2.mul(Z, iz);
      if (is0)
        return { x: Fp2.ZERO, y: Fp2.ZERO };
      if (!Fp2.eql(zz, Fp2.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    /**
     * Checks whether Point is free of torsion elements (is in prime subgroup).
     * Always torsion-free for cofactor=1 curves.
     */
    isTorsionFree() {
      if (cofactor === _1n6)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      if (cofactor === _1n6)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return this.multiplyUnsafe(cofactor);
    }
    isSmallOrder() {
      if (cofactor === _1n6)
        return this.is0();
      return this.clearCofactor().is0();
    }
    toBytes(isCompressed = true) {
      abool(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex2(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = /* @__PURE__ */ __name((points) => normalizeZ(Point, points), "normalize");
  const wnaf = new ScalarMultiplier(Point, randomBytes3);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
__name(weierstrass, "weierstrass");
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
__name(pprefix, "pprefix");
function getWLengths(Fp2, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp2.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp2.BYTES,
    publicKeyHasPrefix: true,
    // Raw compact `(r || s)` signature width; DER and recovered signatures use
    // different lengths outside this helper.
    signature: 2 * Fn.BYTES
  };
}
__name(getWLengths, "getWLengths");
function ecdh(Point, ecdhOpts = {}) {
  validatePointCons(Point);
  const { Fn } = Point;
  const randomBytes_ = ecdhOpts.randomBytes === void 0 ? randomBytes2 : ecdhOpts.randomBytes;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), {
    seed: Math.max(getMinHashLength(Fn.ORDER), 16)
  });
  function isValidSecretKey(secretKey) {
    try {
      const num = Fn.fromBytes(secretKey);
      return Fn.isValidNot0(num);
    } catch (error) {
      return false;
    }
  }
  __name(isValidSecretKey, "isValidSecretKey");
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !Point.fromBytes(publicKey).is0();
    } catch (error) {
      return false;
    }
  }
  __name(isValidPublicKey, "isValidPublicKey");
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
    return mapHashToField(abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  __name(randomSecretKey, "randomSecretKey");
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
  }
  __name(getPublicKey, "getPublicKey");
  function isProbPub(item) {
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    const allowedLengths = Fn._lengths;
    if (!isBytes2(item))
      return void 0;
    const l = abytes2(item, void 0, "key").length;
    const isPub = l === publicKey || l === publicKeyUncompressed;
    const isSec = l === secretKey || !!allowedLengths?.includes(l);
    if (isPub && isSec)
      return void 0;
    return isPub;
  }
  __name(isProbPub, "isProbPub");
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = Fn.fromBytes(secretKeyA);
    const b = Point.fromBytes(publicKeyB);
    if (b.is0())
      throw new Error("invalid public key: point at infinity");
    return b.multiply(s).toBytes(isCompressed);
  }
  __name(getSharedSecret, "getSharedSecret");
  const utils = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey
  };
  const keygen = createKeygen(randomSecretKey, getPublicKey);
  Object.freeze(utils);
  Object.freeze(lengths);
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
}
__name(ecdh, "ecdh");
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
  const randomBytes3 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const hmac2 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
  const { Fp: Fp2, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const blindLength = getMinHashLength(CURVE_ORDER);
  const csprng = probeRandomBytes(randomBytes3, blindLength);
  const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
  const defaultSigOpts = {
    prehash: true,
    lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
    format: "compact",
    extraEntropy: false
  };
  const hasLargeRecoveryLifts = CURVE_ORDER * _2n4 + _1n6 < Fp2.ORDER;
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n6;
    return number > HALF;
  }
  __name(isBiggerThanHalfOrder, "isBiggerThanHalfOrder");
  function validateRS(title, num) {
    if (!Fn.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  __name(validateRS, "validateRS");
  function assertFieldSignIsSupported() {
    if (!Fp2.isOdd)
      throw new Error("Field doesn't support isOdd");
  }
  __name(assertFieldSignIsSupported, "assertFieldSignIsSupported");
  function getRecoveryBit(x, y, r) {
    assertFieldSignIsSupported();
    return (x === r ? 0 : 2) | Number(Fp2.isOdd(y));
  }
  __name(getRecoveryBit, "getRecoveryBit");
  function assertRecoverableCurve() {
    if (hasLargeRecoveryLifts)
      throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
  }
  __name(assertRecoverableCurve, "assertRecoverableCurve");
  function validateSigLength(bytes, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
    return abytes2(bytes, sizer);
  }
  __name(validateSigLength, "validateSigLength");
  class Signature {
    static {
      __name(this, "Signature");
    }
    r;
    s;
    recovery;
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null) {
        assertRecoverableCurve();
        if (![0, 1, 2, 3].includes(recovery))
          throw new Error("invalid recovery id");
        this.recovery = recovery;
      }
      Object.freeze(this);
    }
    static fromBytes(bytes, format = defaultSigOpts.format) {
      validateSigLength(bytes, format);
      let recid;
      if (format === "der") {
        if (bytes.length > 2 * Fn.BYTES + 16)
          throw new DER.Err("invalid signature: DER signature too long");
        const { r: r2, s: s2 } = DER.toSig(abytes2(bytes), Fn.BYTES + 1);
        return new Signature(r2, s2);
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
    static fromHex(hex3, format) {
      return this.fromBytes(hexToBytes2(hex3), format);
    }
    assertRecovery() {
      const { recovery } = this;
      if (recovery == null)
        throw new Error("invalid recovery id: must be present");
      return recovery;
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    // Unlike the top-level helper below, this method expects a digest that has
    // already been hashed to the curve's message representative.
    recoverPublicKey(messageHash) {
      const { r, s } = this;
      const recovery = this.assertRecovery();
      const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
      if (!Fp2.isValid(radj))
        throw new Error("invalid recovery id: sig.r+curve.n != R.x");
      const x = Fp2.toBytes(radj);
      const R = Point.fromBytes(concatBytes2(pprefix((recovery & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(abytes2(messageHash, void 0, "msgHash"));
      const u1 = Fn.create(-h * ir);
      const u2 = Fn.create(s * ir);
      const Q = Point.BASE.mulAddUnsafe(u1, R, u2);
      if (Q.is0())
        throw new Error("invalid recovery: point at infinify");
      Q.assertValidity();
      return Q;
    }
    // Signatures should be low-s, to prevent malleability.
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format = defaultSigOpts.format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes2(DER.hexFromSig(this));
      const { r, s } = this;
      const rb = Fn.toBytes(r);
      const sb = Fn.toBytes(s);
      if (format === "recovered") {
        assertRecoverableCurve();
        return concatBytes2(Uint8Array.of(this.assertRecovery()), rb, sb);
      }
      return concatBytes2(rb, sb);
    }
    toHex(format) {
      return bytesToHex2(this.toBytes(format));
    }
  }
  Object.freeze(Signature.prototype);
  Object.freeze(Signature);
  const bits2int = opts.bits2int === void 0 ? /* @__PURE__ */ __name(function bits2int_def(bytes) {
    if (bytes.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE(bytes);
    const delta = bytes.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  }, "bits2int_def") : opts.bits2int;
  const bits2int_modN = opts.bits2int_modN === void 0 ? /* @__PURE__ */ __name(function bits2int_modN_def(bytes) {
    return Fn.create(bits2int(bytes));
  }, "bits2int_modN_def") : opts.bits2int_modN;
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num) {
    aInRange("num < 2^" + fnBits, num, _0n6, ORDER_MASK);
    return Fn.toBytes(num);
  }
  __name(int2octets, "int2octets");
  function validateMsgAndHash(message2, prehash) {
    abytes2(message2, void 0, "message");
    return prehash ? abytes2(hash_(message2), void 0, "prehashed message") : message2;
  }
  __name(validateMsgAndHash, "validateMsgAndHash");
  function prepSig(message2, secretKey, opts2) {
    const { lowS, prehash, extraEntropy } = validateSigOpts(opts2, defaultSigOpts);
    message2 = validateMsgAndHash(message2, prehash);
    const h1int = bits2int_modN(message2);
    const d = Fn.fromBytes(secretKey);
    if (!Fn.isValidNot0(d))
      throw new Error("invalid private key");
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy != null && extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes3(lengths.secretKey) : extraEntropy;
      seedArgs.push(abytes2(e, void 0, "extraEntropy"));
    }
    const seed = concatBytes2(...seedArgs);
    const m2 = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n6)
        return;
      let s;
      if (csprng !== void 0) {
        const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
        const ibk = Fn.inv(Fn.mul(b, k));
        const bm = Fn.mul(b, m2);
        const bd = Fn.mul(b, d);
        s = Fn.create(ibk * Fn.create(bm + bd * r));
      } else {
        const ik = invertCt(k, CURVE_ORDER);
        s = Fn.create(ik * Fn.create(m2 + r * d));
      }
      if (s === _0n6)
        return;
      let recovery = getRecoveryBit(q.x, q.y, r);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
    }
    __name(k2sig, "k2sig");
    return { seed, k2sig };
  }
  __name(prepSig, "prepSig");
  function sign2(message2, secretKey, opts2 = {}) {
    const { seed, k2sig } = prepSig(message2, secretKey, opts2);
    const drbg = createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig.toBytes(opts2.format);
  }
  __name(sign2, "sign");
  function verify(signature, message2, publicKey, opts2 = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts2, defaultSigOpts);
    publicKey = abytes2(publicKey, void 0, "publicKey");
    message2 = validateMsgAndHash(message2, prehash);
    if (!isBytes2(signature)) {
      const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
      throw new Error("verify expects Uint8Array signature" + end);
    }
    validateSigLength(signature, format);
    try {
      const sig = Signature.fromBytes(signature, format);
      const P = Point.fromBytes(publicKey);
      if (P.is0())
        return false;
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message2);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u2 = Fn.create(r * is);
      const R = Point.BASE.mulAddUnsafe(u1, P, u2);
      if (R.is0())
        return false;
      const q = R.toAffine();
      const v = Fn.create(q.x);
      if (v !== r)
        return false;
      if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r))
        return false;
      return true;
    } catch (e) {
      return false;
    }
  }
  __name(verify, "verify");
  function recoverPublicKey(signature, message2, opts2 = {}) {
    const { prehash } = validateSigOpts(opts2, defaultSigOpts);
    message2 = validateMsgAndHash(message2, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message2).toBytes();
  }
  __name(recoverPublicKey, "recoverPublicKey");
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils,
    lengths,
    Point,
    sign: sign2,
    verify,
    recoverPublicKey,
    Signature,
    hash: hash_
  });
}
__name(ecdsa, "ecdsa");

// ../../node_modules/.pnpm/@noble+curves@2.4.0/node_modules/@noble/curves/nist.js
var p256_CURVE = /* @__PURE__ */ (() => ({
  p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
  n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
  h: BigInt(1),
  a: BigInt("0xffffffff00000001000000000000000000000000fffffffffffffffffffffffc"),
  b: BigInt("0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b"),
  Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
  Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
}))();
var p256_Point = /* @__PURE__ */ weierstrass(p256_CURVE);
var p256 = /* @__PURE__ */ ecdsa(p256_Point, sha256);

// ../../node_modules/.pnpm/@statewalker+webrun-biscuit@0.3.1/node_modules/@statewalker/webrun-biscuit/dist/index.js
var ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
var REVERSE = new Map([...ALPHABET].map((c2, i) => [c2, i]));
REVERSE.set("+", 62);
REVERSE.set("/", 63);
function toBase642(bytes) {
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
__name(toBase642, "toBase64");
function fromBase642(text3) {
  const s = text3.trim().replace(/=+$/, "");
  const out = new Uint8Array(Math.floor(s.length * 3 / 4));
  let o = 0;
  let acc = 0;
  let bits = 0;
  for (const c2 of s) {
    const v = REVERSE.get(c2);
    if (v === void 0) throw new Error(`invalid base64 character ${JSON.stringify(c2)}`);
    acc = acc << 6 | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = acc >> bits & 255;
    }
  }
  return out.subarray(0, o);
}
__name(fromBase642, "fromBase64");
var SignatureError = class extends Error {
  static {
    __name(this, "SignatureError");
  }
};
var ALG_ED25519 = 0;
var ALG_SECP256R1 = 1;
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
__name(concat, "concat");
var ascii = /* @__PURE__ */ __name((s) => Uint8Array.from(s, (c2) => c2.charCodeAt(0)), "ascii");
var bytesEqual = /* @__PURE__ */ __name((a, b) => a.length === b.length && a.every((x, i) => x === b[i]), "bytesEqual");
function le32(n) {
  const b = /* @__PURE__ */ new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, n, true);
  return b;
}
__name(le32, "le32");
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
__name(verifySignature, "verifySignature");
function publicKeyFromSecret(secret, algorithm) {
  if (algorithm === ALG_ED25519) return ed25519.getPublicKey(secret);
  if (algorithm === ALG_SECP256R1) return p256.getPublicKey(secret, true);
  throw new SignatureError(`unknown algorithm ${algorithm}`);
}
__name(publicKeyFromSecret, "publicKeyFromSecret");
function blockPayloadV0(data, nextKey, externalSig) {
  return concat(data, externalSig ?? /* @__PURE__ */ new Uint8Array(0), le32(nextKey.algorithm), nextKey.key);
}
__name(blockPayloadV0, "blockPayloadV0");
function authorityPayloadV1(data, nextKey, version) {
  return concat(ascii("\0BLOCK\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0ALGORITHM\0"), le32(nextKey.algorithm), ascii("\0NEXTKEY\0"), nextKey.key);
}
__name(authorityPayloadV1, "authorityPayloadV1");
function blockPayloadV1(data, nextKey, externalSig, previousSignature, version) {
  return concat(ascii("\0BLOCK\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0ALGORITHM\0"), le32(nextKey.algorithm), ascii("\0NEXTKEY\0"), nextKey.key, ascii("\0PREVSIG\0"), previousSignature, ...externalSig ? [ascii("\0EXTERNALSIG\0"), externalSig] : []);
}
__name(blockPayloadV1, "blockPayloadV1");
function externalPayloadV1(data, previousSignature, version) {
  return concat(ascii("\0EXTERNAL\0\0VERSION\0"), le32(version), ascii("\0PAYLOAD\0"), data, ascii("\0PREVSIG\0"), previousSignature);
}
__name(externalPayloadV1, "externalPayloadV1");
function sealPayloadV0(block) {
  return concat(block.block, le32(block.nextKey.algorithm), block.nextKey.key, block.signature);
}
__name(sealPayloadV0, "sealPayloadV0");
function sign(payload, secret, algorithm) {
  if (algorithm === ALG_ED25519) return ed25519.sign(payload, secret);
  if (algorithm === ALG_SECP256R1) return p256.sign(payload, secret, {
    format: "der",
    prehash: true
  });
  throw new SignatureError(`unknown algorithm ${algorithm}`);
}
__name(sign, "sign");
function generateKeypair(algorithm = 0) {
  const secretKey = algorithm === ALG_ED25519 ? ed25519.utils.randomSecretKey() : p256.utils.randomSecretKey();
  return {
    secretKey,
    publicKey: publicKeyFromSecret(secretKey, algorithm)
  };
}
__name(generateKeypair, "generateKeypair");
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
__name(chainChecks, "chainChecks");
function verifyToken(token, rootPublicKey, rootAlgorithm = 0) {
  const { checks, proof } = chainChecks(token, rootPublicKey, rootAlgorithm);
  for (const check of checks) if (!verifySignature(check.key, check.payload, check.signature)) throw new SignatureError(check.error);
  if (proof && !bytesEqual(publicKeyFromSecret(proof.secret, proof.key.algorithm), proof.key.key)) throw new SignatureError("the last public key does not match the private key");
}
__name(verifyToken, "verifyToken");
async function verifyTokenAsync(token, rootPublicKey, rootAlgorithm = 0) {
  const { checks, proof } = chainChecks(token, rootPublicKey, rootAlgorithm);
  const [verdicts, derived] = await Promise.all([Promise.all(checks.map((c2) => verifySignatureAsync(c2.key, c2.payload, c2.signature))), proof ? publicKeyFromSecretAsync(proof.secret, proof.key.algorithm) : void 0]);
  verdicts.forEach((ok, i) => {
    if (!ok) throw new SignatureError(checks[i].error);
  });
  if (proof && !bytesEqual(derived, proof.key.key)) throw new SignatureError("the last public key does not match the private key");
}
__name(verifyTokenAsync, "verifyTokenAsync");
var subtle = globalThis.crypto?.subtle;
var PKCS8_ED25519 = Uint8Array.from([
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
var ed25519Native;
function nativeEd25519() {
  ed25519Native ??= (async () => {
    if (!subtle) return false;
    try {
      const secret = (/* @__PURE__ */ new Uint8Array(32)).fill(7);
      const message2 = ascii("webrun-biscuit");
      const signature = ed25519.sign(message2, secret);
      const key = await subtle.importKey("raw", ed25519.getPublicKey(secret), { name: "Ed25519" }, false, ["verify"]);
      const forged = signature.slice();
      forged[0] ^= 1;
      return await subtle.verify("Ed25519", key, signature, message2) && !await subtle.verify("Ed25519", key, forged, message2);
    } catch {
      return false;
    }
  })();
  return ed25519Native;
}
__name(nativeEd25519, "nativeEd25519");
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
__name(verifySignatureAsync, "verifySignatureAsync");
async function publicKeyFromSecretAsync(secret, algorithm) {
  if (algorithm !== ALG_ED25519 || secret.length !== 32 || !subtle || !await nativeEd25519()) return publicKeyFromSecret(secret, algorithm);
  try {
    const pkcs8 = new Uint8Array(PKCS8_ED25519.length + 32);
    pkcs8.set(PKCS8_ED25519);
    pkcs8.set(secret, PKCS8_ED25519.length);
    const key = await subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, true, ["sign"]);
    const { x } = await subtle.exportKey("jwk", key);
    if (x === void 0) return publicKeyFromSecret(secret, algorithm);
    return fromBase642(x);
  } catch {
    return publicKeyFromSecret(secret, algorithm);
  }
}
__name(publicKeyFromSecretAsync, "publicKeyFromSecretAsync");
function revocationIds(token) {
  return [token.authority, ...token.blocks].map((b) => b.signature);
}
__name(revocationIds, "revocationIds");
var AUTHORIZER = 4294967295;
var hex$2 = /* @__PURE__ */ __name((b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), "hex$2");
function termKey(t) {
  switch (t.t) {
    case "var":
      return `v${t.v}`;
    case "int":
      return `i${t.v}`;
    case "str":
      return `s${t.v.length}:${t.v}`;
    case "date":
      return `d${t.v}`;
    case "bytes":
      return `b${hex$2(t.v)}`;
    case "bool":
      return t.v ? "T" : "F";
    case "null":
      return "N";
    case "set":
      return `S[${t.v.map(termKey).sort().join(",")}]`;
    case "array":
      return `A[${t.v.map(termKey).join(",")}]`;
    case "map":
      return `M[${t.v.map(([k, v]) => `${mapKeyKey(k)}=>${termKey(v)}`).sort().join(",")}]`;
  }
}
__name(termKey, "termKey");
var mapKeyKey = /* @__PURE__ */ __name((k) => k.t === "int" ? `i${k.v}` : `s${k.v.length}:${k.v}`, "mapKeyKey");
var termEq = /* @__PURE__ */ __name((a, b) => termKey(a) === termKey(b), "termEq");
function normalizeSet(items) {
  const seen = /* @__PURE__ */ new Map();
  for (const i of items) seen.set(termKey(i), i);
  return [...seen.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map((e) => e[1]);
}
__name(normalizeSet, "normalizeSet");
var factKey = /* @__PURE__ */ __name((f) => `${f.predicate.name}/${f.predicate.terms.length}(${f.predicate.terms.map(termKey).join(",")})`, "factKey");
var Origin = class Origin2 {
  static {
    __name(this, "Origin");
  }
  ids;
  constructor(ids = []) {
    this.ids = ids;
  }
  static of(...ids) {
    return new Origin2([...new Set(ids)].sort((a, b) => a - b));
  }
  union(other) {
    return Origin2.of(...this.ids, ...other.ids);
  }
  with(id2) {
    return Origin2.of(...this.ids, id2);
  }
  get key() {
    return this.ids.join(",");
  }
};
var TrustedOrigins = class TrustedOrigins2 {
  static {
    __name(this, "TrustedOrigins");
  }
  set;
  constructor(ids) {
    this.set = new Set(ids);
  }
  static default() {
    return new TrustedOrigins2([AUTHORIZER, 0]);
  }
  /** the trusted set is a superset of the fact's origin */
  contains(origin) {
    for (const id2 of origin.ids) if (!this.set.has(id2)) return false;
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
    const ids2 = new Set(defaults.ids());
    ids2.add(currentBlock);
    ids2.add(AUTHORIZER);
    return new TrustedOrigins(ids2);
  }
  const ids = /* @__PURE__ */ new Set([AUTHORIZER, currentBlock]);
  for (const scope of ruleScopes) if (scope.kind === "authority") ids.add(0);
  else if (scope.kind === "previous") {
    if (currentBlock !== 4294967295) for (let i = 0; i <= currentBlock; i++) ids.add(i);
  } else for (const id2 of publicKeyToBlockIds.get(scope.key) ?? []) ids.add(id2);
  return new TrustedOrigins(ids);
}
__name(trustedOriginsFromScopes, "trustedOriginsFromScopes");
var ExecutionError = class extends Error {
  static {
    __name(this, "ExecutionError");
  }
  kind;
  constructor(kind, message2) {
    super(message2 ?? kind);
    this.kind = kind;
  }
};
var U = {
  Negate: 0,
  Parens: 1,
  Length: 2,
  TypeOf: 3,
  Ffi: 4
};
var B = {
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
var BinaryOp = B;
var UnaryOp = U;
var I64_MIN$1 = -(2n ** 63n);
var I64_MAX$1 = 2n ** 63n - 1n;
function checkedI64(v) {
  if (v < I64_MIN$1 || v > I64_MAX$1) throw new ExecutionError("Overflow");
  return {
    t: "int",
    v
  };
}
__name(checkedI64, "checkedI64");
var utf8len = /* @__PURE__ */ __name((s) => new TextEncoder().encode(s).length, "utf8len");
function typeName2(t) {
  switch (t.t) {
    case "int":
      return "integer";
    case "str":
      return "string";
    case "date":
      return "date";
    case "bytes":
      return "bytes";
    case "bool":
      return "bool";
    case "set":
      return "set";
    case "null":
      return "null";
    case "array":
      return "array";
    case "map":
      return "map";
    default:
      throw new ExecutionError("InvalidType");
  }
}
__name(typeName2, "typeName");
function unary(op, ffi, v, externs) {
  switch (op) {
    case U.Negate:
      if (v.t !== "bool") throw new ExecutionError("InvalidType");
      return {
        t: "bool",
        v: !v.v
      };
    case U.Parens:
      return v;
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
    case U.TypeOf:
      return {
        t: "str",
        v: typeName2(v)
      };
    case U.Ffi: {
      const f = externs.get(ffi);
      if (!f) throw new ExecutionError("UndefinedExtern", ffi);
      return f(v);
    }
    default:
      throw new ExecutionError("InvalidType");
  }
}
__name(unary, "unary");
function setContains(set, value) {
  const k = termKey(value);
  return set.some((t) => termKey(t) === k);
}
__name(setContains, "setContains");
function binary(op, ffi, l, r, externs) {
  const bool = /* @__PURE__ */ __name((v) => ({
    t: "bool",
    v
  }), "bool");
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
    case B.HeterogeneousEqual:
      return bool(l.t === r.t && termEq(l, r));
    case B.HeterogeneousNotEqual:
      return bool(!(l.t === r.t && termEq(l, r)));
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
    default:
      throw new ExecutionError("InvalidType");
  }
}
__name(binary, "binary");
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
__name(evaluateExpression, "evaluateExpression");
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
__name(evaluateWithClosure, "evaluateWithClosure");
var DEFAULT_LIMITS = {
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
__name(matchPredicate, "matchPredicate");
function variablesOf(rule) {
  const out = /* @__PURE__ */ new Set();
  for (const p of rule.body) for (const t of p.terms) if (t.t === "var") out.add(t.v);
  return out;
}
__name(variablesOf, "variablesOf");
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
__name(combine, "combine");
var World = class {
  static {
    __name(this, "World");
  }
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
  tick = /* @__PURE__ */ __name(() => {
    if ((++this.steps & 1023) === 0 && Date.now() >= this.deadline) throw new ExecutionError("Timeout");
  }, "tick");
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
        const list2 = index.get(key);
        if (list2) list2.push([bucket.origin, f]);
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
    for (; ; ) {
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
var ParseError = class extends Error {
  static {
    __name(this, "ParseError");
  }
};
var I64_MIN = -(2n ** 63n);
var I64_MAX = 2n ** 63n - 1n;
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
__name(paramTerm, "paramTerm");
var PARAMETER = /^\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/;
var NAME_CHAR = /[A-Za-z0-9_:]/;
var Parser = class {
  static {
    __name(this, "Parser");
  }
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
    for (const [name, id2] of this.vars) out.set(id2, name);
    return out;
  }
  varId(name) {
    let id2 = this.vars.get(name);
    if (id2 === void 0) {
      id2 = this.vars.size + 1;
      this.vars.set(name, id2);
    }
    return id2;
  }
  ws() {
    for (; ; ) {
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
    this.expect('"');
    let out = "";
    for (; ; ) {
      if (this.i >= this.src.length) throw new ParseError("unterminated string");
      const c2 = this.src[this.i++];
      if (c2 === '"') return out;
      if (c2 !== "\\") {
        out += c2;
        continue;
      }
      const e = this.src[this.i++];
      if (e === "n") out += "\n";
      else if (e === "t") out += "	";
      else if (e === "r") out += "\r";
      else if (e === "0") out += "\0";
      else if (e === '"') out += '"';
      else if (e === "\\") out += "\\";
      else if (e === "u") {
        const m2 = /^\{([0-9a-fA-F]+)\}/.exec(this.src.slice(this.i));
        if (m2) {
          out += String.fromCodePoint(parseInt(m2[1], 16));
          this.i += m2[0].length;
        } else {
          out += String.fromCharCode(parseInt(this.src.substr(this.i, 4), 16));
          this.i += 4;
        }
      } else out += e;
    }
  }
  tryDate() {
    this.ws();
    const m2 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})/.exec(this.src.slice(this.i));
    if (!m2) return null;
    const ms = Date.parse(m2[0]);
    if (Number.isNaN(ms)) throw new ParseError(`invalid date ${m2[0]}`);
    this.i += m2[0].length;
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
    if (this.peek('"')) return {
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
    const m2 = /^-?\d+/.exec(this.src.slice(this.i));
    if (m2) {
      this.i += m2[0].length;
      return {
        t: "int",
        v: BigInt(m2[0])
      };
    }
    throw new ParseError(`unexpected term at offset ${this.i}: ${this.src.slice(this.i, this.i + 20)}`);
  }
  parameter() {
    const m2 = PARAMETER.exec(this.src.slice(this.i));
    if (!m2 || m2[1] === "true" || m2[1] === "false" || m2[1] === "null") return null;
    const name = m2[1];
    if (!Object.hasOwn(this.params, name)) throw new ParseError(`unbound parameter {${name}}`);
    this.i += m2[0].length;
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
      const entries2 = [[this.asMapKey(first), this.term(allowVariables)]];
      while (this.eat(",")) {
        if (this.peek("}")) break;
        const k = this.asMapKey(this.term(allowVariables));
        this.expect(":");
        entries2.push([k, this.term(allowVariables)]);
      }
      this.expect("}");
      return {
        t: "map",
        v: entries2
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
    for (; ; ) if (this.peekSign("+")) {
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
    for (; ; ) if (this.peek("*")) {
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
      else throw new ParseError('expected "if" or "all" after "check"');
      return {
        k: "check",
        check: {
          queries: this.queries(),
          kind
        }
      };
    }
    if (this.keyword("reject")) {
      if (!this.keyword("if")) throw new ParseError('expected "if" after "reject"');
      return {
        k: "check",
        check: {
          queries: this.queries(),
          kind: "reject"
        }
      };
    }
    if (this.keyword("allow")) {
      if (!this.keyword("if")) throw new ParseError('expected "if" after "allow"');
      return {
        k: "policy",
        kind: "allow",
        queries: this.queries()
      };
    }
    if (this.keyword("deny")) {
      if (!this.keyword("if")) throw new ParseError('expected "if" after "deny"');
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
var hex$1 = /* @__PURE__ */ __name((b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), "hex$1");
var referenceQuote = /* @__PURE__ */ __name((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`, "referenceQuote");
var DISPLAY_UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;
var NAMED_ESCAPES = {
  "\n": "\\n",
  "\r": "\\r",
  "	": "\\t",
  "\0": "\\0"
};
var displayQuote = /* @__PURE__ */ __name((v) => referenceQuote(v).replace(DISPLAY_UNSAFE, (c2) => NAMED_ESCAPES[c2] ?? `\\u{${(c2.codePointAt(0) ?? 0).toString(16)}}`), "displayQuote");
var quote = referenceQuote;
function printTerm(t, varName) {
  switch (t.t) {
    case "var":
      return `$${varName(t.v)}`;
    case "int":
      return t.v.toString();
    case "str":
      return quote(t.v);
    case "date":
      return (/* @__PURE__ */ new Date(Number(t.v) * 1e3)).toISOString().replace(".000Z", "Z");
    case "bytes":
      return `hex:${hex$1(t.v)}`;
    case "bool":
      return t.v ? "true" : "false";
    case "null":
      return "null";
    case "set":
      return t.v.length === 0 ? "{,}" : `{${t.v.map((x) => printTerm(x, varName)).join(", ")}}`;
    case "array":
      return `[${t.v.map((x) => printTerm(x, varName)).join(", ")}]`;
    case "map":
      return t.v.length === 0 ? "{}" : `{${t.v.map(([k, v]) => `${k.t === "int" ? k.v : quote(k.v)}: ${printTerm(v, varName)}`).join(", ")}}`;
  }
}
__name(printTerm, "printTerm");
var printPredicate = /* @__PURE__ */ __name((p, varName) => `${p.name}(${p.terms.map((t) => printTerm(t, varName)).join(", ")})`, "printPredicate");
var UNARY = {
  [UnaryOp.Negate]: (a) => `!${a}`,
  [UnaryOp.Parens]: (a) => `(${a})`,
  [UnaryOp.Length]: (a) => `${a}.length()`,
  [UnaryOp.TypeOf]: (a) => `${a}.type()`
};
var BINARY = {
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
__name(printExpression, "printExpression");
function printScopes(scopes) {
  if (scopes.length === 0) return "";
  return ` trusting ${scopes.map((s) => s.kind === "authority" ? "authority" : s.kind === "previous" ? "previous" : s.key).join(", ")}`;
}
__name(printScopes, "printScopes");
function printQuery(r, varName) {
  return [...r.body.map((p) => printPredicate(p, varName)), ...r.expressions.map((e) => printExpression(e, varName))].join(", ") + printScopes(r.scopes);
}
__name(printQuery, "printQuery");
function printCheck(c2, varName) {
  return (c2.kind === "all" ? "check all " : c2.kind === "reject" ? "reject if " : "check if ") + c2.queries.map((q) => printQuery(q, varName)).join(" or ");
}
__name(printCheck, "printCheck");
function printPolicy(kind, queries, varName) {
  return `${kind} if ` + queries.map((q) => printQuery(q, varName)).join(" or ");
}
__name(printPolicy, "printPolicy");
function printRule(r, varName) {
  const parts = [...r.body.map((p) => printPredicate(p, varName)), ...r.expressions.map((e) => printExpression(e, varName))];
  return `${printPredicate(r.head, varName)} <- ${parts.join(", ")}` + printScopes(r.scopes);
}
__name(printRule, "printRule");
function printBlock(block) {
  const varName = /* @__PURE__ */ __name((id2) => block.varNames?.get(id2) ?? String(id2), "varName");
  const lines = [];
  quote = displayQuote;
  try {
    if (block.scopes.length > 0) lines.push(`${printScopes(block.scopes).trim()};`);
    for (const f of block.facts) lines.push(`${printPredicate(f.predicate, varName)};`);
    for (const r of block.rules) lines.push(`${printRule(r, varName)};`);
    for (const c2 of block.checks) lines.push(`${printCheck(c2, varName)};`);
  } finally {
    quote = referenceQuote;
  }
  return lines.join("\n");
}
__name(printBlock, "printBlock");
var ProtoError = class extends Error {
  static {
    __name(this, "ProtoError");
  }
};
var utf8 = new TextDecoder("utf-8", { fatal: true });
var utf8enc = new TextEncoder();
var Reader = class Reader2 {
  static {
    __name(this, "Reader");
  }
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
    return new Reader2(b, 0, b.length);
  }
};
function readFields(r, handler) {
  while (!r.done) {
    const tag = r.varintNum();
    const field2 = tag >> 3;
    const wire = tag & 7;
    if (field2 === 0) throw new ProtoError("invalid field number 0");
    handler(field2, wire, r);
  }
}
__name(readFields, "readFields");
function expect(wire, want, field2) {
  if (wire !== want) throw new ProtoError(`wrong wire type ${wire} for field ${field2}`);
}
__name(expect, "expect");
function required(v, name) {
  if (v === void 0) throw new ProtoError(`missing required field ${name}`);
  return v;
}
__name(required, "required");
var Writer = class Writer2 {
  static {
    __name(this, "Writer");
  }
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
  tag(field2, wire) {
    this.varint(field2 << 3 | wire);
  }
  varintField(field2, v) {
    this.tag(field2, 0);
    this.varint(v);
  }
  bytesField(field2, v) {
    this.tag(field2, 2);
    this.varint(v.length);
    this.grow(v.length);
    this.buf.set(v, this.pos);
    this.pos += v.length;
  }
  stringField(field2, v) {
    this.bytesField(field2, utf8enc.encode(v));
  }
  messageField(field2, write, v) {
    const w = new Writer2();
    write(v, w);
    this.bytesField(field2, w.finish());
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
__name(readPublicKey, "readPublicKey");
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
__name(readExternalSignature, "readExternalSignature");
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
__name(readSignedBlock, "readSignedBlock");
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
__name(decodeBiscuit, "decodeBiscuit");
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
        const entries2 = [];
        readFields(rr.sub(), (mf, mw, mr) => {
          if (mf !== 1) throw new ProtoError(`unknown field ${mf} in Map`);
          expect(mw, 2, mf);
          entries2.push(readMapEntry(mr.sub()));
        });
        out = {
          kind: "map",
          value: entries2
        };
        break;
      }
      default:
        throw new ProtoError(`unknown field ${f} in Term`);
    }
  });
  return required(out, "Term.Content");
}
__name(readTerm, "readTerm");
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
__name(readMapEntry, "readMapEntry");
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
__name(readPredicate, "readPredicate");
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
__name(readOp, "readOp");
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
__name(readScope, "readScope");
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
__name(readRule, "readRule");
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
      default:
        throw new ProtoError(`unknown field ${f} in Block`);
    }
  });
  return out;
}
__name(decodeBlock, "decodeBlock");
function writePublicKey(v, w) {
  w.varintField(1, v.algorithm);
  w.bytesField(2, v.key);
}
__name(writePublicKey, "writePublicKey");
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
__name(writeSignedBlock, "writeSignedBlock");
function encodeBiscuit(v) {
  const w = new Writer();
  if (v.rootKeyId !== void 0) w.varintField(1, v.rootKeyId);
  w.messageField(2, writeSignedBlock, v.authority);
  for (const b of v.blocks) w.messageField(3, writeSignedBlock, b);
  w.messageField(4, (p, ww) => ww.bytesField(p.kind === "nextSecret" ? 1 : 2, p.value), v.proof);
  return w.finish();
}
__name(encodeBiscuit, "encodeBiscuit");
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
    case "map":
      w.messageField(10, (entries2, ww) => {
        for (const e of entries2) ww.messageField(1, (en, w3) => {
          w3.messageField(1, (k, w4) => w4.varintField(k.kind === "integer" ? 1 : 2, k.value), en.key);
          w3.messageField(2, writeTerm, en.value);
        }, e);
      }, t.value);
  }
}
__name(writeTerm, "writeTerm");
function writePredicate(p, w) {
  w.varintField(1, p.name);
  for (const t of p.terms) w.messageField(2, writeTerm, t);
}
__name(writePredicate, "writePredicate");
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
    case "closure":
      w.messageField(4, (c2, ww) => {
        for (const p of c2.params) ww.varintField(1, p);
        for (const o of c2.ops) ww.messageField(2, writeOp, o);
      }, op);
  }
}
__name(writeOp, "writeOp");
function writeScope(s, w) {
  w.varintField(s.kind === "type" ? 1 : 2, s.value);
}
__name(writeScope, "writeScope");
function writeRule(r, w) {
  w.messageField(1, writePredicate, r.head);
  for (const p of r.body) w.messageField(2, writePredicate, p);
  for (const e of r.expressions) w.messageField(3, (ops, ww) => {
    for (const o of ops) ww.messageField(1, writeOp, o);
  }, e);
  for (const s of r.scope) w.messageField(4, writeScope, s);
}
__name(writeRule, "writeRule");
function encodeBlock(b) {
  const w = new Writer();
  for (const s of b.symbols) w.stringField(1, s);
  if (b.context !== void 0) w.stringField(2, b.context);
  if (b.version !== void 0) w.varintField(3, b.version);
  for (const f of b.facts) w.messageField(4, (p, ww) => ww.messageField(1, writePredicate, p), f);
  for (const r of b.rules) w.messageField(5, writeRule, r);
  for (const c2 of b.checks) w.messageField(6, (ch, ww) => {
    for (const q of ch.queries) ww.messageField(1, writeRule, q);
    if (ch.kind !== void 0) ww.varintField(2, ch.kind);
  }, c2);
  for (const s of b.scope) w.messageField(7, writeScope, s);
  for (const k of b.publicKeys) w.messageField(8, writePublicKey, k);
  return w.finish();
}
__name(encodeBlock, "encodeBlock");
var VersionError = class extends Error {
  static {
    __name(this, "VersionError");
  }
};
var isV33Term = /* @__PURE__ */ __name((t) => t.t === "null" || t.t === "set" && t.v.some((x) => x.t === "null"), "isV33Term");
var hasV33Predicate = /* @__PURE__ */ __name((p) => p.terms.some(isV33Term), "hasV33Predicate");
var hasV31Op = /* @__PURE__ */ __name((expressions) => expressions.some((ops) => ops.some((op) => op.kind === "binary" && (op.op === BinaryOp.BitwiseAnd || op.op === BinaryOp.BitwiseOr || op.op === BinaryOp.BitwiseXor || op.op === BinaryOp.NotEqual))), "hasV31Op");
var hasV33Op = /* @__PURE__ */ __name((expressions) => expressions.some((ops) => ops.some((op) => {
  if (op.kind === "value") return isV33Term(op.value);
  if (op.kind === "closure") return true;
  if (op.kind === "unary") return op.op === UnaryOp.TypeOf || op.op === UnaryOp.Ffi;
  return op.op === BinaryOp.HeterogeneousEqual || op.op === BinaryOp.HeterogeneousNotEqual || op.op === BinaryOp.LazyAnd || op.op === BinaryOp.LazyOr || op.op === BinaryOp.All || op.op === BinaryOp.Any || op.op === BinaryOp.Ffi;
})), "hasV33Op");
function blockFeatures(c2) {
  const queries = c2.checks.flatMap((ch) => ch.queries);
  const scopes = c2.scopes.length > 0 || c2.rules.some((r) => r.scopes.length > 0) || queries.some((q) => q.scopes.length > 0);
  const checkAll = c2.checks.some((ch) => ch.kind === "all");
  let v33 = c2.checks.some((ch) => ch.kind === "reject");
  const v31 = c2.rules.some((r) => hasV31Op(r.expressions)) || queries.some((q) => hasV31Op(q.expressions));
  if (!v33) v33 = c2.rules.some((r) => hasV33Predicate(r.head) || r.body.some(hasV33Predicate) || hasV33Op(r.expressions)) || queries.some((q) => q.body.some(hasV33Predicate) || hasV33Op(q.expressions));
  if (!v33) v33 = c2.facts.some((f) => hasV33Predicate(f.predicate));
  return {
    scopes,
    v31,
    checkAll,
    v33
  };
}
__name(blockFeatures, "blockFeatures");
function requiredVersion(c2) {
  const f = blockFeatures(c2);
  if (f.v33) return 6;
  if (f.scopes || f.v31 || f.checkAll) return 4;
  return 3;
}
__name(requiredVersion, "requiredVersion");
function validateBlockVersion(declared2, rawChecks, hasExternalKey, content2) {
  const version = declared2 ?? 0;
  if (version < 3 || version > 6) throw new VersionError(`unsupported datalog version ${version}: supported versions are 3 to 6`);
  if (version < 6) for (const c2 of rawChecks) {
    if (version < 4 && c2.kind !== void 0) throw new VersionError("check kinds are only supported on datalog v3.1+ blocks");
    if (version < 6 && c2.kind === 2) throw new VersionError("reject if is only supported in datalog v3.3+");
  }
  if (version < 5 && hasExternalKey) throw new VersionError("third-party blocks are only supported in datalog v3.2+");
  const f = blockFeatures(content2);
  if (version < 4) {
    if (f.scopes) throw new VersionError("scopes are only supported in datalog v3.1+");
    if (f.v31) throw new VersionError("bitwise operators and != are only supported in datalog v3.1+");
    if (f.checkAll) throw new VersionError("check all is only supported in datalog v3.1+");
  } else if (version < 6 && f.v33) throw new VersionError("maps, arrays, null, closures are only supported in datalog v3.3+");
}
__name(validateBlockVersion, "validateBlockVersion");
var DEFAULT_SYMBOLS = [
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
var OFFSET$1 = 1024;
var TokenError = class extends Error {
  static {
    __name(this, "TokenError");
  }
  kind;
  constructor(kind, message2) {
    super(message2);
    this.kind = kind;
  }
};
var hex = /* @__PURE__ */ __name((b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""), "hex");
var keyString = /* @__PURE__ */ __name((algorithm, key) => `${algorithm === 0 ? "ed25519" : "secp256r1"}/${hex(key)}`, "keyString");
var Symbols = class {
  static {
    __name(this, "Symbols");
  }
  table;
  keys;
  constructor(table, keys) {
    this.table = table;
    this.keys = keys;
  }
  get(index) {
    if (index < OFFSET$1) {
      const s2 = DEFAULT_SYMBOLS[index];
      if (s2 === void 0) throw new TokenError("Symbol", `unknown default symbol ${index}`);
      return s2;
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
    case "variable":
      return {
        t: "var",
        v: t.value
      };
    case "integer":
      return {
        t: "int",
        v: t.value
      };
    case "string":
      return {
        t: "str",
        v: s.get(t.value)
      };
    case "date":
      return {
        t: "date",
        v: t.value
      };
    case "bytes":
      return {
        t: "bytes",
        v: t.value
      };
    case "bool":
      return {
        t: "bool",
        v: t.value
      };
    case "null":
      return { t: "null" };
    case "set":
      return {
        t: "set",
        v: normalizeSet(t.value.map((x) => convTerm(x, s)))
      };
    case "array":
      return {
        t: "array",
        v: t.value.map((x) => convTerm(x, s))
      };
    case "map":
      return {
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
__name(convTerm, "convTerm");
var convPredicate = /* @__PURE__ */ __name((p, s) => ({
  name: s.get(p.name),
  terms: p.terms.map((t) => convTerm(t, s))
}), "convPredicate");
function convOps(ops, s) {
  return ops.map((op) => {
    switch (op.kind) {
      case "value":
        return {
          kind: "value",
          value: convTerm(op.value, s)
        };
      case "unary":
        return {
          kind: "unary",
          op: op.op,
          ffi: op.ffiName !== void 0 ? s.get(op.ffiName) : void 0
        };
      case "binary":
        return {
          kind: "binary",
          op: op.op,
          ffi: op.ffiName !== void 0 ? s.get(op.ffiName) : void 0
        };
      case "closure":
        return {
          kind: "closure",
          params: op.params,
          ops: convOps(op.ops, s)
        };
      default:
        throw new ProtoError(`unknown expression op kind ${op.kind}`);
    }
  });
}
__name(convOps, "convOps");
var convScope = /* @__PURE__ */ __name((sc, s) => sc.kind === "type" ? sc.value === 0 ? { kind: "authority" } : { kind: "previous" } : {
  kind: "publicKey",
  key: s.publicKey(sc.value)
}, "convScope");
var convRule = /* @__PURE__ */ __name((r, s) => ({
  head: convPredicate(r.head, s),
  body: r.body.map((p) => convPredicate(p, s)),
  expressions: r.expressions.map((e) => convOps(e, s)),
  scopes: r.scope.map((sc) => convScope(sc, s))
}), "convRule");
function convBlock(b, s, externalKey) {
  const varNames = /* @__PURE__ */ new Map();
  const collectTerm = /* @__PURE__ */ __name((t) => {
    if (t.kind === "variable") varNames.set(t.value, s.get(t.value));
    else if (t.kind === "set" || t.kind === "array") t.value.forEach(collectTerm);
    else if (t.kind === "map") t.value.forEach((e) => {
      collectTerm(e.value);
    });
  }, "collectTerm");
  const collectOps = /* @__PURE__ */ __name((ops) => {
    for (const op of ops) if (op.kind === "value") collectTerm(op.value);
    else if (op.kind === "closure") {
      for (const param of op.params) varNames.set(param, s.get(param));
      collectOps(op.ops);
    }
  }, "collectOps");
  const collect = /* @__PURE__ */ __name((r) => {
    for (const p of [r.head, ...r.body]) p.terms.forEach(collectTerm);
    r.expressions.forEach(collectOps);
  }, "collect");
  for (const r of b.rules) collect(r);
  for (const c2 of b.checks) for (const q of c2.queries) collect(q);
  return {
    varNames,
    facts: b.facts.map((f) => ({ predicate: convPredicate(f, s) })),
    rules: b.rules.map((r) => convRule(r, s)),
    checks: b.checks.map((c2) => ({
      queries: c2.queries.map((q) => convRule(q, s)),
      kind: c2.kind === 1 ? "all" : c2.kind === 2 ? "reject" : "one"
    })),
    scopes: b.scope.map((sc) => convScope(sc, s)),
    externalKey
  };
}
__name(convBlock, "convBlock");
function loadToken(bytes, rootPublicKey, rootAlgorithm = 0) {
  const token = decodeBiscuit(bytes);
  verifyToken(token, rootPublicKey, rootAlgorithm);
  return toLoadedToken(token);
}
__name(loadToken, "loadToken");
async function loadTokenAsync(bytes, rootPublicKey, rootAlgorithm = 0) {
  const token = decodeBiscuit(bytes);
  await verifyTokenAsync(token, rootPublicKey, rootAlgorithm);
  return toLoadedToken(token);
}
__name(loadTokenAsync, "loadTokenAsync");
function toLoadedToken(token) {
  const signed = [token.authority, ...token.blocks];
  const decoded = signed.map((sb) => decodeBlock(sb.block));
  const globalSymbols = [];
  const globalKeys = [];
  const extend = /* @__PURE__ */ __name((list2, items) => {
    for (const i of items) if (!list2.includes(i)) list2.push(i);
  }, "extend");
  const blocks = [];
  const publicKeyToBlockIds = /* @__PURE__ */ new Map();
  for (let id2 = 0; id2 < decoded.length; id2++) {
    const raw = decoded[id2];
    const ext = signed[id2].externalSignature;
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
      ids.push(id2);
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
__name(toLoadedToken, "toLoadedToken");
function headVariablesAreBound(rule) {
  const bound = /* @__PURE__ */ new Set();
  for (const p of rule.body) for (const t of p.terms) if (t.t === "var") bound.add(t.v);
  return rule.head.terms.every((t) => t.t !== "var" || bound.has(t.v));
}
__name(headVariablesAreBound, "headVariablesAreBound");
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
__name(parseAuthorizer, "parseAuthorizer");
function authorize(token, authorizerSrc, options = {}) {
  return evaluate(token, authorizerSrc, options).result;
}
__name(authorize, "authorize");
var EMPTY_WORLD = {
  facts: [],
  rules: [],
  checks: [],
  policies: []
};
var NO_TOKEN = {
  blocks: [],
  publicKeyToBlockIds: /* @__PURE__ */ new Map(),
  revocationIds: []
};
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
  for (let id2 = 0; id2 < token.blocks.length; id2++) {
    const block = token.blocks[id2];
    const trusted = trustedOriginsFromScopes(block.scopes, TrustedOrigins.default(), id2, keys);
    blockTrusted.push(trusted);
    const origin = Origin.of(id2);
    for (const f of block.facts) world.addFact(origin, f);
    for (const r of block.rules) {
      if (!headVariablesAreBound(r)) return unusable({
        kind: "invalidBlockRule",
        blockId: 0,
        rule: printRule(r, (v) => block.varNames.get(v) ?? String(v))
      });
      world.addRule(id2, trustedOriginsFromScopes(r.scopes, trusted, id2, keys), r);
    }
  }
  const authorizerTrusted = trustedOriginsFromScopes(code.scopes, TrustedOrigins.default(), AUTHORIZER, keys);
  const authorizerOrigin = Origin.of(AUTHORIZER);
  for (const f of code.facts) world.addFact(authorizerOrigin, f);
  for (const r of code.rules) world.addRule(AUTHORIZER, trustedOriginsFromScopes(r.scopes, authorizerTrusted, AUTHORIZER, keys), r);
  const name = /* @__PURE__ */ __name((id2) => id2 === 4294967295 ? (v) => code.varNames.get(v) ?? String(v) : (v) => token.blocks[id2]?.varNames.get(v) ?? String(v), "name");
  const blockId = /* @__PURE__ */ __name((id2) => id2 === 4294967295 ? null : id2, "blockId");
  const AUTHORIZER_U64 = Number(18446744073709551615n);
  const ruleOrigin = /* @__PURE__ */ __name((id2) => id2 === 4294967295 ? AUTHORIZER_U64 : id2, "ruleOrigin");
  const snapshot = /* @__PURE__ */ __name(() => {
    const factGroups = [...world.facts.values()].filter((b) => b.items.size > 0).map((b) => ({
      origin: b.origin.ids.map(blockId).sort((x, y) => (x ?? -1) - (y ?? -1)),
      facts: [...b.items.values()].map((f) => printPredicate(f.predicate, () => "?")).sort()
    })).sort((a, x) => compareOrigins(a.origin, x.origin));
    const ruleGroups = /* @__PURE__ */ new Map();
    for (const { origin, rule } of world.rules) {
      const list2 = ruleGroups.get(origin) ?? [];
      list2.push(printRule(rule, name(origin)));
      ruleGroups.set(origin, list2);
    }
    const checkGroups = [];
    code.checks.forEach((c2) => {
      const entry = checkGroups.find((g) => g.origin === AUTHORIZER_U64);
      const text3 = printCheck(c2, name(AUTHORIZER));
      if (entry) entry.checks.push(text3);
      else checkGroups.push({
        origin: AUTHORIZER_U64,
        checks: [text3]
      });
    });
    token.blocks.forEach((b, id2) => {
      if (b.checks.length === 0) return;
      checkGroups.push({
        origin: id2,
        checks: b.checks.map((c2) => printCheck(c2, name(id2)))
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
  }, "snapshot");
  let failure2;
  const settled = /* @__PURE__ */ __name((result) => {
    world.endBudget();
    return evaluation(result);
  }, "settled");
  const evaluation = /* @__PURE__ */ __name((result) => ({
    result,
    snapshot,
    query(src, queryOptions = {}) {
      if (failure2) throw failure2;
      const parsed = parseAuthorizer(`${src};`, queryOptions.params);
      if (parsed.facts.length + parsed.rules.length + parsed.checks.length + parsed.policies.length !== 1 || parsed.rules.length !== 1) throw new ParseError("a query must be exactly one rule");
      const rule = parsed.rules[0];
      const trusted = trustedOriginsFromScopes(rule.scopes, authorizerTrusted, AUTHORIZER, keys);
      return world.query(rule, trusted);
    }
  }), "evaluation");
  try {
    world.run(limits);
  } catch (e) {
    if (e instanceof ExecutionError) {
      failure2 = e;
      return settled({
        kind: "execution",
        error: e.kind
      });
    }
    throw e;
  }
  const errors = [];
  const runCheck = /* @__PURE__ */ __name((check, blockId2, defaults) => {
    for (const query of check.queries) {
      const trusted = trustedOriginsFromScopes(query.scopes, defaults, blockId2, keys);
      if (check.kind === "all" ? world.queryMatchAll(query, trusted) : check.kind === "reject" ? !world.queryMatch(query, blockId2, trusted) : world.queryMatch(query, blockId2, trusted)) return true;
    }
    return false;
  }, "runCheck");
  try {
    code.checks.forEach((check, i) => {
      if (!runCheck(check, 4294967295, authorizerTrusted)) errors.push({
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
      if (world.queryMatch(query, 4294967295, trusted)) {
        policyResult = policy.kind === "allow" ? { allow: i } : { deny: i };
        break outer;
      }
    }
    for (let id2 = 1; id2 < token.blocks.length; id2++) token.blocks[id2].checks.forEach((check, j) => {
      if (!runCheck(check, id2, blockTrusted[id2])) errors.push({
        source: "block",
        blockId: id2,
        checkId: j,
        rule: printCheck(check, name(id2))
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
      failure2 = e;
      return settled({
        kind: "execution",
        error: e.kind
      });
    }
    throw e;
  }
}
__name(evaluate, "evaluate");
function unusable(result) {
  return {
    result,
    snapshot: /* @__PURE__ */ __name(() => EMPTY_WORLD, "snapshot"),
    query() {
      throw new Error(`cannot query an evaluation that ended in ${result.kind}`);
    }
  };
}
__name(unusable, "unusable");
function compareOrigins(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] === void 0 ? -Infinity : a[i] ?? -1;
    const y = b[i] === void 0 ? -Infinity : b[i] ?? -1;
    if (x !== y) return x - y;
  }
  return 0;
}
__name(compareOrigins, "compareOrigins");
var SIGNATURE_VERSION = 1;
var OFFSET = 1024;
var BuilderError = class extends Error {
  static {
    __name(this, "BuilderError");
  }
};
var SymbolWriter = class {
  static {
    __name(this, "SymbolWriter");
  }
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
  variable(id2) {
    return this.insert(this.varNames.get(id2) ?? String(id2));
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
var parseKeyString = /* @__PURE__ */ __name((key) => {
  const [alg, h] = key.split("/");
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.substr(i * 2, 2), 16);
  return {
    algorithm: alg === "secp256r1" ? 1 : 0,
    key: bytes
  };
}, "parseKeyString");
function toTerm(t, w) {
  switch (t.t) {
    case "var":
      return {
        kind: "variable",
        value: w.variable(t.v)
      };
    case "int":
      return {
        kind: "integer",
        value: t.v
      };
    case "str":
      return {
        kind: "string",
        value: w.insert(t.v)
      };
    case "date":
      return {
        kind: "date",
        value: t.v
      };
    case "bytes":
      return {
        kind: "bytes",
        value: t.v
      };
    case "bool":
      return {
        kind: "bool",
        value: t.v
      };
    case "null":
      return { kind: "null" };
    case "set":
      return {
        kind: "set",
        value: t.v.map((x) => toTerm(x, w))
      };
    case "array":
      return {
        kind: "array",
        value: t.v.map((x) => toTerm(x, w))
      };
    case "map":
      return {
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
__name(toTerm, "toTerm");
var toPredicate = /* @__PURE__ */ __name((p, w) => ({
  name: w.insert(p.name),
  terms: p.terms.map((t) => toTerm(t, w))
}), "toPredicate");
var toOps = /* @__PURE__ */ __name((ops, w) => ops.map((op) => {
  switch (op.kind) {
    case "value":
      return {
        kind: "value",
        value: toTerm(op.value, w)
      };
    case "unary":
      return {
        kind: "unary",
        op: op.op,
        ffiName: op.ffi ? w.insert(op.ffi) : void 0
      };
    case "binary":
      return {
        kind: "binary",
        op: op.op,
        ffiName: op.ffi ? w.insert(op.ffi) : void 0
      };
    case "closure":
      return {
        kind: "closure",
        params: op.params.map((p) => w.variable(p)),
        ops: toOps(op.ops, w)
      };
    default:
      throw new Error(`unknown expression op kind ${op.kind}`);
  }
}), "toOps");
var toScope = /* @__PURE__ */ __name((s, w) => s.kind === "authority" ? {
  kind: "type",
  value: 0
} : s.kind === "previous" ? {
  kind: "type",
  value: 1
} : {
  kind: "publicKey",
  value: w.insertKey(s.key)
}, "toScope");
var toRule = /* @__PURE__ */ __name((r, w) => ({
  head: toPredicate(r.head, w),
  body: r.body.map((p) => toPredicate(p, w)),
  expressions: r.expressions.map((e) => toOps(e, w)),
  scope: r.scopes.map((s) => toScope(s, w))
}), "toRule");
function buildBlockMsg(content2, knownSymbols = [], knownKeys = [], minVersion = 0) {
  const w = new SymbolWriter(knownSymbols, knownKeys, content2.varNames);
  const facts = content2.facts.map((f) => toPredicate(f.predicate, w));
  const rules = content2.rules.map((r) => toRule(r, w));
  const checks = content2.checks.map((c2) => ({
    queries: c2.queries.map((q) => toRule(q, w)),
    kind: c2.kind === "all" ? 1 : c2.kind === "reject" ? 2 : void 0
  }));
  const scope = content2.scopes.map((s) => toScope(s, w));
  return {
    symbols: w.added,
    version: Math.max(requiredVersion(content2), minVersion),
    facts,
    rules,
    checks,
    scope,
    publicKeys: w.addedKeys.map(parseKeyString)
  };
}
__name(buildBlockMsg, "buildBlockMsg");
var contentFromCode = /* @__PURE__ */ __name((code, params) => {
  const parsed = parseAuthorizer(code, params);
  if (parsed.policies.length) throw new BuilderError("allow/deny policies belong to the authorizer, not to a block");
  return {
    facts: parsed.facts,
    rules: parsed.rules,
    checks: parsed.checks,
    scopes: parsed.scopes,
    varNames: parsed.varNames
  };
}, "contentFromCode");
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
__name(knownTables, "knownTables");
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
__name(buildToken, "buildToken");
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
__name(attenuate, "attenuate");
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
__name(sealToken, "sealToken");
function thirdPartyRequest(tokenBytes) {
  const token = decodeBiscuit(tokenBytes);
  return { previousSignature: (token.blocks.length ? token.blocks[token.blocks.length - 1] : token.authority).signature };
}
__name(thirdPartyRequest, "thirdPartyRequest");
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
__name(appendThirdParty, "appendThirdParty");
function revokedId(token, revoked) {
  return token.revocationIds.find((id2) => {
    const lower2 = id2.toLowerCase();
    return revoked.has(lower2) || revoked.has(lower2.toUpperCase());
  });
}
__name(revokedId, "revokedId");
function isRevoked(token, revoked) {
  return revokedId(token, revoked) !== void 0;
}
__name(isRevoked, "isRevoked");
var Datalog = class {
  static {
    __name(this, "Datalog");
  }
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
function datalog(strings, ...values) {
  return new Datalog().add(strings, ...values);
}
__name(datalog, "datalog");
var Biscuit = class Biscuit2 {
  static {
    __name(this, "Biscuit");
  }
  bytes;
  constructor(bytes) {
    this.bytes = bytes;
  }
  static build(rootSecret, code, options) {
    return new Biscuit2(buildToken(rootSecret, code, options));
  }
  static fromBytes(bytes) {
    return new Biscuit2(bytes);
  }
  static fromBase64(text3) {
    return new Biscuit2(fromBase642(text3));
  }
  attenuate(code, options) {
    return new Biscuit2(attenuate(this.bytes, code, options));
  }
  appendThirdParty(response, options) {
    return new Biscuit2(appendThirdParty(this.bytes, response, options));
  }
  thirdPartyRequest() {
    return thirdPartyRequest(this.bytes);
  }
  seal() {
    return new Biscuit2(sealToken(this.bytes));
  }
  toBase64() {
    return toBase642(this.bytes);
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
var VerifiedBiscuit = class {
  static {
    __name(this, "VerifiedBiscuit");
  }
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
var AuthError = class extends Error {
  static {
    __name(this, "AuthError");
  }
  status;
  /** The token's user, when the token held but the request was refused. */
  user;
  constructor(status, message2, user) {
    super(message2);
    this.status = status;
    this.user = user;
  }
};
var unhex = /* @__PURE__ */ __name((text3) => Uint8Array.from(text3.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)), "unhex");
function issueToken(secretKey, user, { ttl = 36e5, now = Date.now(), teams = [] } = {}) {
  const code = datalog`user(${user});`.add`session(${crypto.randomUUID()});`.add`expires(${new Date(now + ttl)});`;
  for (const team of teams) code.add`team(${team});`;
  code.raw("check if time($t), expires($e), $t < $e;");
  return Biscuit.build(unhex(secretKey), code.source, { params: code.params }).toBase64();
}
__name(issueToken, "issueToken");
function revocationId(token, publicKey) {
  const ids = verifyToken2(token, publicKey).verified.revocationIds;
  return ids[ids.length - 1];
}
__name(revocationId, "revocationId");
var read = /* @__PURE__ */ __name((verified, rule) => {
  const term = verified.evaluate("allow if true;").query(rule)[0]?.terms[0];
  return term && "v" in term ? term.v : void 0;
}, "read");
var readAll = /* @__PURE__ */ __name((verified, rule) => verified.evaluate("allow if true;").query(rule).map((f) => f.terms[0]).flatMap((t) => t && "v" in t ? [t.v] : []), "readAll");
function verifyToken2(token, publicKey, now = Date.now()) {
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
__name(verifyToken2, "verifyToken");
var bearer = /* @__PURE__ */ __name((request2) => /^Bearer (.+)$/.exec(request2.headers.get("authorization") ?? "")?.[1] ?? new URL(request2.url).searchParams.get("token") ?? void 0, "bearer");
var POLICY = `
holds($u, "admin") <- user($u), owner($u);
holds($u, "admin") <- user($u), team($t), owner($t);
holds($u, $l) <- user($u), runtime($r), right($u, $r, $l);
holds($u, $l) <- user($u), team($t), runtime($r), right($t, $r, $l);
covers("admin", "admin"); covers("admin", "write"); covers("admin", "read");
covers("write", "write"); covers("write", "read"); covers("read", "read");
allow if holds($u, $l), needs($n), covers($l, $n);
`;
var RANK2 = {
  read: 1,
  write: 2,
  admin: 3
};
function memberLevel(who, owner, rights) {
  const names2 = [who.user, ...who.teams ?? []];
  if (names2.includes(owner)) return "admin";
  let best;
  for (const name of names2) {
    const given = rights[name];
    if (!given) continue;
    const level = levelOf(given);
    if (!best || RANK2[level] > RANK2[best]) best = level;
  }
  return best;
}
__name(memberLevel, "memberLevel");
function authorizeProfileWrite(token, publicKey, owner, { revoked, now = Date.now() } = {}) {
  if (!token) throw new AuthError(401, `No caller to write ${owner}'s profile`);
  const { user, verified } = verifyToken2(token, publicKey, now);
  if (revoked?.length && verified.isRevoked(new Set(revoked))) throw new AuthError(401, "The token was revoked");
  const code = new Datalog().add`operation(${"profile-write"}); profile(${owner});`.add`time(${new Date(now)});`.raw("allow if user($u), profile($u);");
  if (verified.authorize(code.source, { params: code.params }).kind !== "ok") throw new AuthError(403, `${user} may not write ${owner}'s profile`, user);
  return user;
}
__name(authorizeProfileWrite, "authorizeProfileWrite");
function authorized(token, publicKey, facts, now = Date.now()) {
  const { user, teams, verified } = verifyToken2(token, publicKey, now);
  if (facts.revoked?.length && verified.isRevoked(new Set(facts.revoked))) throw new AuthError(401, "The token was revoked");
  const code = new Datalog().add`runtime(${facts.runtime}); owner(${facts.owner});`.add`operation(${facts.operation}); needs(${facts.needs}); time(${new Date(now)});`;
  const c2 = facts.command;
  if (c2) {
    code.add`command(${c2.id}); class(${c2.id}, ${c2.access});`;
    for (const e of c2.expose) code.add`exposed(${c2.id}, ${e});`;
  }
  if (facts.resource) code.add`resource(${facts.resource});`;
  if (facts.peer) code.add`peer(${facts.peer});`;
  for (const [u, l] of Object.entries(facts.rights)) code.add`right(${u}, ${facts.runtime}, ${levelOf(l)});`;
  code.raw(POLICY);
  if (verified.authorize(code.source, { params: code.params }).kind !== "ok") throw new AuthError(403, `${user} may not ${c2 ? `${facts.operation} ${c2.id}` : facts.operation} on ${facts.runtime}`, user);
  return {
    user,
    teams
  };
}
__name(authorized, "authorized");

// ../../packages/core.app-runtime/dist/runtime-cell.js
function migrate(doc, what) {
  const version = doc.formatVersion ?? 0;
  if (version > 1) throw new Error(`${what}: format ${version}, newer than this platform's 1`);
  return version === 1 ? doc : {
    ...doc,
    formatVersion: 1
  };
}
__name(migrate, "migrate");
var SECRET_FIELD = /^(secret|secrets|password|passphrase|token|apiKey|secretAccessKey|privateKey)$/i;
var onlyRefs = /* @__PURE__ */ __name((value) => value == null || isVaultRef(value) || Array.isArray(value) && value.every(onlyRefs) || typeof value === "object" && !Array.isArray(value) && Object.values(value).every(onlyRefs), "onlyRefs");
function assertNoSecrets(value, path = []) {
  if (!value || typeof value !== "object") return;
  for (const [key, v] of Object.entries(value)) assertField(key, v, [...path, key]);
}
__name(assertNoSecrets, "assertNoSecrets");
function assertField(name, value, at) {
  if (SECRET_FIELD.test(name.slice(name.lastIndexOf("/") + 1)) && !onlyRefs(value)) throw new Error(`A secret in clear at "${at.join(".")}"`);
  assertNoSecrets(value, at);
}
__name(assertField, "assertField");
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
__name(assertDocumentHasNoSecrets, "assertDocumentHasNoSecrets");
var notFound = /* @__PURE__ */ __name((name) => ({
  status: 404,
  error: `No app runtime ${name}`
}), "notFound");
var RUNTIME_PROVIDED = /* @__PURE__ */ new Set([
  Settings.id,
  Views.id,
  PageFiles.id,
  Vault.id,
  Access.id
]);
var CONSENTS = [
  "allow",
  "ask",
  "block"
];
var MODES = [
  "hidden",
  "read",
  "write"
];
var NEEDS = {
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
var OWNER_ONLY = /* @__PURE__ */ new Set(["removeRuntime", "restoreRuntime"]);
var DATA = /* @__PURE__ */ new Set([
  "run",
  "tool",
  "readContent",
  "writeContent"
]);
var OPERATION = {
  readContent: "read-content",
  writeContent: "write-content"
};
var USER_MOUNTS = "runtime/mounts";
var nameOf = /* @__PURE__ */ __name((p) => typeof p === "string" ? p : p.name, "nameOf");
var isUserMount = /* @__PURE__ */ __name((p) => typeof p !== "string" && !!p.files && p.files.backend !== "sqlite", "isUserMount");
var RuntimeCell = class {
  static {
    __name(this, "RuntimeCell");
  }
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
    addProject: /* @__PURE__ */ __name(async (declaration, o) => void await this.addProject(declaration, o?.caller), "addProject"),
    removeProject: /* @__PURE__ */ __name(async (name, o) => void await this.removeProject(name, o?.caller), "removeProject"),
    updateProject: /* @__PURE__ */ __name(async (name, patch, o) => void await this.updateProject(name, patch, o?.caller), "updateProject"),
    run: /* @__PURE__ */ __name(async (command2, args) => await this.run(command2.id, args), "run"),
    backends: filesBackends,
    principal: /* @__PURE__ */ __name((o) => this.principal(o?.caller), "principal")
  };
  constructor(storage, env2, catalog2, alarms) {
    this.#storage = storage;
    this.#alarms = alarms;
    this.kv = sqlKv(storage.sql);
    this.#env = env2;
    this.#catalog = catalog2;
    this.wakes = (this.kv.get("_wakes") ?? 0) + 1;
    this.kv.put("_wakes", this.wakes);
  }
  create({ id: id2, owner, application, overlay = {}, projects = ["notes"] }) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id2} exists`);
    const app = this.#catalog.applications.get(application);
    if (!app) throw new Error(`No application "${application}"`);
    const config = {
      formatVersion: 1,
      id: id2,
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
    const catalog2 = this.#catalog;
    const application = this.#application(config);
    const excluded = new Set(config.overlay.exclude);
    const features = [];
    const included = [];
    const visit = /* @__PURE__ */ __name((id2) => {
      if (excluded.has(id2) || features.includes(id2) || included.includes(id2)) return;
      const feature = catalog2.features.get(id2);
      if (feature) {
        features.push(id2);
        for (const inner of feature.includes) visit(inner);
      } else if (catalog2.fragments.has(id2)) included.push(id2);
      else throw new Error(`No fragment or feature "${id2}"`);
    }, "visit");
    for (const id2 of [
      ...application.fragments,
      ...application.features ?? [],
      ...config.overlay.add
    ]) visit(id2);
    const required2 = /* @__PURE__ */ new Map();
    const provided = new Set(RUNTIME_PROVIDED);
    const queue = [...included];
    for (const id2 of included) for (const p of this.#provides(id2)) provided.add(p);
    while (queue.length) {
      const id2 = queue.shift();
      for (const token of catalog2.fragments.get(id2)?.requires ?? []) {
        if (provided.has(token.id)) {
          const by = required2.get(this.#providerAmong(token.id, required2) ?? "");
          if (by && !by.includes(id2)) by.push(id2);
          continue;
        }
        const candidates = this.#providers(token.id);
        const provider = candidates.find((c2) => !excluded.has(c2));
        if (!provider) {
          if (candidates.length) throw new Error(`Fragment "${candidates[0]}" is required by "${id2}"`);
          continue;
        }
        required2.set(provider, [id2]);
        for (const p of this.#provides(provider)) provided.add(p);
        queue.push(provider);
      }
    }
    return {
      application,
      features,
      included,
      required: required2
    };
  }
  /** The fragment among those `required` that provides `tokenId`, if one does. */
  #providerAmong(tokenId, required2) {
    for (const id2 of required2.keys()) if (this.#provides(id2).includes(tokenId)) return id2;
  }
  #provided = /* @__PURE__ */ new Map();
  /** The adapter and command ids a fragment contributes (read once). */
  #provides(id2) {
    let ids = this.#provided.get(id2);
    if (!ids) {
      const fragment = this.#catalog.fragments.get(id2);
      ids = fragment ? providedIds(fragment) : [];
      this.#provided.set(id2, ids);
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
    const fragments = [...this.fragmentIds(config), ...this.sidecarIds(config)].map((id2) => {
      const fragment = this.#catalog.fragments.get(id2);
      if (!fragment) throw new Error(`No fragment "${id2}"`);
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
      for (const id2 of await hub.list()) hub.reload(id2);
    });
  }
  #profile() {
    return this.#env.PROFILE.getByName(this.config.owner);
  }
  /** The user's mounts this runtime shows: not one whose name or mount point its own projects
  * have (its own win). */
  #userMounts(config = this.config) {
    const own = config.projects.map((p) => typeof p === "string" ? { name: p } : p);
    const names2 = new Set(own.map((p) => p.name));
    const points = new Set(own.map((p) => p.mountPoint ?? p.name));
    return (this.#mounts ?? []).filter((m2) => !names2.has(m2.name) && !points.has(m2.mountPoint ?? m2.name));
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
    const wanted = new Map(this.#userMounts().map((m2) => [m2.name, m2]));
    for (const p of ws.projects()) if (!own.has(p.name) && !wanted.has(p.name)) ws.removeProject(p.name);
    for (const m2 of wanted.values()) {
      const current = ws.projects().find((p) => p.name === m2.name);
      if (current && JSON.stringify(current.options) === JSON.stringify(m2)) continue;
      if (current) ws.removeProject(m2.name);
      ws.addProject(m2);
    }
    this.#hub?.then(async (hub) => {
      for (const id2 of await hub.list()) hub.reload(id2);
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
      const save = /* @__PURE__ */ __name(() => this.kv.put("views", hub.snapshot()), "save");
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
        postMessage: /* @__PURE__ */ __name((data) => {
          const out = token ? this.#redactFrame(token, data) : data;
          if (out !== void 0) port.postMessage(out);
        }, "postMessage"),
        addEventListener: /* @__PURE__ */ __name((_, listener) => {
          deliver = listener;
          for (const e of queued.splice(0)) listener(e);
        }, "addEventListener"),
        removeEventListener: /* @__PURE__ */ __name(() => {
          deliver = void 0;
        }, "removeEventListener")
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
    const send = /* @__PURE__ */ __name((event) => {
      try {
        port.postMessage(JSON.stringify(event));
      } catch {
        this.#events.delete(send);
      }
    }, "send");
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
        } catch {
        }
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
  #known(id2) {
    if (!this.#catalog.fragments.has(id2) && !this.#catalog.features.has(id2)) throw new Error(`No fragment or feature "${id2}"`);
  }
  /** Whether the configuration includes `id` (a feature, or a fragment not only required). */
  #includes(config, id2) {
    const r = this.#resolve(config);
    return r.features.includes(id2) || r.included.includes(id2);
  }
  /** Adds a fragment or a feature (with everything it includes). One the user had excluded comes
  * back; one only required becomes the user's own, so it stays when nothing requires it. */
  /** Records that this runtime has an instance of `fragmentId`: what its removal deletes. */
  #instance(fragmentId) {
    const instances = this.kv.get("instances") ?? [];
    if (!instances.includes(fragmentId)) this.kv.put("instances", [...instances, fragmentId]);
  }
  install(id2) {
    this.#known(id2);
    const config = structuredClone(this.config);
    if (config.consent?.[id2] === "block") throw new AuthError(403, `"${id2}" is blocked in ${config.id}`);
    if (this.#includes(config, id2)) return this.fragmentIds(config);
    config.overlay.exclude = config.overlay.exclude.filter((x) => x !== id2);
    if (!this.#includes(config, id2) && !this.sidecarIds(config).includes(id2)) config.overlay.add.push(id2);
    const blocked = this.fragmentIds(config).filter((f) => config.consent?.[f] === "block");
    if (blocked.length) throw new AuthError(403, `"${blocked.join('", "')}" is blocked in ${config.id}`);
    if (this.#catalog.fragments.has(id2)) config.consent = {
      ...config.consent,
      [id2]: "allow"
    };
    this.#commit(config);
    return this.fragmentIds(config);
  }
  /** Removes a fragment or a feature: one the overlay added leaves it; any other is excluded, so
  * a later application version does not bring it back either. A fragment still required is
  * refused. The instances' data is kept (ADR fragment-lifecycle), unless `deleteData`: then the
  * instances of the fragments that left are purged, and a later install starts empty (T4). The
  * person's confirmation is the caller's: this is an admin operation. */
  async remove(id2, options = {}) {
    this.#known(id2);
    const named = this.#named(id2);
    const present = this.fragmentIds();
    const fragments = options.deleteData && !this.#catalog.features.has(id2) && !present.includes(id2) ? present : this.#removeFromConfig(id2);
    if (options.deleteData) for (const f of named.filter((f2) => !fragments.includes(f2))) {
      if (!(this.kv.get("instances") ?? []).includes(f)) continue;
      await this.#env.FRAGMENT.getByName(`${this.config.id}/${f}`).call("purge", []);
      this.kv.put("instances", (this.kv.get("instances") ?? []).filter((x) => x !== f));
      delete this.links[f];
    }
    return fragments;
  }
  /** The fragments `id` names: itself, or a feature's own includes (its features' too). */
  #named(id2, seen = /* @__PURE__ */ new Set()) {
    if (seen.has(id2)) return [];
    seen.add(id2);
    const feature = this.#catalog.features.get(id2);
    return feature ? feature.includes.flatMap((x) => this.#named(x, seen)) : [id2];
  }
  #removeFromConfig(id2) {
    const config = structuredClone(this.config);
    const added = config.overlay.add.includes(id2);
    config.overlay.add = config.overlay.add.filter((x) => x !== id2);
    if ((!added || this.#includes(config, id2) || this.sidecarIds(config).includes(id2)) && !config.overlay.exclude.includes(id2)) config.overlay.exclude.push(id2);
    const required2 = this.#resolve(config).required.get(id2);
    if (required2) throw new Error(`Fragment "${id2}" is required by "${required2.join('", "')}"`);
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
    for (const id2 of instances) await this.#env.FRAGMENT.getByName(`${config.id}/${id2}`).call("purge", []);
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
      for (const id2 of this.#withServer(config, "export")) doc.data[id2] = await this.#link(config.id, id2)("export", [{ projects: config.projects }]);
    }
    assertDocumentHasNoSecrets(doc);
    return doc;
  }
  /** Creates this runtime, `id`, from an export: its document, then its instances' data. */
  async importRuntime({ id: id2, owner, bundle }) {
    if (this.kv.get("config")) throw new Error(`App runtime ${id2} exists`);
    const doc = migrate(bundle, "Import");
    assertDocumentHasNoSecrets(doc);
    const config = {
      formatVersion: 1,
      id: id2,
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
    for (const [fragmentId, data] of Object.entries(doc.data ?? {})) if (fragments.has(fragmentId)) await this.#link(id2, fragmentId)("import", [data, { projects: config.projects }]);
    return config;
  }
  /** The runtime's fragments whose instance answers `method`. */
  #withServer(config, method) {
    return this.fragmentIds(config).filter((id2) => typeof this.#catalog.fragments.get(id2)?.server?.[method] === "function");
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
      if (!mounts.some((m2) => m2.name === name)) await this.#writeMounts([...mounts, declaration]);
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
    if (this.#userMounts().some((m2) => m2.name === name)) this.#profileWrite(caller);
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
    if (this.#userMounts().some((m2) => m2.name === name)) {
      const mounts = await this.#readMounts();
      await this.#writeMounts(mounts.map((m2) => m2.name === name ? project.options : m2));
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
    if (this.#userMounts().some((m2) => m2.name === name)) {
      this.#profileWrite(caller);
      const mounts = await this.#readMounts();
      await this.#writeMounts(mounts.filter((m2) => m2.name !== name));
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
        const command2 = method === "tool" ? this.#tool(String(args[0])) : this.kv.get("config") ? this.#ws.registry.command(String(args[0])) : void 0;
        if (method === "tool" && !command2) return {
          status: 404,
          error: `Unknown tool "${String(args[0])}"`
        };
        const id2 = command2?.id ?? String(args[0]);
        who = this.#authorize(token, name, "run", command2?.access ?? "write", {
          command: {
            id: id2,
            access: command2?.access ?? "write",
            expose: command2?.expose ?? []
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
      const { user, teams, verified } = verifyToken2(caller, this.#env.AUTH_PUBLIC_KEY);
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
    const clean2 = rules.map((r) => {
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
    config.rules = clean2;
    this.kv.put("config", config);
    return clean2;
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
  async run(command2, args = {}, caller) {
    await this.#ready();
    const c2 = this.#ws.registry.command(command2);
    if (!c2) throw new Error(`No command "${command2}"`);
    return await c2.run(args, caller);
  }
  commands() {
    return this.#ws.registry.commands();
  }
  /** The commands exposed to "mcp". */
  #mcpCommands() {
    const registry = this.#ws.registry;
    return registry.commands().flatMap(({ id: id2 }) => {
      const c2 = registry.command(id2);
      return c2?.expose.includes("mcp") ? [c2] : [];
    });
  }
  /** The `mcp`-exposed command a tool name stands for, if any. */
  #tool(name) {
    if (!this.kv.get("config")) return void 0;
    const id2 = commandOfTool(name);
    return this.#mcpCommands().find((c2) => c2.id === id2);
  }
  /** The MCP tools, each with its arguments' schema. */
  tools() {
    return this.#mcpCommands().map((c2) => ({
      name: toolName(c2.id),
      title: c2.title,
      description: c2.title ?? c2.id,
      inputSchema: c2.input ?? { type: "object" }
    }));
  }
  /** Runs a tool: the arguments are checked against its schema before `run`. */
  async tool(name, args = {}, caller) {
    await this.#ready();
    const command2 = this.#tool(name);
    if (!command2) throw new Error(`Unknown tool "${name}"`);
    const errors = command2.input ? validate(command2.input, args) : [];
    if (errors.length) throw new Error(`Invalid arguments: ${errors.join("; ")}`);
    return await command2.run(args, caller);
  }
  /** The client halves of this runtime's fragments: what the page imports (scripts/build.ts). */
  clientModules() {
    return this.fragmentIds().map((id2) => this.#catalog.fragments.get(id2)).flatMap((f) => f?.client ? [{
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
    const catalog2 = this.#catalog;
    const profile = /* @__PURE__ */ __name(() => this.#env.PROFILE.getByName(config.owner), "profile");
    const profileWrite = /* @__PURE__ */ __name((caller) => this.#profileWrite(caller), "profileWrite");
    const resolved = this.#resolve(config);
    const app = resolved.application;
    const features = resolved.features.map((id2) => catalog2.features.get(id2));
    const fragmentDefault = /* @__PURE__ */ __name((key) => {
      const slash = key.indexOf("/");
      return catalog2.fragments.get(key.slice(0, slash))?.settings?.[key.slice(slash + 1)];
    }, "fragmentDefault");
    const setUser = /* @__PURE__ */ __name((key, value) => profile().call("setSetting", [key, value]), "setUser");
    const put = /* @__PURE__ */ __name((kvKey, value) => value == null ? kv.delete(kvKey) : kv.put(kvKey, value), "put");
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
      get: /* @__PURE__ */ __name(async (key) => (await workspaceSettings.resolve(key)).value, "get"),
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
      create: /* @__PURE__ */ __name(() => workspaceSettings, "create")
    });
    registry.add({
      id: Settings.id,
      level: "project",
      source: "runtime",
      create: /* @__PURE__ */ __name((handle) => {
        const name = handle.name;
        const settings = {
          async resolve(key) {
            const own = kv.get(`settings/project/${name}/${key}`);
            return own !== void 0 ? {
              value: own,
              from: "project"
            } : workspaceSettings.resolve(key);
          },
          get: /* @__PURE__ */ __name(async (key) => (await settings.resolve(key)).value, "get"),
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
      }, "create")
    });
    registry.add({
      id: Views.id,
      level: "workspace",
      source: "runtime",
      create: /* @__PURE__ */ __name(() => ({
        open: /* @__PURE__ */ __name(async (ref) => this.#hubNow().open(ref), "open"),
        reload: /* @__PURE__ */ __name(async (id2) => this.#hubNow().reload(id2), "reload"),
        close: /* @__PURE__ */ __name((id2) => this.#hubNow().remove(id2), "close"),
        list: /* @__PURE__ */ __name(async () => this.#hubNow().list(), "list"),
        get: /* @__PURE__ */ __name(async (id2) => this.#hubNow().get(id2), "get"),
        update: /* @__PURE__ */ __name(async (id2, fields) => this.#hubNow().update(id2, fields), "update"),
        connections: /* @__PURE__ */ __name(() => this.#hubObject?.connections ?? 0, "connections")
      }), "create")
    });
    registry.add({
      id: PageFiles.id,
      level: "workspace",
      source: "runtime",
      create: /* @__PURE__ */ __name(() => ({ call: /* @__PURE__ */ __name((spec, method, args) => this.#pageFiles.call(spec, method, args), "call") }), "create")
    });
    const secret = /* @__PURE__ */ __name((key) => {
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
    }, "secret");
    const fill = /* @__PURE__ */ __name(async (value) => {
      if (isVaultRef(value)) return secret(value.slice(6));
      if (Array.isArray(value)) return Promise.all(value.map(fill));
      if (value && typeof value === "object") return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([k, v]) => [k, await fill(v)])));
      return value;
    }, "fill");
    const vault = {
      keys: /* @__PURE__ */ __name(async () => await profile().call("vaultKeys", []), "keys"),
      sealed: /* @__PURE__ */ __name((key) => profile().call("vaultGet", [key]), "sealed"),
      put: /* @__PURE__ */ __name(async (key, value, options) => {
        profileWrite(options?.caller);
        const header = await profile().call("vaultHeader", []) ?? void 0;
        const answer2 = await this.#pageFiles.vault({
          op: "seal",
          header,
          value
        });
        if (answer2.header) await profile().call("vaultCreate", [answer2.header]);
        await profile().call("vaultPut", [key, answer2.sealed]);
        this.#secrets.set(key, Promise.resolve(value));
        return vaultRef(key);
      }, "put"),
      fill: /* @__PURE__ */ __name((value) => fill(value), "fill"),
      remove: /* @__PURE__ */ __name(async (key, options) => {
        profileWrite(options?.caller);
        this.#secrets.delete(key);
        await profile().call("vaultDelete", [key]);
      }, "remove")
    };
    registry.add({
      id: Vault.id,
      level: "workspace",
      source: "runtime",
      create: /* @__PURE__ */ __name(() => vault, "create")
    });
    const access = {
      of: /* @__PURE__ */ __name(({ caller }) => this.#callerAccess(caller), "of"),
      assert: /* @__PURE__ */ __name((uri, need, { caller }) => {
        if (caller) this.#check(this.#callerAccess(caller), uri, need);
      }, "assert")
    };
    registry.add({
      id: Access.id,
      level: "workspace",
      source: "runtime",
      create: /* @__PURE__ */ __name(() => access, "create")
    });
  }
};

// ../../node_modules/.pnpm/@statewalker+webrun-files-browser@0.12.1/node_modules/@statewalker/webrun-files-browser/dist/esm/index.js
var BrowserFilesApi = class {
  static {
    __name(this, "BrowserFilesApi");
  }
  rootHandle;
  lockScope;
  lockNamer;
  constructor(options) {
    this.rootHandle = options.rootHandle;
    this.lockScope = options.lockScope;
  }
  async getDirectoryHandle(path, options = {}) {
    const segments = path.split("/").filter((s) => s.length > 0);
    let current = this.rootHandle;
    for (const segment of segments) try {
      current = await current.getDirectoryHandle(segment, options);
    } catch {
      return null;
    }
    return current;
  }
  async getFileHandle(path, options = {}) {
    const normalized = normalizePath(path);
    const parentPath = dirname(normalized);
    const fileName = basename(normalized);
    const parent = await this.getDirectoryHandle(parentPath, options);
    if (!parent) return null;
    try {
      return await parent.getFileHandle(fileName, options);
    } catch {
      return null;
    }
  }
  async *read(path, options) {
    const fileHandle = await this.getFileHandle(path);
    if (!fileHandle) return;
    try {
      const file = await fileHandle.getFile();
      const start = options?.start ?? 0;
      const length = options?.length;
      const end = length !== void 0 ? start + length : file.size;
      if (start >= file.size) return;
      const bufferSize = 8192;
      let position = start;
      const actualEnd = Math.min(end, file.size);
      while (position < actualEnd) {
        const remaining = actualEnd - position;
        const toRead = Math.min(bufferSize, remaining);
        const buffer = await file.slice(position, position + toRead).arrayBuffer();
        yield new Uint8Array(buffer);
        position += buffer.byteLength;
      }
    } catch {
      return;
    }
  }
  async write(path, content2) {
    const normalized = normalizePath(path);
    const parentPath = dirname(normalized);
    const fileName = basename(normalized);
    const parent = await this.getDirectoryHandle(parentPath, { create: true });
    if (!parent) throw new Error(`Cannot create directory: ${parentPath}`);
    await this.writeFileIn(parent, fileName, content2);
  }
  /**
  * Write `content` to `fileName` in `parent`. A writable stream writes to a swap file:
  * close() commits it, abort() drops it and leaves the old file as it was. So a source
  * that fails part way keeps the old file (and a file this write created is removed
  * again) instead of committing a cut-off one.
  */
  async writeFileIn(parent, fileName, content2) {
    const existed = await parent.getFileHandle(fileName).then(() => true).catch(() => false);
    const fileHandle = await parent.getFileHandle(fileName, { create: true });
    let writable;
    let closing = false;
    try {
      writable = await fileHandle.createWritable();
      for await (const chunk of content2) await writable.write(chunk);
      closing = true;
      await writable.close();
    } catch (error) {
      if (writable && !closing) await writable.abort().catch(() => {
      });
      if (!existed) {
        if (await fileHandle.getFile().then((f) => f.size).catch(() => -1) === 0) await parent.removeEntry(fileName).catch(() => {
        });
      }
      throw error;
    }
  }
  /**
  * The File System Access API has no exclusive create, so the check and the create run
  * under a lock named after this directory and the path:
  *
  * - With the Web Locks API (`navigator.locks`, in every current browser), the lock is
  *   shared by all tabs and workers of the origin, so calls from any of them exclude
  *   each other.
  * - Without it (some test environments and polyfills), an in-memory mutex stands in,
  *   which excludes calls within this JavaScript realm only; another tab or worker is
  *   then excluded only by the existence check, which can race.
  *
  * The lock is asked for `ifAvailable`: a call that finds it held returns false at once
  * instead of waiting, since the path is being taken. (Should the holder's content then
  * fail, the path stays free, though this call has returned false.)
  *
  * When the root lies in the Origin Private File System, the lock is named by the file's
  * full path there, `webrun-files:opfs:/repo/HEAD.lock`, so instances rooted at
  * different OPFS directories take the same lock for the same file. Outside it, the
  * lock names the directory by `lockScope` when one was given, else by the handle
  * object, which only instances built on that same object share. Two instances over
  * one picked directory, from separately obtained handles, then exclude each other only
  * through the existence check: pass them the same `lockScope`.
  *
  * Writers that do not take the lock — `write`, or other programs — are not excluded.
  * The file exists, empty, while its content is written, and is removed again if the
  * content fails.
  */
  async createExclusive(path, content2) {
    const normalized = normalizePath(path);
    if (normalized === "/") return false;
    const parentPath = dirname(normalized);
    const fileName = basename(normalized);
    return withLockIfAvailable((await this.getLockNamer())(normalized), false, async () => {
      const existing = await this.getDirectoryHandle(parentPath);
      if (existing && await hasEntry(existing, fileName)) return false;
      const parent = existing ?? await this.getDirectoryHandle(parentPath, { create: true });
      if (!parent) throw new Error(`Cannot create directory: ${parentPath}`);
      await this.writeFileIn(parent, fileName, content2);
      return true;
    });
  }
  /** Names the lock for a normalized path; see {@link createExclusive}. */
  getLockNamer() {
    this.lockNamer ??= (async () => {
      try {
        const opfsRoot = await globalThis.navigator?.storage?.getDirectory?.();
        const names2 = opfsRoot && await opfsRoot.resolve(this.rootHandle);
        if (names2) {
          const rootPath = names2.map((name) => `/${name}`).join("");
          return (path) => `webrun-files:opfs:${rootPath}${path}`;
        }
      } catch {
      }
      const scope = this.lockScope ?? `handle:${handleId(this.rootHandle)}`;
      return (path) => `webrun-files:${scope}:${path}`;
    })();
    return this.lockNamer;
  }
  async mkdir(path) {
    const normalized = normalizePath(path);
    await this.getDirectoryHandle(normalized, { create: true });
  }
  /** Directory handles enumerate in no defined order, so the tree is walked in `comparePaths` order. */
  async *list(path, options) {
    yield* listInPathOrder(normalizePath(path), (dir) => this.readChildren(dir), options);
  }
  /** A directory's direct entries, in handle order; none if it does not exist. */
  async readChildren(dir) {
    const dirHandle = await this.getDirectoryHandle(dir);
    if (!dirHandle) return [];
    const infos = [];
    for await (const [name, handle] of dirHandle.entries()) {
      const entryPath = joinPath(dir, name);
      if (handle.kind === "directory") {
        infos.push({
          kind: "directory",
          name,
          path: entryPath
        });
        continue;
      }
      let file;
      try {
        file = await handle.getFile();
      } catch {
        continue;
      }
      infos.push({
        kind: "file",
        name,
        path: entryPath,
        size: file.size,
        lastModified: file.lastModified
      });
    }
    return infos;
  }
  async stats(path) {
    const normalized = normalizePath(path);
    if (normalized === "/") return { kind: "directory" };
    const fileHandle = await this.getFileHandle(normalized);
    if (fileHandle) try {
      const f = await fileHandle.getFile();
      return {
        kind: "file",
        size: f.size,
        lastModified: f.lastModified
      };
    } catch {
      return;
    }
    if (await this.getDirectoryHandle(normalized)) return { kind: "directory" };
  }
  async exists(path) {
    return await this.stats(path) !== void 0;
  }
  async remove(path) {
    const normalized = normalizePath(path);
    const parentPath = dirname(normalized);
    const name = basename(normalized);
    const parent = await this.getDirectoryHandle(parentPath);
    if (!parent) return false;
    try {
      await parent.removeEntry(name, { recursive: true });
      return true;
    } catch {
      return false;
    }
  }
  /**
  * Uses the native `FileSystemHandle.move()` where it exists (Chromium; atomic in the
  * Origin Private File System), else copies, then deletes the source.
  *
  * - Native move over an existing file: current Chromium replaces the file; versions
  *   that throw `InvalidModificationError` instead (the target exists) fall back to the
  *   copy below, which still replaces the target atomically.
  * - Other native errors: only an unsupported move (`TypeError`, `NotSupportedError`)
  *   falls back; anything else (a locked entry, no permission, ...) is rethrown. If the
  *   native move threw after the source had already moved (the source is gone and the
  *   target exists), the move counts as done and returns true.
  * - Time of check: the target is checked (below) before the native move runs, with
  *   `await`s between them, so another writer can create or change the target in that
  *   gap; the native move then decides on its own (replacing a file, or throwing).
  * - Fallback, NOT atomic as a whole: a file is copied through a writable stream,
  *   whose swap file replaces the target's content in one step on close; a directory
  *   is copied file by file. If the copy fails, the error is thrown and the source
  *   kept. If the copy succeeds but the source cannot be deleted, the delete is retried
  *   once, then a `MoveIncompleteError` is thrown: the target already holds the new
  *   content and the source still exists. False is never returned for a half-done move.
  *
  * An existing target is checked first, as POSIX `rename(2)` treats it: a file
  * replaces a file and a directory an empty directory; anything else (a file onto a
  * directory, a directory onto a file or a non-empty directory, a directory into its
  * own subtree) returns false and changes nothing. A move onto itself is a no-op.
  * The target's parent directories are created before the native move or the copy,
  * so they may be left behind even when `move` returns false.
  */
  async move(source, target) {
    const sourcePath = normalizePath(source);
    const targetPath = normalizePath(target);
    const sourceStats = await this.stats(sourcePath);
    if (!sourceStats) return false;
    if (sourcePath === targetPath) return true;
    if (sourcePath === "/" || targetPath.startsWith(`${sourcePath}/`)) return false;
    const targetStats = await this.stats(targetPath);
    if (targetStats) {
      if (targetStats.kind !== sourceStats.kind) return false;
      if (targetStats.kind === "directory" && !await isEmpty(this.list(targetPath))) return false;
    }
    const sourceHandle = sourceStats.kind === "file" ? await this.getFileHandle(sourcePath) : await this.getDirectoryHandle(sourcePath);
    if (!sourceHandle) return false;
    const targetParent = await this.getDirectoryHandle(dirname(targetPath), { create: true });
    if (!targetParent) return false;
    if (typeof sourceHandle.move === "function") try {
      await sourceHandle.move(targetParent, basename(targetPath));
      return true;
    } catch (error) {
      if (!await this.exists(sourcePath) && await this.exists(targetPath)) return true;
      if (!canFallBack(error, targetStats !== void 0)) throw error;
    }
    if (!await this.copy(sourcePath, targetPath)) return false;
    await removeMovedSource(this, sourcePath, targetPath);
    return true;
  }
  async copy(source, target) {
    const sourcePath = normalizePath(source);
    const targetPath = normalizePath(target);
    const sourceStats = await this.stats(source);
    if (!sourceStats) return false;
    if (sourceStats.kind === "file") {
      const sourceHandle = await this.getFileHandle(sourcePath);
      if (!sourceHandle) return false;
      const sourceFile = await sourceHandle.getFile();
      const targetParentPath = dirname(targetPath);
      const targetFileName = basename(targetPath);
      const targetParent = await this.getDirectoryHandle(targetParentPath, { create: true });
      if (!targetParent) return false;
      await this.writeFileIn(targetParent, targetFileName, fileChunks(sourceFile));
      return true;
    }
    await this.getDirectoryHandle(targetPath, { create: true });
    for await (const entry of this.list(source, { recursive: true })) {
      if (entry.kind === "directory") continue;
      const newTargetPath = targetPath + entry.path.substring(sourcePath.length);
      const entryHandle = await this.getFileHandle(entry.path);
      if (!entryHandle) continue;
      const entryFile = await entryHandle.getFile();
      const newTargetParentPath = dirname(newTargetPath);
      const newTargetFileName = basename(newTargetPath);
      const newTargetParent = await this.getDirectoryHandle(newTargetParentPath, { create: true });
      if (!newTargetParent) continue;
      await this.writeFileIn(newTargetParent, newTargetFileName, fileChunks(entryFile));
    }
    return true;
  }
};
async function* fileChunks(file) {
  const reader = file.stream().getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {
    });
  }
}
__name(fileChunks, "fileChunks");
function canFallBack(error, targetExisted) {
  if (error instanceof TypeError) return true;
  const name = error?.name;
  if (name === "NotSupportedError") return true;
  return name === "InvalidModificationError" && targetExisted;
}
__name(canFallBack, "canFallBack");
async function isEmpty(entries2) {
  for await (const _ of entries2) return false;
  return true;
}
__name(isEmpty, "isEmpty");
async function hasEntry(parent, name) {
  for (const get of [() => parent.getFileHandle(name), () => parent.getDirectoryHandle(name)]) try {
    await get();
    return true;
  } catch (error) {
    if (error?.name === "TypeMismatchError") return true;
  }
  return false;
}
__name(hasEntry, "hasEntry");
var handleIds = /* @__PURE__ */ new WeakMap();
function handleId(handle) {
  let id2 = handleIds.get(handle);
  if (id2 === void 0) {
    id2 = crypto.randomUUID();
    handleIds.set(handle, id2);
  }
  return id2;
}
__name(handleId, "handleId");
var localLocks = /* @__PURE__ */ new Set();
async function withLockIfAvailable(name, busy, task) {
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(name, {
    mode: "exclusive",
    ifAvailable: true
  }, (lock) => lock ? task() : busy);
  if (localLocks.has(name)) return busy;
  localLocks.add(name);
  try {
    return await task();
  } finally {
    localLocks.delete(name);
  }
}
__name(withLockIfAvailable, "withLockIfAvailable");

// ../../packages/core.host.browser/dist/backends.js
registerFilesBackend("opfs", async ({ root }) => {
  const opfs = await navigator.storage.getDirectory();
  return new BrowserFilesApi({ rootHandle: await opfs.getDirectoryHandle(`pm-${root}`, { create: true }) });
});
registerFilesBackend("local", async ({ handle }) => {
  if (!handle) throw new Error('The "local" backend needs a folder handle key');
  const rootHandle = await folderHandles.get(handle);
  if (!rootHandle) throw new Error(`No folder handle "${handle}" in this origin`);
  const state = await rootHandle.queryPermission?.({ mode: "readwrite" }) ?? "granted";
  if (state !== "granted") throw new Error(`Permission for folder "${handle}" not granted (${state}): pick it again`);
  return new BrowserFilesApi({ rootHandle });
});

// ../../packages/core.host.workerd/dist/cloudflare.js
var fragmentBinding = /* @__PURE__ */ __name((id2) => `FRAGMENT__${id2.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`, "fragmentBinding");
function fragmentsOverServices(env2) {
  const bindings = env2;
  return { getByName(name) {
    const id2 = name.slice(name.lastIndexOf("/") + 1);
    return {
      call: /* @__PURE__ */ __name((async (method, args) => {
        const service = bindings[fragmentBinding(id2)];
        if (!service) throw new Error(`No Worker for fragment "${id2}" in this deployment`);
        return service.call(name, method, args);
      }), "call"),
      fetch: /* @__PURE__ */ __name(async () => new Response("Not found", { status: 404 }), "fetch")
    };
  } };
}
__name(fragmentsOverServices, "fragmentsOverServices");
function cellEnv(env2) {
  return env2.FRAGMENT ? env2 : {
    ...env2,
    FRAGMENT: fragmentsOverServices(env2)
  };
}
__name(cellEnv, "cellEnv");

// cells:cloudflare:workers
var m = globalThis.__cellsWorkersModule;
var DurableObject = m.DurableObject;
var RpcPromise = m.RpcPromise;
var RpcProperty = m.RpcProperty;
var RpcStub = m.RpcStub;
var RpcTarget = m.RpcTarget;
var ServiceStub = m.ServiceStub;
var Span = m.Span;
var WorkerEntrypoint = m.WorkerEntrypoint;
var WorkflowEntrypoint = m.WorkflowEntrypoint;
var abortIsolate = m.abortIsolate;
var restore = m.restore;
var tracing = m.tracing;
var env = globalThis.__cellsProjectScope?.env ?? {};
var exports = globalThis.__cellsProjectScope?.exports ?? {};
var waitUntil = /* @__PURE__ */ ((s) => (p) => s?.waitUntil(p))(globalThis.__cellsProjectScope);

// ../../packages/core.edge/dist/mcp.js
var PROTOCOL = "2025-06-18";
var text = /* @__PURE__ */ __name((value) => [{
  type: "text",
  text: JSON.stringify(value ?? null)
}], "text");
var failure = /* @__PURE__ */ __name((message2) => ({
  content: [{
    type: "text",
    text: message2
  }],
  isError: true
}), "failure");
async function answer(message2, enter2) {
  const { method, params = {} } = message2;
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
    const reply = await enter2("tools", []);
    if ("status" in reply) throw Object.assign(new Error(reply.error), { code: -32001 });
    return { tools: reply.value };
  }
  if (method === "tools/call") {
    let reply;
    try {
      reply = await enter2("tool", [params.name, params.arguments ?? {}]);
    } catch (e) {
      return failure(e.message);
    }
    if ("status" in reply && reply.status === 404) throw Object.assign(new Error(reply.error), { code: -32602 });
    if ("status" in reply) return failure(reply.error);
    const value = reply.value;
    return {
      content: text(value),
      ...value && typeof value === "object" && !Array.isArray(value) ? { structuredContent: value } : {}
    };
  }
  throw Object.assign(/* @__PURE__ */ new Error(`Method not found: ${method}`), { code: -32601 });
}
__name(answer, "answer");
async function mcp(request2, enter2) {
  if (request2.method !== "POST") return new Response(null, { status: 405 });
  let message2;
  try {
    message2 = await request2.json();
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
  if (message2.id === void 0) return new Response(null, { status: 202 });
  try {
    return Response.json({
      jsonrpc: "2.0",
      id: message2.id,
      result: await answer(message2, enter2)
    });
  } catch (e) {
    const { code = -32603, message: text3 } = e;
    return Response.json({
      jsonrpc: "2.0",
      id: message2.id,
      error: {
        code,
        message: text3
      }
    });
  }
}
__name(mcp, "mcp");

// ../../packages/core.edge/dist/edge.js
var BINDINGS = {
  runtime: "RUNTIME",
  fragment: "FRAGMENT",
  profile: "PROFILE"
};
var failed = /* @__PURE__ */ __name((e, status = 500) => Response.json({ error: String(e?.message ?? e) }, { status }), "failed");
var stub = /* @__PURE__ */ __name((env2, kind, name) => env2[BINDINGS[kind]].getByName(name), "stub");
async function enter(env2, caller, name, method, args) {
  return await stub(env2, "runtime", name).call("entry", [
    caller.token,
    name,
    method,
    args,
    caller.peer
  ]);
}
__name(enter, "enter");
async function api(request2, env2, caller, method) {
  const { name, args = [] } = await request2.json();
  try {
    const reply = await enter(env2, caller, name, method, args);
    if ("status" in reply) return failed(reply.error, reply.status);
    return Response.json({ value: reply.value ?? null });
  } catch (e) {
    return failed(e);
  }
}
__name(api, "api");
async function debug(request2, env2, kind, method) {
  const { name, args = [] } = await request2.json();
  try {
    return Response.json({ value: await stub(env2, kind, name).call(method, args) ?? null });
  } catch (e) {
    return failed(e);
  }
}
__name(debug, "debug");
async function content(request2, url, env2, caller) {
  const name = url.searchParams.get("name");
  const uri = url.searchParams.get("uri");
  if (!name || !uri) return failed("content: name and uri", 400);
  try {
    if (request2.method === "GET") {
      const reply = await enter(env2, caller, name, "readContent", [uri]);
      if ("status" in reply) return failed(reply.error, reply.status);
      const found = reply.value;
      if (!found) return failed(`No content at ${uri}`, 404);
      return new Response(found.bytes, { headers: { "content-type": found.mime } });
    }
    if (request2.method === "PUT") {
      const reply = await enter(env2, caller, name, "writeContent", [uri, new Uint8Array(await request2.arrayBuffer())]);
      if ("status" in reply) return failed(reply.error, reply.status);
      return new Response(null, { status: 204 });
    }
  } catch (e) {
    return failed(e);
  }
  return failed(`content: ${request2.method}`, 405);
}
__name(content, "content");
async function devLogin(request2, env2) {
  const { user } = await request2.json();
  if (typeof user !== "string" || !/^[a-z0-9-]+$/.test(user)) return failed("dev-login: user", 400);
  if (!env2.AUTH_SECRET_KEY) return failed("dev-login: no signing key", 500);
  return Response.json({ token: issueToken(env2.AUTH_SECRET_KEY, user) });
}
__name(devLogin, "devLogin");
async function edge(request2, env2, peer) {
  const url = new URL(request2.url);
  const [, root, kind = "", method = ""] = url.pathname.split("/");
  if (request2.method === "POST" && url.pathname === "/auth/dev-login" && env2.AUTH_DEV === "1") return devLogin(request2, env2);
  if (request2.method === "POST" && root === "debug" && env2.DEBUG_API === "1" && isKind(kind)) return debug(request2, env2, kind, method);
  const api_ = root === "api" && kind === "runtime";
  const ws = connectionOf(url.pathname);
  const tools = root === "mcp" && !!kind && !!method;
  if (!api_ && !ws && !tools) return failed(`No route ${request2.method} ${url.pathname}`, 404);
  const token = bearer(request2);
  try {
    verifyToken2(token, env2.AUTH_PUBLIC_KEY);
  } catch (e) {
    if (e instanceof AuthError) return failed(e, e.status);
    throw e;
  }
  const caller = {
    token,
    peer
  };
  if (ws && peer) return failed("No WebSocket across peers", 404);
  if (ws) return stub(env2, "runtime", ws.name).fetch(request2);
  if (tools) {
    const name = url.pathname.split("/").slice(2).map(decodeURIComponent).join("/");
    return mcp(request2, (m2, args) => enter(env2, caller, name, m2, args));
  }
  if (method === "content") return content(request2, url, env2, caller);
  if (request2.method === "POST" && isPublic(method)) return api(request2, env2, caller, method);
  return failed(`No route ${request2.method} ${url.pathname}`, 404);
}
__name(edge, "edge");

// ../../packages/core.host.workerd/dist/worker.js
function runtimeWorker(catalog2) {
  class Cell extends DurableObject {
    static {
      __name(this, "Cell");
    }
    call(method, args = []) {
      return dispatch(this.kind, this.cell, method, args);
    }
  }
  class AppRuntimeDO2 extends Cell {
    static {
      __name(this, "AppRuntimeDO");
    }
    kind = "runtime";
    cell = new RuntimeCell(this.ctx.storage, cellEnv(this.env), catalog2, {
      set: /* @__PURE__ */ __name((at) => void this.ctx.storage.setAlarm(at), "set"),
      delete: /* @__PURE__ */ __name(() => void this.ctx.storage.deleteAlarm(), "delete")
    });
    /** The Durable Object's alarm: a removed runtime's window closing (runtime-cell.ts). */
    alarm() {
      return this.cell.alarm();
    }
    /** A subscriber connection to the view hub (/ws/runtime/…), or a page's storage connection
    * (/ws/storage/…: the storages it holds, @statewalker/core.app-runtime's page-files.ts). */
    fetch(request2) {
      if (request2.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("expected a WebSocket upgrade", { status: 426 });
      const at = connectionOf(new URL(request2.url).pathname);
      if (!at) return new Response("expected /ws/<kind>/<runtime>", { status: 404 });
      const admitted = this.cell.admit(bearer(request2) ?? "", at.name, at.kind);
      if ("status" in admitted) return Response.json({ error: admitted.error }, admitted);
      const pair = new WebSocketPair();
      const [client, server2] = [pair[0], pair[1]];
      server2.accept();
      const stop = this.cell.connect(at.kind, socketPort(server2), admitted, () => server2.close(1008, "access taken back"));
      server2.addEventListener("close", () => stop());
      server2.addEventListener("error", () => stop());
      return new Response(null, {
        status: 101,
        webSocket: client
      });
    }
  }
  class FragmentDO2 extends Cell {
    static {
      __name(this, "FragmentDO");
    }
    kind = "fragment";
    cell = new FragmentCell(this.ctx.storage, catalog2, this.env.RUNTIME);
  }
  class ProfileDO2 extends Cell {
    static {
      __name(this, "ProfileDO");
    }
    kind = "profile";
    cell = new ProfileCell(this.ctx.storage);
  }
  return {
    AppRuntimeDO: AppRuntimeDO2,
    FragmentDO: FragmentDO2,
    ProfileDO: ProfileDO2,
    default: { fetch: /* @__PURE__ */ __name((request2, env2) => edge(request2, cellEnv(env2)), "fetch") }
  };
}
__name(runtimeWorker, "runtimeWorker");

// ../../fragments/org.statewalker.hello/dist/api.js
var ID2 = "org.statewalker.hello";
var Greet = commandToken(`${ID2}/greet`, {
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
var CountGreetings = commandToken(`${ID2}/greetings`, {
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    type: "object",
    properties: {},
    additionalProperties: false
  }
});
var ShowHello = commandToken(`${ID2}/show`, { access: "read" });
var HELLO_VIEW = "hello";
var HELLO_TYPE = `${ID2}/hello`;

// ../../fragments/system.l10n/dist/api.js
var ID3 = "system.l10n";
var LOCALE_SETTING = `${ID3}/locale`;
var L10n = adapterToken(`${ID3}/api`);

// ../../fragments/org.statewalker.hello/dist/commands.js
var textsOf = /* @__PURE__ */ __name((workspace) => workspace.require(L10n).translator(ID2), "textsOf");
var commands = /* @__PURE__ */ __name((f) => [
  command(Greet, async (scope, { name }) => {
    const t = await textsOf(scope.workspace);
    const who = String(name ?? "").trim();
    if (!who || who.length > 100) throw new Error(t("error.name", "A name of 1 to {max} characters", { max: String(100) }));
    const count = await f.server.greet(who);
    const greeting = String(await f.setting(scope.workspace, "greeting") ?? "Hello");
    const views3 = scope.workspace.require(Views);
    if ((await views3.list()).includes("hello")) views3.reload(HELLO_VIEW).catch(() => {
    });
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
], "commands");
var menus = /* @__PURE__ */ __name(() => [menu(ShowHello, {
  menu: "view",
  title: "Hello",
  group: "5",
  icon: "info"
})], "menus");

// ../../fragments/org.statewalker.hello/dist/server.js
var server = defineServer({
  greetings: /* @__PURE__ */ __name(({ kv }) => ({
    count: kv.get("count") ?? 0,
    last: kv.get("last") ?? null
  }), "greetings"),
  greet: /* @__PURE__ */ __name(({ kv }, name) => {
    const count = (kv.get("count") ?? 0) + 1;
    kv.put("count", count);
    kv.put("last", name);
    return count;
  }, "greet")
});

// ../../packages/core.a2ui/dist/messages.js
var text2 = /* @__PURE__ */ __name((id2, value, variant = "body") => variant.startsWith("h") ? ui.component(id2, "Heading", {
  text: value,
  level: Number(variant.slice(1))
}) : ui.text(id2, value, { variant }), "text");
var column = /* @__PURE__ */ __name((id2, children2, extra = {}) => ui.column(id2, children2, { ...extra }), "column");
var row = /* @__PURE__ */ __name((id2, children2, extra = {}) => ui.row(id2, children2, {
  align: "center",
  ...extra
}), "row");
var field = /* @__PURE__ */ __name((id2, label, value, variant = "shortText") => ui.component(id2, "TextField", {
  label,
  value,
  variant
}), "field");
var act = /* @__PURE__ */ __name((id2, label, action, context = {}, variant = "default") => ui.button(id2, label, action, {
  variant,
  context,
  base: false
}), "act");

// ../../fragments/org.statewalker.hello/dist/views.js
var views = /* @__PURE__ */ __name((f) => [viewType({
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
  components: /* @__PURE__ */ __name(() => [
    column("root", [
      "title",
      "form",
      "message",
      "count"
    ]),
    text2("title", bind("/title"), "h4"),
    row("form", ["name", "greet"]),
    field("name", bind("/labels/name"), bind("/name")),
    ...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
    text2("message", bind("/message")),
    text2("count", bind("/count"), "caption")
  ], "components"),
  actions: {
    /** Greets the name in the field; a refused name shows why. */
    async greet({ object, scope }) {
      try {
        const { message: message2 } = await scope.runtime.run(Greet, { name: String(object.fields.name) });
        object.data.message = message2;
      } catch (e) {
        object.data.message = String(e.message ?? e);
      }
    }
  }
})], "views");

// ../../fragments/org.statewalker.hello/dist/index.js
var src_default = defineFragment({
  id: ID2,
  version: "1.0.0",
  title: "Hello",
  settings: { greeting: "Hello" },
  requires: [L10n, Views],
  server,
  contributes: /* @__PURE__ */ __name((f) => [
    ...views(f),
    ...commands(f),
    ...menus(),
    settingsGroup({
      id: `${ID2}/hello`,
      title: "Hello",
      order: 30
    }),
    setting({
      key: "greeting",
      group: `${ID2}/hello`,
      title: "Greeting",
      description: "The word a greeting starts with",
      type: "string"
    })
  ], "contributes")
});

// ../../fragments/system.l10n/dist/format.js
function formatMessage(text3, params = {}, locale) {
  return text3.replace(/\{([\w.-]+)\}/g, (whole, name) => {
    const value = params[name];
    if (value === void 0) return whole;
    return formatValue(value, locale);
  });
}
__name(formatMessage, "formatMessage");
function formatValue(value, locale) {
  try {
    if (typeof value === "number" || typeof value === "bigint") return new Intl.NumberFormat(locale).format(value);
    if (value instanceof Date) return new Intl.DateTimeFormat(locale).format(value);
    if (Array.isArray(value) && value.every((v) => typeof v === "string")) return new Intl.ListFormat(locale).format(value);
  } catch {
  }
  return String(value);
}
__name(formatValue, "formatValue");
function canonicalLocale(locale) {
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    return;
  }
}
__name(canonicalLocale, "canonicalLocale");
function localeChain(locale) {
  const parts = locale.split("-");
  const chain = [];
  for (let n = parts.length; n > 0; n--) chain.push(parts.slice(0, n).join("-"));
  return chain;
}
__name(localeChain, "localeChain");
function languageName(tag, inLocale = tag) {
  try {
    const name = new Intl.DisplayNames([inLocale], { type: "language" }).of(tag) ?? tag;
    return name.charAt(0).toLocaleUpperCase(inLocale) + name.slice(1);
  } catch {
    return tag;
  }
}
__name(languageName, "languageName");

// ../../fragments/system.l10n/dist/l10n.js
var same2 = /* @__PURE__ */ __name((a, b) => a.toLowerCase() === b.toLowerCase(), "same");
function translator(bundles, namespace, locale) {
  const chain = [...localeChain(locale), "en"].filter((l, i, all) => all.findIndex((x) => same2(x, l)) === i);
  const ours = bundles.filter((b) => b.namespace === namespace);
  const tiers = chain.flatMap((l) => {
    const here = ours.filter((b) => same2(b.locale, l));
    return [...here.filter((b) => b.owner).sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0)), ...here.filter((b) => !b.owner)];
  });
  const find = /* @__PURE__ */ __name((key) => tiers.find((b) => key in b.messages)?.messages[key], "find");
  const plural = new Intl.PluralRules(locale);
  const t = /* @__PURE__ */ __name((key, english, params) => {
    const count = params?.count;
    const text3 = (typeof count === "number" ? find(`${key}.${plural.select(count)}`) : void 0) ?? find(key) ?? english;
    return formatMessage(text3, params, locale);
  }, "t");
  return Object.assign(t, { locale });
}
__name(translator, "translator");
function assetUrl(assets, namespace, file, locale) {
  const ours = assets.filter((a) => a.namespace === namespace && a.files.includes(file));
  const found = localeChain(locale).map((l) => ours.find((a) => a.locale && same2(a.locale, l))).find(Boolean) ?? ours.find((a) => !a.locale);
  return found && `fragments/${found.source}/assets/${file}`;
}
__name(assetUrl, "assetUrl");
var WorkspaceL10n = class {
  static {
    __name(this, "WorkspaceL10n");
  }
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
      if (tag && !tags.some((t) => same2(t, tag))) tags.push(tag);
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
    const t = /* @__PURE__ */ __name((source) => {
      const found = bySource.get(source) ?? translator(bundles, source, locale);
      bySource.set(source, found);
      return found;
    }, "t");
    return items.map((item) => ({
      ...item,
      title: t(item.source)(`menus.${item.menu}.${item.command}`, item.title),
      ...item.icon?.startsWith("asset:") ? { icon: assetUrl(assets, item.source, item.icon.slice(6), locale) } : {}
    }));
  }
};

// ../../fragments/system.l10n/dist/index.js
var src_default2 = defineFragment({
  id: ID3,
  version: "1.0.0",
  title: "Language",
  settings: { locale: "en" },
  requires: [Settings],
  contributes: /* @__PURE__ */ __name(() => [provide(L10n, {
    level: "workspace",
    create: /* @__PURE__ */ __name((ws) => new WorkspaceL10n(ws), "create")
  }), setting({
    key: "locale",
    group: "appearance",
    order: -1,
    title: "Display language",
    description: "The language of menus, views and dialogs",
    type: "choice",
    choices: /* @__PURE__ */ __name(async (workspace) => workspace.require(L10n).locales().map((tag) => ({
      value: tag,
      label: languageName(tag)
    })), "choices")
  })], "contributes")
});

// ../../fragments/system.l10n.l10n-de/dist/messages.js
var messages_default = {
  "settings.locale.title": "Anzeigesprache",
  "settings.locale.description": "Die Sprache von Men\xFCs, Ansichten und Dialogen"
};

// ../../fragments/system.l10n.l10n-de/dist/index.js
var src_default3 = defineSidecar({
  of: ID3,
  locale: "de",
  messages: messages_default
});

// ../../fragments/system.l10n.l10n-fr/dist/messages.js
var messages_default2 = {
  "settings.locale.title": "Langue d'affichage",
  "settings.locale.description": "La langue des menus, des vues et des dialogues"
};

// ../../fragments/system.l10n.l10n-fr/dist/index.js
var src_default4 = defineSidecar({
  of: ID3,
  locale: "fr",
  messages: messages_default2
});

// ../../fragments/system.l10n.l10n-ru/dist/messages.js
var messages_default3 = {
  "settings.locale.title": "\u042F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430",
  "settings.locale.description": "\u042F\u0437\u044B\u043A \u043C\u0435\u043D\u044E, \u0432\u0438\u0434\u043E\u0432 \u0438 \u0434\u0438\u0430\u043B\u043E\u0433\u043E\u0432"
};

// ../../fragments/system.l10n.l10n-ru/dist/index.js
var src_default5 = defineSidecar({
  of: ID3,
  locale: "ru",
  messages: messages_default3
});

// ../../fragments/system.workbench/dist/api.js
var ID4 = "system.workbench";
var THEME_SETTING = `${ID4}/theme`;
var WORKBENCH_VIEW = "workbench";
var SETTINGS_VIEW = "settings";
var Workbench = adapterToken(`${ID4}/api`);
var ShowWorkbench = commandToken(`${ID4}/show`);
var ShowSettings = commandToken(`${ID4}/settings`);
var SetSetting = commandToken(`${ID4}/set-setting`);
var SetLanguage = commandToken(`${ID4}/set-language`);
var ToggleTheme = commandToken(`${ID4}/toggle-theme`);
var Notify = commandToken(`${ID4}/notify`);

// ../../fragments/system.workbench/dist/state.js
var WORKBENCH_TYPE = `${ID4}/workbench`;
var WorkbenchState = class {
  static {
    __name(this, "WorkbenchState");
  }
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
    const views3 = this.#workspace.require(Views);
    views3.open({
      id: WORKBENCH_VIEW,
      type: WORKBENCH_TYPE
    }).then(() => {
      views3.reload(WORKBENCH_VIEW);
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
  notify(level, message2) {
    this.notifications = [...this.notifications, {
      id: `note-${++this.#next}`,
      level,
      message: message2,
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
  answer(id2, answer2) {
    const i = this.#dialogs.findIndex((d) => d.id === id2);
    if (i < 0) throw new Error(`No dialog ${id2} (answered already?)`);
    const [dialog] = this.#dialogs.splice(i, 1);
    dialog?.resolve(answer2);
  }
  dismiss(id2) {
    this.notifications = this.notifications.filter((n) => n.id !== id2);
  }
};

// ../../fragments/system.workbench/dist/views.js
var SETTINGS_TYPE = `${ID4}/settings`;
var BAR = {
  file: "File",
  edit: "Edit",
  view: "View",
  help: "Help"
};
var pageKeys = /* @__PURE__ */ __name((workspace) => workspace.registry.bundles().filter((b) => b.namespace === ID4).flatMap((b) => Object.keys(b.messages).filter((k) => k.startsWith("page."))), "pageKeys");
var stateOf = /* @__PURE__ */ __name((workspace) => workspace.require(Workbench), "stateOf");
var message = /* @__PURE__ */ __name((e) => String(e?.message ?? e), "message");
var views2 = /* @__PURE__ */ __name(() => [viewType({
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
    const t = await l10n.translator(ID4);
    const items = await l10n.menus(workspace.registry.menus());
    const names2 = [...new Set(items.map((m2) => m2.menu))];
    const bar = [...Object.keys(BAR), ...names2.filter((n) => !(n in BAR) && !n.includes("/") && n !== "settings")];
    object.data.menus = {
      bar: bar.map((id2) => ({
        id: id2,
        title: t(`menus.${id2}.title`, BAR[id2] ?? id2[0]?.toUpperCase() + id2.slice(1)),
        items: items.filter((m2) => m2.menu === id2).sort((a, b) => (a.group ?? "").localeCompare(b.group ?? ""))
      })).filter((m2) => m2.items.length),
      context: items.filter((m2) => m2.menu.includes("/"))
    };
    const state = stateOf(workspace);
    object.data.dialog = state.current();
    object.data.notifications = state.notifications;
    object.data.focus = state.focused;
    object.data.locale = t.locale;
    object.data.texts = Object.fromEntries([...new Set(pageKeys(workspace))].flatMap((key) => {
      const text3 = t(key, "");
      return text3 ? [[key, text3]] : [];
    }));
    object.data.theme = await workspace.require(Settings).get("system.workbench/theme") ?? "light";
  },
  components: /* @__PURE__ */ __name(() => [{
    id: "root",
    component: "Workbench"
  }], "components"),
  actions: {
    async run({ input, scope }) {
      const command2 = String(input.command);
      const state = stateOf(scope.workspace);
      scope.runtime.run(commandToken(command2), input.args ?? {}).catch((e) => state.notify("error", message(e)));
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
    const tOf = /* @__PURE__ */ __name(async (source = ID4) => {
      const t = texts.get(source) ?? await l10n.translator(source);
      texts.set(source, t);
      return t;
    }, "tOf");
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
        ...choices ? { choices: choices.map((c2) => ({
          ...c2,
          label: t(`${key}.choices.${c2.value}`, c2.label)
        })) } : {},
        value: value ?? null,
        from,
        default: scopes.default ?? null,
        user: scopes.user ?? null,
        workspace: scopes.workspace ?? null
      };
    }));
    object.data.pages = await l10n.menus(workspace.registry.menus("settings"));
    const views3 = workspace.require(Views);
    for (const g of groups) if (g.view) views3.open(g.view);
  },
  components: /* @__PURE__ */ __name(() => [{
    id: "root",
    component: "SettingsDialog"
  }], "components"),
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
})], "views");

// ../../fragments/system.workbench/dist/index.js
var src_default6 = defineFragment({
  id: ID4,
  version: "1.0.0",
  title: "Workbench",
  settings: { theme: "light" },
  assets: ["language.svg"],
  requires: [
    Views,
    Settings,
    L10n
  ],
  contributes: /* @__PURE__ */ __name(() => [
    provide(Workbench, {
      level: "workspace",
      create: /* @__PURE__ */ __name((ws) => new WorkbenchState(ws), "create")
    }),
    ...views2(),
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
      const views3 = workspace.require(Views);
      for (const id2 of await views3.list()) views3.reload(id2);
      return { key };
    }, "Set a setting"),
    command(Notify, async ({ workspace }, { level = "info", message: message2 }) => {
      workspace.require(Workbench).notify(level, message2);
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
        const t = await l10n.translator(ID4);
        const { choice } = await workspace.require(Workbench).ask({
          title: t("language.title", "Display Language"),
          message: t("language.message", "Menus, views and dialogs follow at once. Now: {current}.", { current: l10n.languageName(current) }),
          choices: [...l10n.locales().map((tag2) => ({
            id: tag2,
            label: l10n.languageName(tag2),
            variant: tag2 === current ? "primary" : void 0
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
      title: "Display Language\u2026",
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
  ], "contributes")
});

// ../../fragments/system.workbench.l10n-de/dist/messages.js
var messages_default4 = {
  "menus.file.title": "Datei",
  "menus.edit.title": "Bearbeiten",
  "menus.view.title": "Ansicht",
  "menus.help.title": "Hilfe",
  "menus.view.system.workbench/settings": "Einstellungen",
  "menus.view.system.workbench/toggle-theme": "Dunkelmodus umschalten",
  "settingsGroups.appearance.title": "Darstellung",
  "settingsGroups.appearance.description": "Wie die Arbeitsfl\xE4che aussieht und spricht",
  "settings.theme.title": "Farbschema",
  "settings.theme.choices.light": "Hell",
  "settings.theme.choices.dark": "Dunkel",
  "page.dialog.ok": "OK",
  "page.dialog.cancel": "Abbrechen",
  "page.notifications": "Benachrichtigungen",
  "page.notifications.dismiss": "Schlie\xDFen",
  "page.menu.bar": "Men\xFCleiste",
  "page.menu.context": "Kontextmen\xFC",
  "page.menu.mountLocal": "Lokalen Ordner einh\xE4ngen\u2026",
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
  "page.panel.column.size": "Gr\xF6\xDFe",
  "page.panel.column.modified": "Ge\xE4ndert",
  "page.panel.column.type": "Typ",
  "page.settings.title": "Einstellungen",
  "page.settings.search": "Einstellungen durchsuchen",
  "page.settings.found": "{count} gefunden",
  "page.settings.close": "Schlie\xDFen",
  "page.settings.scope": "Bereich",
  "page.settings.scope.user": "Benutzer",
  "page.settings.scope.workspace": "Arbeitsbereich",
  "page.settings.groups": "Einstellungsgruppen",
  "page.settings.none": "Keine Einstellungen gefunden",
  "page.settings.overridden": "Auch im Arbeitsbereich gesetzt: dort gilt es",
  "page.settings.alsoUser": "Auch beim Benutzer gesetzt",
  "page.settings.reset": "{title} zur\xFCcksetzen",
  "page.settings.resetIn": "Zur\xFCcksetzen ({scope})",
  "menus.view.system.workbench/set-language": "Anzeigesprache\u2026",
  "language.title": "Anzeigesprache",
  "language.message": "Men\xFCs, Ansichten und Dialoge folgen sofort. Jetzt: {current}.",
  "language.cancel": "Abbrechen"
};

// ../../fragments/system.workbench.l10n-de/dist/index.js
var src_default7 = defineSidecar({
  of: ID4,
  locale: "de",
  messages: messages_default4,
  assets: ["language.svg"]
});

// ../../fragments/system.workbench.l10n-fr/dist/messages.js
var messages_default5 = {
  "menus.file.title": "Fichier",
  "menus.edit.title": "\xC9dition",
  "menus.view.title": "Affichage",
  "menus.help.title": "Aide",
  "menus.view.system.workbench/settings": "Param\xE8tres",
  "menus.view.system.workbench/toggle-theme": "Basculer le mode sombre",
  "settingsGroups.appearance.title": "Apparence",
  "settingsGroups.appearance.description": "L'aspect et la langue de l'atelier",
  "settings.theme.title": "Th\xE8me",
  "settings.theme.choices.light": "Clair",
  "settings.theme.choices.dark": "Sombre",
  "page.dialog.ok": "OK",
  "page.dialog.cancel": "Annuler",
  "page.notifications": "Notifications",
  "page.notifications.dismiss": "Fermer",
  "page.menu.bar": "Barre de menus",
  "page.menu.context": "Menu contextuel",
  "page.menu.mountLocal": "Monter un dossier local\u2026",
  "page.menu.grantAgain": "Accorder \xE0 nouveau l'acc\xE8s aux dossiers",
  "page.views": "Vues",
  "page.stack.files": "Fichiers",
  "page.host.browser": "CellB dans cet onglet",
  "page.host.server": "serveur",
  "page.panel.explorer": "Explorateur",
  "page.panel.properties": "Propri\xE9t\xE9s",
  "page.panel.storages": "Stockages S3",
  "page.panel.files": "Panneau {n}",
  "page.panel.breadcrumb": "Fil d'Ariane",
  "page.panel.column.name": "Nom",
  "page.panel.column.size": "Taille",
  "page.panel.column.modified": "Modifi\xE9",
  "page.panel.column.type": "Type",
  "page.settings.title": "Param\xE8tres",
  "page.settings.search": "Rechercher dans les param\xE8tres",
  "page.settings.found": "{count} trouv\xE9s",
  "page.settings.close": "Fermer",
  "page.settings.scope": "Port\xE9e",
  "page.settings.scope.user": "Utilisateur",
  "page.settings.scope.workspace": "Espace de travail",
  "page.settings.groups": "Groupes de param\xE8tres",
  "page.settings.none": "Aucun param\xE8tre trouv\xE9",
  "page.settings.overridden": "L'espace de travail le d\xE9finit aussi : c'est lui qui l'emporte",
  "page.settings.alsoUser": "D\xE9fini aussi pour l'utilisateur",
  "page.settings.reset": "R\xE9initialiser {title}",
  "page.settings.resetIn": "R\xE9initialiser ({scope})",
  "menus.view.system.workbench/set-language": "Langue d'affichage\u2026",
  "language.title": "Langue d'affichage",
  "language.message": "Menus, vues et dialogues suivent aussit\xF4t. Actuellement : {current}.",
  "language.cancel": "Annuler"
};

// ../../fragments/system.workbench.l10n-fr/dist/index.js
var src_default8 = defineSidecar({
  of: ID4,
  locale: "fr",
  messages: messages_default5,
  assets: ["language.svg"]
});

// ../../fragments/system.workbench.l10n-ru/dist/messages.js
var messages_default6 = {
  "menus.file.title": "\u0424\u0430\u0439\u043B",
  "menus.edit.title": "\u041F\u0440\u0430\u0432\u043A\u0430",
  "menus.view.title": "\u0412\u0438\u0434",
  "menus.help.title": "\u0421\u043F\u0440\u0430\u0432\u043A\u0430",
  "menus.view.system.workbench/settings": "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",
  "menus.view.system.workbench/toggle-theme": "\u0422\u0451\u043C\u043D\u0430\u044F \u0442\u0435\u043C\u0430 \u0432\u043A\u043B./\u0432\u044B\u043A\u043B.",
  "settingsGroups.appearance.title": "\u0412\u043D\u0435\u0448\u043D\u0438\u0439 \u0432\u0438\u0434",
  "settingsGroups.appearance.description": "\u041A\u0430\u043A \u0432\u044B\u0433\u043B\u044F\u0434\u0438\u0442 \u0438 \u043D\u0430 \u043A\u0430\u043A\u043E\u043C \u044F\u0437\u044B\u043A\u0435 \u0433\u043E\u0432\u043E\u0440\u0438\u0442 \u043F\u0440\u0438\u043B\u043E\u0436\u0435\u043D\u0438\u0435",
  "settings.theme.title": "\u0422\u0435\u043C\u0430",
  "settings.theme.choices.light": "\u0421\u0432\u0435\u0442\u043B\u0430\u044F",
  "settings.theme.choices.dark": "\u0422\u0451\u043C\u043D\u0430\u044F",
  "page.dialog.ok": "\u041E\u041A",
  "page.dialog.cancel": "\u041E\u0442\u043C\u0435\u043D\u0430",
  "page.notifications": "\u0423\u0432\u0435\u0434\u043E\u043C\u043B\u0435\u043D\u0438\u044F",
  "page.notifications.dismiss": "\u0417\u0430\u043A\u0440\u044B\u0442\u044C",
  "page.menu.bar": "\u0421\u0442\u0440\u043E\u043A\u0430 \u043C\u0435\u043D\u044E",
  "page.menu.context": "\u041A\u043E\u043D\u0442\u0435\u043A\u0441\u0442\u043D\u043E\u0435 \u043C\u0435\u043D\u044E",
  "page.menu.mountLocal": "\u041F\u043E\u0434\u043A\u043B\u044E\u0447\u0438\u0442\u044C \u043B\u043E\u043A\u0430\u043B\u044C\u043D\u0443\u044E \u043F\u0430\u043F\u043A\u0443\u2026",
  "page.menu.grantAgain": "\u0421\u043D\u043E\u0432\u0430 \u0440\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u044C \u0434\u043E\u0441\u0442\u0443\u043F \u043A \u043F\u0430\u043F\u043A\u0430\u043C",
  "page.views": "\u0412\u0438\u0434\u044B",
  "page.stack.files": "\u0424\u0430\u0439\u043B\u044B",
  "page.host.browser": "CellB \u0432 \u044D\u0442\u043E\u0439 \u0432\u043A\u043B\u0430\u0434\u043A\u0435",
  "page.host.server": "\u0441\u0435\u0440\u0432\u0435\u0440",
  "page.panel.explorer": "\u041F\u0440\u043E\u0432\u043E\u0434\u043D\u0438\u043A",
  "page.panel.properties": "\u0421\u0432\u043E\u0439\u0441\u0442\u0432\u0430",
  "page.panel.storages": "\u0425\u0440\u0430\u043D\u0438\u043B\u0438\u0449\u0430 S3",
  "page.panel.files": "\u041F\u0430\u043D\u0435\u043B\u044C {n}",
  "page.panel.breadcrumb": "\u041F\u0443\u0442\u044C",
  "page.panel.column.name": "\u0418\u043C\u044F",
  "page.panel.column.size": "\u0420\u0430\u0437\u043C\u0435\u0440",
  "page.panel.column.modified": "\u0418\u0437\u043C\u0435\u043D\u0451\u043D",
  "page.panel.column.type": "\u0422\u0438\u043F",
  "page.settings.title": "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438",
  "page.settings.search": "\u041F\u043E\u0438\u0441\u043A \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A",
  "page.settings.found": "\u041D\u0430\u0439\u0434\u0435\u043D\u043E: {count}",
  "page.settings.close": "\u0417\u0430\u043A\u0440\u044B\u0442\u044C",
  "page.settings.scope": "\u041E\u0431\u043B\u0430\u0441\u0442\u044C",
  "page.settings.scope.user": "\u041F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044C",
  "page.settings.scope.workspace": "\u0420\u0430\u0431\u043E\u0447\u0435\u0435 \u043F\u0440\u043E\u0441\u0442\u0440\u0430\u043D\u0441\u0442\u0432\u043E",
  "page.settings.groups": "\u0413\u0440\u0443\u043F\u043F\u044B \u043D\u0430\u0441\u0442\u0440\u043E\u0435\u043A",
  "page.settings.none": "\u041D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0438 \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D\u044B",
  "page.settings.overridden": "\u0417\u0430\u0434\u0430\u043D\u043E \u0438 \u0432 \u0440\u0430\u0431\u043E\u0447\u0435\u043C \u043F\u0440\u043E\u0441\u0442\u0440\u0430\u043D\u0441\u0442\u0432\u0435: \u0442\u0430\u043C \u043E\u043D\u043E \u0432\u0430\u0436\u043D\u0435\u0435",
  "page.settings.alsoUser": "\u0417\u0430\u0434\u0430\u043D\u043E \u0438 \u0434\u043B\u044F \u043F\u043E\u043B\u044C\u0437\u043E\u0432\u0430\u0442\u0435\u043B\u044F",
  "page.settings.reset": "\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C: {title}",
  "page.settings.resetIn": "\u0421\u0431\u0440\u043E\u0441\u0438\u0442\u044C ({scope})",
  "menus.view.system.workbench/set-language": "\u042F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430\u2026",
  "language.title": "\u042F\u0437\u044B\u043A \u0438\u043D\u0442\u0435\u0440\u0444\u0435\u0439\u0441\u0430",
  "language.message": "\u041C\u0435\u043D\u044E, \u0432\u0438\u0434\u044B \u0438 \u0434\u0438\u0430\u043B\u043E\u0433\u0438 \u043F\u0435\u0440\u0435\u043A\u043B\u044E\u0447\u0430\u0442\u0441\u044F \u0441\u0440\u0430\u0437\u0443. \u0421\u0435\u0439\u0447\u0430\u0441: {current}.",
  "language.cancel": "\u041E\u0442\u043C\u0435\u043D\u0430"
};

// ../../fragments/system.workbench.l10n-ru/dist/index.js
var src_default9 = defineSidecar({
  of: ID4,
  locale: "ru",
  messages: messages_default6,
  assets: ["language.svg"]
});

// application.ts
var templateApp = {
  id: "org.statewalker.app.template",
  version: "1.0.0",
  title: "Template",
  fragments: [ID3, ID4, ID2],
  branding: { title: "Template", accent: "#0f766e" },
  settings: {}
};

// catalog.ts
var catalog = newCatalog(
  [templateApp],
  [src_default2, src_default6, src_default, src_default3, src_default4, src_default5, src_default7, src_default8, src_default9]
);

// src/hosts/entry-workerd.ts
var worker = runtimeWorker(catalog);
var { AppRuntimeDO, FragmentDO, ProfileDO } = worker;
var entry_workerd_default = worker.default;
export {
  AppRuntimeDO,
  FragmentDO,
  ProfileDO,
  entry_workerd_default as default
};
/*! Bundled license information:

@noble/curves/utils.js:
@noble/curves/abstract/modular.js:
@noble/curves/abstract/curve.js:
@noble/curves/abstract/edwards.js:
@noble/curves/ed25519.js:
@noble/curves/abstract/der.js:
@noble/curves/abstract/weierstrass.js:
@noble/curves/nist.js:
  (*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) *)
*/
