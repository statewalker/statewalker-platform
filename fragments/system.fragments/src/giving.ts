// What each fragment gives this workspace, for a list a person reads: what it puts in the menus,
// else its commands, in the workspace's language. A fragment says no purpose of its own; what can
// be done with it is what a person looks for.

import type { Ctx } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import type { PresentFragment } from "./api.js";

/** The titles one line holds. */
const SHOWN = 6;

const plain = (title: string) => title.replace(/…$/, "");

/** `fragments` by title: a line of what each gives, and `said`, every word to find it by. */
export async function giving(ctx: Ctx, fragments: PresentFragment[]) {
  const { registry } = ctx.workspace;
  const menus = await ctx
    .get(L10n)
    .menus(
      registry.menus().flatMap((item) => (item.title ? [{ ...item, title: item.title }] : [])),
    );
  const commands = registry.commands();
  return fragments
    .map(({ id, title }) => {
      const own = commands.filter((c) => c.source === id && c.title);
      const inMenus = menus.filter((m) => m.source === id).map((m) => m.title);
      const titles = [
        ...new Set((inMenus.length ? inMenus : own.map((c) => c.title ?? "")).map(plain)),
      ];
      return {
        title,
        description: titles.slice(0, SHOWN).join(", ") + (titles.length > SHOWN ? ", …" : ""),
        detail: id,
        said: [title, id, ...titles, ...own.map((c) => c.title)].join(" ").toLowerCase(),
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}
