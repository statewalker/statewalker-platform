// What a file or a folder is, line by line, for the panel the page shows over the files (the context menu's File Properties).
// Asked from the files fragment's commands, as the caller: what they may not read is not told.

import { type Ctx, Settings } from "@statewalker/core.sdk";
import { EditorsFor, ListFiles, StatFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import type { Located } from "./paths.js";
import { storageOf } from "./tree.js";
import { fileIcon, formatSize, typeOf } from "./views.js";

/** A date and time in full, in the interface language's form. */
const fullDate = (locale: string, time: number) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "medium" }).format(time);

/** Undefined when nothing is there. */
export async function aboutFile(ctx: Ctx, at: Located) {
  const { runtime } = ctx;
  const { uri } = at;
  const { mount } = at.resource;
  const storage = await storageOf(ctx, mount);
  const top = at.path === "/";
  const stat = top ? undefined : await runtime.run(StatFile, { uri });
  if (stat && !stat.exists) return undefined;
  const file = stat?.kind === "file" ? stat : undefined;
  const lines: { title: string; value: string }[] = [];
  const line = async (title: Promise<string>, value: string | Promise<string>) => {
    lines.push({ title: await title, value: await value });
  };
  const kind = top
    ? ctx.t("kind.project", "project")
    : file
      ? ctx.t("kind.file", "file")
      : ctx.t("kind.folder", "folder");
  await line(ctx.t("info.kind", "Kind"), kind);
  if (file) {
    if (file.mimeType) await line(ctx.t("info.type", "Type"), typeOf(ctx, at.name, file.mimeType));
    const size = file.size ?? 0;
    const short = await formatSize(ctx, size);
    const locale = await ctx.get(L10n).locale();
    await line(
      ctx.t("info.size", "Size"),
      size < 1024
        ? short
        : ctx.t("info.bytes", "{size} ({bytes} bytes)", {
            size: short,
            bytes: new Intl.NumberFormat(locale).format(size),
          }),
    );
    if (file.mtime) await line(ctx.t("info.modified", "Modified"), fullDate(locale, file.mtime));
  } else {
    const { entries } = await runtime.run(ListFiles, { uri });
    // as many as the lists show of it
    const all = (await ctx.get(Settings).get(`${ID}/show-hidden`)) === true;
    const shown = entries.filter((e) => all || !e.name.startsWith("."));
    await line(
      ctx.t("info.contains", "Contains"),
      ctx.t("items", "{count} items", { count: shown.length }),
    );
  }
  await line(ctx.t("info.location", "Location"), uri);
  await line(ctx.t("info.storage", "Storage"), storage.text);
  if (file) {
    const { editors } = await runtime.run(EditorsFor, { uri });
    const first = editors.find((e) => e.default);
    await line(
      ctx.t("info.opensIn", "Opens in"),
      first ? first.name : ctx.t("properties.nothing", "nothing here"),
    );
  }
  return {
    uri,
    name: top ? mount.title : at.name,
    icon: top ? storage.icon : file ? fileIcon(at.name) : "folder",
    file: !!file,
    lines,
    labels: {
      open: await ctx.t("properties.open", "Open"),
      copyPath: await ctx.t("properties.copyPath", "Copy Path"),
    },
  };
}
