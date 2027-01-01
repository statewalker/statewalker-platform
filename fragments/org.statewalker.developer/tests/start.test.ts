// From a sentence to a project, its page and a chat that works on it (statewalker/statewalker-root#1235).

import { Subscriber } from "@statewalker/core.host/testing";
import { SessionHistory } from "@statewalker/fragment.chat/api";
import { ReadFile, StatFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { Make, ShowStart, startView } from "../src/api.js";
import { nameOf } from "../src/naming.js";
import { start } from "./app.js";

test.each([
  ["A list of errands the family shares", "errands-family-shares"],
  ["Make me a habit tracker with a week of checkboxes", "habit-tracker"],
  ["build an app that keeps my recipes", "keeps-recipes"],
  ["I want a timer. It rings.", "timer"],
  ["Crée une liste de courses pour ma famille", "courses"],
  ["Сделай список дел для семьи", "список-дел"],
  ["買い物リスト", "買い物リスト"],
  ["../../.git/hooks", "git-hooks"],
  ["?!", "app"],
  ["x".repeat(500), "x".repeat(40)],
])("%s is named %s", (sentence, name) => {
  expect(nameOf(sentence)).toBe(name);
});

test("a sentence makes a project, shows its page, and is what the agent is asked", async () => {
  let end = (_: string) => {};
  const { app, run, sent, pages, told } = await start({
    project: false,
    answer: () =>
      new Promise((done) => {
        end = done;
      }),
  });
  // where no project is, a person is asked what to make; a layout's `empty` opens it for them
  const { surfaceId } = await run(ShowStart, { empty: true });
  expect(surfaceId).toBe(startView("alice"));
  const tab = new Subscriber("tab", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).templates).toEqual([
    { id: "org.example.samples/plain", title: "plain", description: "a plain sample" },
    { id: "org.example.samples/page", title: "page", description: "a page sample" },
  ]);
  expect(tab.model(surfaceId).examples.length).toBeGreaterThan(1);

  const text = "  A list of errands for us";
  const made = await run(Make, { text, uri: "resource://notes" });
  expect(made).toMatchObject({
    project: "resource://notes/errands",
    template: "org.example.samples/plain",
  });
  // it is made, built and shown before the agent has changed anything
  expect(await run(ReadFile, { uri: `${made.project}/read.txt` })).toMatchObject({
    text: "About errands",
  });
  expect(pages).toEqual([made.project]);
  expect(sent).toEqual([text.trim()]);
  expect((await told()).text).toContain('the project "errands"');
  end("Made.");
  await expect
    .poll(async () => (await run(SessionHistory, { id: made.chat })).events)
    .toMatchObject([
      { role: "user", text: text.trim() },
      { role: "agent", text: "Made." },
    ]);
  // what asked is gone, and is not asked again where a project is, but by the menu
  await tab.until(() => !tab.model(surfaceId));
  expect(await run(ShowStart, { empty: true })).toEqual({});
  expect(await run(ShowStart)).toEqual({ surfaceId });

  // the same sentence again is another project; the template and the name may be given
  const again = await run(Make, { text, uri: "resource://notes" });
  expect(again.project).toBe("resource://notes/errands-2");
  const named = await run(Make, {
    text,
    name: "Errands",
    template: "org.example.samples/page",
    uri: "resource://notes",
  });
  expect(named).toMatchObject({
    project: "resource://notes/Errands",
    template: "org.example.samples/page",
  });
  await expect(run(Make, { text, template: "none" })).rejects.toMatchObject({
    code: "no-template",
    data: { template: "none" },
  });
  await expect(run(Make, { text, name: ".git" })).rejects.toMatchObject({ code: "not-a-name" });
  app.sleep();
});

test("where no agent answers nothing is made, and who only reads is not asked", async () => {
  const { app, run } = await start({ project: false });
  await expect(run(Make, { text: "A clock" })).rejects.toMatchObject({
    code: "no-model",
    data: { why: "No model answers here: this server does not run agents." },
  });
  expect(await run(StatFile, { uri: "resource://notes/clock" })).toMatchObject({ exists: false });
  await app.call("share", "carol", "viewer");
  expect(await app.runAs("carol", ShowStart.id, { empty: true })).toEqual({});
  await expect(app.runAs("carol", Make.id, { text: "A clock" })).rejects.toMatchObject({
    status: 403,
  });
  app.sleep();
});

test("a tool outside makes one as its person; the assistant's own agent does not start another", async () => {
  const { app, asked } = await start({ project: false, answer: async () => "Made." });
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toContain("org_statewalker_developer__make");
  expect(tools).not.toContain("org_statewalker_developer__start");
  await expect(asked(Make, { text: "A clock", uri: "resource://notes" })).rejects.toThrow(
    "not exposed to agents",
  );
  app.sleep();
});
