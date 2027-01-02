// This page's application moved, running, between this browser and the server the page came from
// (@statewalker/core.host/moving). Nobody can call a tab, so the tab's worker does every move: the
// page signs its person in at both ends, asks and shows. On the server's page, a worker is started
// for the time of the move.

import {
  DEPARTURE_PATH,
  type MoveAnswer,
  type MoveNote,
  movePath,
  type TakeAnswer,
} from "@statewalker/core.host/moving";

import { failureOf } from "@statewalker/core.sdk";
import { addressAt, leftHere } from "./here.js";
import { deviceLabel, personAt } from "./person.js";
import { HOST, ownsRuntime, RUNTIME, sendToHost, tokenFor, withTab } from "./platform.js";

export type { MoveAnswer, MoveNote };

/** The server of this page's address, for an application of this tab. */
export interface Elsewhere {
  /** Its address, as people read it. */
  host: string;
  /** Who this browser signs in as there; undefined: nobody yet. */
  name?: string;
  /** Whether the application is theirs there. */
  mine?: boolean;
  /** It lets in whoever comes: moving there is enough. */
  open?: true;
  /** It does not answer: there is no network, or it is down. */
  away?: true;
  /** The application is that server's: since when it is here, and whether the server took its own
   * copy back meanwhile, so that this one can't return. */
  lent?: { since: string; tookBack?: string };
}

/** Where the server says that its application is, when it is not there. */
export type Away = Pick<MoveNote, "to" | "at" | "by" | "moveId">;

const post = (path: string, body: object) =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const there = personAt(post);
const owner = () => RUNTIME.split("/")[0] ?? "";

type Auth = { devLogin?: string; signIn?: string; enter?: string };
/** How the server signs people in; undefined when there is none (the page is files alone). */
async function serverAuth(): Promise<Auth | "away" | undefined> {
  const res = await fetch("/.well-known/host.json").catch(() => undefined);
  if (!res || res.status >= 500) return "away";
  if (!res.ok) return undefined;
  return (await res.json().catch(() => undefined))?.auth;
}

/** The person's token at the server, from a page whose application runs in this tab. `brings`: what
 * this browser made on its own comes there with them. */
async function theirToken(brings = true): Promise<string> {
  const auth = await serverAuth();
  if (auth === "away") throw new Error(`${location.host} does not answer`);
  if (!auth?.devLogin) {
    const name = await there.name();
    // somebody who came by themselves comes to the server now, with what they made
    if (!name && auth?.enter && brings) return (await there.start()).token;
    return (await there.signIn({ own: brings && name !== owner() })).token;
  }
  const res = await post("/auth/dev-login", { user: owner() });
  const reply = await res.json().catch(() => undefined);
  if (!reply?.token) throw failureOf(reply, res.status);
  return reply.token;
}

async function answerOf<T>(res: Response): Promise<T> {
  const reply = await res.json();
  if (reply.error) throw failureOf(reply, res.status);
  return reply.value ?? undefined;
}
const tab = async <T>(what: string, body: object = {}, send = sendToHost): Promise<T> =>
  answerOf(
    await send(DEPARTURE_PATH + what, {
      method: "POST",
      body: JSON.stringify({ runtime: RUNTIME, ...body }),
    }),
  );
const request = async () => ({
  to: location.origin,
  token: await tokenFor(RUNTIME),
  theirToken: await theirToken(),
});

/** What the server says of the application's last move: undefined when it never moved, or the
 * server moves none. */
async function serverSays(
  token: string,
  step: "state" | "take-back" = "state",
): Promise<MoveNote | undefined> {
  const res = await fetch(movePath(RUNTIME, "last", step), {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  });
  const json = res.headers.get("content-type")?.includes("json");
  if (step === "state" && (!json || res.status === 404)) return undefined;
  return answerOf(res);
}

/** This browser's own mark of what it took, which the server's page can read without starting a
 * platform here. */
const MARK = "statewalker:taken:";
const mark = (moveId: string | undefined) => {
  try {
    if (moveId) localStorage.setItem(MARK + RUNTIME, moveId);
    else localStorage.removeItem(MARK + RUNTIME);
  } catch {
    // this browser keeps nothing: the page can't say that it is the one
  }
};

const marked = (): string | null => {
  try {
    return localStorage.getItem(MARK + RUNTIME);
  } catch {
    return null;
  }
};

/** This page's address with the application in this browser, or on the server. */
const link = (host?: "browser"): string => {
  const page = new URL(location.pathname, location.href);
  for (const [k, v] of new URLSearchParams(location.search))
    if (k !== "host") page.searchParams.set(k, v);
  if (host) page.searchParams.set("host", host);
  page.searchParams.set("runtime", RUNTIME);
  return page.href;
};

