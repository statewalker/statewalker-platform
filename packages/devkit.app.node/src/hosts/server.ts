// An application installed on a server (statewalker/statewalker-platform#696): CellB on Node over
// its deployment build, behind a web server that ends TLS. Everything an installation holds is in
// one folder:
//
//   settings.env   its keys and its address (readable by its user only)
//   data/          every object's storage: files, runtimes, chats, settings, vaults, people
//   names.txt      the names people were let in by (./names.ts)
//   project/       what CellB loads, written again at each start
//   server.lock    held while a server, a backup or a restore uses the folder
//
// `serverCommand(app, args)` is an application's `scripts/server.ts`: init, start, invite, backup
// and restore, each on that folder. `prepare` is a step of the build instead: it bundles the Worker
// as CellB loads it, into the build's workerd/prepared/, which takes longer than the rest of a start
// (statewalker/statewalker-platform#1126). A start that does not find it there makes it.

import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs, parseEnv } from "node:util";
import { inviteLink, isUserName } from "@statewalker/core.sdk/access/sign-in";
import { hex, issueInvite, verifyToken } from "@statewalker/core.sdk/access/tokens";
import { generateKeypair } from "@statewalker/webrun-biscuit";
import { forNames } from "./names.js";
import { cellbHost, cellbProject, type HostApp, servePage } from "./run.js";

const USAGE = `usage:
  prepare                            after a build: makes what \`start\` loads, so it starts sooner
  init <folder> <address>            a new installation, for the address people open
  start <folder> [--listen <address>]   serves it, on 127.0.0.1 or that address, until SIGTERM
  invite <folder> <name> [--recover | --reassign] [--keeper] [--days <n>]
                                     a link that signs a person in; --keeper: who invites others,
                                     for a name of today too
  backup <folder> <file.tar.gz>      copies a stopped installation
  restore <file.tar.gz> <folder>     brings a copy back into a folder that does not exist yet`;

/** The settings the Worker gets; any other line of settings.env stays with the server. */
const PASSED = [
  "AUTH_PUBLIC_KEY",
  "AUTH_SECRET_KEY",
  "AUTH_HOST",
  "AUTH_INVITES",
  "AUTH_SETUP",
  "AUTH_OPEN",
  "AUTH_ARRIVALS",
  "PUBLIC_ORIGIN",
  "RUNTIME_REMOVAL_DAYS",
  "TRUSTED_PROXIES",
];

/** What the operator turns on for code of the workspaces' own, read from this process's
 * environment (core.host's installs-switch, org.statewalker.scripts). */
const SWITCHES = ["STATEWALKER_SCRIPTS", "STATEWALKER_INSTALLS"];

const settingsOf = (folder: string, app: HostApp): Record<string, string> => {
  const file = join(folder, "settings.env");
  if (!existsSync(file)) throw new Error(`${folder} is no installation: it has no settings.env`);
  const settings = parseEnv(readFileSync(file, "utf8")) as Record<string, string>;
  if (settings.APPLICATION !== app.name)
    throw new Error(`${folder} is an installation of "${settings.APPLICATION}", not "${app.name}"`);
  for (const name of ["ADDRESS", "AUTH_PUBLIC_KEY", "AUTH_SECRET_KEY", "AUTH_HOST"])
    if (!settings[name]) throw new Error(`${file} has no ${name}`);
  return settings;
};

/** Takes the folder for this process: refused while another holds it. The system lets it go when
 * the process ends, however it ends. */
