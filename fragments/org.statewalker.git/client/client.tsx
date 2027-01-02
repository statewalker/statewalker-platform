// The git fragment's client half (statewalker/statewalker-root#858, platform#806): the view of a
// project's repository, one component of webrun-views-react's tree drawn with the shadcn kit. One
// column that fits a side panel and a phone: the branch and how it stands to its remote, the
// message and the changes to commit, then the history, the remotes and the checkpoints. It draws
// the view's whole data model (filled as the member) and runs the view's actions; its texts are
// the view's `labels`, in the interface language.

import { shownPath } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import {
  PAGE,
  runOn,
  useModel,
  usePanelTools,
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
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Icon,
  Input,
  Label,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Toggle,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  Fragment,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Branches,
  type Checkpoint,
  type CommitFile,
  type CommitInfo,
  GIT_PANEL,
  type Remote,
  type Status,
  type StatusEntry,
} from "../src/api.js";
import type { TextKey } from "../src/texts.js";
import { type Can, type Does, toolsOf } from "./tools.js";

interface Model {
  labels?: Record<string, string>;
  project?: string;
  /** Opened for no project: it follows the one its member works in (`current`), or stays on one. */
  follows?: boolean;
  current?: string;
  pinned?: string;
  projects?: string[];
  repository?: boolean;
  status?: Status | null;
  commits?: CommitInfo[];
  /** The commits the remote has more, as last fetched. */
  incoming?: CommitInfo[];
  /** The path whose history alone is listed. */
  path?: string;
  /** How many commits are listed at most, and whether there may be more. */
  max?: number;
  more?: boolean;
  /** The versions open as folders, by their commits' ids. */
  versions?: { uri: string; name: string; id: string }[];
  /** The commit whose files are listed, and they. */
  commit?: string;
  files?: CommitFile[];
  branches?: Branches;
  remotes?: Remote[];
  checkpoints?: Checkpoint[];
  selected?: string;
  diff?: string;
  /** The files of the new folder that is selected; `more`: there are others. */
  inside?: { files: string[]; more: boolean } | null;
  /** A comparison can be opened. */
  comparable?: boolean;
  error?: string;
  /** The change stream's batch that last touched the project: the panel reads it again. */
  stale?: number;
}

type Text = (key: TextKey, english: string, params?: Record<string, string | number>) => string;
type Act = (name: string, input?: Record<string, unknown>) => Promise<unknown>;

const short = (id: string) => id.slice(0, 7);
const when = (at: number) =>
  new Date(at).toLocaleString(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** The colour of git's letters, as the explorer has them. */
const COLOURS: Record<string, string> = {
  A: "text-green-700 dark:text-green-400",
  U: "text-green-700 dark:text-green-400",
  M: "text-amber-700 dark:text-amber-400",
  R: "text-amber-700 dark:text-amber-400",
  D: "text-red-700 dark:text-red-400",
  C: "text-red-700 dark:text-red-400",
};

/** The entries as they are committed: conflicts, what is staged, and the rest. A file changed
 * again after it was staged is in both of the last. */
function grouped(entries: readonly StatusEntry[]) {
  const conflicts = entries.filter((e) => e.state === "conflicting");
  const others = entries.filter((e) => e.state !== "conflicting");
  return {
    conflicts,
    staged: others.filter((e) => e.staged),
    changes: others.filter((e) => e.unstaged || !e.staged),
  };
}

/** What the remote's buttons talk to: the branch's own remote, else the usual one. */
function remoteOf({ status, remotes }: Model): string | undefined {
  const names = remotes?.map((r) => r.name) ?? [];
  const followed = names.find((n) => status?.upstream?.name.startsWith(`${n}/`));
  return followed ?? (names.includes("origin") ? "origin" : names[0]);
}

function IconButton({
  icon,
  label,
  onClick,
  ...props
}: { icon: string; label: string; onClick(): void } & Pick<
  React.ComponentProps<typeof Button>,
  "disabled" | "className"
>) {
  return (
    <Button
      {...props}
      size="icon-xs"
      variant="ghost"
      aria-label={label}
      title={label}
      className={cn("shrink-0 pointer-coarse:size-9", props.className)}
      onClick={onClick}
    >
      <Icon name={icon} plain />
    </Button>
  );
}

/** A part of the panel: its title folds it, `actions` are for all of it. */
function Section({
  title,
  count,
  actions,
  open,
  onOpen,
  children,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  open: boolean;
  onOpen(open: boolean): void;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpen} asChild>
      <section aria-label={title}>
        <div className="flex min-h-8 items-center gap-1 border-b">
          <CollapsibleTrigger className="flex min-h-8 min-w-0 flex-1 items-center gap-1 rounded-sm text-start font-medium text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Icon
              name="chevron-right"
              plain
              className={cn("size-4 transition-transform", open ? "rotate-90" : "rtl:rotate-180")}
            />
            <span className="truncate">{title}</span>
            {count ? <Badge variant="secondary">{count}</Badge> : null}
          </CollapsibleTrigger>
          {actions}
        </div>
        <CollapsibleContent className="py-1">{children}</CollapsibleContent>
      </section>
    </Collapsible>
  );
}

