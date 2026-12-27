// The sites fragment's client half: the tree of a site's topics in its contents view, on the kit's
// Tree. It changes nothing itself: a menu on each topic, and its keys, run the view's `edit`,
// which asks in the workbench's dialog for what it needs. A viewer's tree has no menus.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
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
import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import {
  SOURCES,
  type SourceRow,
  TOPICS,
  type TopicRow,
  WEBSITE,
  WEBSITE_PREFIX,
} from "../src/api.js";
import { SiteReader, setPage } from "./reader.js";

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

export function SiteTopics({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as {
    labels?: Record<string, string>;
    topics?: TopicRow[];
    acts?: unknown[];
  };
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
