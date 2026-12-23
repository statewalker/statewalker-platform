// The versioned documents fragment's client half (statewalker/statewalker-root#863): the versions
// view's panel, one component of webrun-views-react's tree drawn with the shadcn kit
// (@statewalker/core.ui.view-shadcn, nothing of its own). It draws the view's whole data model (a
// document's versions, a comparison of two of them part by part and one part's diff, filled as the
// member) and runs the view's actions; its texts are the view's `labels`, in the interface
// language.

import type { ClientRenderer } from "@statewalker/core.sdk/client";
import { PAGE, runOn, useModel } from "@statewalker/core.shell.browser";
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
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { type PartChange, VERSIONS_PANEL, type Version } from "../src/api.js";

interface Model {
  labels?: Record<string, string>;
  uri?: string;
  name?: string;
  versions?: Version[];
  changed?: boolean;
  from?: string;
  to?: string;
  changes?: PartChange[];
  path?: string;
  diff?: string;
  /** A comparison can be opened. */
  comparable?: boolean;
  error?: string;
  /** The change stream's batch that last touched the document: the panel reads it again. */
  stale?: number;
}

/** "Now": the document as it is, in the To list. */
const NOW = "now";
const when = (at: number) => new Date(at).toLocaleString();
const size = (n?: number) => (n === undefined ? "" : `${n} B`);

export function DocVersionsPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string) => l[key] ?? english;
  const act = (name: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, name, input as never);
  const versions = m.versions ?? [];
  const [message, setMessage] = useState("");
  const [from, setFrom] = useState(m.from ?? "");
  const [to, setTo] = useState(m.to || NOW);
  const [restoring, setRestoring] = useState<Version | undefined>();
  const label = (v: Version) => `${t("versions.number", "Version")} ${v.number}`;
  // the document changed (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "refresh", {});
  }, [m.stale, client, surfaceId]);

  return (
    <div className="flex h-full flex-col gap-3 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{m.name}</span>
        <Badge variant="secondary">{versions.length}</Badge>
        <Button size="sm" variant="ghost" onClick={() => act("refresh")}>
          {t("view.refresh", "Refresh")}
        </Button>
      </div>

      {m.error ? (
        <Alert variant="destructive">
          <AlertDescription>{m.error}</AlertDescription>
        </Alert>
      ) : null}
      {m.changed ? (
        <Alert>
          <AlertDescription>
            {t("view.changed", "The document changed since its last version.")}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex gap-2">
        <Input
          aria-label={t("versions.placeholder", "What changed")}
          placeholder={t("versions.placeholder", "What changed")}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <Button
          onClick={() => {
            act("save", { message });
            setMessage("");
          }}
        >
          {t("versions.save", "Save a version")}
        </Button>
      </div>

      <ScrollArea className="max-h-72">
        {versions.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("versions.number", "Version")}</TableHead>
                <TableHead>{t("versions.message", "Message")}</TableHead>
                <TableHead>{t("versions.author", "Author")}</TableHead>
                <TableHead>{t("versions.date", "Date")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {versions.map((v) => (
                <TableRow key={v.id}>
                  <TableCell>{v.number}</TableCell>
                  <TableCell>{v.message}</TableCell>
                  <TableCell>{v.author}</TableCell>
                  <TableCell>{when(v.at)}</TableCell>
                  <TableCell className="flex justify-end gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => act("reconstruct", { id: v.id })}
                    >
                      {t("versions.reconstruct", "Reconstruct")}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRestoring(v)}>
                      {t("versions.restore", "Restore")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-muted-foreground text-sm">{t("versions.empty", "No versions yet.")}</p>
        )}
      </ScrollArea>

      {versions.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select value={from} onValueChange={setFrom}>
            <SelectTrigger className="w-40" aria-label={t("versions.compare", "Compare")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {label(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={to} onValueChange={setTo}>
            <SelectTrigger className="w-40" aria-label={t("versions.now", "Now")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOW}>{t("versions.now", "Now")}</SelectItem>
              {versions.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  {label(v)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="secondary"
            disabled={!from}
            onClick={() => act("compare", { from, to: to === NOW ? "" : to })}
          >
            {t("versions.compare", "Compare")}
          </Button>
          {m.comparable ? (
            <Button
              variant="secondary"
              disabled={!from}
              onClick={() => act("beside", { from, to: to === NOW ? "" : to, page: PAGE })}
            >
              {t("versions.beside", "Side by side")}
            </Button>
          ) : null}
        </div>
      ) : null}

      {m.from ? (
        <div className="grid min-h-0 flex-1 grid-cols-2 gap-3">
          <ScrollArea>
            {m.changes?.length ? (
              <Table aria-label={t("compare.title", "Changes")}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("compare.part", "Part")}</TableHead>
                    <TableHead>{t("compare.change", "Change")}</TableHead>
                    <TableHead>{t("compare.size", "Size")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.changes.map((c) => (
                    <TableRow
                      key={c.path}
                      data-state={c.path === m.path ? "selected" : undefined}
                      onClick={() => act("part", { path: c.path })}
                    >
                      <TableCell className="font-mono text-xs">{c.path}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{t(`change.${c.change}`, c.change)}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {size(c.before)} → {size(c.after)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-muted-foreground text-sm">
                {t("compare.none", "No part differs.")}
              </p>
            )}
          </ScrollArea>
          <ScrollArea>
            {m.diff ? (
              <section aria-label={t("compare.diff", "Diff")}>
                <pre className="font-mono text-xs">{m.diff}</pre>
              </section>
            ) : (
              <p className="text-muted-foreground text-sm">
                {t("compare.nodiff", "Select a part to see its diff.")}
              </p>
            )}
          </ScrollArea>
        </div>
      ) : (
        <p className="text-muted-foreground text-sm">
          {t("compare.pick", "Select two versions to compare their parts.")}
        </p>
      )}

      <AlertDialog
        open={restoring !== undefined}
        onOpenChange={(o) => !o && setRestoring(undefined)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("versions.restore", "Restore")} {restoring ? restoring.number : ""}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                "versions.confirm",
                "Restore this version? The document goes back as it holds it; a version of the present state is saved first.",
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("versions.cancel", "Cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (restoring) act("restore", { id: restoring.id });
                setRestoring(undefined);
              }}
            >
              {t("versions.restore", "Restore")}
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
  renderer.component?.(VERSIONS_PANEL, DocVersionsPanel);
}
