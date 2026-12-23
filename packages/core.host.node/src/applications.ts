// SPIKE (statewalker/statewalker-root#1062, for the ADR of #1040): a Node host that runs the external
// applications its fragments declare (`Fragment.application`), beside the app runtime.
//
// - One application per app runtime and fragment, each with its own data, secrets and origin
//   (`<fragment>-<hash of the runtime>.<workbench host>`), so on the workbench's site: its cookies
//   are sent in a frame, and none is shared with the workbench or with another application.
// - Each runs unchanged on CellB in a process of its own (./application-process.ts), its wrangler
//   configuration completed with the declared values.
// - One front server serves every origin, by the request's `Host`. Requests pass untouched; from
//   answers it takes a cookie's `Domain` (which would reach the workbench), and on the pages the
//   declaration says are framed it names the workbench, and nobody else, in `frame-ancestors`.
// - Secrets are the host's: generated ones and the owner's are in `<data>/<name>/secrets.json`,
//   readable by the host's user only, not encrypted. A fragment gives one and never reads it; it
//   calls the application's API through `fetch`, which adds the credential (#1065).
// - WebSockets pass through the front server as they are (#1065).
//
// Not here: applications of several Workers, services, removal with the app runtime.

import { type ChildProcess, fork } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import {
  createServer,
  type IncomingHttpHeaders,
  type IncomingMessage,
  request,
  type ServerResponse,
} from "node:http";
import { dirname, join, resolve } from "node:path";
import { type Duplex, Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { parseJsonc } from "@statewalker/cellb";
import type {
  ApplicationControl,
  ApplicationHost,
  ApplicationRequest,
  ApplicationStatus,
  ApplicationValue,
  Catalog,
  ExternalApplication,
} from "@statewalker/core.sdk";
import type { Answer, StartMessage } from "./application-process.js";

export interface NodeApplicationsOptions {
  catalog: Catalog;
  /** Where every application keeps its data and its secrets. */
  data: string;
  /** Each fragment's application folder (its built code), by fragment id. */
  folders: Readonly<Record<string, string>>;
  /** The workbench's origin (`http://workbench.localhost:8080`): applications are under its host. */
  workbench: string;
  /** The front server's port; 0 picks a free one. */
  port?: number;
  /** How long a start may take, in ms (60 s). */
  startTimeout?: number;
}

export interface NodeApplications extends ApplicationHost {
  port: number;
  /** Stops every application (they start again with the host) and the front server. */
  close(): Promise<void>;
}

const LOG_LINES = 200;

/** The DNS label of fragment `id`'s application in app runtime `runtime`. */
export function applicationLabel(runtime: string, id: string): string {
  const name = (id.split(".").pop() ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/^-+|-+$/g, "");
  const hash = createHash("sha256").update(`${runtime}\n${id}`).digest("hex").slice(0, 12);
  return `${name.slice(0, 40) || "app"}-${hash}`;
}

/** `policy` with `origin` as its only frame ancestor. */
export function withAncestors(policy: string | undefined, origin: string): string {
  // a header sent twice arrives joined by commas: each policy holds on its own
  return (policy ?? "")
    .split(",")
    .map((one) =>
      [
        ...one
          .split(";")
          .map((d) => d.trim())
          .filter((d) => d && !/^frame-ancestors(\s|$)/i.test(d)),
        `frame-ancestors ${origin}`,
      ].join("; "),
    )
    .join(", ");
}

const under = (path: string, prefix: string) =>
  path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : `${prefix}/`);

/** An answer's headers as the outside gets them. */
export function answerHeaders(
  headers: IncomingHttpHeaders,
  path: string,
  app: ExternalApplication,
  workbench: string,
): IncomingHttpHeaders {
  const out = { ...headers };
  if (out["set-cookie"])
    out["set-cookie"] = out["set-cookie"].map((c) => c.replace(/;\s*domain=[^;]*/gi, ""));
  const framed = Object.values(app.frames ?? {}).some(
    (f) => f.ancestors === "blocked" && under(path, f.path),
  );
  if (framed) {
    delete out["x-frame-options"];
    const policy = out["content-security-policy"] as string | undefined;
    out["content-security-policy"] = withAncestors(policy, workbench);
  }
  return out;
}

