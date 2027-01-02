// The person's applications on this page's host (core.host's /applications), and the page's own
// address among them: `#app=<id>`, which the page writes once it opened one. An application is
// found by that ID, whoever owns it and whatever its app runtime's address is. Without an ID or a
// `?runtime=`, the page opens the one this browser opened last, else the application's default.

import type { ApplicationName, ListedApplication, MonthOfUse } from "@statewalker/core.host";
import { newApplicationId } from "@statewalker/core.host/page";
import { failureOf } from "@statewalker/core.sdk";
import { type ApplicationHere, addressAt, applicationsHere, keepHere, openedHere } from "./here.js";
import { moving } from "./moving.js";
import { NoAccess } from "./open.js";
import {
  APPLICATION,
  call,
  HOST,
  homeOwner,
  needsNoLogin,
  newOwner,
  openOn,
  RUNTIME,
  rt,
  sendSigned,
} from "./platform.js";

export type { ApplicationName, ListedApplication, MonthOfUse };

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
      openOn(fresh(asked));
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

/** The visitor of this browser who just became the person signed in here, until the page said what
 * that added to their applications. */
const ADDED = "statewalker.added-applications-of";
export const visitorAdded = (visitor: string | undefined): void => {
  if (visitor) sessionStorage.setItem(ADDED, visitor);
};
/** The name of that visitor; `said`: the page is done with it. */
export const addedVisitor = (said = false): string | undefined => {
  const visitor = sessionStorage.getItem(ADDED) ?? undefined;
  if (said) sessionStorage.removeItem(ADDED);
  return visitor;
};

let current: ApplicationName | undefined;

/** The page shows `listed`: its ID goes into the address, unless that holds something else, and is
 * what this browser opens next time. Another ID put into the address opens that one. */
export function showInAddress(listed: ApplicationName | undefined): void {
  sessionStorage.removeItem(NEW);
  current = listed;
  if (!listed) return;
  if (HOST === "browser") openedHere({ ...listed, runtime: RUNTIME, used: Date.now() });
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

/** The person's applications on this page's host. */
export interface MyApplications {
  /** Those they may open, the last used first. */
  applications: ListedApplication[];
  /** Their own that they deleted and can still restore. */
  deleted: ListedApplication[];
  /** How many days one they delete now can be restored. */
  restorableDays: number;
}

function withoutThoseHere<T extends { id: string }>(all: T[]): T[] {
  const here = new Set(applicationsHere().map(({ id }) => id));
  return all.filter(({ id }) => !here.has(id));
}

/** The applications of this page's kind. */
export async function myApplications(): Promise<MyApplications> {
  const { applications, deleted, restorableDays } = await ask<MyApplications>("/applications");
  const ofThisPage = ({ kind }: ListedApplication) => kind === APPLICATION;
  let mine = applications.filter(ofThisPage);
  if (HOST === "browser") keepHere(mine);
  // one that this browser took offline is listed as its own
  else mine = withoutThoseHere(mine);
  return { applications: mine, deleted: deleted.filter(ofThisPage), restorableDays };
}

/** The person's applications on the other side: of this page's server, when the page runs in this
 * browser, and of this browser, when it runs on the server. */
export interface OtherApplications {
  /** The server's address, as people read it; none: they are in this browser. */
  host?: string;
  applications: Pick<ApplicationHere, "id" | "name" | "used">[];
  /** The way to the server, where nobody is signed in with this browser yet. */
  signIn?: string;
}
export async function applicationsElsewhere(): Promise<OtherApplications | undefined> {
  if (HOST !== "browser") {
    const applications = applicationsHere();
    return applications.length ? { applications } : undefined;
  }
  const server = await moving.server();
  if (!server) return undefined;
  const { host, token } = server;
  if (!token) return { host, applications: [], signIn: addressAt("server") };
  const res = await fetch("/applications", { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) return undefined;
  const { applications } = (await res.json()) as MyApplications;
  return {
    host,
    applications: withoutThoseHere(applications.filter(({ kind }) => kind === APPLICATION)),
  };
}

/** Opens one of them. */
export const openElsewhere = (id: string): void =>
  location.assign(addressAt(HOST === "browser" ? "server" : "browser", id));

/** What the applications that the person owns used in `month` ("2027-01"), of every kind. */
export const useOfMonth = (month: string): Promise<MonthOfUse> =>
  ask<MonthOfUse>(`/applications/use?month=${month}`);

/** A new app runtime of the page's person, at its ID. */
const fresh = (id: string) => `${newOwner()}/${id}`;

/** The page can't open its application by default, for its person deleted it: it opens another of
 * theirs, or a new one. False when that is not why. */
export async function openAnother(): Promise<boolean> {
  const { applications, deleted } = await myApplications();
  if (!deleted.some(({ runtime }) => runtime === RUNTIME)) return false;
  openOn(applications[0]?.runtime ?? fresh(newApplicationId()));
  return true;
}

/** Leaves this page for another application of the person, or a new one. */
async function goOn(): Promise<void> {
  const left = (await myApplications()).applications.filter(({ id }) => id !== current?.id);
  await (left[0] ? openApplication(left[0]) : newApplication());
}

/** Deletes the page's application, which is its person's, and opens another. `forGood`: it can't be
 * restored. */
export async function deleteApplication(forGood: boolean): Promise<void> {
  await rt("removeRuntime", { forGood });
  await goOn();
}

/** Gives up the person's access to the page's application, and opens another. */
export async function leaveApplication(): Promise<void> {
  await rt("leaveRuntime");
  await goOn();
}

/** Brings back an application that the person deleted, and opens it. */
export async function restoreApplication(application: ListedApplication): Promise<void> {
  await call("runtime", application.runtime, "restoreRuntime");
  await openApplication(application);
}

/** Deletes for good an application that the person deleted before. */
export const deleteForGood = ({ runtime }: ListedApplication): Promise<unknown> =>
  call("runtime", runtime, "removeRuntime", { forGood: true });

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
  if (HOST !== "browser" && (await needsNoLogin()) && runtime.split("/")[0] !== homeOwner())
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
  await openApplication({ id, runtime: fresh(id) });
}
