// PROTOTYPE: the page's components for the explorer fragment's view objects and the settings page,
// in shadcn/ui on Tailwind. Each draws its view object's data model and sends back the object's
// actions; none runs a command itself:
//
//   TreeRow      a row of the explorer: a project's root, a folder (a chevron), a file; click,
//                right-click (the context menu of the object's `/menu`), drag, drop onto a folder
//   FilePanel    a file panel: breadcrumb, columns sorted by a click, `..`, Ctrl/Shift-click to
//                select several, double click or Enter to open, Backspace to go up, drag and drop
//   SettingsForm the settings page: each fragment's settings, a control per type
//
// Source: statewalker-platform packages/files.view.react (FilesTree, FilePanel) and
// fragments/system.settings' page, as apps/files shows them. Simplified: no keyboard navigation
// in the tree, no column resizing.

import { useEffect, useRef, useState } from "react";
import type { ComponentProps } from "./shared-views-react/index.ts";
import { Badge, Card, CardContent } from "./ui/card.tsx";
import { Icon } from "./ui/icons.tsx";
import { Input } from "./ui/input.tsx";
import { cn } from "./ui/utils.ts";
import { dragProps, runOn, useContextMenu, useDrop, useModel } from "./workbench.tsx";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

export function TreeRow(p: ComponentProps) {
  const { props } = p;
  const kind = str(props.kind);
  const uri = str(props.uri);
  const menu = useContextMenu(p);
  const drop = useDrop(p, kind === "directory" || kind === "mount" ? uri : undefined);
  if (kind === "error")
    return (
      <p
        className="flex items-start gap-1.5 py-1 pr-2 text-xs text-destructive"
        style={{ paddingLeft: `${0.5 + Number(props.depth ?? 0) * 0.875}rem` }}
        role="alert"
      >
        <Icon name="alert" className="mt-0.5 size-3.5" />
        <span className="break-words">{str(props.label)}</span>
      </p>
    );
  const folder = kind === "directory" || kind === "mount";
  const selected = props.selected === true;
  return (
    <>
      <button
        type="button"
        data-uri={uri}
        data-kind={kind}
        onClick={() => typeof props.action === "function" && props.action()}
        onContextMenu={(e) => menu.show(e, uri, kind)}
        {...(kind === "mount" ? {} : dragProps(() => [uri]))}
        {...drop.props}
        aria-current={selected || undefined}
        aria-expanded={folder ? props.expanded === true : undefined}
        className={cn(
          "flex h-7 w-full items-center gap-1 rounded-md pr-2 text-left text-sm outline-none",
          "hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 max-md:h-10 max-md:text-base",
          selected && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
          kind === "mount" && "mt-1 font-semibold",
          drop.over && "bg-primary/10 ring-1 ring-primary",
        )}
        style={{ paddingLeft: `${0.25 + Number(props.depth ?? 0) * 0.875}rem` }}
      >
        <Icon
          name={folder ? (props.expanded ? "chevron-down" : "chevron-right") : "file"}
          className={cn("size-3.5 text-muted-foreground", !folder && "invisible")}
        />
        <Icon name={str(props.icon)} className="size-4 text-muted-foreground" />
        <span className="truncate">{str(props.label)}</span>
      </button>
      {menu.element}
    </>
  );
}

const COLUMNS = [
  { by: "name", label: "Name", className: "flex-1 min-w-0" },
  { by: "size", label: "Size", className: "w-20 text-right" },
  { by: "modified", label: "Modified", className: "w-36 max-md:hidden" },
  { by: "type", label: "Type", className: "w-32 max-lg:hidden" },
] as const;