const childScript = () =>
  fileURLToPath(
    new URL(
      `./application-process.${import.meta.url.endsWith(".ts") ? "ts" : "js"}`,
      import.meta.url,
    ),
  );

interface WranglerConfig extends Record<string, unknown> {
  main?: string;
  assets?: { directory?: string };
  vars?: Record<string, unknown>;
  durable_objects?: { bindings?: { name: string; class_name: string }[] };
}

/** What `config` lacks on this host that the declaration does not call optional. CellB names a
 * container by its Durable Object's class, the declaration by its binding. */
export function lacking(
  unsupported: readonly string[],
  optional: Readonly<Record<string, string>> | undefined,
  config: WranglerConfig,
): string[] {
  const names = Object.keys(optional ?? {}).flatMap((name) => {
    const object = config.durable_objects?.bindings?.find((b) => b.name === name);
    return object ? [name, object.class_name] : [name];
  });
  return unsupported.filter((u) => !names.some((n) => u.includes(n)));
}

interface Kept {
  /** Generated secrets by name, and the owner's by theirs. */
  generated: Record<string, string>;
  owner: Record<string, string>;
  /** What the application issued to its manager. */
  issued?: Record<string, string>;
}

type Generated = Extract<ApplicationValue, { generated: string }>;

/** An Ed25519 private key as a JWK, its `kid` the key's thumbprint (RFC 7638). */
function signingJwk(): string {
  const jwk = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  const named = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  const kid = createHash("sha256").update(named).digest("base64url");
  return JSON.stringify({ ...jwk, kid });
}

const generate = (v: Generated): string =>
  "as" in v ? signingJwk() : `${v.prefix ?? ""}${randomBytes(v.bytes ?? 32).toString("base64url")}`;

class HostedApplication implements ApplicationControl {
  #child: ChildProcess | undefined;
  #state: ApplicationStatus["state"] = "stopped";
  #error: string | undefined;
  #log: string[] = [];
  #turn: Promise<unknown> = Promise.resolve();
  port: number | undefined;

  constructor(
    readonly app: ExternalApplication,
    readonly origin: string,
    readonly folder: string,
    readonly dir: string,
    readonly startTimeout: number,
  ) {}

  // ---- what the host keeps ------------------------------------------------------------------

