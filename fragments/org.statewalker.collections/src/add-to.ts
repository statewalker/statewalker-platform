// "Add to Collection…" in the menus of files and folders: which collection takes them is asked, or
// a new one is made of them.

import { Access, type Ctx, command, isFail, nameOf, provide } from "@statewalker/core.sdk";
import { type FileAction, FileActions, OpenResource } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { AddTo, ChangeCollection, ID, ListCollections, MakeCollection } from "./api.js";

/** The choice of a collection that is made now. */
const NEW = "new";

const errorOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const addTo = () => [
  command(AddTo, async (ctx: Ctx, { uris }) => {
    const { collections } = await ctx.command(ListCollections)({});
    const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
    const count = uris.length;
    // what is added: one by its name, several by their number
    const what = () =>
      count === 1
        ? nameOf(uris[0] ?? "")
        : ctx.t("add.files", "Files and folders chosen: {count}", { count });
    let problem: string | undefined;
    let values: Record<string, string | boolean> = { collection: collections[0]?.uri ?? NEW };
    for (;;) {
      const answer = await ctx.get(Workbench).ask({
        ...(user && { answeredBy: user }),
        title: await ctx.t("add.title", "Add to a Collection"),
        message: await what(),
        ...(problem && { problem }),
        inputs: [
          ...(collections.length
            ? [
                {
                  name: "collection",
                  label: await ctx.t("add.collection", "Collection"),
                  type: "select" as const,
                  value: String(values.collection),
                  options: [
                    ...collections.map(({ uri, title }) => ({ value: uri, label: title })),
                    { value: NEW, label: await ctx.t("add.new", "A new one") },
                  ],
                },
              ]
            : []),
          {
            name: "title",
            label: await ctx.t("add.name", "Title of a new one"),
            value: String(values.title ?? ""),
          },
        ],
        choices: [
          { id: "ok", label: await ctx.t("add.do", "Add"), variant: "primary" },
          { id: "cancel", label: await ctx.t("view.cancel", "Cancel") },
        ],
      });
      if (answer.choice !== "ok") return { cancelled: true as const };
      values = { ...values, ...answer.values };
      const title = String(values.title ?? "").trim();
      // a title typed is a new one, whatever the list says
      const made = title || values.collection === NEW;
      if (made && !title) {
        problem = await ctx.t("add.untitled", "Give the new collection a title.");
        continue;
      }
      try {
        const { uri } = made
          ? await ctx.command(MakeCollection)({ title, files: uris })
          : await ctx.command(ChangeCollection)({
              collection: String(values.collection),
              add: uris,
            });
        const name = made
          ? title
          : (collections.find((c) => c.uri === values.collection)?.title ?? nameOf(uri));
        ctx.get(Workbench).notify(
          "info",
          await ctx.t("add.done", "Added to the collection “{name}”: {what}", {
            name,
            what:
              count === 1
                ? nameOf(uris[0] ?? "")
                : await ctx.t("add.count", "{count} files and folders", { count }),
          }),
          {
            ...(user && { user }),
            actions: [
              {
                label: await ctx.t("add.open", "Open"),
                command: OpenResource.id,
                args: { uri },
              },
            ],
          },
        );
        return { collection: uri };
      } catch (e) {
        if (!isFail(e, MakeCollection) && !isFail(e, ChangeCollection)) throw e;
        problem = errorOf(e);
      }
    }
  }),

  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, { caller }) {
        // (a collection is the collections' own to change: the command checks its caller again)
        const level = workspace.require(Access).who?.({ caller })?.level;
        if (!uris.length || (caller && level === "read")) return [];
        const t = await workspace.require(L10n).translator(ID);
        return [
          {
            title: t("action.add", "Add to Collection…"),
            icon: "library",
            group: "transfer",
            command: AddTo.id,
            args: { uris: [...uris] },
          },
        ] satisfies FileAction[];
      },
    }),
  }),
];
