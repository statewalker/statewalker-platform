// A Chat workspace shared by a team (statewalker/statewalker-platform#695), on CellB on Node: the
// owner lets bob in from the Team view's commands. Bob asks the wiki and chats on the owner's
// model, sees neither a folder hidden from him nor her chats, nor her key, and is out at once when
// she takes the access back. The invitation itself: core.host.node's tests/invites.test.ts.

import { apiPath } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import {
  ListSessions,
  NewSession,
  SendMessage,
  SessionHistory,
} from "@statewalker/fragment.chat/api";
import { Search } from "@statewalker/fragment.search/api";
import { Ask, ListWikis, RunReport } from "@statewalker/fragment.wiki/api";
import { ID as AGENTS, SetProviderKey } from "@statewalker/system.agents/api";
import { WriteFile } from "@statewalker/system.files/api";
import { ListMembers, RemoveMember, SetRole } from "@statewalker/system.members/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { type ServedModel, serveModel } from "./served-model.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/chat-team";
const KEY = "owner-model-key-7c1d";
const PASSWORD = "correct horse";

let served: ServedModel;
beforeAll(async () => {
  served = await serveModel();
});
afterAll(() => served?.close());

/** Commands run as `user`, through the host's edge. */
const as = (h: HostRun, user: string) => {
  const call = async (method: string, ...args: unknown[]): Promise<Json> => {
    if (!h.edge) throw new Error("no edge");
    const res = await h.edge.fetch(
      new Request(`http://local${apiPath("runtime", method, RT)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await h.edge.login(user)}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as { value?: unknown; error?: { message: string } };
    if (body.error) throw new Error(body.error.message);
    return body.value;
  };
  return {
    call,
    run: (command: { id: string }, args: object = {}) => call("run", command.id, args),
  };
};

test("a team shares one workspace: each asks over what they may read, on the owner's model", async () => {
  await runOnHost(app, "cellb", async (h) => {
    await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: chatApp.id });
    const [alice, bob, cleo] = [as(h, "alice"), as(h, "bob"), as(h, "cleo")];

    for (const [path, text] of [
      ["guide/deposit.md", "# Deposit\nThe zephyr deposit is 120 euros."],
      ["salaries/deposit.md", "# Pay\nThe zephyr deposit is paid by Dupont."],
    ])
      await alice.run(WriteFile, { uri: `resource://notes/${path}`, text });
    await alice.call("setRules", [
      { path: "resource://notes/salaries", mode: "hidden", role: "editor" },
      { path: "resource://notes/salaries", mode: "hidden", role: "viewer" },
    ]);

    // nobody else is in yet
    await expect(bob.run(ListWikis)).rejects.toThrow();
    await alice.run(SetRole, { name: "bob", role: "editor" });
    await alice.run(SetRole, { name: "cleo", role: "viewer" });
    expect((await bob.run(ListMembers)).members.map((m: Json) => [m.name, m.role])).toEqual([
      ["alice", "owner"],
      ["bob", "editor"],
      ["cleo", "viewer"],
    ]);
    // only an owner lets people in
    await expect(bob.run(SetRole, { name: "dan", role: "viewer" })).rejects.toThrow();

    // the owner's model, its key in her vault
    const { header } = await createVault(PASSWORD);
    await h.api("profile", "alice", "vaultCreate", header);
    const openHerPage = async () =>
      servePageFiles(
        (await h.connect(RT, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => PASSWORD),
      );
    await openHerPage();
    await alice.run(SetProviderKey, { key: KEY });
    for (const [key, value] of Object.entries({
      provider: "openai",
      endpoint: `${served.base}/v1`,
      model: "scripted-model",
    }))
      await alice.run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });

    // the wikis, a search and an answer: only what each may read, whatever their role
    const paths = async (who: typeof bob) =>
      (await who.run(ListWikis)).wikis.map((w: Json) => w.uri).sort();
    expect(await paths(alice)).toEqual(["resource://notes/guide", "resource://notes/salaries"]);
    for (const member of [bob, cleo]) {
      expect(await paths(member)).toEqual(["resource://notes/guide"]);
      expect(JSON.stringify(await member.run(Search, { query: "zephyr" }))).not.toContain(
        "alaries",
      );
      const from = served.model.requests.length;
      const answer = JSON.stringify(await member.run(Ask, { question: "Who pays the zephyr?" }));
      expect(answer).not.toMatch(/alaries|Dupont/);
      // the owner's model was asked, and told nothing hidden either
      const sent = JSON.stringify(served.model.requests.slice(from));
      expect(sent).toContain("zephyr");
      expect(sent).not.toMatch(/alaries|Dupont/);
      expect(answer).not.toContain(KEY);
    }

    // a provider that refuses: they are told what it said, without her key
    served.model.fail("scripted-model", 401);
    const refused = await cleo.run(Ask, { question: "zephyr?" }).then(String, (e) => e.message);
    served.model.heal("scripted-model");
    expect(refused).toContain("401");
    expect(refused).not.toContain(KEY);

    // chats: each their own
    const hers = await alice.run(NewSession, { title: "Hers" });
    await alice.run(SendMessage, { id: hers.id, text: "apple" });
    expect((await bob.run(ListSessions)).sessions).toEqual([]);
    await expect(bob.run(SessionHistory, { id: hers.id })).rejects.toThrow(/no session/i);
    const his = await bob.run(NewSession);
    const turn = await bob.run(SendMessage, { id: his.id, text: "banana" });
    expect(turn.events.at(-1)).toMatchObject({ role: "agent", text: "OK" });
    expect((await alice.run(ListSessions)).sessions.map((s: Json) => s.id)).toEqual([hers.id]);
    await expect(alice.run(SessionHistory, { id: his.id })).rejects.toThrow(/no session/i);
    // a viewer reads: a chat's agent works on files, so it takes an editor
    await expect(cleo.run(NewSession)).rejects.toThrow();

    // the host started again: the key is sealed until a page of hers is open, and bob is told
    await h.restart();
    const locked = /vault is locked: its owner/;
    await expect(bob.run(Ask, { question: "zephyr?" })).rejects.toThrow(locked);
    await expect(bob.run(RunReport, { questions: ["zephyr?"] })).rejects.toThrow(locked);
    await expect(bob.run(SendMessage, { id: his.id, text: "cherry" })).rejects.toThrow(locked);
    await openHerPage();
    const back = await bob.run(SendMessage, { id: his.id, text: "date" });
    expect(back.events.at(-1)).toMatchObject({ role: "agent", text: "OK" });

    // access taken back: out at once, for everything
    await alice.run(RemoveMember, { name: "bob", confirm: false });
    for (const command of [ListWikis, ListSessions, ListMembers])
      await expect(bob.run(command)).rejects.toThrow();
    await expect(bob.run(Ask, { question: "zephyr?" })).rejects.toThrow();
  });
}, 300_000);
