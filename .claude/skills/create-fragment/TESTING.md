# Testing a fragment on its test application

A fragment is tested through its **commands**, as a page, an agent or MCP call them: on a minimal application of the fragment and what it requires, in an app runtime of the in-process Node host, through the edge. Every test is written **red** first: run it, see it fail on the missing behaviour, then write the code that turns it **green**.

## The test application

`testApplication(fragments, options)` from `@statewalker/core.host.node/testing` (source: `packages/core.host.node/src/testing.ts`). List the fragment and every fragment it requires; a sidecar listed there is loaded with its fragment.

```ts
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import { AddTodo, ListTodos } from "../src/api.js";
import todos from "../src/index.js";

const todosApp = () => testApplication([l10n, todos], { owner: "alice" });

test("a todo is added and listed, and kept across a sleep", async () => {
  const app = await todosApp();
  await app.run(AddTodo, { text: "milk" });
  app.sleep();
  expect(await app.run(ListTodos)).toEqual({ items: ["milk"] });
});
```

What it returns:

| | |
|---|---|
| `run(token, args)` | runs a command as the owner; rejects with the command's error |
| `call("share", user, role)` | lets another user in, as `"viewer"` (or `"read"`) or `"editor"` (or `"write"`); `call("tools")` lists what agents and MCP get, by tool name (`org.statewalker.todos/add` is `org_statewalker_todos__add`) |
| `runAs(user, token, args)` | runs a command as another user (a stranger is refused) |
| `connect(user?)` | a connection to the runtime's view hub, for `new Subscriber("tab", port)` |
| `sleep()` | every object sleeps; the next call wakes it from its storage |
| `host`, `runtime` | the in-process host (`host.login(user)` gives a user's token, `host.fetch` takes a request) and the runtime's name, for calls the helpers above do not make |

`devDependencies` of the fragment: `@statewalker/core.host.node` and `@statewalker/core.app-runtime` (for `Subscriber`), as hello has them.

## A view through its subscriber

```ts
const tab = new Subscriber("tab", await app.connect());
const { surfaceId } = await app.run(ShowTodos);
await tab.until(() => tab.model(surfaceId)?.labels);      // the view's data model, frame by frame
await tab.write(surfaceId, "/text", "eggs");               // a field the view declares in `fields`
expect(await tab.act(surfaceId, "add")).toEqual({ ok: true }); // one of its `actions`
await tab.until(() => tab.model(surfaceId).items?.length === 1);
```

An action with a context, as a row's button sends it (`add-view`): `await tab.act(surfaceId, "remove", { url })`.

A member's view (`params.user`) comes only on that member's connection: `await app.connect("bob")` after `call("share", "bob", "viewer")`. Another member's connection has `tab.model(surfaceId)` undefined.

## An agent's call

`asAgent(token, "assistant")` (`@statewalker/core.app-runtime/access`, a devDependency) narrows a user's token for an agent: it runs only the commands exposed to agents, and anything else is refused with a 403. Through the edge, on the test application:

```ts
const agent = asAgent(await app.host.login("alice"), "assistant");
const res = await app.host.fetch(new Request("http://local/api/runtime/run", {
  method: "POST",
  headers: { authorization: `Bearer ${agent}` },
  body: JSON.stringify({ name: app.runtime, args: [RemoveTodo.id, { text: "milk" }] }),
}));
expect(res.status).toBe(403);
```

The answer's JSON is `{ value }` on 200 and `{ error: { code, message, data? } }` otherwise: `invalid-input` 400, a declared code 422, `internal` 500, `forbidden` 403. `app.run` throws a `CommandFailure` with the same `code`, `data` and `status`:

```ts
await expect(app.run(RemoveTodo, { text: "tea" })).rejects.toMatchObject({
  code: "not-found",
  data: { text: "tea" },
});
```

## When the fragment needs projects

`testApplication` creates a runtime with no mounts. A fragment that reads projects' files (it requires `system.files`) keeps its own `tests/app.ts` on `localHost`, as `fragments/org.statewalker.git/tests/app.ts` does: an application of `l10n`, `workbench`, `files` and the fragment, a runtime created with `mounts` (`["p"]` is `resource://p/`), `alice` its owner, `bob` an editor. Files are written through `system.files/write` (`{ uri, text }`), path rules set through the runtime's `setRules`.

## Which test files

- `tests/contract.test.ts`: the fragment's id is `api.ID`; every command is under it; which ones agents get.
- `tests/app.test.ts`: each command's behaviour, its refusals (a blank input, a stranger, a viewer on a `write` command), what survives a sleep, each view, what agents get.
- `tests/client.test.ts` (or `.tsx` in jsdom for React components): the client half registers what it says (`add-view`).
- `tests/l10n.test.ts`: the sidecar holds every key, in de, fr and ru.

Run one file red/green: `pnpm --filter @statewalker/fragment.<name> exec vitest run tests/app.test.ts`.
