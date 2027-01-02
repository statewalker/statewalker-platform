// Who hears: our own model, or a service the workspace's owner chose. What they chose is in their own
// settings (the user scope, which nobody else writes), and the service's key in their vault, as the
// agents' model's: it is read for a call alone.

import { Settings, Vault, vaultRef, type Workspace } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { ID, SERVICE } from "./api.js";
import { type Kind, type Service, ServiceRefused, serviceName } from "./service.js";

const { key } = declare(ID);

/** The names of the keys of services in the owner's vault: each says of which service it is, so that
 * a key is sent to no other when the address is changed. */
const SERVICE_KEY = `${key("service-key")}@`;
export const keyFor = ({ address }: Service) => SERVICE_KEY + new URL(address).origin;

export const MODELS: Record<Kind, string> = {
  openai: "whisper-1",
  cloudflare: "@cf/openai/whisper-large-v3-turbo",
};

export async function own(ws: Workspace, name: string): Promise<unknown> {
  const { user } = await ws.require(Settings).inspect(key(name));
  return typeof user === "string" ? user.trim() : user;
}

/** The service the owner chose, without its key; undefined when our own model hears, or what they gave
 * is no address. */
export async function serviceOf(ws: Workspace): Promise<Service | undefined> {
  const kind = await own(ws, SERVICE.kind);
  if (kind !== "openai" && kind !== "cloudflare") return undefined;
  const model = String((await own(ws, SERVICE.model)) || MODELS[kind]);
  if (kind === "cloudflare") {
    const account = String((await own(ws, SERVICE.account)) ?? "");
    if (!/^\w+$/.test(account) || !/^@?[\w./-]+$/.test(model)) return undefined;
    const address = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`;
    return { kind, address, model };
  }
  const base = String((await own(ws, SERVICE.address)) || "https://api.openai.com/v1");
  try {
    const url = new URL(`${base.replace(/\/+$/, "")}/audio/transcriptions`);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) return undefined;
    return { kind, address: url.href, model };
  } catch {
    return undefined;
  }
}

/** Whether the owner lets the service hear for the search too, which nobody asks for each time. */
export const searches = async (ws: Workspace) => (await own(ws, SERVICE.search)) === true;

/** The service that hears what a person asks for, or what waits for the search. */
export const serviceFor = async (ws: Workspace, who: "person" | "search") =>
  who === "person" || (await searches(ws)) ? serviceOf(ws) : undefined;
/** Its name, for what is kept of it. */
export async function nameFor(ws: Workspace, who: "person" | "search") {
  const service = await serviceFor(ws, who);
  return service && serviceName(service);
}

/** The names of the keys of services that the owner's vault holds (none is read). */
export const keysOf = async (ws: Workspace) =>
  (await ws.require(Vault).keys()).filter((name) => name.startsWith(SERVICE_KEY));
/** The host a key is for. */
export const hostOf = (name: string) => new URL(name.slice(SERVICE_KEY.length)).host;

/** The service with its key, if it has one. Throws `ServiceRefused` when no page opens the vault. */
export async function keyed(ws: Workspace, service: Service): Promise<Service> {
  const name = keyFor(service);
  if (!(await keysOf(ws)).includes(name)) return service;
  const { host } = new URL(service.address);
  const its = await ws
    .require(Vault)
    .fill(vaultRef(name))
    .catch(() => undefined);
  if (!its || its === vaultRef(name)) throw new ServiceRefused({ why: "locked", host });
  return { ...service, key: its };
}