function hold(folder: string): () => void {
  const lock = new DatabaseSync(join(folder, "server.lock"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch {
    lock.close();
    throw new Error(`${folder} is in use: stop its server first`);
  }
  return () => lock.close();
}

function tar(...args: string[]): void {
  const done = spawnSync("tar", args, { encoding: "utf8" });
  if (done.error) throw done.error;
  if (done.status !== 0) throw new Error(`tar: ${done.stderr || done.stdout}`);
}

function init(app: HostApp, folder: string, address: string): void {
  const url = new URL(address);
  if (url.pathname !== "/" || url.search || !/^https?:$/.test(url.protocol))
    throw new Error("The address is the page's, such as https://chat.example.org");
  if (existsSync(folder) && readdirSync(folder).length) throw new Error(`${folder} is not empty`);
  mkdirSync(join(folder, "data"), { recursive: true, mode: 0o700 });
  chmodSync(folder, 0o700);
  writeFileSync(join(folder, "names.txt"), "", { mode: 0o600 });
  const keys = generateKeypair();
  writeFileSync(
    join(folder, "settings.env"),
    `# An installation of "${app.name}". Keep this file secret: its key signs everybody in.
APPLICATION=${app.name}
# The address people open
ADDRESS=${url.origin}
AUTH_HOST=${url.host}
# The port on this machine, which the web server in front passes requests to
PORT=8080
# 1: while nobody has come yet, whoever opens the address first takes a name and keeps the server:
# they invite the others in Settings > People. Once somebody has come, it does nothing
AUTH_SETUP=1
# 1: whoever opens the address may start, without an invite, once the server has its keeper. A keeper
# trusts them in Settings > People; until then no code of theirs runs here. Not with PRIVATE_NETWORK=1
AUTH_OPEN=0
# 1: the owner of a workspace may invite people who have no name here yet
AUTH_INVITES=0
# Who may move an application that runs in their browser to this server, running: 1, everybody who
# has a name here; or names, by commas. Empty: nobody
AUTH_ARRIVALS=
# The addresses of what is opened to visitors, such as https://{name}.sites.example.org: every name
# under it leads here, best on another domain than ADDRESS, and not on
# SESSION_ZONE. Empty: nothing is opened to visitors
PUBLIC_ORIGIN=
# The address of the web server in front, if it is not on this machine or its private network;
# several, or networks such as 172.64.0.0/13, by commas. It is believed on where a visitor comes from, and nobody else is
TRUSTED_PROXIES=
# 1: a model on this machine or its network may be used, not public addresses only
PRIVATE_NETWORK=0
# on: people's scripts run here, and fragments are installed while it runs. Such code can read this
# server's files and keys: only for people you trust, on a machine that holds nothing else
STATEWALKER_SCRIPTS=off
STATEWALKER_INSTALLS=off
# A domain whose every name leads here (*.s.example.org): projects' own pages open on it
SESSION_ZONE=
AUTH_PUBLIC_KEY=${hex(keys.publicKey)}
AUTH_SECRET_KEY=${hex(keys.secretKey)}
`,
    { mode: 0o600 },
  );
  console.log(`${folder} is ready for ${url.origin}
Start it, then open ${url.origin} at once: whoever opens it first becomes its keeper.`);
}

/** Where CellB keeps the Worker's bundle: in the build, which every installation of it shares. */
const preparedIn = (app: HostApp) => `${app.root}workerd/prepared`;

const builtIn = (app: HostApp): void => {
  for (const built of ["workerd/worker-node.js", "web/build/app.js"])
    if (!existsSync(`${app.root}${built}`)) throw new Error(`No ${built}: build it first`);
};

async function prepare(app: HostApp): Promise<void> {
  builtIn(app);
  const { prepareProject } = await import("@statewalker/cellb/node");
  const folder = mkdtempSync(join(tmpdir(), "statewalker-prepare-"));
  try {
    await prepareProject(cellbProject(app.root, folder, {}, app.catalog), {
      prepared: preparedIn(app),
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
  console.log(`${app.name} is ready to start`);
}

/** Serves the installation in `folder` until `close`, to this machine alone or on `listen`. */
export async function startServer(
  app: HostApp,
  folder: string,
  listen = "127.0.0.1",
): Promise<{ port: number; close(): Promise<void> }> {
  const settings = settingsOf(folder, app);
  builtIn(app);
  // a workspace asks the addresses its people type: a stranger's would reach what is on this network
  if (settings.AUTH_OPEN === "1" && settings.PRIVATE_NETWORK === "1")
    throw new Error("AUTH_OPEN=1 lets strangers in, so PRIVATE_NETWORK has to be 0");
  const release = hold(folder);
  // somebody came by an invite before the host kept its people: it has no first visitor any more
  if (readFileSync(join(folder, "names.txt"), "utf8").trim()) delete settings.AUTH_SETUP;
  // said both ways: where it is off, no fragment runs code of a project (core.host's trust.ts)
  for (const name of SWITCHES) process.env[name] = settings[name] === "on" ? "on" : "off";
  try {
    const passed = PASSED.flatMap((name) => (settings[name] ? [[name, settings[name]]] : []));
    const host = await cellbHost(
      app,
      join(folder, "project"),
      join(folder, "data"),
      { ...Object.fromEntries(passed), AUTH_DEV: "0" },
      settings.PRIVATE_NETWORK === "1",
      preparedIn(app),
    );
    const known = (authorization: string | undefined) => {
      try {
        verifyToken(authorization?.replace(/^Bearer /i, "") ?? "", settings.AUTH_PUBLIC_KEY ?? "");
        return true;
      } catch {
        return false;
      }
    };
    const sites = settings.PUBLIC_ORIGIN
      ? { origin: settings.PUBLIC_ORIGIN, own: settings.AUTH_HOST }
      : undefined;
    const port = Number(settings.PORT ?? 8080);
    const fetch = forNames(
      join(folder, "names.txt"),
      settings.AUTH_PUBLIC_KEY as string,
      host.fetch,
      sites,
    );
    const server = await servePage(app, port, fetch, host.connect, known, {
      listen,
      ...(sites ? { sites } : {}),
      ...(settings.TRUSTED_PROXIES ? { proxies: settings.TRUSTED_PROXIES } : {}),
      ...(settings.SESSION_ZONE ? { sessionZone: settings.SESSION_ZONE } : {}),
    });
    return {
      port: (server.address() as AddressInfo).port,
      async close() {
        server.close();
        await host.close();
        server.closeAllConnections();
        release();
      },
    };
  } catch (e) {
    release();
    throw e;
  }
}

async function start(app: HostApp, folder: string, listen?: string): Promise<void> {
  const server = await startServer(app, folder, listen);
  console.log(`${app.name}: http://${listen ?? "127.0.0.1"}:${server.port}/`);
  let closing = false;
  const stop = async () => {
    if (closing) return;
    closing = true;
    await server.close();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

function backup(app: HostApp, folder: string, file: string): void {
  settingsOf(folder, app);
  if (existsSync(file)) throw new Error(`${file} exists already`);
  if (file.startsWith(`${folder}/`)) throw new Error("Keep the copy outside the installation");
  const release = hold(folder);
  const part = `${file}.part`;
  try {
    // it holds the host's key and everybody's files: made for its user's eyes only
    writeFileSync(part, "", { mode: 0o600 });
    tar("-czf", part, "-C", folder, "settings.env", "names.txt", "data");
    // read again and compared with the folder before it counts as a copy
    tar("-dzf", part, "-C", folder);
    renameSync(part, file);
  } finally {
    rmSync(part, { force: true });
    release();
  }
  console.log(`${file} is a copy of ${folder}`);
}

function restore(app: HostApp, file: string, folder: string): void {
  if (existsSync(folder)) throw new Error(`${folder} exists: move it away first`);
  const part = `${folder}.part`;
  if (existsSync(part)) throw new Error(`${part} is left from a restore that failed: remove it`);
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(part, { mode: 0o700 });
  tar("-xzf", file, "-C", part);
  settingsOf(part, app);
  renameSync(part, folder);
  console.log(`${folder} is the installation of ${file}`);
}

/** An application's server commands, from its command line: see `USAGE`. */
export async function serverCommand(app: HostApp, args: string[]): Promise<void> {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        recover: { type: "boolean" },
        reassign: { type: "boolean" },
        keeper: { type: "boolean" },
        days: { type: "string", default: "7" },
        listen: { type: "string" },
      },
    });
    const [command, first, second] = positionals;
    if (command === "prepare" && !first) return await prepare(app);
    if (!first || (command !== "start" && !second)) throw new Error(USAGE);
    const at = resolve(first);
    if (command === "init") init(app, at, second as string);
    else if (command === "start") await start(app, at, values.listen);
    else if (command === "backup") backup(app, at, resolve(second as string));
    else if (command === "restore") restore(app, at, resolve(second as string));
    else if (command === "invite") {
      const settings = settingsOf(at, app);
      const days = Number(values.days);
      if (!isUserName(second))
        throw new Error("A name has 1 to 64 lowercase letters, digits and hyphens");
      if (!(days > 0)) throw new Error(USAGE);
      const invite = issueInvite(settings.AUTH_SECRET_KEY as string, second, {
        ttl: days * 86_400_000,
        recover: values.recover ?? false,
        reassign: values.reassign ?? false,
        keeper: values.keeper ?? false,
      });
      console.log(inviteLink(`${settings.ADDRESS}/`, second, invite));
    } else throw new Error(USAGE);
  } catch (e) {
    console.error(String((e as Error).message));
    process.exitCode = 1;
  }
}