/** A file: its name, its folder, git's letter; opening it shows what changed. */
function FileRow({
  path,
  from,
  letter,
  word,
  selected,
  expanded,
  onOpen,
  children,
}: {
  path: string;
  from?: string;
  letter: string;
  word?: string;
  selected?: boolean;
  /** Of a folder that unfolds: whether it is. */
  expanded?: boolean;
  onOpen(): void;
  children?: ReactNode;
}) {
  const folder = path.endsWith("/");
  const parts = (folder ? path.slice(0, -1) : path).split("/");
  const name = `${parts.pop()}${folder ? "/" : ""}`;
  return (
    <li
      className={cn(
        "flex items-center gap-1 rounded-sm ps-1 hover:bg-accent/50",
        selected && "bg-accent",
      )}
    >
      <button
        type="button"
        title={from ? `${from} → ${path}` : path}
        className="flex min-h-7 min-w-0 flex-1 items-center gap-2 rounded-sm pointer-coarse:min-h-10 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-expanded={expanded}
        onClick={onOpen}
      >
        {expanded === undefined ? null : (
          <Icon name={expanded ? "chevron-down" : "chevron-right"} plain />
        )}
        <span className={cn("max-w-full shrink-0 truncate", COLOURS[letter])}>{name}</span>
        <span className="min-w-0 truncate text-muted-foreground text-xs">{parts.join("/")}</span>
      </button>
      {children}
      <span
        role="img"
        aria-label={word ?? letter}
        title={word}
        className={cn("w-4 shrink-0 text-center font-medium font-mono text-xs", COLOURS[letter])}
      >
        {letter}
      </span>
    </li>
  );
}

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="py-1 text-muted-foreground text-sm">{children}</p>
);

/** The branches: a press switches to one; each can be merged into the current one or deleted. */
/** Whether git takes `name` for a branch (git-check-ref-format). */
const isBranchName = (name: string) =>
  !/[\s~^:?*[\\]|\.\.|@\{|\/\/|\/\.|^[./-]|[./]$|\.lock(\/|$)|^@$/.test(name);

function BranchDialog({
  m,
  t,
  act,
  open,
  onOpen,
}: {
  m: Model;
  t: Text;
  act: Act;
  open: boolean;
  onOpen(open: boolean): void;
}) {
  const [name, setName] = useState("");
  const { current = "", branches = [], remote = [] } = m.branches ?? {};
  const doing = (action: string, input: Record<string, unknown>) => {
    onOpen(false);
    act(action, input);
  };
  // a name of several words is one with dashes
  const made = name.trim().replace(/\s+/g, "-");
  const problem = !made
    ? ""
    : branches.includes(made)
      ? t("branches.exists", "{name} exists already: choose it below.", { name: made })
      : isBranchName(made)
        ? ""
        : t(
            "branches.wrong",
            "A branch's name can't have ~ ^ : ? * [ \\ or two dots, nor end in a dot or a slash.",
          );
  const told =
    problem ||
    (made !== name.trim() ? t("branches.becomes", "It will be named {name}.", { name: made }) : "");
  const about = useId();
  const known = name.trim().toLowerCase();
  const matches = (b: string) => b.toLowerCase().includes(known);
  const row = (b: string, at: ReactNode) => (
    <li key={b} className="flex items-center gap-1">
      <Button
        variant="ghost"
        className="min-w-0 flex-1 justify-start"
        disabled={b === current}
        aria-label={t("branches.switch", "Switch to {name}", { name: b })}
        onClick={() => doing("switch", { name: b })}
      >
        <Icon name={b === current ? "check" : "git-branch"} plain />
        <span className="truncate">{b}</span>
        {b === current ? <Badge>{t("branches.current", "current")}</Badge> : null}
      </Button>
      {at}
    </li>
  );
  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("branches.tab", "Branches")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!made || problem) return;
            doing("branch", { name: made });
            setName("");
          }}
        >
          <Input
            aria-label={t("branches.new", "New branch")}
            placeholder={t("branches.new", "New branch")}
            aria-invalid={!!problem}
            aria-describedby={told ? about : undefined}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={!made || !!problem}>
            {t("branches.create", "Create")}
          </Button>
        </form>
        {told ? (
          <p
            id={about}
            role="status"
            className={problem ? "text-destructive text-sm" : "text-muted-foreground text-sm"}
          >
            {told}
          </p>
        ) : null}
        <ScrollArea className="max-h-[50vh]">
          <ul className="flex flex-col">
            {branches.filter(matches).map((b) =>
              row(
                b,
                b === current ? null : (
                  <>
                    {current ? (
                      <Button
                        size="sm"
                        variant="outline"
                        title={t("branches.merge", "Merge {name} into {current}", {
                          name: b,
                          current,
                        })}
                        aria-label={t("branches.merge", "Merge {name} into {current}", {
                          name: b,
                          current,
                        })}
                        disabled={!!m.status?.merging}
                        onClick={() => doing("merge", { name: b })}
                      >
                        <Icon name="git-merge" plain />
                        {t("branches.mergeShort", "Merge")}
                      </Button>
                    ) : null}
                    <IconButton
                      icon="trash-2"
                      label={t("branches.delete", "Delete {name}", { name: b })}
                      onClick={() => doing("deleteBranch", { name: b })}
                    />
                  </>
                ),
              ),
            )}
          </ul>
          {remote.some(matches) ? (
            <>
              <h3 className="mt-2 px-1 text-muted-foreground text-xs">
                {t("branches.remote", "On the remote")}
              </h3>
              <ul className="flex flex-col">{remote.filter(matches).map((b) => row(b, null))}</ul>
            </>
          ) : null}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}

