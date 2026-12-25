// One run of a user's script: a Worker module in a CellB runtime of its own, with one binding,
// `BROKER`. The binding is an object of this realm, not a service of another Worker: JS RPC would
// drop the `code` of a refusal, which the script is told to read. It gives the script nothing it
// lacks, for the script shares the realm; every check is the broker's.
import { createProjectRuntime, type SyncSqlDriver, type WorkerModule } from "@statewalker/cellb";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import type { BrokerClient } from "./broker-client.js";
import type { RunResult } from "./protocol.js";

/** CellB's own database of the class migrations applied (`__cellb/migrations`). */
const MIGRATIONS_RECORD = "__cellb/migrations";

/** A database that answers every statement with no rows and keeps nothing. */
function emptyDatabase(): SyncSqlDriver {
  return {
    exec: () => ({ columnNames: [], rows: [], rowsWritten: 0 }),
    databaseSize: () => 0,
    takeDirtyPages: () => undefined,
    close: () => {},
    loadExtension: (name) => {
      throw new Error(`sandboxes load no SQLite extension (${name})`);
    },
  };
}

/** The `BROKER` binding: each method one broker request. */
const brokerBinding = (broker: BrokerClient) => ({
  call: (command: string, input?: unknown) => broker.call(command, input),
  listFiles: (path = "/") => broker.listFiles(path),
  readFile: (path: string) => broker.readFile(path),
  writeFile: (path: string, text: string) => broker.writeFile(path, text),
});

type Handler = { fetch?(request: Request, env: object, ctx: unknown): unknown };

/** Runs `module`'s `fetch` once. What it throws is its answer, as text with the status 500. */
export async function runScript(broker: BrokerClient, module: WorkerModule): Promise<RunResult> {
  const script = module.default as Handler | undefined;
  if (typeof script?.fetch !== "function")
    throw new TypeError("the script's default export has no fetch(request, env)");
  const BROKER = brokerBinding(broker);
  const project = createProjectRuntime(
    { name: "sandbox", main: "script.js", compatibility_date: "2025-01-01" },
    {
      default: {
        async fetch(request: Request, env: object, ctx: unknown) {
          try {
            return await script.fetch?.(request, { ...env, BROKER }, ctx);
          } catch (error) {
            return new Response(String(error), { status: 500 });
          }
        },
      },
    } as unknown as WorkerModule,
    {
      openSql: (cell: string) => {
        // CellB (from 0.21.0) opens its class-migrations record at each project start, migrations
        // or not: a sandbox's project declares none, so it reads an empty database.
        if (cell === MIGRATIONS_RECORD) return emptyDatabase();
        throw new Error("sandboxes have no Durable Object storage");
      },
      files: new MemFilesApi(),
    },
  );
  try {
    const response = await project.runtime.fetch(new Request("http://sandbox/"));
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {}
    return { runtime: "cellb", status: response.status, headers: [...response.headers], body };
  } finally {
    await project.runtime.close();
  }
}
