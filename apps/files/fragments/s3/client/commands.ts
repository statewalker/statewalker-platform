// The S3 fragment's commands (fragment.client.jsonc's `commands`): JSON in, JSON out, on
// system.commands' bus. They write the settings and the vault through the host's write-only
// secrets scope (host.ts); `add-storage` opens the Storages settings category on its form.
import { commands } from "@statewalker/client.core";
import {
  addConnection,
  type ConnectionInput,
  readConnections,
  removeConnection,
  updateConnection,
} from "./connections.js";
import { S3, t } from "./i18n.js";
import { requestForm } from "./requests.js";
import { connectionStatus, s3Server } from "./server.js";
import { s3State } from "./state.js";

/** The Storages category's id, `<fragment>/<id>`. */
export const STORAGES_CATEGORY = `${S3}/storages`;

/** A connection as commands answer it: never a secret. */
function described(id: string) {
  const state = s3State()
    .current()
    .find((s) => s.connection.id === id);
  return state
    ? {
        ...state.connection,
        mount: `s3-${id}`,
        status: state.status,
        ...(state.reason ? { reason: state.reason } : {}),
        ...(state.keyStored === undefined ? {} : { keyStored: state.keyStored }),
      }
    : undefined;
}

export async function addConnectionCommand(input: ConnectionInput) {
  const connection = await addConnection(input);
  await s3State().refresh();
  return { connection: described(connection.id) ?? connection };
}

export async function updateConnectionCommand(input: ConnectionInput & { id: string }) {
  const connection = await updateConnection(input);
  await s3State().refresh();
  return { connection: described(connection.id) ?? connection };
}

export async function removeConnectionCommand(input: { id: string }) {
  const removed = await removeConnection(input.id);
  if (removed) await s3State().refresh();
  return { removed };
}

export async function listConnectionsCommand() {
  await s3State().refresh();
  return {
    connections: readConnections().map(
      (c) => described(c.id) ?? { ...c, mount: `s3-${c.id}`, status: "checking" },
    ),
  };
}

export async function testConnectionCommand(input: { id: string }) {
  if (!readConnections().some((c) => c.id === input.id))
    return {
      ok: false,
      error: t("error.unknown", { id: input.id }, "No storage has the id {id}."),
    };
  const states = await s3State().refresh();
  const state = states.find((s) => s.connection.id === input.id);
  if (state?.status === "ready") return { ok: true };
  const server = s3Server();
  if (state?.keyStored && server) {
    const answer = await connectionStatus(server, input.id).catch((error: unknown) => ({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    }));
    if (answer.ok) return { ok: true };
  }
  return { ok: false, error: state?.reason ?? t("mount.checking", {}, "Checking the storage…") };
}

/** "Add S3 Storage…": the Storages settings category, its form open. */
export async function addStorageCommand() {
  requestForm({ mode: "add" });
  await commands.call("system.settings/open", { category: STORAGES_CATEGORY });
  return { opened: true };
}