/** A folder that is no repository yet: make one of it, or bring one. */
function NoRepository({ t, act, onClone }: { t: Text; act: Act; onClone(): void }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm">{t("view.norepo", "This project is no repository yet.")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => act("init")}>
          {t("view.init", "Make it a repository")}
        </Button>
        <Button size="sm" variant="outline" onClick={onClone}>
          {t("view.cloneOpen", "Clone a repository…")}
        </Button>
      </div>
    </div>
  );
}

/** The folder a repository goes to unless another is typed: one of its name, in the project shown
 * or, when that is a repository itself, beside it. */
function folderFor(url: string, m: Model): string {
  const name = /([^/:]+?)(?:\.git)?\/*$/.exec(url.trim())?.[1] ?? "";
  const at = shownPath(m.project ?? "")
    .split("/")
    .filter(Boolean);
  if (m.repository && at.length > 1) at.pop();
  return `/${[...at, name].join("/")}`;
}

/** Asks for a repository's address and the folder to bring it into. */
function CloneDialog({
  m,
  t,
  act,
  open,
  onOpen,
}: {
  m: Model;
  t: Text;
  act: Act;
  open: boolean;
  onOpen(open: boolean): void;
}) {
  const [url, setUrl] = useState("");
  const [folder, setFolder] = useState<string | undefined>();
  const into = folder ?? folderFor(url, m);
  const ready = !!url.trim() && !!into.trim();
  return (
    <Dialog open={open} onOpenChange={onOpen}>
      <DialogContent aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{t("view.cloneTitle", "Clone a repository")}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ready) return;
            onOpen(false);
            act("clone", { url: url.trim(), into: into.trim() });
            setUrl("");
            setFolder(undefined);
          }}
        >
          <Label className="flex flex-col items-start gap-1">
            {t("view.cloneUrl", "Repository address (https://…)")}
            <Input value={url} onChange={(e) => setUrl(e.target.value)} />
          </Label>
          <Label className="flex flex-col items-start gap-1">
            {t("view.cloneInto", "Folder")}
            <Input value={into} onChange={(e) => setFolder(e.target.value)} />
          </Label>
          <Button type="submit" className="self-end" disabled={!ready}>
            {t("view.clone", "Clone")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RemoteForm({ t, act, address }: { t: Text; act: Act; address: Ref<HTMLInputElement> }) {
  const [name, setName] = useState("origin");
  const [url, setUrl] = useState("");
  return (
    <form
      className="flex flex-wrap gap-2 py-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim() || !url.trim()) return;
        act("addRemote", { name: name.trim(), url: url.trim() });
        setUrl("");
      }}
    >
      <Input
        className="w-24"
        aria-label={t("remotes.name", "Name")}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Input
        ref={address}
        className="min-w-40 flex-1"
        aria-label={t("remotes.url", "Address")}
        placeholder="https://…"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <Button type="submit" variant="outline" disabled={!name.trim() || !url.trim()}>
        {t("remotes.add", "Add")}
      </Button>
    </form>
  );
}

/** The repository's state in a line: what is not committed, and how the branch stands to its
 * remote's. */
