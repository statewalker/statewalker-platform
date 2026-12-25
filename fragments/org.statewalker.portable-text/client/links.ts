// What a link can lead to: the project's files, found by their names, and the headings of a note.
// The files are the member's own list (`FindFiles`), asked again when it is a few seconds old.

import type { PortableTextBlock } from "@portabletext/editor";
import type { InstanceContext } from "@statewalker/core.sdk/client";
import { fileIconName } from "@statewalker/core.ui.view-shadcn";
import { hrefTo, isNote, nameOfNote, pathOf, splitHref } from "@statewalker/system.files/addresses";
import { FindFiles, OpenResource, StatFile, WriteFile } from "@statewalker/system.files/api";
import { headingsOf, isProperties, readDocument } from "./document.js";
import { t } from "./i18n.js";

/** Something to link to. */
export interface Target {
  key: string;
  label: string;
  detail?: string;
  icon?: string;
  /** A note: among equals it comes before other files. */
  note?: boolean;
  href: string;
}

const FRESH = 5000;
const SHOWN = 8;
/** The most letters of a note read for its headings and its preview. */
const MAX_READ = 500_000;

/** The ids GitHub gives a note's headings, in their order. */
export function slugsOf(labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const slug = label
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "")
      .replace(/ /g, "-");
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    return n ? `${slug}-${n}` : slug;
  });
}

/** How well `text` answers `words`: 0 when one of them is not in it. */
function score(words: readonly string[], name: string, path: string): number {
  let sum = 1;
  for (const word of words) {
    const at = name.indexOf(word);
    if (at === 0) sum += 4;
    else if (at > 0) sum += /[\p{L}\p{N}]/u.test(name[at - 1] ?? "") ? 2 : 3;
    else if (path.includes(word)) sum += 1;
    else return 0;
  }
  return sum;
}

/** The best of `items` for what was typed; among equals notes first, then short names. */
export function best<T extends { label: string; detail?: string; note?: boolean }>(
  query: string,
  items: readonly T[],
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items
    .map((item) => {
      const name = item.label.toLowerCase();
      return { item, score: score(words, name, `${item.detail ?? ""}/${name}`.toLowerCase()) };
    })
    .filter((x) => x.score)
    .sort(
      (a, b) =>
        b.score - a.score ||
        Number(!!b.item.note) - Number(!!a.item.note) ||
        a.item.label.length - b.item.label.length,
    )
    .slice(0, SHOWN)
    .map((x) => x.item);
}

const PICTURE = /\.(png|jpe?g|gif|svg|webp|avif|bmp)$/i;
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** What a link's address leads to in the project. */
export interface Place {
  uri: string;
  path: string;
  /** The heading's id after `#`. */
  part: string;
}

export class Links {
  #context: InstanceContext;
  #uri: string;
  /** Whether links are written from the top of the project, not relative to the note. */
  #fromTop: boolean;
  /** The note's own blocks, as they are now. */
  #own: () => readonly PortableTextBlock[];
  #asked = 0;
  #project: Promise<{ root: string; paths: readonly string[] }> | undefined;

  constructor(
    context: InstanceContext,
    uri: string,
    fromTop: boolean,
    own: () => readonly PortableTextBlock[],
  ) {
    this.#context = context;
    this.#uri = uri;
    this.#fromTop = fromTop;
    this.#own = own;
  }

