---
name: add-command
description: Add a command to a StateWalker platform fragment: its token in api.ts, a red test driving it through the command API, then its handler, menu, agent exposure and texts. Use when a fragment needs a new action for people, views, agents or MCP.
---

# Add a command

A **command** is the one way anything acts on a fragment: a view's button, a menu item, the JSON API, an agent's tool and MCP all run the same command, by its token, and the runtime checks the caller's access before it runs. Models: `fragments/org.statewalker.todos/src/{api,commands}.ts` (list, add, clear, show) and `fragments/org.statewalker.hello`.

## Steps

1. **Declare its token** in `src/api.ts`:

   ```ts
   export const AddTodo = commandToken<{ text: string }, { items: string[] }>(`${ID}/add`, {
     expose: ["agent", "mcp"],
     input: {
       type: "object",
       properties: { text: { type: "string", description: "The todo (1 to 200 characters)" } },
       required: ["text"],
       additionalProperties: false,
     },
   });
   ```

   - `access`: `"read"` (viewers may run it), `"write"` (the default: editors and the owner), `"admin"` (the owner). It is the caller's level in the runtime, not ownership of the data: a viewer changes even their own list only through a `read` command. Keep `write` unless viewers should.
   - `expose`: `["agent", "mcp"]` when agents and MCP may call it; leave it out for what only a person does (`ClearTodos`). An agent's token runs nothing else.
   - `input`: a JSON Schema, needed for an exposed command (it is the tool's schema). It has no string lengths: check those in the handler.

   Done when the token names its argument and result types and its access.

2. **Red.** In `tests/app.test.ts` (the test application: [TESTING.md](../create-fragment/TESTING.md)), drive it with `app.run(Token, args)`: its result; each refusal (`await expect(app.run(Token, bad)).rejects.toThrow(/…/)`); for a `write` command, a viewer refused (`call("share", "bob", "viewer")`, then `runAs("bob", …)` rejects); for an exposed one, its tool name in `call("tools")`, and for an unexposed one its absence. Done when each assertion fails on the missing behaviour: `No command "<id>"` for a run, an empty list for the tools, never an import or a typo.

3. **Handle it** in `src/commands.ts`, in `commands(f)`, which `contributes` spreads:

   ```ts
   command(AddTodo, async (scope, { text }) => {
     const todo = String(text ?? "").trim();
     if (!todo || todo.length > MAX_TEXT) {
       const t = await textsOf(scope.workspace);
       throw new Error(t("error.text", "A todo of 1 to {max} characters", { max: String(MAX_TEXT) }));
     }
     const items = await f.server.add(todo);
     return { items };
   }, "Add Todo"),
   ```

   - State lives in the server half (`ctx.kv`). A member's own data is keyed by the member: the command passes `scope.caller ? scope.runtime.principal().user : ""` to the server method, and a member's view reads it the same way (`add-view`). Data derived from resources goes through `f.for(scope.caller).server.<method>`, so the instance can drop what the caller may not read (`ctx.access.check(uris)`); `f.server` is the runtime's own work.
   - Another command, as the same caller: `scope.runtime.run(Token, args)`.
   - A resource the caller names: `scope.workspace.require(Access).assert(uri, "write", { caller: scope.caller })` before touching it.
   - A view the change shows: reload it (`Views.reload(id)`, as todos' `refresh`), or for a member's view, update or mark it as `add-view` says.

   Done when step 2's test passes unchanged.

4. **Menu** (when people start it from the menu bar): in `menus()`, `menu(ShowTodos, { menu: "view", title: "Todos", group: "5", icon: "list" })`. Done when the menu item is in `menus()` and its derived key `menus.<menu>.<command id>` is in the sidecar.

5. **Texts.** Every `t("<key>", …)` it asks goes into the sidecar's `de.json`, `fr.json` and `ru.json`. Done when the fragment's `tests/l10n.test.ts` passes.

Then the fragment's checks (`create-fragment`, step 8).