function summaryOf(m: Model, remote: string | undefined, t: Text): string {
  const { status } = m;
  if (!status) return "";
  const { conflicts, staged, changes } = grouped(status.entries);
  const { upstream } = status;
  const files = [
    conflicts.length && t("summary.conflicts", "{count} in conflict", { count: conflicts.length }),
    staged.length && t("summary.staged", "{count} staged", { count: staged.length }),
    changes.length && t("summary.changes", "{count} changed", { count: changes.length }),
  ].filter(Boolean);
  const { ahead = 0, behind = 0, name = "" } = upstream ?? {};
  const there = !remote
    ? t("summary.local", "no remote repository")
    : !upstream || upstream.gone
      ? t("summary.unpublished", "not published yet")
      : ahead || behind
        ? t("summary.apart", "{ahead} to push, {behind} to pull", { ahead, behind })
        : t("summary.in-step", "in step with {remote}", { remote: name });
  return [
    files.length ? files.join(", ") : t("summary.clean", "Nothing to commit"),
    status.head ? there : t("summary.empty", "no commit yet"),
  ].join(" · ");
}

/** A commit of the history: its message, who made it and when, the branches at it. */
function CommitRow({
  c,
  names,
  current,
  apart,
  open,
  onOpen,
}: {
  c: CommitInfo;
  names: readonly string[];
  current?: string;
  /** It is on one side only: an arrow, and what it says. */
  apart?: readonly [arrow: string, text: string];
  open: boolean;
  onOpen(): void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      title={c.message.trim()}
      className="flex w-full min-w-0 items-start gap-2 rounded-sm px-1 py-1 text-start outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
      onClick={onOpen}
    >
      <Icon name="git-commit" plain className="mt-0.5 size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm">{c.message.split("\n")[0]}</span>
        {names.length ? (
          <span className="flex flex-wrap gap-1 py-0.5">
            {names.map((name) => (
              <Badge
                key={name}
                variant={name === current ? "default" : "secondary"}
                className="max-w-full"
              >
                <span className="truncate">{name}</span>
              </Badge>
            ))}
          </span>
        ) : null}
        <span className="truncate text-muted-foreground text-xs">
          <span className="font-mono">{short(c.id)}</span> · {c.author} · {when(c.at)}
        </span>
      </span>
      {apart ? (
        <Badge variant="outline" title={apart[1]}>
          {apart[0]}
        </Badge>
      ) : null}
    </button>
  );
}

/** A question asked before something goes. */
interface Asking {
  title: string;
  text: string;
  ok: string;
  run(): void;
}

