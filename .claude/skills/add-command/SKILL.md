---
name: add-command
description: Add a command to a StateWalker platform fragment: its token in api.ts (declare(ID), title, input, output, errors), a red test driving it through commandsOf, then its handler or a via() forward, menu, agent exposure, declared errors and texts. Use when a fragment needs a new action for people, views, agents or MCP.
---

# Add a command

A **command** is the one way anything acts on a fragment: a view's button, a menu item, the JSON API, an agent's tool and MCP all run the same command, by its token, and the runtime checks the caller's access, the input, the result and the errors around it. It runs in the runtime half and reaches state only through an adapter. The guide's page is `docs/guide/04-commands.md`; the rules are `docs/guide/10-for-agents.md`. Models: `.claude/skills/create-fragment/template/src/{api,index}.ts` (a handler, two `via` forwards, declared errors) and `fragments/org.statewalker.hello`.

## Steps

1. **Declare its token** in `src/api.ts`, with the `command` of `declare(ID)` (`@statewalker/core.sdk/schema`). From the template's `src/api.ts`:

   ```ts
   export const RemoveBookmark = command("remove", {
     title: "Remove bookmark",
     categories: ["Files"],
     tags: ["bookmarks.write"],
     expose: ["agent", "mcp"],
     input: { url: s.string({ description: "The bookmark's address" }) },
     output: ListSchema,
     errors: {
       "not-found": s.object({ url: s.string() }, { description: 'No bookmark "{url}"' }),
     },
   });
   ```

   - The first argument is the local key (`[a-z0-9-]`); the id is `<ID>/remove`. `title` is part of the contract (agents' tool titles).
   - `access`: `"read"` (viewers may run it), `"write"` (the default: editors and the owner), `"admin"` (the owner). It is the caller's level in the runtime, not ownership of the data. Keep `write` unless viewers should.
   - `expose`: `["agent", "mcp"]` when agents and MCP may call it; leave it out for what only a person does (a Show command). An agent's token runs nothing else.
   - `categories`, `tags`: one category and one capability, `<subject>.<read|write|run|share|manage>`; a Show command has its subject and one broad word instead (`["bookmarks", "files"]`). The words, and when a new one may be added ("Adding a word"): `docs/reference/command-tags.md`. Never add a category or an action yourself: ask the human. Done when `tests/command-words.test.ts` passes.
   - `input`: a record of schemas is a strict object (`{}` takes no property at all). Limits go in the schema (`maxLength`, `pattern`, `minimum`), each property with a `description`: a refused input's message names it by that description. `output`: the result's schema; an object that may grow is `s.object({...})`. `errors`: one schema per code, its `description` the message (`{field}` filled from the data).
   - Schemas are core.sdk's `s.*`. A library schema (Valibot, zod 4) is allowed through `./schema` (`declare(ID, { toJsonSchema })`, `s.from(schema, toJsonSchema)`); no refinements or transforms.
   - Types for callers are read back: `ArgsOf<typeof RemoveBookmark>`, `ResultOf<…>`, `ErrorsOf<…>`.

   Done when `pnpm --filter @statewalker/fragment.<name> typecheck` passes and `contractProblems(api)` (the contract test) is empty.

2. **Red.** In `tests/app.test.ts` (the test application: [TESTING.md](../create-fragment/TESTING.md)), drive it through `commandsOf(app, api)`: its result; each refused input and declared error (`await expect(b.removeBookmark({ url })).rejects.toThrow('No bookmark "…"')`); for a `write` command, a viewer refused (`call("share", "bob", "viewer")`, then `runAs("bob", …)` rejects); for an exposed one, its tool name in `call("tools")`, and for an unexposed one its absence. Done when each assertion fails on the missing behaviour (`No command "<id>"`, an empty list of tools), never on an import or a typo.

3. **Declare it** in `src/index.ts`, in the `contributes` array. Pick one form:

   - **A pure forward to an adapter method**: no handler. The input is the method's one argument (none when the input has no property), or what `args` maps it to; a `failed(code, data)` answer becomes the declared error. The compiler checks the arguments, the result against `output` and each `Failed` code against `errors`:

     ```ts
     command(ListBookmarks, via(Bookmarks, "list")),
     command(RemoveBookmark, via(Bookmarks, "remove"), { args: ({ url }) => [url] }),
     ```

   - **A handler**, when the command does more than forward (trims, combines, reads a setting, runs another command):

     ```ts
     command(AddBookmark, async (ctx, { url, title }) => {
       const answer = await ctx.get(Bookmarks).add(url, title.trim());
       if (isFailed(answer)) return fail(AddBookmark, "exists", { url });
       return answer;
     }),
     ```

   What `ctx` gives (`Ctx`, `packages/core.sdk/src/fragment.ts`):
   - `ctx.get(Adapter)`: an adapter acting as this call's caller, this fragment's or another's. State is only reached this way (`add-adapter`), never the server part directly.
   - `ctx.command(Token)(input)`, `.settle(input)` (`{ value } | { error }`), `ctx.commands(api).name(input)`: another command, typed, as the same caller; `isFail(e, Token, code)` tells its declared failure. `ctx.runtime.run(Token, input)` is the same call untyped.
   - `fail(Token, code, data)` ends it with a declared error; any other throw reaches the caller as `internal`. When command A runs B and B fails, A's caller gets B's code only if A declares it.
   - `await ctx.setting<T>("key")`: a setting of this fragment (write the type until settings are declared inline); `await ctx.t("key", "English {n}", { n })`: a text.
   - A resource the caller names: `ctx.workspace.require(Access).assert(uri, "write", { caller: ctx.caller })` before touching it.

   Done when step 2's test passes unchanged.

4. **Menu** (when people start it from the menu bar): the third argument, `{ menu: { menu: "edit", group: "change", key?, icon: "link" } }`, one item or a list. The group is a declared one (`fragments/system.workbench/src/menus.ts`), or the fragment's own `menuGroup(…)`: `tests/menu-groups.test.ts` refuses any other. A command that opens a view needs no group: its `tags` choose it (`add-view`, step 3). An item's `title` defaults to the token's. Done when the menu item is declared and its derived key `menus.<menu>.<command id>` is in the sidecar.

5. **Views it changes.** Nothing to call: the server method that changes the data emits the fragment's change token (`add-server-part`), and every open view whose type lists it in `on` reloads (`add-view`). Done when a view test shows a change made by this command, run from elsewhere.

6. **Texts.** Every `ctx.t("<key>", …)` it asks goes into the sidecar's `de.json`, `fr.json` and `ru.json`; a declared error's message is translated from `error.<code>`. Done when the fragment's `tests/l10n.test.ts` passes.

Then the fragment's checks (`create-fragment`, step 8).
