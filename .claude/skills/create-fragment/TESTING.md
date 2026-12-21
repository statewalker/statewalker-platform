# Testing a fragment on its test application

A fragment is tested through its **commands**, as a page, an agent or MCP call them: on a minimal application of the fragment and what it requires, in an app runtime of the in-process Node host, through the edge. Every test is written **red** first: run it, see it fail on the missing behaviour, then write the code that turns it **green**. The guide's page is `docs/guide/09-testing-and-demos.md`; the template's `tests/` (beside this file) are complete examples.

## The test application

`testApplication(fragments, options)` and `fragmentPackage(dir)` from `@statewalker/core.host.node/testing` (source: `packages/core.host.node/src/testing.ts`). `fragmentPackage` pairs the fragment's runtime half (`.`) with its server part (`./server`) and its `package.json` version, as a host's loader does: import `../src/index.js` alone and the fragment has no server part. List the fragment and every fragment it requires; a sidecar listed there is loaded with its fragment. `commandsOf(app, api)` (`@statewalker/core.kernel`) gives every command of the api module as a typed function. From `template/tests/app.test.ts`:

```ts
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf } from "@statewalker/core.kernel";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import * as api from "../src/api.js";

// its runtime half and its server part, paired from its package's entries (`.`, `./server`)
const bookmarks = await fragmentPackage(new URL("..", import.meta.url));
const ADA = { url: "https://example.org/ada", title: "Ada" };

async function bookmarksApp() {
  const app = await testApplication([l10n, bookmarks], { owner: "alice" });
  return { app, b: commandsOf(app, api) };
}

test("add and list; the list survives a sleep", async () => {
  const { app, b } = await bookmarksApp();
  expect(await b.addBookmark({ ...ADA, title: " Ada " })).toEqual({ items: [ADA] });
  app.sleep();
  expect(await b.listBookmarks({})).toEqual({ items: [ADA] });
}, 60_000);
```

What `testApplication` returns:

| | |
|---|---|
| `run(token, args)` | runs a command as the owner; rejects with the command's error (its message: the edge drops a failure's code, so assert `rejects.toThrow("<message>")`) |
| `call("share", user, role)` | lets another user in, as `"viewer"` (or `"read"`) or `"editor"` (or `"write"`); `call("tools")` lists what agents and MCP get, by tool name (`org.statewalker.todos/add` is `org_statewalker_todos__add`) |
| `runAs(user, token, args)` | runs a command as another user (a stranger is refused) |
| `connect(user?)` | a connection to the runtime's view hub, for `new Subscriber("tab", port)` |
| `sleep()` | every object sleeps; the next call wakes it from its storage |
| `host`, `runtime` | the in-process host (`host.login(user)` gives a user's token, `host.fetch` takes a request) and the runtime's name, for calls the helpers above do not make |

`devDependencies` of the fragment: `@statewalker/core.host.node` and `@statewalker/core.app-runtime` (for `Subscriber`), as the template has them.

## Refusals and declared errors

```ts
await expect(b.addBookmark({ url: "ftp://x", title: "x" })).rejects.toThrow(/http or https/);
await b.addBookmark(ADA);
await expect(b.addBookmark(ADA)).rejects.toThrow(`Already bookmarked: "${ADA.url}"`);
```

A refused input's message names the property by its schema's `description`; a declared error's message is its schema's `description` filled from its data. To check a failure's code, call the command from another command (`ctx.command(Token)`) and tell it with `isFail(e, Token, code)`, as `fragments/org.statewalker.hello/tests/calls.test.ts` does.

## A view through its subscriber

```ts
const tab = new Subscriber("tab", await app.connect());
const { surfaceId } = await b.showBookmarks({});
await tab.until(() => tab.model(surfaceId)?.labels);        // the view's data model, frame by frame
await tab.write(surfaceId, "/url", ADA.url);                 // a field the view declares in `fields`
expect(await tab.act(surfaceId, "add")).toEqual({ ok: true }); // one of its `actions`
await tab.until(() => tab.model(surfaceId).items?.length === 1);
expect(await tab.act(surfaceId, "remove", { url: ADA.url })).toEqual({ ok: true }); // a row's
```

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

- `tests/contract.test.ts`: the fragment's id is `api.ID`; every command is under it; which ones agents get; `contractProblems(api)` is empty (every command has a title, an output, descriptions); the tokens are plain data; the runtime half alone has no server part, and `fragmentPackage` pairs it.
- `tests/app.test.ts`: each command's behaviour, its refusals (a bad input, a declared error, a stranger, a viewer on a `write` command), what survives a sleep, each view, what agents get.
- `tests/client.test.ts` (or `.tsx` in jsdom for React components): the client half registers what it says (`add-view`), when the fragment has one.
- `tests/l10n.test.ts`: the sidecar holds every key, in de, fr and ru.

Run one file red/green: `pnpm --filter @statewalker/fragment.<name> exec vitest run tests/app.test.ts`.