export const moving = {
  /** Whether the page's server signs people in by name, for development. */
  isForDevelopment: async (): Promise<boolean> => {
    const auth = await serverAuth();
    return auth !== "away" && !!auth?.devLogin;
  },
  /** The server of this page's address, for a page that runs in this tab: `token`: of whoever this
   * browser signs in as there. Undefined when there is none, or it does not answer. */
  async server(): Promise<{ host: string; token?: string } | undefined> {
    const auth = await serverAuth();
    if (!auth || auth === "away") return undefined;
    const known = auth.devLogin || (await there.name());
    return { host: location.host, ...(known ? { token: await theirToken(false) } : {}) };
  },
  /** Whether this page's application runs in this tab. */
  here: HOST === "browser",
  /** The name its address is under: only that person can bring it to the server. */
  owner,
  /** The server it can go to, if there is one. */
  async elsewhere(): Promise<Elsewhere | undefined> {
    const [auth, note] = await Promise.all([serverAuth(), tab<MoveNote | undefined>("state")]);
    if (!auth) return undefined;
    const host = location.host;
    const ours = note?.state === "here" && note.from?.place === location.origin;
    const lent = ours && note.from ? { since: note.from.at } : undefined;
    if (auth === "away") return { host, away: true, ...(lent ? { lent } : {}) };
    const name = auth.devLogin ? owner() : await there.name();
    const mine = name === owner() || (await there.isOwn(owner()));
    const as = {
      host,
      mine,
      ...(name ? { name } : {}),
      ...(!name && auth.enter ? { open: true as const } : {}),
    };
    if (!lent || !name) return { ...as, ...(lent ? { lent } : {}) };
    const said = await serverSays(await theirToken());
    const waits = !said || (said.state === "gone" && said.moveId === note?.moveId);
    return { ...as, lent: { ...lent, ...(waits ? {} : { tookBack: said.at }) } };
  },
  /** What the server says of it, before anything stops. */
  ask: async () => tab<TakeAnswer>("ask", await request()),
  /** Moves it; `without`: what the server does not have stays behind. */
  move: async (without: boolean) => {
    const answer = await tab<MoveAnswer>("move", { ...(await request()), without });
    if (answer.ok) {
      mark(undefined);
      leftHere(RUNTIME);
    }
    return answer;
  },
  /** Whether this page's person can take it from its server: it is theirs, and the server moves
   * applications. */
  async canTake(): Promise<boolean> {
    if (HOST === "browser" || !(await ownsRuntime())) return false;
    const res = await fetch(movePath(RUNTIME, "last", "state"), {
      method: "POST",
      headers: { authorization: `Bearer ${await tokenFor(RUNTIME)}` },
    });
    return res.ok && !!res.headers.get("content-type")?.includes("json");
  },
  /** Takes it from the server into this browser; `without`: what this browser does not have stays
   * behind. */
  take: async (without: boolean) => {
    const theirs = await tokenFor(RUNTIME);
    // asked in the person's click: some browsers ask them in turn. A refusal is told once it is here
    void navigator.storage?.persist?.().catch(() => false);
    return withTab(async (send) => {
      const local = await send("/auth/local", {
        method: "POST",
        body: JSON.stringify({ user: owner() }),
      });
      const { token } = await local.json();
      const place = deviceLabel(navigator.userAgent);
      const asked = { to: location.origin, token, theirToken: theirs, without, place };
      const answer = await tab<MoveAnswer>("take", asked, send);
      if (answer.ok) mark(answer.note.moveId);
      return answer;
    });
  },
  /** Where it went, when it left this tab; `here`: it came from a server. */
  state: () => tab<MoveNote | undefined>("state"),
  /** Finishes a move whose last step was not answered. */
  resume: async () => tab<MoveNote | undefined>("resume", { theirToken: await theirToken() }),
  /** Who has the server's application, when a browser took it. */
  async away(): Promise<Away | undefined> {
    if (HOST === "browser") return undefined;
    const note = await serverSays(await tokenFor(RUNTIME));
    return note?.state === "gone" ? note : undefined;
  },
  /** Whether this browser is the one that took it. */
  isOurs: ({ moveId }: Away): boolean => marked() === moveId,
  /** Whether the server does not answer this page, and this browser took the application from it. */
  async onlyHere(): Promise<boolean> {
    if (HOST === "browser" || !marked()) return false;
    return (await serverAuth()) === "away";
  },
  /** Whether the browser may clear the application it took from a server, told once a move. */
  async unprotected(): Promise<boolean> {
    const taken = HOST === "browser" && marked();
    const told = `${MARK}told:${RUNTIME}`;
    if (!taken || localStorage.getItem(told) === taken) return false;
    if (await navigator.storage?.persisted?.().catch(() => false)) return false;
    localStorage.setItem(told, taken);
    return true;
  },
  /** The server opens the copy it kept: what the other place did since stays there. */
  takeBack: async (): Promise<void> => {
    await serverSays(await tokenFor(RUNTIME), "take-back");
  },
  /** The server's page, which asks who comes. */
  signInLink: () => addressAt("server"),
  /** Its page on the server. */
  link: () => link(),
  /** Its page in this browser. */
  linkHere: () => link("browser"),
};
