// The applications that run in this browser, as every page of it knows them: the platform that holds
// them runs only while a page opens one of them, so what the list needs is kept beside it. And
// whether somebody can start here, without a server (statewalker/statewalker-root#1376).

import { APPLICATION, BASE } from "./platform.js";

/** An application of this browser. */
export interface ApplicationHere {
  id: string;
  name: string;
  runtime: string;
  used: number;
}

const key = () => `statewalker.applications-here:${APPLICATION}`;

/** Those of this page's kind, the last used first. */
export function applicationsHere(): ApplicationHere[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key()) ?? "[]");
    return Array.isArray(kept) ? kept.filter((a) => typeof a?.id === "string") : [];
  } catch {
    return []; // this browser keeps nothing
  }
}

export function keepHere(all: readonly ApplicationHere[]): void {
  try {
    if (all.length)
      localStorage.setItem(
        key(),
        JSON.stringify(all.map(({ id, name, runtime, used }) => ({ id, name, runtime, used }))),
      );
    else localStorage.removeItem(key());
  } catch {
    // this browser keeps nothing: a page of the server does not show them
  }
}

/** One that is open in this browser now. */
export const openedHere = (one: ApplicationHere): void =>
  keepHere([one, ...applicationsHere().filter((a) => a.id !== one.id)]);

/** The application at `runtime` left this browser. */
export const leftHere = (runtime: string): void =>
  keepHere(applicationsHere().filter((a) => a.runtime !== runtime));

/** This page's address on the other side: in this browser, or on the server, which then asks who
 * comes if it doesn't know them. `id`: the application it opens. */
export function addressAt(host: "browser" | "server", id?: string): string {
  const page = new URL(location.pathname + location.search, location.href);
  page.searchParams.delete("runtime");
  page.searchParams.set("host", host);
  if (id) page.hash = `app=${id}`;
  return page.href;
}

/** Whether the platform can run in this browser, and this address has what it needs for that. */
export async function canStartHere(): Promise<boolean> {
  if (typeof navigator.storage?.getDirectory !== "function") return false;
  const res = await fetch(new URL("cellb-host.js", BASE), { method: "HEAD" }).catch(
    () => undefined,
  );
  return !!res?.ok && !!res.headers.get("content-type")?.includes("javascript");
}
