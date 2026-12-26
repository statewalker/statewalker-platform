// A view in a slot of a view of a file some member may not read (path rules): that view is not there
// for them, and what it holds is not either, though it names no file itself.

import { Subscriber } from "@statewalker/core.host/testing";
import {
  type Application,
  command,
  commandToken,
  defineFragment,
  newCatalog,
  Views,
  viewType,
} from "@statewalker/core.sdk";
import { slot, text } from "@statewalker/core.sdk/a2ui";
import { s } from "@statewalker/core.sdk/schema";
import { expect, test } from "vitest";
import "../src/backends.js";
import { localHost } from "../src/index.js";

const ID = "org.example.slots";
const Any = s.json<Record<string, string>>({ type: "object" });
const Shown = s.json<{ surfaceId: string }>({ type: "object" });
const token = (name: string) =>
  commandToken(`${ID}/${name}`, { title: name, access: "read", input: Any, output: Shown });
const Show = token("show");
/** Shows `id` in the slot of `host`. */
const ShowIn = token("show-in");

const slots = defineFragment({
  id: ID,
  contributes: [
    command(Show, async (ctx, { id }) => ({
      surfaceId: await ctx.get(Views).open({ id: id as string, type: `${ID}/view` }),
    })),
    command(ShowIn, async (ctx, { id, host }) => {
      const target = { slot: "body", in: host as string };
      return (await ctx.runtime.run(Show, { id: id as string }, { target })) ?? { surfaceId: "" };
    }),
    viewType({
      type: `${ID}/view`,
      slots: { body: { many: true } },
      data: ["said"],
      async load(view) {
        view.data.said = "something";
      },
      components: () => [slot("root", "body"), text("said", "")],
    }),
  ],
});
const app: Application = { id: "org.example.app.slots", version: "1.0.0", fragments: [ID] };
const RT = "alice/slots";
const SECRET = "view:resource://p/secret/a.md";

test("what a hidden file's view holds is sent to nobody it is hidden from", async () => {
  const h = localHost(newCatalog([app], [slots]));
  const alice = await h.login("alice");
  const bob = await h.login("bob");
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  await h.api("runtime", RT, "share", "bob", "viewer");
  await h.api("runtime", RT, "setRules", [
    { path: "resource://p/secret", mode: "hidden", user: "bob" },
  ]);
  const run = async (as: string, id: string, args: object) => {
    const res = await h.fetch(
      new Request("http://local/runtimes/alice/slots/api/run", {
        method: "POST",
        headers: { authorization: `Bearer ${as}` },
        body: JSON.stringify({ name: RT, args: [id, args] }),
      }),
    );
    return ((await res.json()) as { value?: { surfaceId: string } }).value?.surfaceId as string;
  };
  const tabOf = async (as: string) =>
    new Subscriber("tab", (await h.connectWith(as, RT)) as MessagePort);
  const [hers, his] = [await tabOf(alice), await tabOf(bob)];
  await run(alice, Show.id, { id: SECRET });
  const inside = await run(alice, ShowIn.id, { id: "results", host: SECRET });
  const deeper = await run(alice, ShowIn.id, { id: "more", host: inside });
  await run(alice, Show.id, { id: "open" });
  await hers.until(() => hers.model(deeper)?.said);
  await his.until(() => his.model("open")?.said);
  expect(his.surfaces()).toEqual(["open"]);
  // one who comes later is sent no more
  const late = await tabOf(bob);
  await late.until(() => late.model("open")?.said);
  expect(late.surfaces()).toEqual(["open"]);
  // and bob, who names the views, fills neither: his opens by itself
  for (const host of [inside, deeper])
    expect(await run(bob, ShowIn.id, { id: "bobs", host })).toBe("bobs");
  // the views in it take nothing from him either
  expect(await his.act(deeper, "close")).toMatchObject({ ok: false });
  expect((await his.act(deeper, "close")) as object).toEqual(await his.act("slot:0:gone", "close"));
  await hers.until(() => hers.model(deeper));
  // nor is he told when they close
  const told: unknown[] = [];
  his.stub.onFrame((_, frame) => void told.push(frame));
  expect(await hers.act(deeper, "close")).toEqual({ ok: true });
  await hers.until(() => !hers.model(deeper));
  await new Promise((r) => setTimeout(r, 50));
  expect(JSON.stringify(told)).not.toContain("slot:");
  await h.close();
}, 30_000);