export function FilePanel(p: ComponentProps) {
  const { client, surfaceId } = p;
  const model = useModel(client, surfaceId);
  const rows: Json[] = model.rows ?? [];
  const selection: string[] = model.selection ?? [];
  const [anchor, setAnchor] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const menu = useContextMenu(p);
  const panelDrop = useDrop(p, model.folder);
  const list = useRef<HTMLDivElement>(null);
  const act = (name: string, context: Json = {}) => runOn(client, surfaceId, name, context);
  const select = (uris: string[]) => act("select", { uris });
  const entries = rows.filter((r) => r.kind !== "up");
  // the keyboard cursor follows the selection that arrives from elsewhere
  useEffect(() => {
    if (selection.length && !selection.includes(cursor ?? ""))
      setCursor(selection[selection.length - 1]);
  }, [selection, cursor]);

  const click = (e: React.MouseEvent, row: Json) => {
    if (row.kind === "up") return;
    if (e.ctrlKey || e.metaKey)
      select(
        selection.includes(row.uri)
          ? selection.filter((u) => u !== row.uri)
          : [...selection, row.uri],
      );
    else if (e.shiftKey && anchor) {
      const [a, b] = [
        entries.findIndex((r) => r.uri === anchor),
        entries.findIndex((r) => r.uri === row.uri),
      ];
      select(entries.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.uri));
    } else {
      select([row.uri]);
      setAnchor(row.uri);
    }
    setCursor(row.uri);
  };
  const open = (row: Json) =>
    row.kind === "up"
      ? act("navigate", { uri: row.uri })
      : act("open", { uri: row.uri, kind: row.kind });

  return (
    <div className="flex h-full min-h-80 flex-col gap-2" data-folder={model.folder}>
      <nav className="flex flex-wrap items-center gap-0.5 text-sm" aria-label="Breadcrumb">
        {(model.crumbs ?? []).map((c: Json, i: number) => (
          <span key={c.uri} className="flex items-center gap-0.5">
            {i > 0 ? <Icon name="chevron-right" className="size-3 text-muted-foreground" /> : null}
            <Crumb p={p} uri={c.uri} label={c.label} last={i === model.crumbs.length - 1} />
          </span>
        ))}
      </nav>
      {/* biome-ignore lint/a11y/useSemanticElements: a file list with keys, as apps/files' panel */}
      <div
        ref={list}
        role="grid"
        aria-label={model.title}
        aria-multiselectable
        tabIndex={0}
        className={cn(
          "flex min-h-0 flex-1 flex-col overflow-auto rounded-md border text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          panelDrop.over && "ring-1 ring-primary",
        )}
        {...panelDrop.props}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget) menu.show(e, model.folder, "directory");
        }}
        onKeyDown={(e) => {
          const at = rows.findIndex((r) => r.uri === cursor);
          const move = (i: number) => {
            const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
            if (!row) return;
            setCursor(row.uri);
            if (row.kind !== "up") select([row.uri]);
          };
          if (e.key === "ArrowDown") move(at + 1);
          else if (e.key === "ArrowUp") move(at - 1);
          else if (e.key === "Home") move(0);
          else if (e.key === "End") move(rows.length - 1);
          else if (e.key === "PageDown") move(at + 10);
          else if (e.key === "PageUp") move(at - 10);
          else if (e.key === "Enter" && rows[at]) open(rows[at]);
          else if (e.key === "Backspace" && rows[0]?.kind === "up") open(rows[0]);
          else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey))
            select(entries.map((r) => r.uri));
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: the grid's header row */}
        {/* biome-ignore lint/a11y/useFocusableInteractive: its buttons take the focus */}
        <div
          role="row"
          className="sticky top-0 z-10 flex items-center gap-2 border-b bg-muted px-2 py-1.5 text-xs font-medium text-muted-foreground"
        >
          {COLUMNS.map((c) => (
            // biome-ignore lint/a11y/useSemanticElements: a sortable column header of the grid
            <button
              key={c.by}
              type="button"
              role="columnheader"
              className={cn(
                "flex items-center gap-1 text-left hover:text-foreground",
                c.className,
                c.by === "size" && "justify-end",
              )}
              onClick={() => act("sort", { by: c.by })}
            >
              {c.label}
              {model.sort?.by === c.by ? (
                <Icon name={model.sort.desc ? "chevron-down" : "arrow-up"} className="size-3" />
              ) : null}
            </button>
          ))}
        </div>
        {rows.map((row) => (
          <PanelRow
            key={row.uri + row.name}
            p={p}
            row={row}
            cursor={cursor === row.uri}
            selected={selection.includes(row.uri)}
            onClick={(e) => {
              list.current?.focus();
              click(e, row);
            }}
            onOpen={() => open(row)}
            onMenu={(e) => {
              if (row.kind === "up") return;
              if (!selection.includes(row.uri)) select([row.uri]);
              menu.show(e, row.uri, row.kind);
            }}
            drag={() => (selection.includes(row.uri) ? selection : [row.uri])}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground" role="status">
        {model.status}
      </p>
      {menu.element}
    </div>
  );
}

function Crumb({
  p,
  uri,
  label,
  last,
}: {
  p: ComponentProps;
  uri: string;
  label: string;
  last: boolean;
}) {
  const drop = useDrop(p, uri);
  return (
    <button
      type="button"
      {...drop.props}
      className={cn(
        "rounded px-1.5 py-0.5 hover:bg-accent",
        last && "font-semibold",
        drop.over && "bg-primary/10 ring-1 ring-primary",
      )}
      onClick={() => runOn(p.client, p.surfaceId, "navigate", { uri })}
    >
      {label}
    </button>
  );
}

function PanelRow({
  p,
  row,
  cursor,
  selected,
  onClick,
  onOpen,
  onMenu,
  drag,
}: {
  p: ComponentProps;
  row: Json;
  cursor: boolean;
  selected: boolean;
  onClick(e: React.MouseEvent): void;
  onOpen(): void;
  onMenu(e: React.MouseEvent): void;
  drag(): string[];
}) {
  const folder = row.kind === "directory" || row.kind === "up";
  const drop = useDrop(p, folder ? row.uri : undefined);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid row of a file list, as in apps/files
    <div
      role="row"
      tabIndex={-1}
      aria-selected={selected}
      data-uri={row.uri}
      onClick={onClick}
      onDoubleClick={onOpen}
      onKeyDown={() => {}}
      onContextMenu={onMenu}
      {...(row.kind === "up" ? {} : dragProps(drag))}
      {...drop.props}
      className={cn(
        "flex cursor-default items-center gap-2 px-2 py-1 select-none hover:bg-accent/60",
        selected && "bg-primary/10 font-medium hover:bg-primary/15",
        cursor && "outline outline-1 -outline-offset-1 outline-ring",
        drop.over && "bg-primary/10",
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <Icon
          name={
            row.kind === "up"
              ? "arrow-up"
              : folder
                ? "folder"
                : /\.(png|jpe?g|gif|webp|svg)$/i.test(row.name)
                  ? "image"
                  : "file-text"
          }
          className="text-muted-foreground"
        />
        <span className="truncate">{row.name}</span>
      </span>
      <span className="w-20 text-right text-xs text-muted-foreground tabular-nums">{row.size}</span>
      <span className="w-36 text-xs text-muted-foreground tabular-nums max-md:hidden">
        {row.modified}
      </span>
      <span className="w-32 truncate text-xs text-muted-foreground max-lg:hidden">{row.type}</span>
    </div>
  );
}

function SettingControl({ s, set }: { s: Json; set(value: unknown): void }) {
  const [draft, setDraft] = useState(str(s.value));
  useEffect(() => setDraft(str(s.value)), [s.value]);
  if (s.type === "boolean")
    return (
      <button
        type="button"
        role="switch"
        aria-checked={s.value === true}
        aria-label={s.title}
        onClick={() => set(s.value !== true)}
        className={cn(
          "inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-transparent shadow-xs transition-colors",
          s.value === true ? "bg-primary" : "bg-input",
        )}
      >
        <span
          className={cn(
            "block size-4 rounded-full bg-background shadow-lg transition-transform",
            s.value === true ? "translate-x-4" : "translate-x-0",
          )}
        />
      </button>
    );
  if (s.type === "choice")
    return (
      <select
        aria-label={s.title}
        value={str(s.value)}
        onChange={(e) => set(e.target.value)}
        className="h-9 rounded-md border bg-background px-3 text-sm shadow-xs"
      >
        {(s.choices ?? []).map((c: Json) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  return (
    <Input
      aria-label={s.title}
      className="w-80 max-w-full"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== str(s.value) && set(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function SettingsForm({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  return (
    <div className="flex flex-col gap-4">
      {(model.categories ?? []).map((c: Json) => (
        <Card key={c.fragment}>
          <CardContent>
            <h4 className="mb-3 font-semibold">{c.title}</h4>
            <div className="flex flex-col divide-y">
              {c.settings.map((s: Json) => (
                <div
                  key={s.key}
                  className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3"
                  data-setting={s.key}
                >
                  <div className="min-w-56 flex-1">
                    <p className="text-sm font-medium">{s.title}</p>
                    {s.description ? (
                      <p className="text-xs text-muted-foreground">{s.description}</p>
                    ) : null}
                  </div>
                  <Badge className="max-md:hidden" title="Where the value comes from">
                    {s.from}
                  </Badge>
                  <SettingControl
                    s={s}
                    set={(value) => runOn(client, surfaceId, "set", { key: s.key, value })}
                  />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}
      {(model.pages ?? []).length ? (
        <Card>
          <CardContent className="flex flex-wrap gap-2">
            {model.pages.map((page: Json) => (
              <button
                key={page.command}
                type="button"
                className="inline-flex h-8 items-center rounded-md border bg-background px-3 text-sm font-medium shadow-xs hover:bg-accent"
                onClick={() => runOn(client, surfaceId, "run", { command: page.command })}
              >
                {page.title}
              </button>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