  #read<T>(file: string, none: T): T {
    const path = join(this.dir, file);
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : none;
  }

  #write(file: string, value: unknown) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const path = join(this.dir, file);
    writeFileSync(`${path}.new`, JSON.stringify(value), { mode: 0o600 });
    renameSync(`${path}.new`, path); // whole or not at all: a lost key loses what it encrypts
  }

  get wanted(): boolean {
    return this.#read("wanted.json", false);
  }

  #kept = (): Kept => this.#read<Kept>("secrets.json", { generated: {}, owner: {} });

  #declared() {
    const names = Object.keys(this.app.workers);
    const worker = this.app.workers[this.app.ingress];
    if (names.length !== 1 || !worker)
      throw new Error("This host runs applications of one Worker only");
    return worker;
  }

  /** The Worker's vars: its configuration's, then the declared values. */
  #values(): Record<string, string> {
    const kept = this.#kept();
    const vars: Record<string, string> = {};
    let made = false;
    for (const [name, v] of Object.entries(this.#declared().values ?? {})) {
      if (typeof v === "string") vars[name] = v;
      else if ("origin" in v) {
        const base = v.origin === "url" ? this.origin : new URL(this.origin).host;
        vars[name] = `${base}${v.path ?? ""}`;
      } else if ("generated" in v) {
        let secret = kept.generated[v.generated];
        if (secret === undefined) {
          secret = generate(v);
          kept.generated[v.generated] = secret;
          made = true;
        }
        vars[name] = secret;
      } else {
        const secret = kept.owner[v.secret];
        if (secret !== undefined) vars[name] = secret;
        else if (v.optional === undefined)
          throw new Error(`It needs the secret "${v.secret}", which its owner has not given`);
      }
    }
    if (made) this.#write("secrets.json", kept);
    return vars;
  }

  #config(): WranglerConfig {
    const file = resolve(this.folder, this.#declared().config);
    if (!existsSync(file)) throw new Error(`No ${file}: build the application first`);
    const config = parseJsonc(readFileSync(file, "utf8")) as WranglerConfig;
    const at = (path: string) => resolve(dirname(file), path);
    const { main } = this.#declared();
    const entry = main ? resolve(this.folder, main) : config.main && at(config.main);
    if (entry && !existsSync(entry)) throw new Error(`No ${entry}: build the application first`);
    return {
      ...config,
      ...(entry ? { main: entry } : {}),
      ...(config.assets?.directory
        ? { assets: { ...config.assets, directory: at(config.assets.directory) } }
        : {}),
      vars: { ...config.vars, ...this.#values() },
    };
  }

  // ---- its life -------------------------------------------------------------------------------

  /** One start or stop at a time. */
  #next<T>(run: () => Promise<T>): Promise<T> {
    const turn = this.#turn.then(run, run);
    this.#turn = turn.catch(() => {});
    return turn;
  }

  start = () =>
    this.#next(async () => {
      this.#write("wanted.json", true);
      if (this.#state !== "running") await this.#run();
      return this.status();
    });

  stop = () =>
    this.#next(async () => {
      this.#write("wanted.json", false);
      await this.#end();
      return this.status();
    });

  /** Stops it with the host: it starts again with the next one. */
  close = () => this.#next(() => this.#end());

  async #run() {
    await this.#end();
    this.#state = "starting";
    this.#error = undefined;
    this.#log = [];
    try {
      const message: StartMessage = { config: this.#config(), data: join(this.dir, "storage") };
      mkdirSync(message.data, { recursive: true, mode: 0o700 });
      const deadline = Date.now() + this.startTimeout;
      // none of the host's environment (its keys): only what a process needs to run
      const { PATH, HOME, TMPDIR } = process.env;
      const child = fork(childScript(), [], {
        env: {
          ...(PATH ? { PATH } : {}),
          ...(HOME ? { HOME } : {}),
          ...(TMPDIR ? { TMPDIR } : {}),
        },
        execArgv: [],
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      });
      this.#child = child;
      for (const stream of [child.stdout, child.stderr])
        stream?.setEncoding("utf8").on("data", (text: string) => {
          this.#log = [...this.#log, ...text.split("\n").filter(Boolean)].slice(-LOG_LINES);
        });
      child.once("exit", (code, signal) => {
        if (this.#child !== child) return; // stopped on purpose
        this.#child = undefined;
        this.port = undefined;
        this.#state = "failed";
        this.#error ??= `It ended by itself (${signal ?? code})`;
      });
      const answer = await new Promise<Answer>((ok, fail) => {
        const timer = setTimeout(
          () => fail(new Error("It did not start in time")),
          this.startTimeout,
        );
        const settle = (a: Answer) => {
          clearTimeout(timer);
          ok(a);
        };
        child.once("message", (m) => settle(m as Answer));
        child.once("exit", (code) => settle({ error: `Its process ended (${code})` }));
        child.send(message);
      });
      if ("error" in answer) throw new Error(answer.error);
      const { optional } = this.#declared();
      const missing = lacking(answer.unsupported, optional, message.config);
      if (missing.length) throw new Error(`This host lacks: ${missing.join("; ")}`);
      await this.#healthy(answer.port, deadline);
      this.port = answer.port;
      this.#state = "running";
    } catch (e) {
      await this.#end();
      this.#state = "failed";
      this.#error = String((e as Error).message ?? e);
    }
  }

  /** Asked as the outside asks (its own host name), until it answers 2xx. */
  async #healthy(port: number, deadline: number) {
    const { host } = new URL(this.origin);
    for (;;) {
      const status = await new Promise<number>((ok) => {
        const req = request(
          { host: "127.0.0.1", port, path: this.app.health, headers: { host }, timeout: 30_000 },
          (res) => {
            res.resume();
            ok(res.statusCode ?? 0);
          },
        );
        req.on("timeout", () => req.destroy());
        req.on("error", () => ok(0));
        req.end();
      });
      if (status >= 200 && status < 300) return;
      if (Date.now() > deadline || !this.#child)
        throw new Error(`${this.app.health} answered ${status || "nothing"}`);
      await new Promise((ok) => setTimeout(ok, 250));
    }
  }

  async #end() {
    const child = this.#child;
    this.#child = undefined;
    this.port = undefined;
    this.#state = "stopped";
    this.#error = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    await new Promise<void>((ok) => {
      const kill = setTimeout(() => child.kill("SIGKILL"), 10_000);
      child.once("exit", () => {
        clearTimeout(kill);
        ok();
      });
      child.kill("SIGTERM");
    });
  }

  // ---- what its fragment reads and gives ------------------------------------------------------

  async status(): Promise<ApplicationStatus> {
    const { owner } = this.#kept();
    const secrets = Object.values(this.#declared().values ?? {}).flatMap((v) =>
      typeof v === "object" && "secret" in v
        ? [
            {
              name: v.secret,
              given: owner[v.secret] !== undefined,
              ...(v.optional !== undefined ? { optional: v.optional } : {}),
            },
          ]
        : [],
    );
    return {
      state: this.#state,
      origin: this.origin,
      frames: Object.fromEntries(
        Object.entries(this.app.frames ?? {}).map(([name, f]) => [
          name,
          { url: `${this.origin}${f.path}`, sandbox: f.sandbox, allow: f.allow ?? "" },
        ]),
      ),
      secrets,
      ...(this.#error ? { error: this.#error } : {}),
    };
  }

  async secret(name: string, value: string | null): Promise<ApplicationStatus> {
    const { secrets } = await this.status();
    if (!secrets.some((s) => s.name === name))
      throw new Error(`The application declares no secret "${name}"`);
    const kept = this.#kept();
    if (value === null) delete kept.owner[name];
    else kept.owner[name] = value;
    this.#write("secrets.json", kept);
    return this.status();
  }

  #issued(name: string): string | undefined {
    const declared = Object.values(this.app.credentials ?? {}).some(
      ({ value }) => "kept" in value && value.kept === name,
    );
    if (!declared) throw new Error(`The application declares no kept credential "${name}"`);
    return this.#kept().issued?.[name];
  }

  has = async (name: string) => this.#issued(name) !== undefined;

  async keep(name: string, value: string | null): Promise<void> {
    this.#issued(name);
    const kept = this.#kept();
    kept.issued ??= {};
    if (value === null) delete kept.issued[name];
    else kept.issued[name] = value;
    this.#write("secrets.json", kept);
  }

  /** Straight to the application's process, as its own origin: a manager's call does not go round
   * by the front server. */
  async fetch(credential: string, path: string, init: ApplicationRequest = {}): Promise<Response> {
    const declared = this.app.credentials?.[credential];
    if (!declared) throw new Error(`The application declares no credential "${credential}"`);
    if (!path.startsWith("/")) throw new Error(`Not a path of the application: ${path}`);
    const { port } = this;
    if (port === undefined) throw new Error("The application is not running");
    const { value } = declared;
    const secret =
      "kept" in value ? this.#issued(value.kept) : this.#kept().generated[value.generated];
    if (secret === undefined) throw new Error(`No credential "${credential}" yet`);
    return new Promise((ok, fail) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          method: init.method ?? "GET",
          path,
          headers: {
            ...init.headers,
            host: new URL(this.origin).host,
            [declared.header]: `${declared.prefix ?? ""}${secret}`,
          },
        },
        (res) => {
          const status = res.statusCode ?? 502;
          const headers = new Headers();
          for (const [name, v] of Object.entries(res.headers))
            for (const one of [v ?? []].flat()) headers.append(name, one);
          const empty = status === 204 || status === 304;
          if (empty) res.resume();
          ok(
            new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), {
              status,
              headers,
            }),
          );
        },
      );
      req.on("error", fail).end(init.body);
    });
  }

  log = async () => [...this.#log];
}

