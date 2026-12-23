// Commands: the commands the Elements page offers, run by the reader, and the same ones
// called by an agent over MCP (lib/demos/commands-model.ts, the Elements page's palette).
import { expect, test } from "vitest";
import { startCommands } from "../lib/demos/commands-model.ts";

test("the palette marks the commands an agent can call", async () => {
  const app = await startCommands();
  const ids = app.palette.map((c) => c.id);
  expect(ids).toEqual(
    expect.arrayContaining([
      "org.statewalker.hello/greet",
      "org.statewalker.tally/increment",
      "org.statewalker.todos/add",
    ]),
  );
  const greet = app.palette.find((c) => c.id === "org.statewalker.hello/greet");
  expect(greet?.tool).toBe("org_statewalker_hello__greet");
  expect(greet?.example).toEqual({ name: "Ada" });
  expect(app.palette.find((c) => c.id === "org.statewalker.tally/increment")?.tool).toBeUndefined();
  await app.host.close();
});

test("a command run by the reader and the same command called by an agent", async () => {
  const app = await startCommands();
  expect(await app.run("org.statewalker.todos/add", { text: "Write the docs" })).toEqual({
    ok: true,
    value: { items: ["Write the docs"] },
  });
  const called = await app.agent("org.statewalker.todos/add", { text: "Review it" });
  expect(called.request).toMatchObject({
    method: "tools/call",
    params: { name: "org_statewalker_todos__add" },
  });
  expect(called.ok).toBe(true);
  expect(JSON.parse(called.text)).toEqual({ items: ["Write the docs", "Review it"] });
  // a refusal is an answer too
  expect(await app.run("org.statewalker.hello/greet", { name: " " })).toMatchObject({ ok: false });
  await app.host.close();
});

test("every command the page offers answers its example, in a sentence", async () => {
  const app = await startCommands();
  for (const c of app.palette) {
    const r = await app.run(c.id, c.example);
    expect(r, c.id).toMatchObject({ ok: true });
    if (r.ok) expect(c.say(r.value as never), c.id).not.toMatch(/undefined|NaN/);
  }
  await app.host.close();
});
