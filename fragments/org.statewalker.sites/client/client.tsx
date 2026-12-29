// The sites fragment's client half: the tree of a site's topics in its contents view, on the kit's
// Tree. It changes nothing itself: a menu on each topic, and its keys, run the view's `edit`,
// which asks in the workbench's dialog for what it needs. A viewer's tree has no menus.

import type { ClientContext, ClientRenderer, EditorTool } from "@statewalker/core.sdk/client";
import { runOn, useDocument, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Icon,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemContent,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  SOURCES,
  type SourceRow,
  TOPICS,
  type TopicRow,
  WEBSITE,
  WEBSITE_PREFIX,
} from "../src/api.js";
import { nextTools, SiteReader, setPage } from "./reader.js";

interface Branch extends TopicRow {
  under: Branch[];
}
/** The rows as a tree, by their depths. */
export function treeOf(rows: readonly TopicRow[]): Branch[] {
  const top: Branch[] = [];
  const path: Branch[] = [];
  for (const row of rows) {
    const branch = { ...row, under: [] };
    path.length = Math.min(path.length, row.depth);
    (path.at(-1)?.under ?? top).push(branch);
    path.push(branch);
  }
  return top;
}

type Input = Record<string, string>;
const MOVES: Record<string, string> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowRight: "in",
  ArrowLeft: "out",
};

interface Contents {
  labels?: Record<string, string>;
  topics?: TopicRow[];
  /** The contents' file, when the member may change it. */
  acts?: { uri?: string }[];
  /** The site's next step, its pages to read, and what it does when its files change. */
  next?: { label: string; go: string; at: string }[];
  read?: { label: string }[];
  when?: { to: string }[];
}

const MOVE_ICONS = { up: "arrow-up", down: "arrow-down", in: "arrow-right", out: "arrow-left" };

/** What the menus have of a site's contents: what the view's buttons do, and what the menu of the
 * topic selected (`at`) does. */
function toolsOf(
  model: Contents,
  at: string | undefined,
  run: (action: string, input?: Input) => void,
): EditorTool[] {
  const t = (key: string) => model.labels?.[`contents.${key}`] ?? key;
  const tool = (
    id: string,
    label: string,
    [menu, group]: [string, string],
    icon: string,
    act: () => void,
    more: Partial<EditorTool> = {},
  ): EditorTool => ({ id, label, menu, group, icon, menuOnly: true, run: act, ...more });
  const topic = (id: string, icon: string, input: Input) =>
    tool(id, t(id), ["edit", "topic"], icon, () => at && run("edit", { at, ...input }), {
      enabled: !!at,
    });
  const [own] = model.acts ?? [];
  const [read] = model.read ?? [];
  const [when] = model.when ?? [];
  return [
    ...nextTools(model.next, run),
    ...(read
      ? [
          tool("read", read.label, ["view", "pages"], "globe", () => run("read"), {
            menuOnly: false,
          }),
        ]
      : []),
    ...(own
      ? [
          tool("add-page", t("add.page"), ["insert", "insert"], "file-plus", () =>
            run("edit", { do: "add", ...(at ? { at } : {}) }),
          ),
          tool("add-section", t("add.section"), ["insert", "insert"], "folder-plus", () =>
            run("edit", { do: "add", under: "yes", page: "no", ...(at ? { at } : {}) }),
          ),
          topic("rename", "pencil", { do: "title" }),
          topic("describe", "file-text", { do: "describe" }),
          ...(["up", "down", "in", "out"] as const).map((to) =>
            topic(to, MOVE_ICONS[to], { do: "move", to }),
          ),
          topic("remove", "trash-2", { do: "remove" }),
          tool("sources", t("sources.change"), ["edit", "site"], "files", () =>
            run("edit", { do: "sources" }),
          ),
          ...(when
            ? [
                tool("when", when.to, ["edit", "site"], "refresh-cw", () =>
                  run("edit", { do: "when" }),
                ),
              ]
            : []),
          ...(own.uri
            ? [
                tool("text", t("text"), ["view", "pages"], "file-text", () =>
                  run("open", { at: own.uri as string }),
                ),
              ]
            : []),
        ]
      : []),
  ];
}

