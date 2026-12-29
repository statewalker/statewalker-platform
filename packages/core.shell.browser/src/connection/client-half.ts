// The client halves this page may run (statewalker/statewalker-platform#724). Two kinds, by what the
// runtime's snapshot says of each (core.sdk `ClientModuleInfo`):
//   a file of this page's build   fragments/<id>.js, imported from where the build is
//   an installed archive's        archives/<id>/<hash>.js: its code is read through the runtime's API
//                                 (`clientHalf`), checked against its hash, its bare imports named
//                                 by the page's shared modules, and imported from a blob
// Any other address is refused: a runtime whose code somebody else wrote names no script of its own.
//
// An installed client half has its own styles beside it (`client.css`), read and checked the same way:
// the page's stylesheet was built without them. They hold for that fragment's views alone.
//
// Code in the page acts with the session of the person signed in. So an installed client half runs
// only on a page whose build allows it (devkit `AppBuild.installedClients`, which writes the
// build's shared.json) and only for the runtime's owner, whose archives are the ones installed.
// Everywhere else the page takes the build's own half of that fragment, if it has one.

import {
  type AttachSnapshot,
  attachWorkspace,
  type ClientHalf,
  type ClientModuleInfo,
  type RuntimeLink,
} from "@statewalker/core.sdk";
import type { ClientModule, ClientRenderer } from "@statewalker/core.sdk/client";

/** The file of the page's build that names its shared modules: specifier -> file. */
export const SHARED_MODULES = "shared.json";

/** What `loadClientHalf` needs of the page. */
export interface ClientHalfSource {
  /** Where the page's build is; ends with "/". */
  base: URL;
  /** Whether the person of this page owns its runtime. */
  owner(): Promise<boolean>;
  /** The code of an installed client half, or its styles: the runtime's `clientHalf`. */
  read(id: string, hash: string): Promise<string>;
  /** Imports a module by its URL (the tests give their own). */
  load?(url: string): Promise<unknown>;
  fetch?: typeof fetch;
}

/** A client half, or why the page does not run it. */
export type LoadedHalf =
  | { half: ClientModule; styles?: string }
  | { refused: "off" | "not-owner" | "failed"; error?: unknown };

const importUrl = (url: string): Promise<unknown> => import(/* @vite-ignore */ url);

/** A fragment's id, as the archive store takes one: it is part of an address here. */
const ID = /^[a-z0-9][a-z0-9.-]*$/;

/** Imports a module of the page's own build; refuses an address outside it. */
async function fromBuild(
  module: string,
  { base, load = importUrl }: ClientHalfSource,
): Promise<ClientModule> {
  const url = new URL(module, base).href;
  if (!url.startsWith(base.href)) throw new Error(`No client half of this application: ${module}`);
  return (await load(url)) as ClientModule;
}

/** The client half `info` names. Throws when the page's build should hold it and does not, and for
 * an address that is neither kind; an installed one that cannot run is `refused`, so that the page
 * starts without it. */
export async function loadClientHalf(
  info: ClientModuleInfo,
  source: ClientHalfSource,
): Promise<LoadedHalf> {
  const { load = importUrl } = source;
  const { id, module, hash, styles } = info;
  if (hash === undefined) return { half: await fromBuild(module, source) };
  if (!ID.test(id) || !/^[0-9a-f]{16}$/.test(hash) || module !== `archives/${id}/${hash}.js`)
    throw new Error(`No client half of this application: ${module}`);
  const shared = await sharedModules(source);
  const refused = !shared ? "off" : !(await source.owner()) ? "not-owner" : undefined;
  if (!shared || refused) {
    try {
      return { half: await fromBuild(`fragments/${id}.js`, source) };
    } catch {
      return { refused: refused ?? "off" };
    }
  }
  try {
    const checked = async (what: string, by: string) => {
      const text = await source.read(id, by);
      if ((await hash16(text)) !== by)
        throw new Error(`The ${what} of ${id}'s views does not match its hash ${by}`);
      return text;
    };
    const [code, css] = await Promise.all([
      checked("code", hash),
      styles === undefined ? undefined : checked("stylesheet", styles),
    ]);
    const linked = await linkImports(code, id, shared);
    const url = URL.createObjectURL(new Blob([linked], { type: "text/javascript" }));
    try {
      const half = (await load(url)) as ClientModule;
      return { half, ...(css === undefined ? {} : { styles: css }) };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    return { refused: "failed", error };
  }
}

/** Puts the styles of the installed fragment `id` in the page. */
export function addStyles(id: string, css: string): void {
  const style = document.createElement("style");
  style.dataset.stylesOf = id;
  style.textContent = css;
  document.head.append(style);
}

/** Activates the client half of an installed fragment, and answers its adapters as `attachWorkspace`
 * takes them beside `others`' (tried here, on a Workspace of no use otherwise). Throws when either
 * fails: the page then starts without that half. */
export function activateInstalled(
  id: string,
  half: ClientModule,
  page: ClientRenderer,
  link: RuntimeLink,
  others: readonly ClientHalf[],
): ClientHalf {
  half.activate?.(page);
  const contributions = half.contributes?.(link) ?? [];
  const own: ClientHalf = {
    id,
    contributes() {
      return contributions;
    },
  };
  const nothing: AttachSnapshot = { id, mounts: [], providers: [], commands: [], clients: [] };
  attachWorkspace(nothing, link, [...others, own]);
  return own;
}

/** The page's shared modules by specifier, as absolute URLs; undefined when its build has none. */
async function sharedModules({
  base,
  fetch = globalThis.fetch.bind(globalThis),
}: ClientHalfSource): Promise<Map<string, string> | undefined> {
  const res = await fetch(new URL(SHARED_MODULES, base)).catch(() => undefined);
  // a server that answers every address with its page gives no JSON
  const files = res?.ok
    ? ((await res.json().catch(() => undefined)) as Record<string, string> | undefined)
    : undefined;
  return files && new Map(Object.entries(files).map(([s, file]) => [s, new URL(file, base).href]));
}

/** `code` with each bare import replaced by the URL of the page's shared module. A browser resolves
 * no bare specifier by itself, and an import map would have to be in the page before its first
 * module. */
export async function linkImports(
  code: string,
  id: string,
  shared: ReadonlyMap<string, string>,
): Promise<string> {
  const { init, parse } = await import("es-module-lexer");
  await init;
  const [imports] = parse(code);
  const missing = new Set<string>();
  let out = "";
  let at = 0;
  for (const { n: specifier, s, e, d } of imports) {
    if (specifier === undefined) continue; // import.meta, or a dynamic import of an expression
    const url = shared.get(specifier);
    if (!url) {
      if (d === -1) missing.add(specifier);
      continue; // a dynamic import fails when it runs, if it does
    }
    // a dynamic import's range holds its quotes, a static one's does not
    out += code.slice(at, s) + (d === -1 ? url : JSON.stringify(url));
    at = e;
  }
  if (missing.size)
    throw new Error(
      `${id} imports ${[...missing].map((m) => `"${m}"`).join(", ")}, which this page does not share`,
    );
  return out + code.slice(at);
}

async function hash16(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 8)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