  /** The note's project: its address, and its files' paths. */
  project() {
    if (!this.#project || Date.now() - this.#asked > FRESH) {
      this.#asked = Date.now();
      const asked = this.#context.run(FindFiles.id, {}) as Promise<{
        projects: { uri: string; paths: string[] }[];
      }>;
      this.#project = asked.then(({ projects }) => {
        const own = projects
          .map(({ uri, paths }) => ({ root: uri.replace(/\/+$/, ""), paths }))
          .filter(({ root }) => this.#uri.startsWith(`${root}/`))
          .sort((a, b) => b.root.length - a.root.length)[0];
        return own ?? { root: this.#uri.split("/").slice(0, 3).join("/"), paths: [] };
      });
      // asked again next time, not in five seconds
      this.#project.catch(() => {
        this.#asked = 0;
      });
    }
    return this.#project;
  }

  async #here() {
    const { root, paths } = await this.project();
    const from = pathOf(this.#uri, "", root) ?? "";
    return { root, paths, from, to: (path: string) => hrefTo(path, from, this.#fromTop) };
  }

  /** What to link to for `query`: a note's or another file's name; after a `#`, its headings (the
   * note's own when no name stands before it). A name no note has is offered as a new one. */
  async targets(query: string): Promise<Target[]> {
    const { root, paths, from, to } = await this.#here();
    const cut = query.indexOf("#");
    if (cut >= 0) {
      const name = query.slice(0, cut).trim();
      const path = name ? best(name, notes(paths, to))[0]?.key : from;
      if (!path) return [];
      const labels =
        path === from
          ? headingsOf(this.#own()).map((h) => h.label)
          : headingsOf((await this.#blocks(uriOf(root, path))) ?? []).map((h) => h.label);
      const slugs = slugsOf(labels);
      return best(
        query.slice(cut + 1),
        labels.map((label, i) => ({
          key: `${path}#${slugs[i]}`,
          label,
          ...(name ? { detail: nameOfNote(path) } : {}),
          icon: "list-tree",
          href: `${path === from ? "" : to(path)}#${encodeURIComponent(slugs[i] ?? "")}`,
        })),
      );
    }
    const name = query.trim();
    const all = [
      ...notes(paths, to).filter((note) => note.key !== from),
      ...paths.filter((path) => !isNote(path)).map((path) => file(path, to)),
    ];
    const found = best(name, all);
    const taken = paths.some(
      (path) => isNote(path) && nameOfNote(path).toLowerCase() === name.toLowerCase(),
    );
    if (!name || taken || /[\\/:*?"<>|]/.test(name)) return found;
    const path = `${folderOf(from) ? `${folderOf(from)}/` : ""}${name}.md`;
    const fresh = { detail: t("links.new", {}, "New note"), icon: "file-plus", href: to(path) };
    return [...found.slice(0, SHOWN - 1), { key: `+${path}`, label: name, ...fresh }];
  }

  /** The project's pictures for `query`. */
  async pictures(query: string): Promise<Target[]> {
    const { paths, to } = await this.#here();
    return best(
      query,
      paths.filter((path) => PICTURE.test(path)).map((path) => file(path, to)),
    );
  }

  /** The file a link leads to; undefined for the web, and for a part of the note itself. */
  async placeOf(href: string): Promise<Place | undefined> {
    const { root, from } = await this.#here();
    const path = pathOf(href, from, root);
    if (!path) return undefined;
    const rest = splitHref(href)[1];
    return { path, uri: uriOf(root, path), part: partIn(rest) };
  }

  async exists(uri: string): Promise<boolean> {
    return ((await this.#context.run(StatFile.id, { uri })) as { exists: boolean }).exists;
  }

  /** The blocks of the note at `uri`, or of its part under the heading `part`. */
  async preview(uri: string, part: string): Promise<PortableTextBlock[]> {
    const blocks = (await this.#blocks(uri)) ?? [];
    const headings = headingsOf(blocks);
    const at = part ? slugsOf(headings.map((h) => h.label)).indexOf(part) : -1;
    const heading = headings[at];
    if (!heading) return blocks;
    const next = headings.slice(at + 1).find((h) => h.level <= heading.level);
    const index = (key: string | undefined) => blocks.findIndex((b) => b._key === key);
    return blocks.slice(index(heading.key), next ? index(next.key) : undefined);
  }

  async #blocks(uri: string): Promise<PortableTextBlock[] | undefined> {
    const bytes = await this.#context.content?.read(uri).catch(() => undefined);
    if (!bytes) return undefined;
    const text = new TextDecoder().decode(bytes.subarray(0, MAX_READ));
    return readDocument(text).blocks.filter((b) => !isProperties(b));
  }

  /** In the note's own tab, whose Back returns to it, or in a new one. */
  async open(uri: string, newTab = false): Promise<void> {
    if (this.#context.open) await this.#context.open(uri, { newTab });
    else await this.#context.run(OpenResource.id, { uri });
  }

  /** Makes the note a link names, unless someone did meanwhile, and opens it. */
  async create({ uri, path }: Place) {
    if (!(await this.exists(uri)))
      await this.#context.run(WriteFile.id, { uri, text: `# ${nameOfNote(path)}\n` });
    await this.open(uri);
  }
}

/** The id after `#` in what follows an address's path. */
export function partIn(rest: string): string {
  const at = rest.indexOf("#");
  if (at < 0) return "";
  try {
    return decodeURIComponent(rest.slice(at + 1));
  } catch {
    return rest.slice(at + 1);
  }
}

const uriOf = (root: string, path: string) =>
  `${root}/${path.replace(/[%#?]/g, encodeURIComponent)}`;

const notes = (paths: readonly string[], to: (path: string) => string): Target[] =>
  paths.filter(isNote).map((path) => ({ ...file(path, to), label: nameOfNote(path), note: true }));

function file(path: string, to: (path: string) => string): Target {
  const folder = folderOf(path);
  return {
    key: path,
    label: path.slice(path.lastIndexOf("/") + 1),
    ...(folder ? { detail: folder } : {}),
    icon: fileIconName(path),
    href: to(path),
  };
}