export function SiteTopics({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Contents;
  const t = (key: string, title = "") =>
    (model.labels?.[`contents.${key}`] ?? key).replace("{title}", title);
  const rows = model.topics ?? [];
  const acts = !!model.acts?.length;
  const [closed, setClosed] = useViewState<readonly string[]>(surfaceId, "closed", []);
  const [selected, setSelected] = useViewState<readonly string[]>(surfaceId, "selected", []);
  const root = useRef<HTMLDivElement>(null);
  const placeOf = (at: string) => {
    const i = rows.findIndex((row) => row.at === at);
    return `${i}:${rows[i]?.depth}`;
  };
  /** The topic a key moved, and where it was: it keeps the focus in its new place, where it is
   * drawn anew. The view may be drawn again before the move is done. */
  const moved = useRef<{ at: string; from: string } | undefined>(undefined);
  useEffect(() => {
    const at = moved.current?.at;
    if (!at || placeOf(at) === moved.current?.from) return;
    moved.current = undefined;
    root.current?.querySelector<HTMLElement>(`[data-topic="${CSS.escape(at)}"]`)?.focus();
  });
  const edit = (input: Input) => runOn(client, surfaceId, "edit", input);

  const at = rows.find((row) => row.at === selected[0])?.at;
  const said = JSON.stringify([
    model.labels,
    model.acts,
    model.next,
    model.read,
    model.when,
    model.topics,
  ]);
  const tools = useMemo(() => {
    const [labels, acts, next, read, when] = JSON.parse(said);
    return toolsOf(
      {
        labels: labels ?? undefined,
        acts: acts ?? [],
        next: next ?? [],
        read: read ?? [],
        when: when ?? [],
      },
      at,
      (action, input = {}) => runOn(client, surfaceId, action, input),
    );
  }, [said, at, client, surfaceId]);
  const [wanted, setWanted] = useState<{ at: string }>();
  useEffect(() => {
    if (!wanted) return;
    // once the topics it is under are open
    const frame = requestAnimationFrame(() => {
      const item = root.current?.querySelector<HTMLElement>(
        `[data-topic="${CSS.escape(wanted.at)}"]`,
      );
      item?.scrollIntoView({ block: "nearest" });
      item?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [wanted]);
  const outline = useMemo(() => {
    const topics = (JSON.parse(said)[5] ?? []) as TopicRow[];
    interface Entry {
      id: string;
      label: string;
      children: Entry[];
    }
    const entries = (list: readonly Branch[]): Entry[] =>
      list.map((b) => ({ id: b.at, label: b.title, children: entries(b.under) }));
    return {
      entries: entries(treeOf(topics)),
      ...(at ? { active: at } : {}),
      go(to: string) {
        // the topics it is under are opened first
        const i = topics.findIndex((row) => row.at === to);
        const above = new Set<string>();
        let depth = topics[i]?.depth ?? 0;
        for (let n = i - 1; n >= 0 && depth > 0; n--) {
          const row = topics[n] as TopicRow;
          if (row.depth < depth) {
            above.add(row.at);
            depth = row.depth;
          }
        }
        setClosed((closed) => closed.filter((c) => !above.has(c)));
        setSelected([to]);
        setWanted({ at: to });
      },
    };
  }, [said, at, setClosed, setSelected]);
  useDocument(surfaceId, { tools, outline });

  const onKeyDown = (e: KeyboardEvent) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>("[data-topic]");
    // a menu's own keys are its own
    if (!acts || !at || e.target !== at || e.ctrlKey || e.metaKey) return;
    const topic = at.dataset.topic as string;
    if (e.altKey && MOVES[e.key]) {
      moved.current = { at: topic, from: placeOf(topic) };
      edit({ do: "move", at: topic, to: MOVES[e.key] as string });
    } else if (e.key === "F2") edit({ do: "title", at: topic });
    else if (e.key === "Delete") edit({ do: "remove", at: topic });
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  if (!rows.length) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  const branches = (list: readonly Branch[]): ReactNode =>
    list.map((topic) => (
      <TreeItem key={topic.at} value={topic.at} data-topic={topic.at}>
        <TreeItemContent>
          <span className="flex min-w-0 flex-1 flex-col text-start">
            <span className="truncate" dir="auto">
              {topic.title}
            </span>
            {topic.description ? (
              <span className="truncate text-xs font-normal text-muted-foreground" dir="auto">
                {topic.description}
              </span>
            ) : null}
            {topic.problem ? (
              <span className="text-xs font-normal text-destructive">{topic.problem}</span>
            ) : null}
          </span>
          {topic.state ? (
            <span className="shrink-0 ps-2 text-xs font-normal text-muted-foreground">
              {topic.state}
            </span>
          ) : null}
          <Actions topic={topic} acts={acts} t={t} edit={edit} open={open} />
        </TreeItemContent>
        {topic.under.length ? <TreeGroup>{branches(topic.under)}</TreeGroup> : null}
      </TreeItem>
    ));
  function open(uri: string) {
    runOn(client, surfaceId, "open", { at: uri });
  }
  const parents = rows.filter((row, i) => (rows[i + 1]?.depth ?? 0) > row.depth);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the keys of the tree's own items
    <div
      ref={root}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        // the person went elsewhere: a move done later leaves the focus there
        if ((e.target as HTMLElement).dataset.topic !== moved.current?.at)
          moved.current = undefined;
      }}
    >
      <Tree
        aria-label={t("topics")}
        selected={selected}
        onSelectedChange={setSelected}
        expanded={parents.map((row) => row.at).filter((at) => !closed.includes(at))}
        onExpandedChange={(open) =>
          setClosed(parents.map((row) => row.at).filter((at) => !open.includes(at)))
        }
        onActivate={(at) => {
          const uri = rows.find((row) => row.at === at)?.uri;
          if (uri) open(uri);
        }}
      >
        {branches(treeOf(rows))}
      </Tree>
    </div>
  );
}

function Actions({
  topic,
  acts,
  t,
  edit,
  open,
}: {
  topic: TopicRow;
  acts: boolean;
  t: (key: string, title?: string) => string;
  edit: (input: Input) => void;
  open: (uri: string) => void;
}) {
  if (!acts) return null;
  const { at, uri } = topic;
  const item = (key: string, input: Input) => (
    <DropdownMenuItem onSelect={() => edit({ at, ...input })}>{t(key)}</DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label={t("menu", topic.title)}
          onClick={(e) => e.stopPropagation()}
        >
          <Icon name="ellipsis" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        {uri ? <DropdownMenuItem onSelect={() => open(uri)}>{t("open")}</DropdownMenuItem> : null}
        {item("rename", { do: "title" })}
        {item("describe", { do: "describe" })}
        <DropdownMenuSeparator />
        {item("add.page", { do: "add" })}
        {item("add.section", { do: "add", under: "yes", page: "no" })}
        <DropdownMenuSeparator />
        {item("up", { do: "move", to: "up" })}
        {item("down", { do: "move", to: "down" })}
        {item("in", { do: "move", to: "in" })}
        {item("out", { do: "move", to: "out" })}
        <DropdownMenuSeparator />
        {item("remove", { do: "remove" })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SiteSources({ client, surfaceId }: ComponentProps) {
  const { sources = [] } = useModel(client, surfaceId) as { sources?: SourceRow[] };
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {sources.map(({ source, files }) => (
        <li key={source} className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 break-all" dir="ltr">
            {source}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">{files}</span>
        </li>
      ))}
    </ul>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(SOURCES, SiteSources);
  renderer.component?.(TOPICS, SiteTopics);
  renderer.component?.(WEBSITE, SiteReader);
  renderer.surface?.({ match: (id) => id.startsWith(WEBSITE_PREFIX), embeds: true });
}

export const start = (context: ClientContext): void => setPage(context);
