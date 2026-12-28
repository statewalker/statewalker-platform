// The git fragment's client half (statewalker/statewalker-root#858): the history view's panel,
// one component of webrun-views-react's tree drawn with the shadcn kit (@statewalker/core.ui.view-shadcn,
// nothing of its own). It draws the view's whole data model (a project's changes, history,
// branches, remotes and checkpoints, filled as the member) and runs the view's actions; its texts
// are the view's `labels`, in the interface language.

import { shownPath } from "@statewalker/core.sdk";
import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { PAGE, runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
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
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Icon,
  Input,
  ScrollArea,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
  Toggle,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import {
  type Branches,
  type Checkpoint,
  type CommitInfo,
  GIT_PANEL,
  type Remote,
  type Status,
} from "../src/api.js";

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
  branches?: Branches;
  remotes?: Remote[];
  checkpoints?: Checkpoint[];
  selected?: string;
  diff?: string;
  /** A comparison can be opened. */
  comparable?: boolean;
  error?: string;
  /** The change stream's batch that last touched the project: the panel reads it again. */
  stale?: number;
}

const short = (id: string) => id.slice(0, 7);
const when = (at: number) => new Date(at).toLocaleString();

export function GitPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string) => l[key] ?? english;
  const act = (name: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, name, { project: m.project, ...input } as never);
  const [message, setMessage] = useViewState(surfaceId, "message", "");
  const [branch, setBranch] = useViewState(surfaceId, "branch", "");
  const [restoring, setRestoring] = useState<string | undefined>();
  const entries = m.status?.entries ?? [];
  // the project's files changed (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "refresh", {});
  }, [m.stale, client, surfaceId]);
  // told of the project worked in, or shown again with none read yet: read as this member
  const follows = m.follows === true && !m.pinned;
  const unread = !!m.follows && !m.projects;
  useEffect(() => {
    if (unread || (follows && m.current)) runOn(client, surfaceId, "follow", {});
  }, [unread, follows, m.current, client, surfaceId]);

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        {(m.projects?.length ?? 0) > 1 ? (
          <Select value={m.project ?? ""} onValueChange={(name) => act("project", { name })}>
            <SelectTrigger className="w-48" aria-label={t("view.project", "Project")}>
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
          <span className="font-medium">{shownPath(m.project ?? "")}</span>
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
        {m.repository ? (
          <Badge variant="secondary">{m.status?.branch ?? t("view.detached", "detached")}</Badge>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => act("refresh")}>
          {t("view.refresh", "Refresh")}
        </Button>
      </div>

      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}

      {m.repository === false ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("view.norepo", "This project is no repository yet.")}</CardTitle>
          </CardHeader>
          <CardContent>
            <Button onClick={() => act("init")}>{t("view.init", "Make it a repository")}</Button>
          </CardContent>
        </Card>
      ) : null}

      <Tabs
        // another project may be a repository where the last was none: its changes come first
        key={String(m.repository)}
        defaultValue={m.repository === false ? "checkpoints" : "changes"}
        className="min-h-0 flex-1"
      >
        <TabsList>
          {m.repository ? (
            <>
              <TabsTrigger value="changes">{t("changes.tab", "Changes")}</TabsTrigger>
              <TabsTrigger value="history">{t("history.tab", "History")}</TabsTrigger>
              <TabsTrigger value="branches">{t("branches.tab", "Branches")}</TabsTrigger>
              <TabsTrigger value="remotes">{t("remotes.tab", "Remotes")}</TabsTrigger>
            </>
          ) : null}
          <TabsTrigger value="checkpoints">{t("checkpoints.tab", "Checkpoints")}</TabsTrigger>
        </TabsList>

        <TabsContent value="changes" className="flex flex-col gap-3">
          {entries.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("changes.path", "Path")}</TableHead>
                  <TableHead>{t("changes.state", "State")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((e) => (
                  <TableRow
                    key={e.path}
                    data-state={m.selected === e.path ? "selected" : undefined}
                    onClick={() => act("select", { path: e.path })}
                  >
                    <TableCell className="font-mono">{e.path}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{t(`state.${e.state}`, e.state)}</Badge>
                    </TableCell>
                    <TableCell className="text-end">
                      {e.state === "modified" || e.state === "missing" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            act("restore", { path: e.path });
                          }}
                        >
                          {t("changes.restore", "Restore")}
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t("changes.clean", "Nothing to commit.")}
            </p>
          )}
          {m.selected && m.comparable ? (
            <Button
              className="self-start"
              size="sm"
              variant="secondary"
              onClick={() => act("compare", { path: m.selected, page: PAGE })}
            >
              {t("changes.compare", "Compare side by side")}
            </Button>
          ) : null}
          {m.selected ? (
            <ScrollArea className="h-64 rounded-md border">
              <section aria-label={t("changes.diff", "Diff")}>
                <pre className="p-2 font-mono text-xs">{m.diff}</pre>
              </section>
            </ScrollArea>
          ) : entries.length ? (
            <p className="text-muted-foreground text-sm">
              {t("changes.nodiff", "Select a changed file to see its diff.")}
            </p>
          ) : null}
          <Textarea
            aria-label={t("changes.message", "Commit message")}
            placeholder={t("changes.message", "Commit message")}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <Button
            className="self-start"
            disabled={!message.trim() || !entries.length}
            onClick={() => {
              act("commit", { message });
              setMessage("");
            }}
          >
            {t("changes.commit", "Commit")}
          </Button>
        </TabsContent>

        <TabsContent value="history">
          {m.commits?.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("history.commit", "Commit")}</TableHead>
                  <TableHead>{t("history.message", "Message")}</TableHead>
                  <TableHead>{t("history.author", "Author")}</TableHead>
                  <TableHead>{t("history.date", "Date")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {m.commits.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono">{short(c.id)}</TableCell>
                    <TableCell>{c.message.split("\n")[0]}</TableCell>
                    <TableCell>{c.author}</TableCell>
                    <TableCell>{when(c.at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">{t("history.empty", "No commits yet.")}</p>
          )}
        </TabsContent>

        <TabsContent value="branches" className="flex flex-col gap-3">
          <ul className="flex flex-col gap-1">
            {m.branches?.branches.map((b) => (
              <li key={b} className="flex items-center gap-2">
                <span className="font-mono">{b}</span>
                {b === m.branches?.current ? (
                  <Badge>{t("branches.current", "current")}</Badge>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => act("switch", { name: b })}>
                    {t("branches.switch", "Switch")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Input
              aria-label={t("branches.new", "New branch")}
              placeholder={t("branches.new", "New branch")}
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
            />
            <Button
              disabled={!branch.trim()}
              onClick={() => {
                act("branch", { name: branch.trim() });
                setBranch("");
              }}
            >
              {t("branches.create", "Create")}
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="remotes">
          {m.remotes?.length ? (
            <ul className="flex flex-col gap-2">
              {m.remotes.map((r) => (
                <li key={r.name} className="flex items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  <span className="truncate font-mono text-muted-foreground text-xs">{r.url}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => act("pull", { remote: r.name })}
                  >
                    {t("remotes.pull", "Pull")}
                  </Button>
                  <Button size="sm" onClick={() => act("push", { remote: r.name })}>
                    {t("remotes.push", "Push")}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{t("remotes.empty", "No remotes.")}</p>
          )}
        </TabsContent>

        <TabsContent value="checkpoints" className="flex flex-col gap-3">
          <Button className="self-start" variant="outline" onClick={() => act("checkpoint")}>
            {t("checkpoints.take", "Take a checkpoint")}
          </Button>
          {m.checkpoints?.length ? (
            <Table>
              <TableBody>
                {m.checkpoints.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell>{c.message}</TableCell>
                    <TableCell>{when(c.at)}</TableCell>
                    <TableCell className="text-end">
                      <Button size="sm" variant="ghost" onClick={() => setRestoring(c.id)}>
                        {t("checkpoints.restore", "Restore")}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-muted-foreground text-sm">
              {t("checkpoints.empty", "No checkpoints yet: one is taken before each agent run.")}
            </p>
          )}
        </TabsContent>
      </Tabs>

      <AlertDialog
        open={restoring !== undefined}
        onOpenChange={(o) => !o && setRestoring(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("checkpoints.restore", "Restore")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "checkpoints.confirm",
                "Restore this checkpoint? The files go back as it holds them; a checkpoint of the present state is taken first.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("checkpoints.cancel", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (restoring) act("restoreCheckpoint", { id: restoring });
                setRestoring(undefined);
              }}
            >
              {t("checkpoints.restore", "Restore")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  // the tab (its title, already in the interface language, and its icon) comes with the view
  // type: no surface to register
  renderer.component?.(GIT_PANEL, GitPanel);
}