export function GitPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t: Text = (key, english, params = {}) =>
    (l[key] ?? english).replace(/\{(\w+)\}/g, (all, name) => String(params[name] ?? all));
  const [busy, setBusy] = useState(0);
  const act: Act = async (name, input = {}) => {
    setBusy((n) => n + 1);
    try {
      return await client.run(surfaceId, { name, context: { project: m.project, ...input } });
    } finally {
      setBusy((n) => n - 1);
    }
  };
  const [message, setMessage] = useViewState(surfaceId, "message", "");
  const [amend, setAmend] = useViewState(surfaceId, "amend", false);
  const [folded, setFolded] = useViewState<Record<string, boolean>>(surfaceId, "folded", {
    remotes: true,
    checkpoints: true,
  });
  const [branching, setBranching] = useState(false);
  const [asking, setAsking] = useState<Asking | undefined>();
  const section = (id: string) => ({
    open: !folded[id],
    onOpen: (open: boolean) => setFolded({ ...folded, [id]: !open }),
  });
  // the project's files changed (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "refresh", { auto: true });
  }, [m.stale, client, surfaceId]);
  // told of the project worked in, or shown again with none read yet: read as this member
  const follows = m.follows === true && !m.pinned;
  const unread = !!m.follows && !m.projects;
  useEffect(() => {
    if (unread || (follows && m.current)) runOn(client, surfaceId, "follow", {});
  }, [unread, follows, m.current, client, surfaceId]);

  const { status } = m;
  const { conflicts, staged, changes } = grouped(status?.entries ?? []);
  const remote = remoteOf(m);
  const upstream = status?.upstream && !status.upstream.gone ? status.upstream : undefined;
  const last = m.commits?.[0];
  const merging = status?.merging;
  const nothing = !staged.length && !changes.length && !merging && !amend;
  const written = message.trim();
  const committable =
    !conflicts.length && !nothing && !!(written || merging || (amend && last)) && !busy;
  const commit = async () => {
    if (!committable) return;
    const text = written || (merging ? `Merge branch '${merging}'` : (last?.message ?? ""));
    committing.current = status?.head ?? "";
    await act("commit", {
      message: text,
      // (a merge takes what was resolved, never the other changes)
      ...(staged.length || merging ? { staged: true } : {}),
      ...(amend ? { amend: true } : {}),
    });
  };
  // the message goes once its commit is made: a refused one keeps it
  const committing = useRef<string | undefined>(undefined);
  const head = status?.head;
  useEffect(() => {
    if (committing.current === undefined || !head || head === committing.current) return;
    committing.current = undefined;
    setMessage("");
    setAmend(false);
  }, [head, setMessage, setAmend]);
  const paths = (entries: readonly StatusEntry[]) => entries.map((e) => e.path);
  const open = (e: StatusEntry) =>
    m.comparable && !e.path.endsWith("/")
      ? act("compare", { path: e.path, page: PAGE })
      : act("show", { show: { selected: m.selected === e.path ? "" : e.path } });
  const discard = (its: readonly StatusEntry[]) => act("discard", { paths: paths(its) });
  const row = (e: StatusEntry, letter: string, actions: ReactNode) => {
    const word = t(`state.${e.state}` as TextKey, e.state);
    const folder = e.state === "untracked" && e.path.endsWith("/");
    const unfolded = folder && m.selected === e.path && m.inside;
    return (
      <Fragment key={e.path}>
        <FileRow
          path={e.path}
          letter={letter}
          word={word}
          selected={m.selected === e.path}
          {...(folder ? { expanded: !!unfolded } : {})}
          onOpen={() => open(e)}
        >
          {actions}
        </FileRow>
        {unfolded ? (
          <li className="ps-4">
            <ul aria-label={e.path}>
              {unfolded.files.map((path) => (
                <FileRow
                  key={path}
                  path={path}
                  letter={letter}
                  word={word}
                  onOpen={() => act("edit", { path })}
                />
              ))}
              {unfolded.more ? <li className="ps-1 text-muted-foreground text-sm">…</li> : null}
            </ul>
          </li>
        ) : null}
      </Fragment>
    );
  };

  const messageField = useRef<HTMLTextAreaElement>(null);
  const [cloning, setCloning] = useState(false);
  const remoteAddress = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(0);
  const addRemote = () => {
    setFolded({ ...folded, remotes: false });
    setAdding((n) => n + 1);
  };
  // (once the section is open, its field is there)
  useEffect(() => {
    if (adding) remoteAddress.current?.focus();
  }, [adding]);

  // the page's tools, while this panel is in front
  const does = useRef<(what: Does) => void>(() => {});
  does.current = (what) => {
    if (what === "commit") return committable ? void commit() : messageField.current?.focus();
    if (what === "clone") return setCloning(true);
    if (what === "branches") return setBranching(true);
    if (what === "addRemote") return addRemote();
    if (what === "discard") return void discard(changes);
    if (what === "stage") return void act("stage", { paths: paths(changes) });
    if (what === "unstage") return void act("unstage", { paths: paths(staged) });
    const there = ["sync", "fetch", "pull", "push"].includes(what);
    act(what, there ? { remote } : {});
  };
  const can: Can = {
    repository: m.repository,
    commit: !conflicts.length && !nothing,
    staged: !!staged.length,
    changes: !!changes.length,
    merging: !!merging,
    remote: status?.branch && status.head ? remote : undefined,
    published: !!upstream,
    busy: busy > 0,
  };
  const known = JSON.stringify([can, l]);
  const tools = useMemo(() => {
    const [now, texts] = JSON.parse(known) as [Can, Record<string, string>];
    return toolsOf(
      now,
      (key, english) => texts[key] ?? english,
      (what) => does.current(what),
    );
  }, [known]);
  usePanelTools(surfaceId, tools);

  // the branches at a commit
  const at = (id: string) => (m.branches?.tips ?? []).filter((b) => b.id === id).map((b) => b.name);
  /** This version of the files as a folder beside the project's. */
  const versionRow = (id: string) => {
    const opened = m.versions?.find((v) => v.id === id);
    const text = opened?.name ?? t("history.openFolder", "Open as a folder");
    return (
      <div className="flex items-center gap-1 py-1">
        <Button
          size="sm"
          variant="outline"
          className="min-w-0 pointer-coarse:h-10"
          disabled={busy > 0}
          title={
            opened
              ? t("history.reveal", "Show {name} in the files", { name: opened.name })
              : t(
                  "history.openFolderHint",
                  "This version of the files, read-only, next to the project's folder",
                )
          }
          onClick={() => act("openVersion", { version: id })}
        >
          <Icon name={opened ? "folder-open" : "folder"} plain />
          <span className="truncate">{text}</span>
        </Button>
        {opened ? (
          <IconButton
            icon="x"
            label={t("history.close", "Close {name}", { name: opened.name })}
            onClick={() => act("closeVersion", { uri: opened.uri })}
          />
        ) : null}
      </div>
    );
  };
  const commitRow = (c: CommitInfo, apart?: readonly [string, string]) => (
    <li key={c.id}>
      <CommitRow
        c={c}
        names={at(c.id)}
        current={status?.branch}
        apart={apart}
        open={m.commit === c.id}
        onOpen={() => act("show", { show: { commit: m.commit === c.id ? "" : c.id } })}
      />
      {m.commit === c.id ? (
        <div className="ms-3 border-s ps-2">
          {versionRow(c.id)}
          <ul>
            {m.files?.map((f) => (
              <FileRow
                key={f.path}
                path={f.path}
                from={f.from}
                letter={f.change}
                onOpen={() =>
                  m.comparable
                    ? act("compare", { path: f.path, commit: c.id, page: PAGE })
                    : act("show", { show: { path: f.path } })
                }
              />
            ))}
          </ul>
        </div>
      ) : null}
    </li>
  );

  return (
    <div
      className="flex h-full min-w-0 flex-col gap-3 overflow-y-auto px-1 pb-3"
      aria-busy={busy > 0}
    >
      <div className="flex items-center gap-1">
        {(m.projects?.length ?? 0) > 1 ? (
          <Select value={m.project ?? ""} onValueChange={(name) => act("project", { name })}>
            <SelectTrigger className="min-w-0 flex-1" aria-label={t("view.project", "Project")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {m.projects?.map((p) => (
                <SelectItem key={p} value={p}>
                  {shownPath(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span className="min-w-0 flex-1 truncate font-medium">{shownPath(m.project ?? "")}</span>
        )}
        {m.follows && (m.projects?.length ?? 0) > 1 ? (
          <Toggle
            size="sm"
            variant="outline"
            aria-label={t("view.pin", "Stay on this project")}
            title={t("view.pin", "Stay on this project")}
            pressed={!!m.pinned}
            onPressedChange={(on) => act("pin", { on })}
          >
            <Icon name="pin" plain />
          </Toggle>
        ) : null}
        <IconButton
          icon="refresh-cw"
          label={t("view.refresh", "Refresh")}
          onClick={() => act("refresh")}
        />
      </div>

      {m.repository ? (
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="min-w-20 shrink"
            title={t("branches.tab", "Branches")}
            onClick={() => setBranching(true)}
          >
            <Icon name="git-branch" plain />
            <span className="truncate">
              {status?.branch ??
                (status?.head ? short(status.head) : t("view.detached", "detached"))}
            </span>
            <Icon name="chevron-down" plain />
          </Button>
          {remote && status?.branch && status.head ? (
            <Button
              size="sm"
              variant={upstream && !upstream.ahead && !upstream.behind ? "ghost" : "default"}
              disabled={busy > 0 || !!merging}
              title={
                !upstream
                  ? t("sync.publish", "Publish branch")
                  : upstream.ahead || upstream.behind
                    ? t("sync.apart", "{ahead} to push, {behind} to pull", {
                        ahead: upstream.ahead,
                        behind: upstream.behind,
                      })
                    : t("sync.in-step", "In step with {remote}", { remote: upstream.name })
              }
              onClick={() => act("sync", { remote })}
            >
              <Icon
                name={
                  !upstream ? "upload" : upstream.ahead || upstream.behind ? "refresh-cw" : "check"
                }
                plain
              />
              {upstream
                ? upstream.ahead || upstream.behind
                  ? [
                      t("sync.sync", "Sync"),
                      upstream.ahead ? `↑${upstream.ahead}` : "",
                      upstream.behind ? `↓${upstream.behind}` : "",
                    ]
                      .filter(Boolean)
                      .join(" ")
                  : upstream.name
                : t("sync.publish", "Publish branch")}
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                size="icon-xs"
                variant="ghost"
                className="ms-auto pointer-coarse:size-9"
                aria-label={t("view.more", "More actions")}
              >
                <Icon name="ellipsis" plain />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(
                [
                  ...(remote
                    ? [
                        ["fetch", "sync.fetch", "Fetch"],
                        ["pull", "sync.pull", "Pull"],
                        ["push", "sync.push", "Push"],
                      ]
                    : []),
                  ["exportBundle", "bundle.exportOpen", "Export as Bundle…"],
                  ["importBundle", "bundle.importOpen", "Import from Bundle…"],
                ] as [string, TextKey, string][]
              ).map(([action, key, english]) => (
                <DropdownMenuItem
                  key={action}
                  onSelect={() => act(action, remote ? { remote } : {})}
                >
                  {t(key, english)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : null}
      {m.repository ? (
        <div className="-mt-1 flex flex-wrap items-center gap-x-2 text-muted-foreground text-xs">
          <output aria-label={t("view.title", "Git")}>
            {busy ? t("sync.busy", "Working…") : summaryOf(m, remote, t)}
          </output>
          {remote ? null : (
            <Button size="xs" variant="link" className="h-auto px-0" onClick={addRemote}>
              {t("remotes.new", "Add a remote…")}
            </Button>
          )}
        </div>
      ) : null}

      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription className="break-words">{m.error}</AlertDescription>
        </Alert>
      ) : null}

      {m.repository === false ? (
        <NoRepository t={t} act={act} onClone={() => setCloning(true)} />
      ) : null}

      {merging ? (
        <Alert>
          <AlertDescription className="flex flex-col gap-2">
            <span className="font-medium">
              {t("merge.under-way", "Merging {branch}", { branch: merging })}
            </span>
            <span>
              {conflicts.length
                ? t(
                    "merge.left",
                    "Resolve the conflicts, mark each file as resolved in its menu, then commit.",
                  )
                : t("merge.ready", "Every conflict is resolved: commit to finish.")}
            </span>
            <Button size="sm" variant="outline" className="self-start" onClick={() => act("abort")}>
              {t("merge.abort", "Abort")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {m.repository ? (
        <>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              commit();
            }}
          >
            <Textarea
              ref={messageField}
              className="min-h-16"
              aria-label={t("changes.message", "Commit message")}
              placeholder={
                merging
                  ? `Merge branch '${merging}'`
                  : amend && last
                    ? last.message.trim()
                    : t("changes.message", "Commit message")
              }
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
                e.preventDefault();
                commit();
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" size="sm" disabled={!committable}>
                <Icon name="check" plain />
                {merging || amend || (!staged.length && !changes.length)
                  ? t("changes.commit", "Commit")
                  : staged.length
                    ? t("changes.commitStaged", "Commit staged")
                    : t("changes.commitAll", "Commit all")}
              </Button>
              {last && !merging ? (
                <Label className="flex items-center gap-2 font-normal text-sm pointer-coarse:min-h-11">
                  {/* (a native one: on touch screens every button of the kit is a finger wide) */}
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={amend}
                    onChange={(e) => setAmend(e.target.checked)}
                  />
                  {t("changes.amend", "Amend the last commit")}
                </Label>
              ) : null}
            </div>
          </form>

          {conflicts.length ? (
            <Section
              title={t("changes.conflicts", "Conflicts")}
              count={conflicts.length}
              {...section("conflicts")}
            >
              <ul>
                {conflicts.map((e) => (
                  <FileRow
                    key={e.path}
                    path={e.path}
                    letter="C"
                    word={t("state.conflicting", "conflict")}
                    onOpen={() => act("edit", { path: e.path })}
                  >
                    <ConflictActions t={t} act={act} path={e.path} />
                  </FileRow>
                ))}
              </ul>
            </Section>
          ) : null}

          {staged.length ? (
            <Section
              title={t("changes.staged", "Staged changes")}
              count={staged.length}
              {...section("staged")}
              actions={
                <IconButton
                  icon="minus"
                  label={t("changes.unstageAll", "Unstage all")}
                  onClick={() => act("unstage", { paths: paths(staged) })}
                />
              }
            >
              <ul>
                {staged.map((e) =>
                  row(
                    e,
                    e.staged ?? "M",
                    <IconButton
                      icon="minus"
                      label={t("changes.unstage", "Unstage")}
                      onClick={() => act("unstage", { paths: [e.path] })}
                    />,
                  ),
                )}
              </ul>
            </Section>
          ) : null}

          <Section
            title={t("changes.tab", "Changes")}
            count={changes.length}
            {...section("changes")}
            actions={
              changes.length ? (
                <>
                  <IconButton
                    icon="undo-2"
                    label={t("changes.discardAll", "Discard all changes")}
                    onClick={() => discard(changes)}
                  />
                  <IconButton
                    icon="plus"
                    label={t("changes.stageAll", "Stage all")}
                    onClick={() => act("stage", { paths: paths(changes) })}
                  />
                </>
              ) : null
            }
          >
            {changes.length ? (
              <ul>
                {changes.map((e) =>
                  row(
                    e,
                    e.state === "untracked" ? "U" : (e.unstaged ?? "M"),
                    <>
                      <IconButton
                        icon="undo-2"
                        label={t("changes.discard", "Discard changes")}
                        onClick={() => discard([e])}
                      />
                      <IconButton
                        icon="plus"
                        label={t("changes.stage", "Stage")}
                        onClick={() => act("stage", { paths: [e.path] })}
                      />
                    </>,
                  ),
                )}
              </ul>
            ) : (
              <Empty>{t("changes.clean", "Nothing to commit.")}</Empty>
            )}
            {m.selected && m.diff ? (
              <section
                aria-label={t("changes.diff", "Diff")}
                className="max-h-80 overflow-auto bg-muted/40 p-2 font-mono text-xs"
              >
                <pre>{m.diff}</pre>
              </section>
            ) : null}
          </Section>

          <Section title={t("history.tab", "History")} {...section("history")}>
            {m.path ? (
              <div className="flex items-center gap-1 text-sm">
                <span className="min-w-0 flex-1 truncate" title={m.path}>
                  {t("history.of", "Of {path}", { path: m.path })}
                </span>
                <IconButton
                  icon="x"
                  label={t("history.all", "Show the whole history")}
                  onClick={() => act("show", { show: { path: "" } })}
                />
              </div>
            ) : null}
            {m.commits?.length || m.incoming?.length ? (
              <ul>
                {m.incoming?.map((c) =>
                  commitRow(c, ["↓", t("history.incoming", "Not pulled yet")]),
                )}
                {m.commits?.map((c, i) =>
                  commitRow(
                    c,
                    !m.path && upstream && i < upstream.ahead
                      ? ["↑", t("history.unpushed", "Not pushed yet")]
                      : undefined,
                  ),
                )}
                {m.more ? (
                  <li>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy > 0}
                      onClick={() => act("show", { show: { max: (m.max ?? 100) * 4 } })}
                    >
                      {t("history.more", "Show more")}
                    </Button>
                  </li>
                ) : null}
              </ul>
            ) : (
              <Empty>{t("history.empty", "No commits yet.")}</Empty>
            )}
          </Section>

          <Section
            title={t("remotes.tab", "Remotes")}
            count={m.remotes?.length}
            {...section("remotes")}
          >
            {m.remotes?.length ? (
              <ul>
                {m.remotes.map((r) => (
                  <li key={r.name} className="flex items-center gap-2">
                    <span className="font-medium text-sm">{r.name}</span>
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-muted-foreground text-xs"
                      title={r.url}
                    >
                      {r.url}
                    </span>
                    <IconButton
                      icon="trash-2"
                      label={t("remotes.remove", "Remove {name}", { name: r.name })}
                      onClick={() => {
                        const title = t("remotes.remove", "Remove {name}", { name: r.name });
                        setAsking({
                          title,
                          text: t(
                            "remotes.confirm",
                            "Remove the remote {name}? Its commits already here stay.",
                            { name: r.name },
                          ),
                          ok: title,
                          run: () => act("removeRemote", { name: r.name }),
                        });
                      }}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>{t("remotes.empty", "No remotes.")}</Empty>
            )}
            <RemoteForm key={m.remotes?.length} t={t} act={act} address={remoteAddress} />
          </Section>
        </>
      ) : null}

      <Section
        title={t("checkpoints.tab", "Checkpoints")}
        count={m.checkpoints?.length}
        {...section("checkpoints")}
        actions={
          <IconButton
            icon="plus"
            label={t("checkpoints.take", "Take a checkpoint")}
            onClick={() => act("checkpoint")}
          />
        }
      >
        {m.checkpoints?.length ? (
          <ul>
            {m.checkpoints.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="flex min-w-0 flex-1 flex-col py-1">
                  <span className="truncate text-sm" title={c.message}>
                    {c.message}
                  </span>
                  <span className="text-muted-foreground text-xs">{when(c.at)}</span>
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setAsking({
                      title: t("checkpoints.restore", "Restore"),
                      text: t(
                        "checkpoints.confirm",
                        "Restore this checkpoint? The files go back as it holds them; a checkpoint of the present state is taken first.",
                      ),
                      ok: t("checkpoints.restore", "Restore"),
                      run: () => act("restoreCheckpoint", { id: c.id }),
                    })
                  }
                >
                  {t("checkpoints.restore", "Restore")}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>
            {t("checkpoints.empty", "No checkpoints yet: one is taken before each agent run.")}
          </Empty>
        )}
      </Section>

      <CloneDialog m={m} t={t} act={act} open={cloning} onOpen={setCloning} />
      <BranchDialog m={m} t={t} act={act} open={branching} onOpen={setBranching} />
      <AlertDialog open={!!asking} onOpenChange={(o) => !o && setAsking(undefined)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.title}</AlertDialogTitle>
            <AlertDialogDescription>{asking?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction
              onClick={() => {
                asking?.run();
                setAsking(undefined);
              }}
            >
              {asking?.ok}
            </AlertDialogAction>
            <AlertDialogCancel>{t("checkpoints.cancel", "Cancel")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** How one conflict ends: one side whole, or the file as it was edited. */
function ConflictActions({ t, act, path }: { t: Text; act: Act; path: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          className="pointer-coarse:size-9"
          aria-label={t("view.more", "More actions")}
        >
          <Icon name="ellipsis" plain />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => act("edit", { path })}>
          {t("changes.edit", "Open file")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => act("resolve", { paths: [path], side: "ours" })}>
          {t("merge.ours", "Keep ours")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => act("resolve", { paths: [path], side: "theirs" })}>
          {t("merge.theirs", "Keep theirs")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => act("stage", { paths: [path] })}>
          {t("merge.resolved", "Mark as resolved")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function activate(renderer: ClientRenderer): void {
  // the tab (its title, already in the interface language, and its icon) comes with the view
  // type: no surface to register
  renderer.component?.(GIT_PANEL, GitPanel);
}
