---
description: "Seven rules that make the fragments of an application feel like one product: views that follow the project, words for what is missing, a question before a removal and Undo after it, one search, views apart from settings, menus by kind, and one name for each command. Then the places an application groups its views into, and the perspectives a person chooses between."
---

# One application

An application is made of fragments written by different people, and whoever uses it should not
notice. Seven rules take care of that. Each one says what a person can rely on wherever they are in
the application, and comes with the few lines of code that give it to your fragment. After this page
you can write a fragment that behaves as its neighbours do, and know which checks will tell you when
it does not.

## A view follows the project

**Status: today.** A view that shows one project shows the one its member works in: that of the file
they last brought to the front, or the one they chose in another view. Choosing a project in your view
counts as choosing it everywhere, and a project pinned in a view stays.

`Workbench` knows the project of each member (`projectOf`), takes a choice (`workOn`), and tells the
views with the change `ProjectChosen`. The view listens for its own member's only.

From `fragments/org.statewalker.search/src/views.ts`:

```ts
    on: [changeWhen(ProjectChosen, ({ user }, params) => user === (params.user ?? ""))],
```

## What can't work yet says why, before

**Status: today.** A person learns that something is missing before they type a question or start a
job, in the same words wherever they are, with the button that mends it. A failure after the work
began is for what nobody could know.

For the language model this is ready to use: `missingModel` tells what is missing and gives the button,
`modelMoves` lists the changes after which to look again, and the page's `MissingNote` draws both. A
command that needs the model fails with the same words.

From `fragments/org.statewalker.summaries/src/commands.ts`:

```ts
    if (!(await own.model())) return fail(Update, "no-model", await noModel(ctx));
```

The data of a declared error may hold `actions`: the workbench shows them as the buttons of the
notification, whatever the error is about.

## A removal asks first, and comes back

**Status: today.** A command that removes something asks first. When the thing can come back, the
question says so, and the notification after it offers **Undo**. When it can't, the question says that
instead. Cancel changes nothing and is no error.

`confirmed` puts the question to the caller alone, in a dialog, and in band to an MCP client that can
answer there. `undo: true` adds the line about Undo. Name the button after what it does.

From `fragments/org.statewalker.collections/src/commands.ts`:

```ts
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: await ctx.t("remove.title", "Delete the collection “{title}”?", { title }),
        message: await ctx.t("remove.message", "Its documents stay where they are."),
        undo: true,
        yes: await ctx.t("remove.yes", "Delete Collection"),
      }))
    )
      return { cancelled: true as const };
```

The input `confirm` is true unless the caller says otherwise. Code that asked already, a test, or a
script with no page to ask on passes `confirm: false`. Without it, a command with nobody to ask fails
and removes nothing. One that agents may run declares that error, `nobody-to-ask`.

An agent can't answer for its person. Where no policy asks about agents' calls (an application without
the assistant), the runtime doesn't take an agent's `confirm: false`: the command asks the person on
their page, or through an MCP client that passes questions on. With neither, the call fails, changes
nothing and says what to do next. A tool's call counts as an agent's whatever token its client holds. A
command that treats agents differently asks `byAgent(ctx)` (`@statewalker/core.sdk`). Where a
person's own call doesn't ask, such as one that replaces a file when told to, `agentMay(ctx, question)`
asks about an agent's alone; the command declares its errors, `AGENT_ASKED`.

Put the question in the command and not in the view, so that a
menu, a shortcut and a view ask in the same words.

`offerUndo` tells that it is done, to the member alone. It takes the command that brings the thing back
and its arguments.

```ts
    await offerUndo(
      ctx,
      await ctx.t("removed", "Collection deleted: {title}", { title }),
      RestoreCollection,
      { collection, text },
    );
```

Something small goes along in the arguments, as here. Something larger stays in the server part for a
while: a deleted chat is kept there for a day, then an alarm lets it go
(`fragments/org.statewalker.chat/src/server.ts`).

A key whose value nobody may read again has no Undo. Its question says what is lost.

From `fragments/org.statewalker.mcp-servers/src/commands.ts`:

```ts
              message: await ctx.t(
                "remove.message",
                "Its key leaves the vault and nobody is shown it again: this cannot be undone.",
              ),
```

Files need none of this: `Delete` of `system.files` asks first, with **Delete**, **Delete for Good**
and **Cancel**. Delete moves them to the trash of their storage, offers Undo, and keeps them for 30
days; they take up space there until then. A command of yours that offers its own Undo passes
`confirm: false` and `notice: false`. The **Trash** view lists them with a Restore button each. They are
kept in a hidden folder, `.statewalker-trash`, at the root of the storage. No search, index,
synchronized folder, git status or checkpoint finds them there, and a restored file has the access
rules of its place. So delete a person's files with that command. `FilesApi.remove` is for files your
fragment made for itself.

