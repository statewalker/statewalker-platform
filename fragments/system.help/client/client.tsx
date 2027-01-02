// The help's client half: HelpPanel draws the Help window's data model (src/views.ts): the search,
// then the contents, a page or what was found. One column, so it fits a window, a side panel and a
// phone alike. A page's text is Markdown, drawn by the kit's `renderMarkdown`, which escapes it
// first; its links to other pages are made here.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { type MenuPath, menuPaths, useModel, useViewState } from "@statewalker/core.shell.browser";
import { Button, Icon, Input } from "@statewalker/core.ui.view-shadcn";
import { type ComponentProps, renderMarkdown } from "@statewalker/webrun-views-react";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { HELP_PANEL, ShowHelp } from "../src/api.js";
import type { HelpModel, TermItem, TopicItem } from "../src/views.js";

/** The page, which runs commands as its member. */
let run: ClientContext["run"] | undefined;
/** Moves the window by its command, not by an action of its view: a member who may only read runs
 * no action. A page gone meanwhile leaves it where it is. */
const show = (input: { topic?: string; query?: string }) =>
  void run?.(ShowHelp.id, input).catch((e: unknown) => console.warn("The help:", e));

/** After the last letter typed, before the search runs. */
const PAUSE = 200;

/** A page's text as HTML: escaped Markdown, then its links to pages (`help:<id>`), whose ids hold
 * only letters, digits and "./-_". */
export const pageHtml = (text: string) =>
  renderMarkdown(text).replace(
    /\[([^\]]+)\]\(help:([\w./-]+)\)/g,
    '<a href="#" data-topic="$2">$1</a>',
  );

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A text that says "View › Team" says the submenu too, where this application has the entry in one:
 * "View › Share › Team". */
