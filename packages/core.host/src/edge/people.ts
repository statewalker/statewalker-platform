// What a keeper of the host asks of its people (../people.ts), from the page's settings:
//
//   POST /auth/people  { name, ask, about?, <proof> } -> { people, invites, invite? }
//
// `ask` is one of `KEEPER_ASKS` (@statewalker/core.sdk/access/sign-in), `about` the name or the
// invite it is about, or the limits it sets (JSON), and `name` the keeper's own. The proof is a device's (./devices), on
// `deviceSubject(ask, name, about)`: a session token, which more code sees, opens nothing here.
// Inviting answers with the `invite` once (`inviteLink` makes a link of it); the host keeps none.

import { isUserName, KEEPER_ASKS, type KeeperAsk } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite, readInvite } from "@statewalker/core.sdk/access/tokens";
import { checkedLimits, type Env, type KeeperAct, PEOPLE } from "../index.js";
import { askedBy } from "./devices.js";

export const PEOPLE_ROUTE = "/auth/people";

const read = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
};

type Reply = { value: unknown } | { error: string; status: number };

/** Answers `PEOPLE_ROUTE`; undefined for any other. `key` and `proven`: as for ./devices. */
export async function people(
  route: string,
  body: Record<string, unknown>,
  env: Env,
  key: string,
  proven: Parameters<typeof askedBy>[1],
): Promise<Reply | undefined> {
  if (route !== PEOPLE_ROUTE) return undefined;
  const { name, about = "" } = body;
  const ask = KEEPER_ASKS.find((a) => a === body.ask);
  if (!isUserName(name) || !ask || typeof about !== "string")
    return { error: "people: name, ask and about", status: 400 };
  await askedBy(env, proven, key, name, ask, about);
  const host = env.PROFILE.getByName(PEOPLE);
  const act = async (what: KeeperAct, more: object = {}): Promise<Reply> => {
    const done = await host.call("hostAct", [name, what]);
    if (done === "forbidden")
      return { error: "Only a keeper of this server may do this", status: 403 };
    if (done === "unknown") return { error: `Nobody here is called "${about}"`, status: 404 };
    if (done === "last")
      return { error: "The last keeper stays: make somebody else a keeper first", status: 409 };
    return { value: { ...done, ...more } };
  };
  const list = { do: "list" } as const;
  if (ask === "people") return act(list);
  if (ask === "end-invite") return act({ do: "cancel", id: about });
  if (ask === "limits") {
    const limits = checkedLimits(read(about));
    return limits
      ? act({ do: "limits", limits })
      : { error: "limits: whole numbers for visitor and person", status: 400 };
  }
  if (!isUserName(about))
    return { error: "A name has 1 to 64 lowercase letters, digits and hyphens", status: 400 };
  const inviting: Partial<Record<KeeperAsk, { keeper?: boolean; recover?: boolean }>> = {
    "invite-person": {},
    "invite-keeper": { keeper: true },
    "renew-person": { recover: true },
  };
  const kind = inviting[ask];
  if (ask === "trust") return act({ do: "trust", name: about });
  if (!kind)
    return act({
      do: ask === "block" || ask === "unblock" ? "block" : "keeper",
      name: about,
      yes: ask === "block" || ask === "make-keeper",
    });
  // a keeper first: nobody else learns whether a name is taken
  const allowed = await act(list);
  if ("error" in allowed) return allowed;
  const profile = env.PROFILE.getByName(about);
  const standing = await host.call("hostStanding", [about]);
  const taken =
    standing !== "unknown" &&
    ((await profile.call("devices", [])).length || (await profile.call("passkeys", [])).length);
  if (kind.recover && !taken) return { error: `Nobody here is called "${about}"`, status: 404 };
  if (kind.recover && standing === "blocked")
    return { error: `"${about}" is blocked: let them in again first`, status: 409 };
  if (!kind.recover && taken)
    return { error: `Somebody already uses the name "${about}" here`, status: 409 };
  const invite = issueInvite(env.AUTH_SECRET_KEY as string, about, kind);
  const { id, expires } = readInvite(invite, env.AUTH_PUBLIC_KEY);
  return act({ do: "invite", invite: { id, name: about, expires, ...kind } }, { invite });
}
