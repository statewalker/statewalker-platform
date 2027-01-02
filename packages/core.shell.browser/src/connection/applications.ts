// The person's applications on this page's host (core.host's /applications), and the page's own
// address among them: `#app=<id>`, which the page writes once it opened one. An application is
// found by that ID, whoever owns it and whatever its app runtime's address is. Without an ID or a
// `?runtime=`, the page opens the one this browser opened last, else the application's default.

import type { ApplicationName, ListedApplication } from "@statewalker/core.host";
import { newApplicationId } from "@statewalker/core.host/page";
import { failureOf } from "@statewalker/core.sdk";
import { NoAccess } from "./open.js";
import {
  APPLICATION,
  HOST,
  homeOwner,
  needsNoLogin,
  openOn,
  RUNTIME,
  rt,
  sendSigned,
} from "./platform.js";

export type { ApplicationName, ListedApplication };

/** The ID an address names; undefined when its `#` holds something else (an invite, a mesh). */
export const applicationIn = (hash: string): string | undefined =>
  /^#app=([a-zA-Z0-9_-]+)$/.exec(hash)?.[1];

const named = () => new URLSearchParams(location.search).has("runtime");

/** The application this browser opened last, by the kind of application and the host it runs on. */
const lastKey = () => `statewalker.application:${HOST}:${APPLICATION}`;
/** The one that this tab was asked to make: made once its address is opened. */
const NEW = "statewalker.new-application";

function lastOpened(): { id: string; runtime: string } | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(lastKey()) ?? "null");
    return typeof kept?.id === "string" && typeof kept.runtime === "string" ? kept : undefined;
  } catch {
    return undefined; // this browser keeps nothing
  }
}

async function ask<T>(path: string, runtime = RUNTIME): Promise<T> {
  const res = await sendSigned(runtime, path, { method: "GET" });
  const reply = await res.json().catch(() => undefined);
  if (!res.ok) throw failureOf(reply, res.status);
  return reply;
}

/** The application with this ID, when this person may open it. */
async function byId(id: string, runtime?: string): Promise<ListedApplication | undefined> {
  try {
    return await ask<ListedApplication>(`/applications/${id}`, runtime);
  } catch (e) {
    if ((e as { status?: number }).status === 404) return undefined;
    throw e;
  }
}

/** Chooses the page's application: true when the address, or what this browser kept, named one.
 * `gone`: whether the one chosen now is known to be elsewhere; it is no more in the list, and the
 * page says where it is. `invited`: an invite just named it. */
export async function chooseApplication(
  gone: () => Promise<boolean>,
  invited = false,
): Promise<boolean> {
  const asked = applicationIn(location.hash);
  const last = lastOpened();
  if (asked) {
    if (sessionStorage.getItem(NEW) === asked) {
      openOn(`${RUNTIME.split("/")[0]}/${asked}`);
      return true;
    }
    const before = last?.id === asked ? last.runtime : undefined;
    const found = await byId(asked, before);
    if (found) openOn(found.runtime);
    else if (!named()) {
      if (!before) throw new NoAccess();
      openOn(before);
      if (!(await gone())) throw new NoAccess();
    }
    return true;
  }
  if (invited || named()) return true;
  if (!last || last.runtime === RUNTIME) return false;
  // one that is gone, or can't be asked for: the page opens as the first time
  const found = await byId(last.id, last.runtime).catch(() => undefined);
  if (found) openOn(found.runtime);
  return !!found;
}

let current: ApplicationName | undefined;

/** The page shows `listed`: its ID goes into the address, unless that holds something else, and is
 * what this browser opens next time. Another ID put into the address opens that one. */
export function showInAddress(listed: ApplicationName | undefined): void {
  sessionStorage.removeItem(NEW);
  current = listed;
  if (!listed) return;
  const hash = `#app=${listed.id}`;
  if (!location.hash || applicationIn(location.hash))
    history.replaceState(history.state, "", `${location.pathname}${location.search}${hash}`);
  if (!named())
    try {
      localStorage.setItem(lastKey(), JSON.stringify({ id: listed.id, runtime: RUNTIME }));
    } catch {
      // this browser keeps nothing: the address still has it
    }
  addEventListener("hashchange", () => {
    const id = applicationIn(location.hash);
    if (id && id !== listed.id) location.reload();
  });
}

/** What the page's application is called; undefined where the host keeps no list. */
export const currentApplication = (): ApplicationName | undefined => current;

/** The applications of this page's kind that the person may open, the last used first. */
export async function myApplications(): Promise<ListedApplication[]> {
  const { applications } = await ask<{ applications: ListedApplication[] }>("/applications");
  return applications.filter(({ kind }) => kind === APPLICATION);
}

/** Gives the page's application another name. */
export async function renameApplication(name: string): Promise<ApplicationName> {
  current = (await rt("rename", name)) as ApplicationName;
  return current;
}

/** The page's address for an application. */
async function addressOf(id: string, runtime: string): Promise<string> {
  const page = new URL(location.pathname + location.search, location.href);
  page.searchParams.delete("runtime");
  // where nobody signs in, a runtime's owner is who the page says it is
  if ((await needsNoLogin()) && runtime.split("/")[0] !== homeOwner())
    page.searchParams.set("runtime", runtime);
  page.hash = `app=${id}`;
  return page.href;
}

/** Opens another application in this tab. */
export async function openApplication({
  id,
  runtime,
}: Pick<ListedApplication, "id" | "runtime">): Promise<void> {
  // where only what follows the # changes the browser stays on the page, which hears it
  // (showInAddress)
  location.assign(await addressOf(id, runtime));
}

/** Opens a new application, made as its page starts, with what this kind starts with. */
export async function newApplication(): Promise<void> {
  const id = newApplicationId();
  sessionStorage.setItem(NEW, id);
  await openApplication({ id, runtime: `${RUNTIME.split("/")[0]}/${id}` });
}