export function withSubmenus(text: string, paths: readonly MenuPath[]): string {
  const ways = new Map(
    paths
      .filter(({ path }) => path.length > 2)
      .map(({ path }) => [`${path[0]} › ${path.at(-1)?.replace(/…$/, "")}`, path]),
  );
  if (!ways.size) return text;
  // the longest first: "Runs" is not "Run" and an "s"
  const names = [...ways.keys()].sort((a, b) => b.length - a.length);
  const any = names.map((name) => {
    const [menu = "", ...entry] = name.split(" › ");
    return `${escaped(menu)} › (?:\\*\\*)?${escaped(entry.join(" › "))}`;
  });
  return text.replace(
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${any.join("|")})(?![\\p{L}\\p{N}])`, "gu"),
    (found) => {
      const path = ways.get(found.replace("**", ""));
      const [menu = ""] = path ?? [];
      return path
        ? [...path.slice(0, -1), found.slice(menu.length + " › ".length)].join(" › ")
        : found;
    },
  );
}

/** Where a command is: "View menu", or its way there when it is in a submenu. */
function whereOf(command: string, menu: string, inMenu: string, paths: readonly MenuPath[]) {
  const path = paths.find((p) => p.command === command && p.path[0] === menu)?.path ?? [];
  return path.length > 2 ? path.slice(0, -1).join(" › ") : inMenu.replace("{menu}", () => menu);
}

/** To its start, in every box it is scrolled in: the window's own, or the one around the view. */
function toStart(element: HTMLElement | null) {
  for (let box = element; box && box !== document.body; box = box.parentElement)
    if (box.scrollTop) box.scrollTop = 0;
}

const TEXT_STYLE =
  "flex flex-col gap-3 text-sm leading-relaxed [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:ps-5 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-xs [&_pre]:overflow-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-4";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

interface TopicsProps {
  topics: TopicItem[];
  paths: readonly MenuPath[];
  open(id: string): void;
}

function Topics({ topics, paths, open }: TopicsProps) {
  return (
    <ul className="-mx-2 flex flex-col">
      {topics.map((topic) => (
        <li key={topic.id}>
          <button
            type="button"
            className="flex w-full flex-col rounded-md px-2 py-1.5 text-start outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11"
            onClick={() => open(topic.id)}
          >
            <span className="text-sm font-medium">{topic.title}</span>
            <span className="line-clamp-2 text-xs text-muted-foreground">
              {withSubmenus(topic.summary ?? "", paths)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Terms({ terms }: { terms: TermItem[] }) {
  return (
    <dl className="flex flex-col gap-2 py-1 text-sm">
      {terms.map(({ term, definition }) => (
        <div key={term}>
          <dt className="font-medium">{term}</dt>
          <dd className="text-muted-foreground">{definition}</dd>
        </div>
      ))}
    </dl>
  );
}

export function HelpPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Partial<HelpModel>;
  const { page, found, contents = [], vocabulary = [], labels = {} } = model;
  const [typed, setTyped] = useState(model.query ?? "");
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const body = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // the pages shown before this one; "" for the contents
  const [trail, setTrail] = useViewState<string[]>(surfaceId, "trail", []);
  const shown = useRef<{ id: string; back?: boolean }>(undefined);
  const id = page?.id ?? "";
  const loaded = !!model.labels;

  // a page may be opened from outside too (F1): what was shown before is the way back
  useEffect(() => {
    if (!loaded) return;
    const last = shown.current;
    shown.current = { id };
    if (last && last.id !== id && !last.back) setTrail((all) => [...all, last.id]);
    if (last && last.id !== id) toStart(body.current);
    // what was pressed went with the list it was in: the keys go to the page that opened
    const now = document.activeElement;
    if (last && last.id !== id && (!now || now === document.body))
      (title.current ?? body.current)?.focus({ preventScroll: true });
  }, [id, loaded]);
  // opening a page ends the search, here or outside
  useEffect(() => {
    if (!model.query) setTyped("");
  }, [model.query, id]);
  useEffect(() => () => clearTimeout(pause.current), []);

  const open = (topic: string) => {
    clearTimeout(pause.current);
    setTyped("");
    show(topic ? { topic } : {});
  };
  const back = () => {
    const to = trail.at(-1) ?? "";
    setTrail((all) => all.slice(0, -1));
    if (to !== id) shown.current = { id, back: true };
    open(to);
  };
  const search = (query: string) => {
    setTyped(query);
    clearTimeout(pause.current);
    pause.current = setTimeout(() => show({ query }), PAUSE);
  };
  const follow = (e: MouseEvent) => {
    const link = (e.target as Element).closest<HTMLElement>("[data-topic]");
    if (!link) return;
    e.preventDefault();
    open(link.dataset.topic ?? "");
  };
  const searching = !!typed.trim() && !!found;
  const paths = menuPaths();

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.back}
          title={labels.back}
          disabled={!trail.length}
          onClick={back}
        >
          <Icon plain name="chevron-right" className="-scale-x-100 rtl:scale-x-100" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={labels.contents}
          title={labels.contents}
          disabled={!page && !typed}
          onClick={() => open("")}
        >
          <Icon plain name="list" />
        </Button>
        <Input
          type="search"
          aria-label={labels.search}
          placeholder={labels.search}
          value={typed}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div
        ref={body}
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col gap-5 overflow-auto px-2 pb-2 outline-none"
      >
        {searching ? (
          <>
            {found.topics.length || found.terms.length ? null : (
              <p className="text-sm text-muted-foreground" role="status">
                {(labels.none ?? "").replace("{query}", () => found.query)}
              </p>
            )}
            {found.topics.length ? (
              <Topics topics={found.topics} paths={paths} open={open} />
            ) : null}
            {found.terms.length ? (
              <Section title={labels.vocabulary ?? ""}>
                <Terms terms={found.terms} />
              </Section>
            ) : null}
          </>
        ) : page ? (
          <>
            <article className="flex flex-col gap-3">
              <h2 ref={title} tabIndex={-1} className="text-lg font-semibold outline-none">
                {page.title}
              </h2>
              {/* biome-ignore lint/a11y/useKeyWithClickEvents: the links in it take the keys */}
              {/* biome-ignore lint/a11y/noStaticElementInteractions: it hears its links */}
              <div
                className={TEXT_STYLE}
                onClick={follow}
                dangerouslySetInnerHTML={{ __html: pageHtml(withSubmenus(page.text, paths)) }}
              />
            </article>
            {page.commands.length ? (
              <Section title={labels.commands ?? ""}>
                <ul className="flex flex-col gap-1 text-sm">
                  {page.commands.map((c) => (
                    <li key={c.title} className="flex flex-wrap items-baseline gap-x-2">
                      <span>{c.title}</span>
                      {c.menu ? (
                        <span className="text-xs text-muted-foreground">
                          {whereOf(c.command, c.menu, labels.inMenu ?? "", paths)}
                        </span>
                      ) : null}
                      {c.key ? (
                        <kbd className="ms-auto rounded bg-muted px-1.5 py-0.5 font-sans text-xs text-muted-foreground">
                          {c.key}
                        </kbd>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}
            {page.related.length ? (
              <Section title={labels.related ?? ""}>
                <Topics topics={page.related} paths={paths} open={open} />
              </Section>
            ) : null}
          </>
        ) : (
          <>
            {contents.map((group) => (
              <Section key={group.id} title={group.title}>
                <Topics topics={group.topics} paths={paths} open={open} />
              </Section>
            ))}
            {vocabulary.length ? (
              <Section title={labels.vocabulary ?? ""}>
                <Terms terms={vocabulary} />
              </Section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

/** Keeps the page, to run commands as its member. */
export function start(context: ClientContext): void {
  run = context.run;
}

/** Registers HelpPanel; the window's title, icon and place come with its view type. */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(HELP_PANEL, HelpPanel);
}
