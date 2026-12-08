// Where each S3 connection stands, re-evaluated when the settings, the vault, the server half or
// the interface language change: `ready` (its secret is in the vault, the server half serves it
// and its bucket answers) or `unavailable` with the reason, in the interface language. The mount
// source (mounts.ts) and the Storages view (view.tsx) share one evaluator.
import type { FilesApi } from "@statewalker/webrun-files";
import { secretNameOf } from "../shared/connection.js";
import { observeConnections, readConnections, type S3ConnectionSettings } from "./connections.js";
import { hostSecrets, onHostBound } from "./host.js";
import { onLanguage, t } from "./i18n.js";
import { connectionFiles, connectionStatus, s3Server, servedConnections } from "./server.js";

export interface ConnectionState {
  readonly connection: S3ConnectionSettings;
  readonly status: "ready" | "unavailable" | "checking";
  readonly reason?: string;
  /** Its files, when ready. */
  readonly files?: FilesApi;
  /** The secret is stored (undefined: unknown, the vault is not unlocked). */
  readonly keyStored?: boolean;
}

/** How often, and how many times, a connection the server half has not loaded yet is checked. */
const RETRY_MS = 750;
const RETRIES = 40;

export interface S3State {
  current(): readonly ConnectionState[];
  /** Called after every evaluation. */
  observe(listener: () => void): () => void;
  /** Evaluate again now; settles with the result. */
  refresh(): Promise<readonly ConnectionState[]>;
  dispose(): void;
}

function vaultReason(status: string): string {
  if (status === "locked")
    return t("mount.locked", {}, "The vault is locked: unlock it to mount this storage.");
  if (status === "absent")
    return t("mount.absent", {}, "There is no vault: create one in Settings to keep the key.");
  return t("mount.corrupt", {}, "The vault cannot be read.");
}

/** A FilesApi per connection, kept while its settings stay the same. */
const stubs = new Map<string, { key: string; files: Promise<FilesApi> }>();

function filesOf(
  connection: S3ConnectionSettings,
  server: NonNullable<ReturnType<typeof s3Server>>,
) {
  const key = `${server.base}|${JSON.stringify(connection)}`;
  let entry = stubs.get(connection.id);
  if (!entry || entry.key !== key) {
    entry = { key, files: connectionFiles(server, connection.id) };
    stubs.set(connection.id, entry);
    entry.files.catch(() => {
      if (stubs.get(connection.id) === entry) stubs.delete(connection.id);
    });
  }
  return entry.files;
}