## One search finds it all

**Status: today.** Whatever a person made is found by its name in the Search view and with
<kbd>Ctrl</kbd>+<kbd>P</kbd>, and opens from there. Files are found without your help. Tell about
anything else you keep with a `Findable`: what it is, its title, and the command that opens it.

From `fragments/org.statewalker.wiki/src/index.ts`:

```ts
    provide(Findable, {
      level: "workspace",
      create: () => ({
        id: `${ID}/saved`,
        find: async ({ run, texts }, query) => {
          const { snapshots } = await run(ListSnapshots, {});
```

`run` runs a command as whoever searches, so they find what they may read and nothing else.

## A view has one place, one icon and a noun for a name

**Status: today.** The View menu lists things to look at: Chats, Collections, Jobs. Each has an icon
that no other view has, and the name of its content. What a person sets once belongs in the settings
(`setting`, `settingsGroup`), and what makes something belongs in the menu of its object, with a
verb.

The icons that the page draws are in `packages/core.ui.view-shadcn/src/internal/components/icon.tsx`.
Any other name shows a plain file, so add the one you need there.

## A menu entry stands with its kind

**Status: today.** A menu is read by its groups, so an entry goes into the group of what it does, not
into one of its fragment's own. An action offered on a file names its group, and the explorer puts it
there.

From `fragments/org.statewalker.collections/src/add-to.ts`:

```ts
          {
            title: t("action.add", "Add to Collection…"),
            icon: "library",
            group: "transfer",
            command: AddTo.id,
            args: { uris: [...uris] },
          },
```

| Group | Holds |
| --- | --- |
| `open` | what shows the file |
| `new` | what makes another file |
| `clipboard` | cut, copy, paste |
| `change` | what changes the file |
| `transfer` | what moves or copies it, or keeps it the same as another |
| `versions` | its earlier states |
| `project` | work on its project or its storage |
| `about` | what tells or sets how it is treated |

## One command, one name

**Status: today.** The title of a command is its name in every menu, in the list of commands and for
agents. It is in Title Case and ends with "…" when it asks for something more. In a dialog the main
button says what it does ("Create", "Rename", "Delete"), not "OK": read alone it is still clear.

## An application groups its views in places

**Status: today.** Ten fragments bring forty views, and a person works with four of them at a time. An
application names its `places`: what one does there is the name, and the views for it are the list. The
bar shows the places by name, then the views of the one in front. The open files stay as one goes from
place to place, and each place comes back as it was left.

From `apps/kitchen-sink/application.ts`:

```ts
    {
      ...STANDARD_PLACES.assistant,
      views: [ShowSessions.id, ShowCollections.id, ShowWiki.id, ShowReports.id, ShowSites.id],
    },
```

A view is a command that shows it. Name it in every place where it is of use: the Explorer is in Files
and in Build. Give `tabs` to views that are read one after another, such as a script's code, its data
and who may run it: they share one button, and open as tabs. A view that no place names is still found
under All Views, and opens in the place in front.

A fragment names no place. It says what its view is for, by the `tags` of the command that opens it, and
a place takes the tags it is about (`takes`). So a view installed later finds its place, and its group in
the View menu, without the application knowing it. One of the tags is broad: `files`, `notes`,
`assistant`, `development`, `sharing` or `activity`. The others name the subject.

From `fragments/org.statewalker.todos/src/api.ts`:

```ts
export const ShowTodos = command("show", {
  title: "Todos",
  tags: ["todos", "notes"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The view's surface" }) }),
});
```

The views a place names come first, then those it takes. When two places take tags of one view, the one
that takes its first tag has it. A view that arrives while the page is open is marked as new, and a
notification offers to show it.

## A person chooses a perspective

**Status: today.** An application with every fragment is right for nobody in particular. A
**perspective** is a choice of places for one kind of use: a household, research, development. It shows
fewer views, in the order that fits, and hides the others without removing them. The files, the
project, the settings and the rights stay the same in each.

A perspective comes with an installed application, which is a fragment without any code of its own. The
workspace's own places are the first one. With two or more, the page has a button that shows which one
is chosen. Each person chooses for themselves, the choice follows them to their other devices, and each
perspective keeps its own arrangement until **Reset Layout**. Nothing switches by itself: opening a view
of another perspective opens it here.

From `fragments/org.statewalker.household/src/index.ts`:

