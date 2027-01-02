// What a keeper of the host asks of its people (../people.ts), from the page's settings:
//
//   POST /auth/people  { name, ask, about?, <proof> } -> { people, invites, invite? }
//
// `ask` is one of `KEEPER_ASKS` (@statewalker/core.sdk/access/sign-in), `about` the name or the
// invite it is about, or what its asking needs (JSON: the limits, a search, days), and `name` the keeper's own. The proof is a device's (./devices), on
// `deviceSubject(ask, name, about)`: a session token, which more code sees, opens nothing here.
// Inviting answers with the `invite` once (`inviteLink` makes a link of it); the host keeps none.

import { isUserName, KEEPER_ASKS, type KeeperAsk } from "@statewalker/core.sdk/access/sign-in";
import { issueInvite, readInvite } from "@statewalker/core.sdk/access/tokens";
import {
  checkedLimits,
  cleanUp,
  deleteApplication,
  deletePerson,
  type Env,
  idleSince,
  isApplicationId,
  type KeeperAct,
  PEOPLE,
} from "../index.js";
import { askedBy, tellKeys } from "./devices.js";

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
  const given = ask.includes("-") || ask === "applications" ? read(about) : undefined;
  const asked = (given && typeof given === "object" ? given : {}) as Record<string, unknown>;
  const days = (value: unknown): value is number =>
    Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= 3650;
  const wrong = (error: string): Reply => ({ error, status: 400 });
  // what is no change of the list of people is done for a keeper alone too
  const byKeeper = async (done: () => Promise<object | Reply>): Promise<Reply> => {
    const allowed = await act(list);
    if ("error" in allowed) return allowed;
    const more = await done();
    return "error" in more ? (more as Reply) : act(list, more);
  };
  if (ask === "applications") {
    const from =
      Number.isSafeInteger(asked.from) && Number(asked.from) > 0 ? Number(asked.from) : 0;
    const search = typeof asked.search === "string" ? asked.search.slice(0, 200) : "";
    return byKeeper(async () => ({ found: await host.call("hostFind", [search, from]) }));
  }
  if (ask === "delete-application") {
    const { forGood } = asked;
    const id = String(asked.id);
    if (!isApplicationId(id) || typeof forGood !== "boolean")
      return wrong("delete-application: id and forGood");
    return byKeeper(async () =>
      (await deleteApplication(env, id, forGood))
        ? {}
        : { error: "There is no such application any more", status: 404 },
    );
  }
  if (ask === "remove-key") {
    const { person, key: removed } = asked;
    if (!isUserName(person) || typeof removed !== "string")
      return wrong("remove-key: person and key");
    return byKeeper(async () => {
      if ((await host.call("hostStanding", [person])) === "unknown")
        return { error: `Nobody here is called "${person}"`, status: 404 };
      const profile = env.PROFILE.getByName(person);
      if (await profile.call("passkey", [removed])) await profile.call("removePasskey", [removed]);
      else if ((await profile.call("removeDevice", [removed])) === "last")
        return {
          error: `This is the only key of ${person}: delete the account instead`,
          status: 409,
        };
      await tellKeys(env, person);
      return {};
    });
  }
  if (ask === "clean-up") {
    const { days: after, now } = asked;
    if (!days(after)) return wrong("clean-up: days, 1 or more");
    return byKeeper(async () => ({
      idle: await (now === true ? cleanUp(env, after) : idleSince(env, after)),
    }));
  }
  if (ask === "clean-nightly")
    return asked.days === null || days(asked.days)
      ? act({ do: "clean-nightly", days: asked.days ?? undefined })
      : wrong("clean-nightly: days, 1 or more, or null");
  if (!isUserName(about))
    return { error: "A name has 1 to 64 lowercase letters, digits and hyphens", status: 400 };
  const inviting: Partial<Record<KeeperAsk, { keeper?: boolean; recover?: boolean }>> = {
    "invite-person": {},
    "invite-keeper": { keeper: true },
    "renew-person": { recover: true },
  };
  const kind = inviting[ask];
  if (ask === "trust") return act({ do: "trust", name: about });
  if (ask === "delete-person") {
    if (about === name)
      return { error: "You can't delete yourself: ask another keeper", status: 409 };
    return byKeeper(async () => {
      const done = await deletePerson(env, about);
      if (done === "gone") return {};
      return { error: `Nobody here is called "${about}"`, status: 404 };
    });
  }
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
  if (!kind.recover && (await host.call("hostGone", [about])))
    return { error: `"${about}" was just deleted: invite them in an hour`, status: 409 };
  if (!kind.recover && taken)
    return { error: `Somebody already uses the name "${about}" here`, status: 409 };
  const invite = issueInvite(env.AUTH_SECRET_KEY as string, about, kind);
  const { id, expires } = readInvite(invite, env.AUTH_PUBLIC_KEY);
  return act({ do: "invite", invite: { id, name: about, expires, ...kind } }, { invite });
}
