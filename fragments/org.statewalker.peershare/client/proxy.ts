// Where the Sharer's page finds the local proxy, and whether it answers (sandclaw's peershare.app
// proxy-settings.ts and bridge-diagnosis.ts). Its address and key are kept in this browser
// (`localStorage`), never in the runtime: they name a port on this machine. A pairing link
// (`#localUrl=…&t=…`, printed by the proxy) fills them in and is cleared from the address bar, so
// the key does not stay on screen or in the history; a link may only name a proxy on this machine.

import { BRIDGE_TOKEN_HEADER } from "@statewalker/httpeers-share";

export interface ProxySettings {
  url: string;
  /** `""`: the proxy was started without `--key`. */
  key: string;
}

export const DEFAULT_PROXY: ProxySettings = { url: "http://127.0.0.1:9090", key: "" };

/** What the page knows of the proxy: not checked yet, being checked, or the check's answer. */
export type ProxyStatus =
  | "unchecked"
  | "checking"
  | "ok"
  | "permission-needed"
  | "bridge-not-running"
  | "token-rejected";

const KEY = "peershare:proxy";
const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];

export interface ProxyPage {
  localStorage: Pick<Storage, "getItem" | "setItem">;
  location: Pick<Location, "pathname" | "search" | "hash">;
  history: Pick<History, "replaceState">;
}

/** `http://127.0.0.1:9090/` -> `http://127.0.0.1:9090`: paths are appended to it. */
function originOf(url: string): string | null {
  try {
    const { origin } = new URL(url);
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

export function loadProxySettings(win: ProxyPage): ProxySettings {
  const fragment = new URLSearchParams(win.location.hash.slice(1));
  const url = fragment.get("localUrl");
  if (url != null) {
    win.history.replaceState(null, "", win.location.pathname + win.location.search);
    const origin = originOf(url);
    if (origin != null && LOOPBACK.includes(new URL(origin).hostname)) {
      const linked = { url: origin, key: fragment.get("t") ?? "" };
      saveProxySettings(win, linked);
      return linked;
    }
  }
  try {
    const stored = JSON.parse(win.localStorage.getItem(KEY) ?? "null");
    if (typeof stored?.url === "string" && typeof stored?.key === "string")
      return { url: originOf(stored.url) ?? stored.url, key: stored.key };
  } catch {
    // A value this page did not write: the default.
  }
  return DEFAULT_PROXY;
}

export function saveProxySettings(win: Pick<ProxyPage, "localStorage">, s: ProxySettings): void {
  win.localStorage.setItem(KEY, JSON.stringify({ ...s, url: originOf(s.url) ?? s.url }));
}

/** Safari blocks a secure page's requests to `http://127.0.0.1`; Chromium and Firefox allow it. */
export function proxySupported(userAgent: string): boolean {
  return !/^((?!chrome|chromium|android|crios|fxios|firefox).)*safari/i.test(userAgent);
}

/**
 * Whether the proxy answers. Chromium's Local Network Access check fails a refused request exactly
 * like a closed port, so the permission's state, read after the attempt, tells the two apart.
 */
export async function checkProxy(
  s: ProxySettings,
  fetcher: typeof fetch = fetch,
): Promise<Exclude<ProxyStatus, "unchecked" | "checking">> {
  let response: Response;
  try {
    response = await fetcher(`${s.url}/`, { headers: { [BRIDGE_TOKEN_HEADER]: s.key } });
  } catch {
    const permission = await localNetworkPermission();
    return permission === "prompt" || permission === "denied"
      ? "permission-needed"
      : "bridge-not-running";
  }
  if (response.status === 401) return "token-rejected";
  const body = (await response.json().catch(() => undefined)) as { bridge?: string } | undefined;
  return body?.bridge === "peershare" ? "ok" : "bridge-not-running";
}

/**
 * Whether the browser would ask about local network access at the page's first request to the proxy:
 * the page then says why before it makes one. A page on this machine reaches it unasked.
 */
export async function asksLocalNetwork(hostname: string): Promise<boolean> {
  return !LOOPBACK.includes(hostname) && (await localNetworkPermission()) === "prompt";
}

async function localNetworkPermission(): Promise<PermissionState | "unsupported"> {
  try {
    return (await navigator.permissions.query({ name: "local-network-access" as PermissionName }))
      .state;
  } catch {
    return "unsupported";
  }
}
