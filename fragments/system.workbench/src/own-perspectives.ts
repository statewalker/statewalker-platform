// The commands of the perspectives a person makes: views put in other places, places saved under a
// name, shared, deleted, and those an agent proposes.

import {
  type ApplicationPlace,
  type Ctx,
  command,
  fail,
  type PlaceView,
  placeCommands,
  placeViews,
  viewCommands,
} from "@statewalker/core.sdk";
import { levelCovers } from "@statewalker/core.sdk/access";
import {
  DeletePerspective,
  ListPerspectives,
  PlaceViews,
  SavePerspective,
  SharePerspective,
  Workbench,
} from "./api.js";
import {
  changeOwn,
  choosePerspective,
  MOST,
  ownOf,
  perspectivesFor,
  type Saved,
  savedBy,
} from "./perspective.js";
import { confirmed, offerUndo } from "./undo.js";

const callerOf = (ctx: Ctx) => {
  const { user, agent, level } = ctx.runtime.principal(ctx.caller ? { caller: ctx.caller } : {});
  return { user, agent, level };
};

/** An icon the page draws by name, never an address. */
const iconOf = (icon: string | undefined, other: string) =>
  icon && /^[a-z0-9-]+$/.test(icon) ? icon : other;

const isText = (value: unknown): value is string | Record<string, string> =>
  typeof value === "string" ||
  (!!value &&
    typeof value === "object" &&
    Object.values(value).every((v) => typeof v === "string"));
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** A view of a place as it was sent, with what a place keeps of it alone. */
function viewOf(sent: unknown): PlaceView[] {
  if (typeof sent === "string") return [sent];
  if (!sent || typeof sent !== "object") return [];
  const { command, place, title, icon, tabs, takes } = sent as Record<string, unknown>;
  if (typeof command === "string")
    return [{ command, ...(place ? { place } : {}) } as Extract<PlaceView, { command: string }>];
  if (!isText(title)) return [];
  return [
    {
      title,
      icon: iconOf(typeof icon === "string" ? icon : undefined, "folder"),
      tabs: texts(tabs),
      ...(takes ? { takes: texts(takes) } : {}),
    },
  ];
}

function placesOf(
  sent: readonly {
    id?: string;
    title: string | Record<string, string>;
    icon?: string;
    views: readonly unknown[];
    takes?: readonly string[];
  }[],
): ApplicationPlace[] {
  const ids = new Set<string>();
  return sent.map((place, i) => {
    const id = place.id && !ids.has(place.id) ? place.id : `place-${i + 1}`;
    ids.add(id);
    return {
      id,
      title: place.title,
      icon: iconOf(place.icon, "folder"),
      views: place.views.flatMap(viewOf),
      ...(place.takes?.length ? { takes: place.takes } : {}),
    };
  });
}

const textOf = (title: string | Record<string, string>) =>
  typeof title === "string" ? title : (title.en ?? Object.values(title)[0] ?? "");

/** What an agent proposes, said place by place. */
function described(ctx: Ctx, places: readonly ApplicationPlace[]): string {
  const { registry } = ctx.workspace;
  const titles = new Map(registry.menus("view").map((item) => [item.command, item.title]));
  return places
    .map(({ title, views }) => {
      const names = views.flatMap(placeCommands).map((id) => titles.get(id) ?? id);
      return `${textOf(title)}: ${names.join(", ")}`;
    })
    .join("\n");
}

/** Asks the name of the new perspective. */
async function named(ctx: Ctx, user: string): Promise<string | undefined> {
  const answer = await ctx
    .get(Workbench)
    .ask({
      answeredBy: user,
      title: await ctx.t("perspective.save", "Save as a Perspective"),
      message: await ctx.t(
        "perspective.save.message",
        "These places with their views, under a name of yours. You choose it as the others.",
      ),
      inputs: [
        {
          name: "title",
          label: await ctx.t("perspective.name", "Name"),
          type: "text",
          value: "",
          required: true,
        },
      ],
      choices: [
        { id: "save", label: await ctx.t("perspective.save.yes", "Save"), variant: "primary" },
        { id: "cancel", label: await ctx.t("page.dialog.cancel", "Cancel") },
      ],
    })
    .catch(() => fail(SavePerspective, "no-page", {}));
  return answer.choice === "save" ? String(answer.values.title ?? "").trim() : undefined;
}

