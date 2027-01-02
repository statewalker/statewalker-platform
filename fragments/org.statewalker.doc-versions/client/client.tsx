// The versioned documents fragment's client half (statewalker/statewalker-root#863): the versions
// view's panel, a document's history for people who never met git. A list of versions by name, date
// and author; a click compares one with the document as it is now; the rest is in each version's
// "…" menu. It draws the view's data model, filled as the member, and runs the view's actions; its
// texts are the view's `labels`, in the interface language.

import { fromBase64 } from "@statewalker/core.sdk";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import {
  openFile,
  PAGE,
  runOn,
  unsavedEdits,
  useModel,
  useUnsaved,
  useUnsavedLeft,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { BookmarkIcon, EllipsisIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  DownloadVersion,
  MAX_NAME,
  RefreshVersions,
  ShowBeside,
  VERSIONS_PANEL,
  type Version,
} from "../src/api.js";
import { TEXTS, type TextKey } from "../src/texts.js";

interface Model {
  labels?: Partial<Record<TextKey, string>>;
  uri?: string;
  name?: string;
  versions?: Version[];
  /** The document differs from its newest version. */
  changed?: boolean;
  /** There is a file, and it is no document that can be read. */
  unreadable?: boolean;
  /** The member may save, name and restore. */
  writable?: boolean;
  /** A comparison can be opened. */
  comparable?: boolean;
  /** The name of the copy just made. */
  copied?: string;
  error?: string;
  /** Counts the changes to the document and its versions: the panel reads them again. */
  stale?: number;
}

type Translate = (key: TextKey, values?: Record<string, string | number>) => string;

/** The page's context, once the page shows its runtime. */
let page: ClientContext | undefined;

/** "Dec 23, 11:27 PM", with the year when it is not this one. */
const when = (at: number) =>
  new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(at);

/** What a version is called: its name, else its number. */
const titleOf = (v: Version, t: Translate) => v.name ?? t("versions.number", { n: v.number });

/** How it came to be, where that is not a member's plain "Save". */
const originOf = (v: Version, t: Translate) =>
  v.kind === "auto"
    ? t("versions.auto")
    : v.kind === "saved"
      ? v.message === "Saved"
        ? undefined
        : v.message
      : t(`versions.${v.kind}`, { n: v.of ?? "" });

async function download(uri: string, id: string) {
  if (!page) return;
  const { name, base64 } = (await page.run(DownloadVersion.id, { uri, id })) as {
    name: string;
    base64: string;
  };
  const href = URL.createObjectURL(new Blob([fromBase64(base64)]));
  Object.assign(document.createElement("a"), { href, download: name }).click();
  URL.revokeObjectURL(href);
}

export function DocVersionsPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const t: Translate = (key, values = {}) =>
    Object.entries(values).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, () => String(value)),
      m.labels?.[key] ?? TEXTS[key],
    );
  const act = (name: string, input: Record<string, unknown> = {}) => {
    setFailed("");
    runOn(client, surfaceId, name, input as never);
  };
  const versions = m.versions ?? [];
  const [name, setName] = useViewState(surfaceId, "name", "");
  const [naming, setNaming] = useState<string>();
  const [restoring, setRestoring] = useState<Version>();
  /** The first version of a comparison, while the second is chosen. */
  const [first, setFirst] = useState<Version>();
  const [failed, setFailed] = useState("");
  /** Runs a command that reads: a member who may only read runs no action of the view. */
  const read = (id: string, input: Record<string, unknown>) => {
    setFailed("");
    page?.run(id, input).catch((e: Error) => setFailed(e.message));
  };
  // the document changed (the runtime marks the view stale), or the view came back without its
  // data (the runtime started again): read it, as this member
  const { uri, stale } = m;
  // edits of the document its file does not hold yet: it is saved before a version of it, or
  // another one in its place
  const unsaved = useUnsaved(uri ?? "");
  // those of a closed document nobody can save until it is opened again
  const closed = useUnsavedLeft(uri ?? "");
  const onFile = (then: () => void) => {
    if (!unsaved || !uri) return then();
    unsavedEdits.save(uri).then(
      (saved) => (saved ? then() : setFailed(t(closed ? "view.closed" : "view.saveFirst"))),
      (e: Error) => setFailed(e.message),
    );
  };
  const filled = typeof m.error === "string";
  useEffect(() => {
    if (uri && (stale || !filled)) read(RefreshVersions.id, { uri });
  }, [uri, stale, filled]);

  /** Two versions side by side, the older one first; one with the document as it is now. */
  const compare = (a: Version, b?: Version) => {
    const [from, to] = b && b.number < a.number ? [b, a] : [a, b];
    const show = () =>
      read(ShowBeside.id, { uri, from: from.id, ...(to ? { to: to.id } : {}), page: PAGE });
    setFirst(undefined);
    setFailed("");
    // the document as it is now is what is in its editor: the comparison reads the file
    if (to) show();
    else onFile(show);
  };
  const chosen = (v: Version) => {
    if (!first) compare(v);
    else if (first.id === v.id) setFirst(undefined);
    else compare(first, v);
  };
  const error = failed || m.error;
  // the member's data comes after the view
  if (!filled && !failed) return null;
  const canSave = m.writable && !m.unreadable && (unsaved || m.changed || !versions.length);

  return (
    <div className="flex flex-col gap-3 p-3 text-sm">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <p role="status" className="text-muted-foreground">
        {first
          ? t("versions.pick", { name: titleOf(first, t) })
          : m.copied
            ? t("view.copied", { name: m.copied })
            : m.unreadable
              ? t("view.unreadable")
              : !versions.length
                ? t("view.empty")
                : unsaved
                  ? t(closed ? "view.closed" : "view.unsaved")
                  : t(m.changed ? "view.changed" : "view.same")}
      </p>
      {first ? (
        <Button size="sm" variant="ghost" onClick={() => setFirst(undefined)}>
          {t("versions.cancel")}
        </Button>
      ) : closed && uri ? (
        <Button size="sm" variant="outline" onClick={() => void openFile(uri)}>
          {t("view.open")}
        </Button>
      ) : canSave ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onFile(() => {
              act("save", { name });
              setName("");
            });
          }}
        >
          <Input
            className="h-8"
            aria-label={t("versions.placeholder")}
            placeholder={t("versions.placeholder")}
            maxLength={MAX_NAME}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" size="sm">
            {t("versions.save")}
          </Button>
        </form>
      ) : null}

      <ul className="-mx-2 flex flex-col">
        {versions.map((v, i) =>
          naming === v.id ? (
            <li key={v.id} className="px-2 py-1.5">
              <NameField
                t={t}
                name={v.name ?? ""}
                onDone={(given) => {
                  if (given !== undefined) act("name", { id: v.id, name: given });
                  setNaming(undefined);
                }}
              />
            </li>
          ) : (
            <li
              key={v.id}
              className={cn(
                "group flex items-center rounded-md pe-1 hover:bg-accent",
                first?.id === v.id && "bg-accent",
              )}
            >
              <button
                type="button"
                className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                title={m.comparable && !first ? t("versions.compare") : undefined}
                disabled={!m.comparable}
                onClick={() => chosen(v)}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="truncate">{titleOf(v, t)}</span>
                  {v.name ? (
                    <BookmarkIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                  ) : null}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {[
                    v.name ? t("versions.number", { n: v.number }) : undefined,
                    when(v.at),
                    // (the runtime's own work names nobody)
                    v.author === "auto" ? undefined : v.author,
                    originOf(v, t),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`${t("versions.more")}: ${titleOf(v, t)}`}
                    className="text-muted-foreground"
                  >
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {m.comparable ? (
                    <>
                      <DropdownMenuItem onSelect={() => compare(v)}>
                        {t("versions.compare")}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!versions[i + 1]}
                        onSelect={() => compare(v, versions[i + 1])}
                      >
                        {t("versions.previous")}
                      </DropdownMenuItem>
                      <DropdownMenuItem disabled={versions.length < 2} onSelect={() => setFirst(v)}>
                        {t("versions.with")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  ) : null}
                  {m.writable ? (
                    <DropdownMenuItem onSelect={() => setNaming(v.id)}>
                      {t("versions.name")}
                    </DropdownMenuItem>
                  ) : null}
                  {m.writable ? (
                    <DropdownMenuItem onSelect={() => act("copy", { id: v.id })}>
                      {t("versions.copy")}
                    </DropdownMenuItem>
                  ) : null}
                  <DropdownMenuItem
                    onSelect={() => {
                      setFailed("");
                      download(m.uri ?? "", v.id).catch((e: Error) => setFailed(e.message));
                    }}
                  >
                    {t("versions.download")}
                  </DropdownMenuItem>
                  {m.writable && !m.unreadable ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => setRestoring(v)}>
                        {t("versions.restore")}
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          ),
        )}
      </ul>

      <AlertDialog
        open={restoring !== undefined}
        onOpenChange={(open) => !open && setRestoring(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {restoring ? t("versions.restore.title", { name: titleOf(restoring, t) }) : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("versions.restore.text")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction
              onClick={() => {
                if (restoring) onFile(() => act("restore", { id: restoring.id }));
                setRestoring(undefined);
              }}
            >
              {t("versions.restore.run")}
            </AlertDialogAction>
            <AlertDialogCancel>{t("versions.cancel")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** A version's name, typed in its place in the list: Enter or leaving it keeps it, Escape not. */
function NameField(p: { t: Translate; name: string; onDone(name?: string): void }) {
  const [name, setName] = useState(p.name);
  const keep = () => p.onDone(name.trim() === p.name ? undefined : name.trim());
  return (
    <>
      <Input
        // the menu's own item was the last thing focused: the field takes over once it is closed
        ref={(field) => {
          if (field) setTimeout(() => field.focus());
        }}
        className="h-8"
        aria-label={p.t("versions.name.label")}
        placeholder={p.t("versions.name.label")}
        maxLength={MAX_NAME}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") keep();
          if (e.key === "Escape") p.onDone();
        }}
      />
      <p className="pt-1 text-xs text-muted-foreground">{p.t("versions.name.hint")}</p>
    </>
  );
}

export function activate(renderer: ClientRenderer): void {
  // the tab (its title, already in the interface language, and its icon) comes with the view
  // type: no surface to register
  renderer.component?.(VERSIONS_PANEL, DocVersionsPanel);
}

export function start(context: ClientContext): void {
  page = context;
}