export async function nodeApplications({
  catalog,
  data,
  folders,
  workbench,
  port = 0,
  startTimeout = 60_000,
}: NodeApplicationsOptions): Promise<NodeApplications> {
  const page = new URL(workbench);
  if (page.origin !== workbench) throw new Error(`Not an origin: ${workbench}`);
  const byLabel = new Map<string, HostedApplication>();

  const front = createServer((req, res) => {
    const app = appOf(req);
    if (!app) return void res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
    if (app.port === undefined)
      return void res
        .writeHead(503, { "content-type": "text/plain" })
        .end("This application is not running");
    forward(app, app.port, req, res);
  });
  const appOf = (req: IncomingMessage) => {
    const hostname = (req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
    const suffix = `.${page.hostname}`;
    return hostname.endsWith(suffix) ? byLabel.get(hostname.slice(0, -suffix.length)) : undefined;
  };
  const forward = (
    app: HostedApplication,
    to: number,
    req: IncomingMessage,
    res: ServerResponse,
  ) => {
    const out = request(
      { host: "127.0.0.1", port: to, method: req.method, path: req.url, headers: req.headers },
      (answer) => {
        const path = new URL(req.url ?? "/", "http://local").pathname;
        res.writeHead(
          answer.statusCode ?? 502,
          answerHeaders(answer.headers, path, app.app, page.origin),
        );
        answer.pipe(res);
      },
    );
    out.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
      res.end();
    });
    res.on("close", () => out.destroy());
    req.pipe(out);
  };
  // A WebSocket (#1065): the two connections joined, nothing read of what passes.
  const joined = new Set<Duplex>();
  front.on("upgrade", (req, socket, head) => {
    const app = appOf(req);
    const refuse = (status: string) =>
      socket.end(`HTTP/1.1 ${status}\r\nconnection: close\r\n\r\n`);
    socket.on("error", () => socket.destroy());
    if (!app) return void refuse("404 Not Found");
    if (app.port === undefined) return void refuse("503 Service Unavailable");
    const out = request({
      host: "127.0.0.1",
      port: app.port,
      method: req.method,
      path: req.url,
      headers: req.headers,
    });
    const raw = (answer: IncomingMessage) => {
      const lines = [`HTTP/1.1 ${answer.statusCode} ${answer.statusMessage}`];
      for (let i = 0; i < answer.rawHeaders.length; i += 2)
        lines.push(`${answer.rawHeaders[i]}: ${answer.rawHeaders[i + 1]}`);
      return `${lines.join("\r\n")}\r\n\r\n`;
    };
    out.on("upgrade", (answer, far, farHead) => {
      socket.write(raw(answer));
      if (farHead.length) socket.write(farHead);
      if (head.length) far.write(head);
      for (const [one, other] of [
        [socket, far],
        [far, socket],
      ] as const) {
        joined.add(one);
        one.on("error", () => one.destroy());
        one.on("close", () => {
          joined.delete(one);
          other.destroy();
        });
        one.pipe(other);
      }
    });
    out.on("response", (answer) => {
      answer.resume();
      refuse(`${answer.statusCode} ${answer.statusMessage}`);
    });
    out.on("error", () => refuse("502 Bad Gateway"));
    socket.on("close", () => out.destroy());
    out.end();
  });
  await new Promise<void>((ok) => front.listen(port, "127.0.0.1", ok));
  const at = (front.address() as { port: number }).port;

  const of = (appRuntime: string, fragmentId: string): HostedApplication | undefined => {
    const app = catalog.fragments.get(fragmentId)?.application;
    const folder = folders[fragmentId];
    if (!app || !folder) return undefined;
    const label = applicationLabel(appRuntime, fragmentId);
    let hosted = byLabel.get(label);
    if (!hosted) {
      const origin = `${page.protocol}//${label}.${page.hostname}:${at}`;
      hosted = new HostedApplication(app, origin, folder, join(data, label), startTimeout);
      byLabel.set(label, hosted);
      known[label] = { appRuntime, fragmentId };
      mkdirSync(data, { recursive: true, mode: 0o700 });
      writeFileSync(index, JSON.stringify(known));
    }
    return hosted;
  };

  // those that ran when the last host stopped run again
  const index = join(data, "applications.json");
  const known: Record<string, { appRuntime: string; fragmentId: string }> = existsSync(index)
    ? JSON.parse(readFileSync(index, "utf8"))
    : {};
  await Promise.all(
    Object.values(known).map(async ({ appRuntime, fragmentId }) => {
      const hosted = of(appRuntime, fragmentId);
      if (hosted?.wanted) await hosted.start();
    }),
  );

  return {
    port: at,
    of,
    async close() {
      await Promise.all([...byLabel.values()].map((a) => a.close()));
      front.closeAllConnections();
      for (const socket of joined) socket.destroy();
      await new Promise<void>((ok) => front.close(() => ok()));
    },
  };
}