/** Asks the person whether they want what their agent proposes. */
async function accepted(ctx: Ctx, user: string, title: string, places: ApplicationPlace[]) {
  const question = {
    title: await ctx.t("perspective.propose", "Save the perspective “{title}”?", { title }),
    message: described(ctx, places),
  };
  if (ctx.ask) return (await ctx.ask(question)).accepted;
  const answer = await ctx
    .get(Workbench)
    .ask({
      ...question,
      answeredBy: user,
      interrupts: true,
      choices: [
        { id: "save", label: await ctx.t("perspective.save.yes", "Save"), variant: "primary" },
        { id: "cancel", label: await ctx.t("perspective.no", "No") },
      ],
    })
    .catch(() => fail(SavePerspective, "no-page", {}));
  return answer.choice === "save";
}

/** A saved one with its views put elsewhere: no tag takes them from there. */
const moved = (one: Saved, views: Readonly<Record<string, readonly string[]>>): Saved => ({
  ...one,
  places: placeViews(one.places, views),
  without: [...new Set([...one.without, ...Object.keys(views)])],
});

export const ownPerspectives = () => [
  command(PlaceViews, async (ctx, { perspective, views }) => {
    const { user } = callerOf(ctx);
    const own = await ownOf(ctx, user);
    // in one they saved, for everyone who chose it
    if (own.saved.some((one) => one.id === perspective)) {
      await changeOwn(ctx, user, ({ placed, saved }) => ({
        placed,
        saved: saved.map((one) => (one.id === perspective ? moved(one, views) : one)),
      }));
      return { perspective };
    }
    const before = own.placed[perspective];
    await changeOwn(ctx, user, ({ placed: { [perspective]: _, ...others }, saved }) => ({
      placed: Object.keys(views).length ? { ...others, [perspective]: views } : others,
      saved,
    }));
    if (before && !Object.keys(views).length)
      await offerUndo(
        ctx,
        await ctx.t("perspective.reset", "The views stand where the application puts them"),
        PlaceViews,
        { perspective, views: before },
      );
    return { perspective };
  }),

  command(SavePerspective, async (ctx, { perspective, title, icon, places, without, shared }) => {
    const { user, agent, level } = callerOf(ctx);
    const there = perspective ? await savedBy(ctx, perspective) : null;
    if (there && there.user !== user) fail(SavePerspective, "not-yours", {});
    if (!there && (await ownOf(ctx, user)).saved.length >= MOST)
      fail(SavePerspective, "too-many", {});
    const sent = placesOf(places);
    if (agent) {
      const known = new Set(viewCommands(ctx.workspace.registry));
      const commands = sent.flatMap((p) => p.views.flatMap(placeCommands));
      const wrong = [...new Set(commands.filter((id) => !known.has(id)))];
      if (wrong.length) fail(SavePerspective, "no-such-view", { commands: wrong });
    }
    const name = title?.trim() || there?.saved.title || (await named(ctx, user));
    if (!name) return { perspective: null };
    if (agent && !(await accepted(ctx, user, name, sent))) return { perspective: null };
    const id = there?.saved.id ?? perspective ?? `own:${crypto.randomUUID()}`;
    // who only reads here shares nothing, and an agent leaves that to the person
    const mayShare = levelCovers(level, "write") && !agent;
    const saved: Saved = {
      id,
      title: name,
      icon: iconOf(icon ?? there?.saved.icon, "layout-grid"),
      places: sent,
      without: [...(without ?? there?.saved.without ?? [])],
      shared: shared !== undefined && mayShare ? shared : (there?.saved.shared ?? false),
    };
    await changeOwn(ctx, user, (own) => ({
      // it holds already where the views stand
      placed: Object.fromEntries(Object.entries(own.placed).filter(([of]) => of !== id)),
      saved: own.saved.some((one) => one.id === id)
        ? own.saved.map((one) => (one.id === id ? saved : one))
        : [...own.saved, saved],
    }));
    if (agent)
      ctx
        .get(Workbench)
        .notify(
          "success",
          await ctx.t("perspective.saved", "“{title}” is among your perspectives", { title: name }),
          { user },
        );
    // who saved what they see goes on in it
    else if (!there) await choosePerspective(ctx, user, id);
    return { perspective: id };
  }),

  command(SharePerspective, async (ctx, { perspective, shared }) => {
    const { user } = callerOf(ctx);
    if ((await savedBy(ctx, perspective))?.user !== user) fail(SharePerspective, "not-yours", {});
    await changeOwn(ctx, user, (own) => ({
      ...own,
      saved: own.saved.map((one) => (one.id === perspective ? { ...one, shared } : one)),
    }));
    return { shared };
  }),

  command(DeletePerspective, async (ctx, { perspective, confirm = true }) => {
    const { user, level } = callerOf(ctx);
    const there = await savedBy(ctx, perspective);
    if (!there) return { deleted: false };
    const { saved } = there;
    const { title } = saved;
    const theirs = there.user === user;
    if (!theirs && !(saved.shared && levelCovers(level, "admin")))
      fail(DeletePerspective, "not-yours", {});
    const question = {
      title: theirs
        ? await ctx.t("perspective.delete", "Delete the perspective “{title}”?", { title })
        : await ctx.t("perspective.unshare", "Stop sharing the perspective “{title}”?", { title }),
      message: !theirs
        ? await ctx.t("perspective.unshare.message", "It stays with the person who made it.")
        : saved.shared
          ? await ctx.t(
              "perspective.delete.shared",
              "It goes for everyone it is shared with. Its views stay in the application.",
            )
          : await ctx.t("perspective.delete.message", "Its views stay in the application."),
      // an owner who stops the sharing of somebody's has nothing to bring back with
      undo: theirs,
      yes: theirs
        ? await ctx.t("perspective.delete.yes", "Delete")
        : await ctx.t("perspective.unshare.yes", "Stop Sharing"),
    };
    if (confirm && !(await confirmed(ctx, question))) return { deleted: false };
    await changeOwn(ctx, there.user, (own) =>
      // an owner takes back what was shared: it stays with who made it
      theirs
        ? { ...own, saved: own.saved.filter((one) => one.id !== perspective) }
        : {
            ...own,
            saved: own.saved.map((one) =>
              one.id === perspective ? { ...one, shared: false } : one,
            ),
          },
    );
    if (theirs) {
      const { id, ...kept } = saved;
      const said = await ctx.t("perspective.deleted", "Deleted the perspective “{title}”", {
        title,
      });
      await offerUndo(ctx, said, SavePerspective, { perspective: id, ...kept });
    }
    return { deleted: true };
  }),

  command(ListPerspectives, async (ctx) => {
    const { user } = callerOf(ctx);
    const { registry } = ctx.workspace;
    const { perspectives } = await perspectivesFor(ctx, ctx.workspace, user);
    const titles = new Map(registry.menus("view").map((item) => [item.command, item.title]));
    return {
      perspectives: perspectives.map(({ id, title, mine, shared, places }) => ({
        perspective: id,
        title: textOf(title),
        mine,
        shared,
        places: places.map((p) => ({
          title: textOf(p.title),
          views: p.views.flatMap(placeCommands),
        })),
      })),
      views: viewCommands(registry).map((id) => ({
        command: id,
        title: titles.get(id) ?? id,
        tags: [...(registry.command(id)?.tags ?? [])],
      })),
    };
  }),
];