```ts
      {
        ...STANDARD_PLACES.notes,
        views: [
          { command: "org.statewalker.notes/show", place: { zone: "side" } },
          { command: "org.statewalker.todos/show", place: { zone: "side" } },
          VIEW_GROUPS.aboutFile,
        ],
      },
```

`STANDARD_PLACES` holds the names and icons of the usual places with the tags they take, and
`VIEW_GROUPS` the views that are read as tabs, so that the same place looks the same in every
perspective.

## A person makes a perspective of their own

**Status: today.** Places fit most people, and nobody exactly. Right-click a view's icon and choose
**Places** to put it in another place or take it out, or choose **Arrange Views in Places…** in
**View > Perspective**, which lists every view. What a person moved is kept for them alone, over what
the application says: when the application changes, their views stay where they put them, and its new
ones still come. **Reset Layout** gives the perspective as its author made it, with **Undo**.

**Save as a Perspective…** keeps the places a person sees under a name of theirs. It is chosen as any
other, and changes as they move views in it. They may share it with the workspace: the others choose it,
and only its maker changes it. An owner can stop the sharing. Who only reads in a workspace has
perspectives of their own, and shares none.

An agent asks for the views there are with `ListPerspectives`, and proposes places with
`SavePerspective`: "make me a perspective for planning our trip". The person sees the places with their
views and says yes or no. A saved perspective holds commands that open a view and nothing else, as
entering a place runs its first one.

A fragment has nothing to do for it: the `tags` of its views are enough.

## The checks

**Status: today.** The repository's own tests read the declarations of every fragment and fail on a
new offender. What broke a rule when the rule was written is listed in
`tests/declaration-rules.known.json`, and the list only gets shorter.

| Rule | Check |
| --- | --- |
| a removal asks first | a command that removes something asks, in `tests/declaration-rules.test.ts` |
| one place, one icon | an icon of the View menu names one thing, and is one that the page draws |
| places | a place names commands that there are, and a command that opens a view has one broad tag |
| one command, one name | a command has one name, its own title and in every menu; `tests/dialog-buttons.test.ts` reads the dialogs |
| names a person can read | a menu item is in Title Case; a setting says what it does; the help explains each view |

## The demo

Open the application that has every fragment:

```sh
cd apps/kitchen-sink && node scripts/run.ts serve   # then open http://localhost:8080
```

Delete a chat, say yes to the question, and press **Undo** in its notification. Press <kbd>Ctrl</kbd>+<kbd>P</kbd> and type a word
of a chat, a todo or a file. Open a file of another project and watch the views turn to it.

## Reference

| Name | Use | Declared in | Status |
| --- | --- | --- | --- |
| `Workbench.projectOf(user)`, `.workOn(uri, user)` | the project a member works in | `@statewalker/system.workbench/api` | today |
| `ProjectChosen` | the change that tells the views | `@statewalker/system.workbench/api` | today |
| `missingModel(ctx, user?)`, `modelMoves()`, `noModel(ctx)` | what is missing for the model, when to ask again, a command's error | `@statewalker/system.agents/no-model` | today |
| `MissingNote` | draws what is missing, with its button | `@statewalker/core.shell.browser` | today |
| `confirmed(ctx, { title, message, undo, yes })` | the question before a removal | `@statewalker/system.workbench/undo` | today |
| `offerUndo(ctx, said, command, args)` | the notification with Undo | `@statewalker/system.workbench/undo` | today |
| `Findable` | what a fragment keeps, for the search and the list of commands | `@statewalker/system.workbench/api` | today |
| `FindThings` | the command that asks every `Findable` | `@statewalker/system.workbench/api` | today |
| `Application.places` | the places of an application, with `takes`, the tags of the views it gets | `@statewalker/core.sdk` | today |
| `application.places` of a fragment | a perspective, brought by an installed application | `@statewalker/core.sdk` | today |
| `VIEW_TAGS`, `STANDARD_PLACES`, `VIEW_GROUPS` | the broad tags, the usual places, the views read as tabs | `@statewalker/core.sdk` | today |
| `ChoosePerspective` | the command that chooses a perspective for the caller | `@statewalker/system.workbench/api` | today |
| `PlaceViews` | where the caller wants views to stand in a perspective | `@statewalker/system.workbench/api` | today |
| `SavePerspective`, `SharePerspective`, `DeletePerspective` | a perspective of the caller's own | `@statewalker/system.workbench/api` | today |
| `ListPerspectives` | the perspectives people made, and every view a place may hold | `@statewalker/system.workbench/api` | today |
| `FileAction.group` | the group of an action on a file | `@statewalker/system.files/api` | today |
