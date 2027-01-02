// The chat's sessions on statewalker-ai's harness (statewalker/statewalker-root#943): where the
// agents run, each chat session is a harness session of its member. The owner keeps the model's
// key in her vault and names the model in her own settings; the model is statewalker-ai's scripted
// model, served by this test as an OpenAI-compatible endpoint (it answers "OK"); a session grown past
// the harness's budget is compacted. Run as it is on CellB on Node and workerd; `AGENTS_HOSTS` names other hosts.

import { apiPath } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { Subscriber } from "@statewalker/core.host/testing";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { type Host, type HostRun, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { argsOf, Send, stepsOf } from "@statewalker/fragment.assistant/api";
import {
  DeleteSession,
  ListSessions,
  NewSession,
  PageChat,
  SendMessage,
  SessionHistory,
  ShowAnswer,
  StopSession,
  sessionView,
} from "@statewalker/fragment.chat/api";
import { MakeCollection } from "@statewalker/fragment.collections/api";
import { GUIDE_TOOLS } from "@statewalker/fragment.search/guide";
import {
  ID as AGENTS,
  GetAgentsStatus,
  GetModelUsage,
  SetProviderKey,
} from "@statewalker/system.agents/api";
import { EditDocument, NewDocument, ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterAll, beforeAll, expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { app } from "../scripts/build.ts";
import { type ServedModel, serveModel } from "./served-model.ts";

// biome-ignore lint/suspicious/noExplicitAny: the runtime's answers, as JSON
type Json = any;

const RT = "alice/chat-agents";
const KEY = "owner-model-key-4e8f";
const PASSWORD = "correct horse";
const HOSTS = (process.env.AGENTS_HOSTS ?? "cellb,workerd").split(",") as Host[];

let served: ServedModel;
let model: ServedModel["model"];

beforeAll(async () => {
  served = await serveModel();
  model = served.model;
});
afterAll(() => served?.close());

/** A runtime method run as `user`, through the host's edge. */
const as =
  (h: HostRun, user: string) =>
  async (method: string, ...args: unknown[]): Promise<Json> => {
    // the page's own API, as its owner, where the host has no edge (CellB in a page)
    if (!h.edge) {
      if (user !== "alice") throw new Error("no edge: only the owner's page");
      return h.api("runtime", RT, method, ...args);
    }
    const res = await h.edge.fetch(
      new Request(`http://local${apiPath("runtime", method, RT)}`, {
        method: "POST",
        headers: { authorization: `Bearer ${await h.edge.login(user)}` },
        body: JSON.stringify({ name: RT, args }),
      }),
    );
    const body = (await res.json()) as {
      value?: unknown;
      error?: { code: string; message: string; data?: unknown };
    };
    if (body.error) throw new Error(body.error.message);
    return body.value;
  };

const texts = (events: Json[]) => events.map((e) => `${e.role}: ${e.text}`);
/** The user messages a model request carried. */
const asked = (from: number) =>
  model.requests
    .slice(from)
    .filter((r) => !r.summary && !r.classifier)
    .map((r) => r.messages.filter((m) => m.role === "user").map((m) => m.text));

test.each(HOSTS)(
  "%s: each chat session is a harness session of its member",
  async (host) => {
    await runOnHost(app, host, async (h) => {
      await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: chatApp.id });
      const alice = as(h, "alice");
      const bob = as(h, "bob");
      await alice("share", "bob", "write");
      const run = (token: { id: string }, args: object = {}) => alice("run", token.id, args);
      expect(await run(GetAgentsStatus)).toMatchObject({ available: true });

      // a session from before the owner chose the model: its turn says why it cannot run
      const old = await run(NewSession);
      await expect(run(SendMessage, { id: old.id, text: "fig" })).rejects.toThrow(/model provider/);
      expect((await run(SessionHistory, { id: old.id })).events).toEqual([]);

      // the owner's model: her vault's key (a page holding her password), her own settings
      const { header } = await createVault(PASSWORD);
      await h.api("profile", "alice", "vaultCreate", header);
      servePageFiles(
        (await h.connect(RT, "storage")) as never,
        async () => {
          throw new Error("no storages here");
        },
        vaultAgent(async () => PASSWORD),
      );
      await run(SetProviderKey, { key: KEY });
      for (const [key, value] of Object.entries({
        provider: "openai",
        endpoint: `${served.base}/v1`,
        model: "scripted-model",
      }))
        await run(SetSetting, { key: `${AGENTS}/${key}`, value, scope: "user" });

      // two sessions, each its own conversation on the harness: a turn sends only its own message,
      // and the model gets the session's earlier ones from the harness
      const a = await run(NewSession);
      const b = await run(NewSession, { title: "Second" });
      let from = model.requests.length;
      expect(texts((await run(SendMessage, { id: a.id, text: "apple" })).events)).toEqual([
        "user: apple",
        "agent: OK",
      ]);
      expect(texts((await run(SendMessage, { id: b.id, text: "banana" })).events)).toEqual([
        "user: banana",
        "agent: OK",
      ]);
      await run(SendMessage, { id: a.id, text: "cherry" });
      const [first, second, third] = asked(from);
      expect(first).toEqual(["apple"]);
      expect(second).toEqual(["banana"]); // session b knows nothing of a
      expect(third).toEqual(["apple", "cherry"]);
      expect(texts((await run(SessionHistory, { id: a.id })).events)).toEqual([
        "user: apple",
        "agent: OK",
        "user: cherry",
        "agent: OK",
      ]);

      // the session from before runs on the harness now, from its first turn there
      from = model.requests.length;
      expect(texts((await run(SendMessage, { id: old.id, text: "grape" })).events)).toEqual([
        "user: grape",
        "agent: OK",
      ]);
      expect(asked(from)[0]).toEqual(["grape"]);

      // what was said to the assistant itself, before the chats: one of them now, whose next turn
      // goes on where it stopped (the agent remembers)
      await run(Send, { text: "melon" });
      const own = (await run(ListSessions)).sessions.find((one: Json) => one.own);
      expect(own?.title).toBe("melon");
      from = model.requests.length;
      await run(SendMessage, { id: own.id, text: "plum" });
      expect(asked(from)[0]).toEqual(["melon", "plum"]);
      expect(texts((await run(SessionHistory, { id: own.id })).events)).toEqual([
        "user: melon",
        "agent: OK",
        "user: plum",
        "agent: OK",
      ]);

      // the wiki joins every session: its instructions are the agent's, its search a tool the
      // agent calls (a read: allowed), which finds the cited section
      await run(WriteFile, {
        uri: "resource://notes/physics/sky.md",
        text: "# Sky\nThe sky is blue because of Rayleigh scattering.",
      });
      const w = await run(NewSession);
      from = model.requests.length;
      const searched = texts(
        (
          await run(SendMessage, {
            id: w.id,
            text: 'CALL org_statewalker_wiki_search {"query":"rayleigh"}',
          })
        ).events,
      );
      const step = model.requests.slice(from).find((r) => !r.summary && !r.classifier);
      expect(step?.system).toContain("org.statewalker.wiki/search");
      // the commands the wiki asks for are tools; the others are found, and run by id
      expect(step?.tools).toEqual(
        expect.arrayContaining([
          "org_statewalker_wiki_search",
          "org_statewalker_wiki_wikis",
          "org_statewalker_search_find-commands",
          "run_command",
        ]),
      );
      expect(step?.tools).not.toContain("org_statewalker_wiki_ask");
      // so are the search's and the reading of a document, with the guide on how to find something
      expect(step?.system).toContain("go from what costs little to what costs much");
      expect(step?.tools).toEqual(
        expect.arrayContaining(GUIDE_TOOLS.map((id) => id.replace(/[./]/g, "_"))),
      );
      expect(searched.at(-1)).toContain("(resource://notes/physics/sky.md#sky)");

      // the call and its answer are kept as data, so the session's view shows what was found, drawn
      // by the search's own view and with no second search; another member's page cannot
      const page = new Subscriber("alice", await h.connect(RT));
      const viewW = sessionView("alice", w.id);
      await page.until(() => page.model(viewW)?.events?.length);
      const events = (await run(SessionHistory, { id: w.id })).events as Json[];
      const called = events.find((e) => e.tool?.command === "org.statewalker.wiki/search");
      expect(argsOf(called)).toEqual({ query: "rayleigh" });
      expect(events.some((e) => e.tool?.ok && e.tool.id === called?.tool.id)).toBe(true);
      const call = stepsOf(events).find((step) => step.event === called)?.call;
      from = model.requests.length;
      expect(await run(ShowAnswer, { view: viewW, call })).toEqual({ shown: true });
      const shown = () =>
        page.surfaces().find((id) => /^slot:/.test(id) && page.model(id).result?.results);
      await page.until(shown);
      expect(page.model(shown() as string).result.results[0].snippet).toContain("Rayleigh");
      expect(model.requests.length).toBe(from);
      if (h.edge)
        expect(await bob("run", ShowAnswer.id, { view: viewW, call })).toEqual({ shown: false });

      // a chat that rests on a collection: its agent finds and reads those documents alone
      await run(WriteFile, {
        uri: "resource://notes/physics/sea.md",
        text: "# Sea\nThe sea is blue because of absorption, not Rayleigh scattering.",
      });
      const { uri: collection } = await run(MakeCollection, {
        title: "The sea",
        files: ["notes/physics/sea.md"],
      });
      const c = await run(NewSession, { collection });
      const say = async (text: string) =>
        texts((await run(SendMessage, { id: c.id, text })).events)
          .slice(1)
          .join("\n");
      const found = await say('CALL org_statewalker_wiki_search {"query":"rayleigh"}');
      expect(found).toContain("sea.md");
      expect(found).not.toContain("sky.md");
      const cat = JSON.stringify({ command: "cat /notes/physics/*.md" });
      const read = await say(`CALL bash ${cat}`);
      expect(read).toContain("absorption");
      expect(read).not.toContain("The sky");
      // what its shell opened is known with its answer, and nothing else the harness looked at
      const { events: known } = await run(SessionHistory, { id: c.id });
      expect(known.flatMap((e: Json) => e.read ?? [])).toEqual(["resource://notes/physics/sea.md"]);
      expect(known.map((e: Json) => !!e.anew).indexOf(true, 1)).toBe(-1);
      expect(known[0].anew).toBe(true);
      // the application's commands in the shell are held to them too
      const line = JSON.stringify({ command: "wiki-search rayleigh" });
      const piped = await say(`CALL bash ${line}`);
      expect(piped).toContain("sea.md");
      expect(piped).not.toContain("sky.md");
      await run(DeleteSession, { id: c.id, confirm: false });

      // a Word document changed by the agent: the approval shows the words before and after, and the
      // change is in the file once it is allowed; one that cannot be made is not asked about
      const report = "resource://notes/report.docx";
      await run(NewDocument, { uri: report, markdown: "# Prices\n\nTea costs 3 euros." });
      const priced = (old: string) => ({
        id: w.id,
        text: `CALL run_command ${JSON.stringify({
          command: EditDocument.id,
          args: { uri: report, edits: [{ do: "replace", old, new: "4 euros" }] },
        })}`,
      });
      const bench = dialogsView("alice");
      await run(ShowWorkbench);
      const changing = run(SendMessage, priced("3 euros"));
      await page.until(() => page.model(bench)?.dialog, 30_000);
      const { dialog } = page.model(bench);
      expect(dialog.message).toBe(
        `An agent asks to run "${EditDocument.title}" (${EditDocument.id}).`,
      );
      expect(dialog.changes).toBe(
        `${report}\n\nPrices\n- Tea costs 3 euros.\n+ Tea costs 4 euros.`,
      );
      await page.act(bench, "answer", { id: dialog.id, choice: "allow" });
      expect(texts((await changing).events).join("\n")).toContain('"changed":1');
      expect((await run(ReadDocument, { uri: report })).markdown).toContain("4 euros");
      const refused = texts((await run(SendMessage, priced("3 euros"))).events).join("\n");
      expect(refused).toContain("does not hold the text of edit 1");
      expect(page.model(bench)?.dialog).toBeFalsy();

      // what is allowed is what was shown: the document changed while the dialog stood open
      const late = run(SendMessage, {
        id: w.id,
        text: `CALL run_command ${JSON.stringify({
          command: EditDocument.id,
          args: { uri: report, edits: [{ do: "replace", old: "4 euros", new: "5 euros" }] },
        })}`,
      });
      await page.until(() => page.model(bench)?.dialog, 30_000);
      const open = page.model(bench).dialog;
      await run(EditDocument, {
        uri: report,
        edits: [{ do: "replace", old: "Tea costs", new: "Coffee costs" }],
      });
      await page.act(bench, "answer", { id: open.id, choice: "allow" });
      expect(texts((await late).events).join("\n")).toContain(
        "is no longer what the user was asked",
      );
      expect((await run(ReadDocument, { uri: report })).markdown).toContain("Coffee costs 4 euros");

      // a cell of a workbook: the approval shows it before and after, and what depends on it
      const budget = "resource://notes/budget.xlsx";
      const markdown = "| Item | Euros |\n| --- | --- |\n| Tea | 3 |\n";
      await run(NewDocument, { uri: budget, markdown });
      const sum = { do: "set-cells", cells: [{ cell: "B4", value: "=SUM(B2:B3)" }] };
      await run(EditDocument, { uri: budget, edits: [sum] });
      const counted = run(SendMessage, {
        id: w.id,
        text: `CALL run_command ${JSON.stringify({
          command: EditDocument.id,
          args: {
            uri: budget,
            edits: [{ do: "set-cells", cells: [{ cell: "B2", value: 4.5 }] }],
          },
        })}`,
      });
      await page.until(() => page.model(bench)?.dialog, 30_000);
      const cells = page.model(bench).dialog;
      expect(cells.changes).toMatch(/!B2\n- 3\n\+ 4\.5\n1 formula depends on these cells/);
      await page.act(bench, "answer", { id: cells.id, choice: "allow" });
      expect(texts((await counted).events).join("\n")).toContain('"stale":1');

      // a member sees only their own sessions (through the edge: a page is its owner's alone)
      if (h.edge) {
        expect((await bob("run", ListSessions.id, {})).sessions).toEqual([]);
        await expect(bob("run", SessionHistory.id, { id: a.id })).rejects.toThrow(/no session/i);
        await expect(bob("run", SendMessage.id, { id: a.id, text: "mine?" })).rejects.toThrow(
          /no session/i,
        );
        const theirs = await bob("run", NewSession.id, {});
        from = model.requests.length;
        await bob("run", SendMessage.id, { id: theirs.id, text: "date" });
        expect(asked(from)[0]).toEqual(["date"]);
      }

      // two sessions' turns running at once: stopping one, while its view's send
      // runs, leaves the other going
      const tab = new Subscriber("alice", await h.connect(RT));
      const [viewA, viewB] = [sessionView("alice", a.id), sessionView("alice", b.id)];
      await tab.until(() => tab.model(viewA) && tab.model(viewB));
      const [holdA, holdB] = [`stop-a-${host}`, `stop-b-${host}`];
      const sendingA = tab.act(viewA, "send", { text: `HOLD ${holdA}` });
      await model.held(holdA);
      const sendingB = tab.act(viewB, "send", { text: `HOLD ${holdB}` });
      await model.held(holdB);
      await tab.until(() => tab.model(viewA)?.busy && tab.model(viewB)?.busy);
      expect(await run(StopSession, { id: a.id })).toEqual({ stopped: true });
      await sendingA;
      await tab.until(() => !tab.model(viewA)?.busy);
      expect(tab.model(viewA)?.status).toBe("");
      expect(tab.model(viewA)?.stopped).toBe(true);
      expect(tab.model(viewB)?.busy).toBe(true);
      model.release(holdA);
      model.release(holdB);
      await sendingB;
      await tab.until(() => !tab.model(viewB)?.busy);
      expect(tab.model(viewB)?.stopped).toBe(false);
      const last = async (id: string) =>
        texts((await run(SessionHistory, { id })).events).slice(-1)[0];
      expect(await last(a.id)).toBe(`user: HOLD ${holdA}`);
      expect(await last(b.id)).toMatch(/^agent: /);
      // the mark is of the stopped turn: the next one's end is not marked
      await tab.act(viewA, "send", { text: "fig" });
      await tab.until(() => !tab.model(viewA)?.busy && !tab.model(viewA)?.stopped);
      expect(await last(a.id)).toBe("agent: OK");

      // a session past the harness's budget (100k tokens, a token about 4 characters) is
      // compacted: its oldest messages become a summary, the last 8 stay whole, and it keeps
      // answering
      const long = `LONG ${"x".repeat(420_000)}`;
      const requests = async () =>
        (await run(GetModelUsage)).lines.reduce((n: number, l: Json) => n + l.requests, 0);
      const before = await requests();
      from = model.requests.length;
      await run(SendMessage, { id: a.id, text: long });
      for (let i = 1; i <= 6; i++)
        expect(texts((await run(SendMessage, { id: a.id, text: `note ${i}` })).events).at(-1)).toBe(
          "agent: OK",
        );
      const since = model.requests.slice(from);
      expect(since.some((r) => r.summary)).toBe(true);
      // and the requests it took to shorten it are requests too
      expect((await requests()) - before).toBe(since.length);
      const lastAsked = since.filter((r) => !r.summary && !r.classifier).at(-1);
      expect(lastAsked?.messages.some((m) => m.text.startsWith("LONG"))).toBe(false);
      expect(lastAsked?.messages.at(-1)?.text).toBe("note 6");

      // two pages' chats answering at once: each turn is told of its own page
      from = model.requests.length;
      const pages = ["one", "two"];
      const inPages = await Promise.all(
        pages.map(async (name) => {
          const about = `resource://notes/${name}.md`;
          return (await run(PageChat, { about })).surfaceId as string;
        }),
      );
      await tab.until(() => inPages.every((id) => tab.model(id)?.labels));
      await Promise.all(inPages.map((id, i) => tab.act(id, "send", { text: `about ${pages[i]}` })));
      await tab.until(() => inPages.every((id) => tab.model(id)?.events.length === 2));
      for (const name of pages) {
        const turn = model.requests
          .slice(from)
          .find((r) => r.messages.at(-1)?.text === `about ${name}` && !r.summary && !r.classifier);
        expect(turn?.system).toContain(`"/notes/${name}.md"`);
      }
      for (const { id, about } of (await run(ListSessions)).sessions)
        if (about) await run(DeleteSession, { id, confirm: false });

      // a deleted session is gone from the list
      await run(DeleteSession, { id: b.id, confirm: false });
      expect((await run(ListSessions)).sessions.map((s: Json) => s.id).sort()).toEqual(
        [a.id, old.id, own.id, w.id].sort(),
      );
    });
  },
  600_000,
);