async function evaluate(): Promise<{ states: ConnectionState[]; pending: boolean }> {
  const connections = readConnections();
  if (connections.length === 0) return { states: [], pending: false };
  const unavailable = (connection: S3ConnectionSettings, reason: string, more = {}) => ({
    connection,
    status: "unavailable" as const,
    reason,
    ...more,
  });
  const server = s3Server();
  const secrets = hostSecrets();
  const status = secrets?.state().status;
  let stored: Set<string> | undefined;
  if (secrets && status === "unlocked") {
    try {
      stored = new Set(await secrets.names());
    } catch {
      stored = undefined;
    }
  }
  if (!server)
    return {
      states: connections.map((c) =>
        unavailable(
          c,
          t(
            "mount.no-server",
            {},
            "Server halves do not run here: S3 storages need the S3 fragment's server half.",
          ),
          stored ? { keyStored: stored.has(secretNameOf(c.id)) } : {},
        ),
      ),
      pending: false,
    };
  if (!secrets)
    return {
      states: connections.map((c) =>
        unavailable(
          c,
          t("error.no-vault-access", {}, "This app gives the S3 fragment no access to the vault."),
        ),
      ),
      pending: false,
    };
  if (status !== "unlocked" || !stored)
    return {
      states: connections.map((c) => unavailable(c, vaultReason(status ?? "locked"))),
      pending: false,
    };
  let served: Map<string, { error?: string }>;
  try {
    served = new Map((await servedConnections(server)).map((c) => [c.id, c]));
  } catch (error) {
    // 404 and 503: the host is loading the server half again (its secrets changed), or has not
    // loaded it yet. Tried again shortly, as any other failure.
    const httpStatus = (error as { status?: number }).status;
    const reason =
      httpStatus === 404 || httpStatus === 503
        ? t("mount.loading", {}, "Waiting for the server half to load the key…")
        : t(
            "mount.server-error",
            { error: error instanceof Error ? error.message : String(error) },
            "The S3 fragment's server half does not answer: {error}",
          );
    return { states: connections.map((c) => unavailable(c, reason)), pending: true };
  }
  let pending = false;
  const states = await Promise.all(
    connections.map(async (connection): Promise<ConnectionState> => {
      const keyStored = stored.has(secretNameOf(connection.id));
      if (!keyStored)
        return unavailable(
          connection,
          t("mount.no-key", {}, "No secret key is stored for this storage: edit it to enter one."),
          { keyStored },
        );
      const loaded = served.get(connection.id);
      if (!loaded) {
        // The server half is loaded again with the new secrets: soon.
        pending = true;
        return unavailable(
          connection,
          t("mount.loading", {}, "Waiting for the server half to load the key…"),
          { keyStored },
        );
      }
      if (loaded.error)
        return unavailable(
          connection,
          t(
            "mount.bad-secret",
            { error: loaded.error },
            "The stored connection is unusable: {error}",
          ),
          { keyStored },
        );
      try {
        const answer = await connectionStatus(server, connection.id);
        if (!answer.ok)
          return unavailable(
            connection,
            t("mount.error", { error: answer.error ?? "" }, "The storage does not answer: {error}"),
            { keyStored },
          );
        return {
          connection,
          status: "ready",
          files: await filesOf(connection, server),
          keyStored,
        };
      } catch (error) {
        return unavailable(
          connection,
          t(
            "mount.error",
            { error: error instanceof Error ? error.message : String(error) },
            "The storage does not answer: {error}",
          ),
          { keyStored },
        );
      }
    }),
  );
  return { states, pending };
}

/** The evaluator, following its triggers while it has listeners. */
export function createS3State(): S3State {
  let current: readonly ConnectionState[] = readConnections().map((connection) => ({
    connection,
    status: "checking" as const,
  }));
  const listeners = new Set<() => void>();
  let queue: Promise<unknown> = Promise.resolve();
  let retries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = (fromRetry = false) => {
    if (!fromRetry) retries = 0;
    if (timer) clearTimeout(timer);
    timer = undefined;
    const next = queue.then(async () => {
      const { states, pending } = await evaluate().catch((error: unknown) => {
        console.error("[org.statewalker.fragment-s3] evaluating the storages failed:", error);
        return { states: [...current], pending: false };
      });
      current = states;
      for (const listener of [...listeners]) listener();
      if (pending && retries < RETRIES) {
        retries += 1;
        timer = setTimeout(() => void run(true), RETRY_MS);
      }
      return states;
    });
    queue = next.catch(() => {});
    return next;
  };
  const stops = [
    observeConnections(() => void run()),
    onLanguage(() => void run()),
    onHostBound(() => {
      stopSecrets?.();
      stopSecrets = hostSecrets()?.observe(() => void run());
      void run();
    }),
  ];
  let stopSecrets = hostSecrets()?.observe(() => void run());
  void run();
  return {
    current: () => current,
    observe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh: () => run(),
    dispose() {
      if (timer) clearTimeout(timer);
      for (const stop of stops) stop();
      stopSecrets?.();
      listeners.clear();
    },
  };
}

let shared: S3State | undefined;

/** The one evaluator the page shares (the mount source and the view). */
export function s3State(): S3State {
  shared ??= createS3State();
  return shared;
}
