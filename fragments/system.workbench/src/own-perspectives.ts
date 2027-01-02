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
import type { ViewPlace } from "@statewalker/core.sdk/views";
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
  LONGEST,
  MOST,
  type Own,
  othersIn,
  ownOf,
  perspectivesFor,
  type Saved,
  savedBy,
  viewsIn,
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
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string"));
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const ZONES = ["main", "side", "aside", "below", "floating"];
const CORNERS = ["top-start", "top-end", "bottom-start", "bottom-end"];
const SIDES = ["start", "end", "above", "below", "tab"];
const size = (value: unknown) =>
  typeof value === "number" && value > 0 && value < 10_000 ? value : undefined;

/** Where a view would like to open, as it was sent: what a page can read, as it is sent to others. */
function wishesOf(sent: unknown): { place?: readonly ViewPlace[] } {
  const place = [sent].flat().flatMap((one): ViewPlace[] => {
    if (!one || typeof one !== "object") return [];
    const { zone, corner, beside, side, width, height } = one as Record<string, unknown>;
    const at =
      typeof beside === "string" && SIDES.includes(side as string)
        ? { beside, side }
        : ZONES.includes(zone as string)
          ? { zone, ...(CORNERS.includes(corner as string) && { corner }) }
          : undefined;
    const [w, h] = [size(width), size(height)];
    return at ? [{ ...at, ...(w && { width: w }), ...(h && { height: h }) } as ViewPlace] : [];
  });
  return place.length ? { place } : {};
}

/** A view of a place as it was sent, with what a place keeps of it alone. */
function viewOf(sent: unknown): PlaceView[] {
  if (typeof sent === "string") return [sent];
  if (!sent || typeof sent !== "object") return [];
  const { command, place, title, icon, tabs, takes } = sent as Record<string, unknown>;
  if (typeof command === "string") return [{ command, ...wishesOf(place) }];
  if (!isText(title)) return [];
  return [
    {
      title,
      icon: iconOf(typeof icon === "string" ? icon : undefined, "folder"),
      tabs: texts(tabs),
      ...(takes ? { takes: texts(takes) } : {}),
      ...wishesOf(place),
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
function described(
  ctx: Ctx,
  places: readonly ApplicationPlace[],
  without: readonly string[] | undefined,
): string {
  const { registry } = ctx.workspace;
  const titles = new Map(registry.menus("view").map((item) => [item.command, item.title]));
  return viewsIn(places, registry, without)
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
async function accepted(
  ctx: Ctx,
  user: string,
  title: string,
  places: ApplicationPlace[],
  without: readonly string[] | undefined,
) {
  const question = {
    title: await ctx.t("perspective.propose", "Save the perspective “{title}”?", { title }),
    message: described(ctx, places, without),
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

/** What a member keeps, unless it is more than they have room for. */
const fits = (command: typeof PlaceViews | typeof SavePerspective, own: Own): Own =>
  own.saved.length > MOST || JSON.stringify(own).length > LONGEST
    ? fail(command, "too-many", {})
    : own;

/** A saved one with its views put elsewhere: no tag takes them from there. */
const moved = (one: Saved, views: Readonly<Record<string, readonly string[]>>): Saved => ({
  ...one,
  places: placeViews(one.places, views),
  without: [...new Set([...one.without, ...Object.keys(views)])],
});

/** Tells those who work in a perspective that is theirs no more, and its maker when somebody else took
 * it back: their page shows other places now. */
async function tellGone(ctx: Ctx, by: string, maker: string, id: string, title: string) {
  const bench = ctx.get(Workbench);
  const gone = await ctx.t(
    "perspective.gone",
    "{who} no longer shares the perspective “{title}”. You see another one now: View, Perspective has those there are.",
    { who: by, title },
  );
  for (const user of await othersIn(ctx, id, maker))
    if (user !== by) bench.notify("info", gone, { user });
  if (maker !== by)
    bench.notify(
      "info",
      await ctx.t(
        "perspective.taken-back",
        "{who} stopped the sharing of your perspective “{title}”. You still have it.",
        { who: by, title },
      ),
      { user: maker },
    );
}

export const ownPerspectives = () => [
  command(PlaceViews, async (ctx, { perspective, views }) => {
    const { user } = callerOf(ctx);
    const own = await ownOf(ctx, user);
    // in one they saved, for everyone who chose it
    if (own.saved.some((one) => one.id === perspective)) {
      await changeOwn(ctx, user, ({ placed, saved }) =>
        fits(PlaceViews, {
          placed,
          saved: saved.map((one) => (one.id === perspective ? moved(one, views) : one)),
        }),
      );
      return { perspective };
    }
    const before = own.placed[perspective];
    await changeOwn(ctx, user, ({ placed: { [perspective]: now, ...others }, saved }) =>
      fits(PlaceViews, {
        placed: Object.keys(views).length
          ? { ...others, [perspective]: { ...now, ...views } }
          : others,
        saved,
      }),
    );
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
    // an id of its own: another is an application's, whose perspective this is not
    if (perspective && !there && (agent || !/^own:[\w-]+$/.test(perspective)))
      fail(SavePerspective, "no-such-perspective", {});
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
    if (agent && !(await accepted(ctx, user, name, sent, without ?? there?.saved.without)))
      return { perspective: null };
    const id = perspective ?? `own:${crypto.randomUUID()}`;
    // who only reads here shares nothing, and an agent leaves that to the person
    const mayShare = levelCovers(level, "write") && !agent;
    await changeOwn(ctx, user, ({ placed, saved }) => {
      // as it is now: while the question stood, its maker may have changed it
      const now = saved.find((one) => one.id === id);
      if (there && !now) fail(SavePerspective, "no-such-perspective", {});
      const next: Saved = {
        id,
        title: name,
        icon: iconOf(icon ?? now?.icon, "layout-grid"),
        places: sent,
        without: [...(without ?? now?.without ?? [])],
        shared: shared !== undefined && mayShare ? shared : (now?.shared ?? false),
      };
      return fits(SavePerspective, {
        placed,
        saved: now ? saved.map((one) => (one.id === id ? next : one)) : [...saved, next],
      });
    });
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

  command(SharePerspective, async (ctx, { perspective, shared, confirm = true }) => {
    const { user } = callerOf(ctx);
    const there = await savedBy(ctx, perspective);
    if (there?.user !== user) return fail(SharePerspective, "not-yours", {});
    const { title, shared: before } = there.saved;
    if (before === shared) return { shared };
    const question = async () => ({
      title: await ctx.t("perspective.unshare", "Stop sharing the perspective “{title}”?", {
        title,
      }),
      message: await ctx.t(
        "perspective.unshare.own",
        "Whoever works in it is taken to another perspective. You keep it.",
      ),
      yes: await ctx.t("perspective.unshare.yes", "Stop Sharing"),
    });
    if (!shared && confirm && !(await confirmed(ctx, await question()))) return { shared: before };
    await changeOwn(ctx, user, (own) => ({
      ...own,
      saved: own.saved.map((one) => (one.id === perspective ? { ...one, shared } : one)),
    }));
    if (shared)
      ctx
        .get(Workbench)
        .notify(
          "success",
          await ctx.t(
            "perspective.shared",
            "“{title}” is shared: everyone here finds it among their perspectives",
            { title },
          ),
          { user },
        );
    else {
      const said = await ctx.t("perspective.unshared", "“{title}” is yours alone again", { title });
      await offerUndo(ctx, said, SharePerspective, { perspective, shared: true });
      await tellGone(ctx, user, user, perspective, title);
    }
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
    if (saved.shared) await tellGone(ctx, user, there.user, perspective, title);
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
