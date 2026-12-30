// What other fragments know about files (statewalker/statewalker-root#1073), drawn in the
// explorer's rows, in the file panels and in File Properties. The views' data models hold none of
// it, being shared between members: the page asks (`FilesInfo`, as its member) about the files it
// shows, again whenever the model's `info` changes, at most four times a second.
//
//   RowInfo      a row's badge (its heaviest status), its marks and its progress bar
//   FileDetails  every status with its command, the marks, the fields and the preview, in File
//                Properties
//   FileInfoPanel  the same with the file's size, dates and place, over the files (File Info)

import type { ResultOf } from "@statewalker/core.sdk";
import { runCommand, useAllowed, useModel, useT } from "@statewalker/core.shell.browser";
import { run, runPageItem } from "@statewalker/core.shell.browser/connection";
import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  PointMenu,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Progress as ProgressBar,
} from "@statewalker/core.ui.view-shadcn";
import {
  CopyPath,
  FileActionsFor,
  type FileInfoEntry,
  type FileStatusEntry,
  FilesInfo,
  MAX_INFO,
  type Mark,
  OpenResource,
  type Preview,
  type Progress,
  type Severity,
  type Tone,
} from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState } from "react";
import { FileInfo } from "../src/api.js";
import { readContent } from "./content.js";
import { fitting, widthOf } from "./room.js";
import { draw } from "./thumbnails.js";

/** The least time between two questions, longer for many files in detail (their previews), and how
 * long a first one waits for the rest of the rows (ms). */
const PACE = { between: 250, detailed: 1000, first: 40 };
/** How long work goes on before its bar shows: a short one never flashes (ms). */
const SHOWN_AFTER = 500;
/** The least time between two reads of a preview's bytes (ms). */
const REREAD_AFTER = 1000;
/** The most columns other fragments add to a panel. */
const MAX_COLUMNS = 3;

type Known = ReadonlyMap<string, FileInfoEntry>;
const NOTHING: Known = new Map();

/** What is known about `uris`, asked again when `stamp` changes; nothing while it is empty. */
export function useFileInfo(uris: string[], stamp: unknown, detailed = false): Known {
  const [known, setKnown] = useState<Known>(NOTHING);
  const wanted = useRef<string[]>([]);
  wanted.current = uris;
  const pace = useRef({ last: 0, asking: false, again: false });
  /** Plans the next question: the one of the effect in force. */
  const plan = useRef(() => {});
  const key = uris.join("\n");
  // (`key` stands for `uris`)
  useEffect(() => {
    if (!stamp) return setKnown(NOTHING);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    const ask = async () => {
      const p = pace.current;
      if (p.asking) {
        p.again = true;
        return;
      }
      p.asking = true;
      p.again = false;
      p.last = Date.now();
      const asked = wanted.current;
      try {
        const chunks: string[][] = [];
        for (let i = 0; i < asked.length; i += MAX_INFO) chunks.push(asked.slice(i, i + MAX_INFO));
        const answers = await Promise.all(chunks.map((c) => run(FilesInfo, { uris: c, detailed })));
        const told = new Map(answers.flatMap((a) => a.files.map((f) => [f.uri, f] as const)));
        const about = new Set(asked);
        setKnown((before) => {
          const now = new Map<string, FileInfoEntry>();
          for (const uri of new Set([...asked, ...wanted.current])) {
            const entry = about.has(uri) ? told.get(uri) : before.get(uri);
            if (entry) now.set(uri, entry);
          }
          return now.size || before.size ? now : before;
        });
      } catch {
        // away, or a file just hidden: what is shown stays until the next change
      } finally {
        p.asking = false;
        if (p.again) plan.current();
      }
    };
    const schedule = () => {
      if (!live) return;
      clearTimeout(timer);
      const between = detailed && wanted.current.length > 1 ? PACE.detailed : PACE.between;
      const wait = Math.max(PACE.first, pace.current.last + between - Date.now());
      timer = setTimeout(() => void ask(), wait);
    };
    plan.current = schedule;
    schedule();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, stamp, detailed]);
  return known;
}

/** The columns the fields of the files shown ask for. */
export function columnsOf(known: Known): { id: string; title: string }[] {
  const columns = new Map<string, string>();
  for (const { fields } of known.values())
    for (const f of fields) if (f.column && !columns.has(f.id)) columns.set(f.id, f.title);
  return [...columns].slice(0, MAX_COLUMNS).map(([id, title]) => ({ id, title }));
}

/** The context menu's items other fragments offer on an entry, or on the whole selection when it
 * is part of it. */
export const offeredFor = (selection: unknown) => async (uri: string) => {
  const selected = Array.isArray(selection) ? selection.map(String) : [];
  const uris = selected.includes(uri) ? selected.slice(0, MAX_INFO) : [uri];
  return (await run(FileActionsFor, { uris })).actions;
};

const LOOKS: Record<Severity, { icon: string; text: string }> = {
  error: { icon: "circle-x", text: "text-destructive" },
  conflict: { icon: "split", text: "text-destructive" },
  warning: { icon: "alert", text: "text-amber-700 dark:text-amber-400" },
  changed: { icon: "file-pen", text: "text-sky-700 dark:text-sky-400" },
  ok: { icon: "check", text: "text-emerald-700 dark:text-emerald-400" },
};

/** The colours of a version control's signs, and of the names of the files they are on. */
const TONES: Record<Tone, string> = {
  added: "text-emerald-700 dark:text-emerald-400",
  modified: "text-amber-700 dark:text-amber-400",
  conflict: "text-destructive",
  ignored: "text-muted-foreground/70",
};
/** The colour of a file's name in a list. */
export const nameTone = (info: FileInfoEntry | undefined) => {
  const tone = info?.statuses.find((s) => s.tone)?.tone;
  return tone && TONES[tone];
};

const percent = ({ done, total }: Progress) =>
  total && done !== undefined ? Math.max(0, Math.min(100, (done / total) * 100)) : undefined;

/** Whether work has gone on long enough to show. */
function useLasting(under: boolean): boolean {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!under) return setLasting(false);
    const timer = setTimeout(() => setLasting(true), SHOWN_AFTER);
    return () => clearTimeout(timer);
  }, [under]);
  return under && lasting;
}

/** How far the work is: a quiet line, in muted colours until the pointer is over it. What the
 * pointer meets (`className`) is taller than the line, which would be hard to hit. */
function Bar({ progress, className }: { progress: Progress; className?: string }) {
  const at = percent(progress);
  const value = at === undefined ? "" : ` ${Math.round(at)}%`;
  return (
    <span
      className={cn("group/bar flex h-2 items-end", className)}
      title={`${progress.label}${value}`}
    >
      <ProgressBar
        aria-label={progress.label}
        // no value: how far it is is not known
        value={at === undefined ? null : Math.round(at)}
        className={cn(
          "h-0.5 bg-muted-foreground/10 transition-colors group-hover/bar:bg-sky-600/20",
          "*:data-[slot=progress-indicator]:bg-muted-foreground/35 group-hover/bar:*:data-[slot=progress-indicator]:bg-sky-600 dark:group-hover/bar:*:data-[slot=progress-indicator]:bg-sky-400",
          at === undefined && "animate-pulse *:data-[slot=progress-indicator]:transform-none!",
        )}
      />
    </span>
  );
}

const timeOf = (at: number) =>
  new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);

/** What a mark tells: its lines, a value that names another file as a link to it, and its
 * buttons. */
function MarkDetails({ mark, run }: { mark: Mark; run(what: Run): void }) {
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {mark.lines.map(({ title, value, time, run: shows }) => {
          const told = time === undefined ? (value ?? "") : timeOf(time);
          return (
            <div key={title} className="contents">
              <dt className="text-muted-foreground">{title}</dt>
              <dd className="min-w-0 break-words">
                {shows ? (
                  <button
                    type="button"
                    className="text-start text-primary underline underline-offset-2"
                    onClick={() => run(shows)}
                  >
                    {told}
                  </button>
                ) : (
                  told
                )}
              </dd>
            </div>
          );
        })}
      </dl>
      {mark.actions.length ? (
        <div className="flex flex-wrap gap-1.5">
          {mark.actions.map((action) => (
            <RunButton key={action.title} run={action} onRun={run} />
          ))}
        </div>
      ) : null}
    </>
  );
}

/** A mark as a small icon in a row, which opens a box with what it tells. */
function MarkButton({
  mark,
  name,
  worded,
  run,
}: {
  mark: Mark;
  name: string;
  /** Whether there is room for its text. */
  worded: boolean;
  run(what: Run): void;
}) {
  const [open, setOpen] = useState(false);
  // the box is drawn at the page's end but is the row's in React: what is done in it is not
  // done to the row
  const own = (e: { stopPropagation(): void }) => e.stopPropagation();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        type="button"
        data-mark={mark.icon}
        aria-label={`${name}: ${mark.title}`}
        title={mark.title}
        className={cn(
          "flex h-5 min-w-5 shrink-0 items-center justify-center gap-1 rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground",
          mark.text && worded && "px-1",
        )}
        onClick={own}
        onDoubleClick={own}
        onKeyDown={own}
      >
        <Icon name={mark.icon} plain className="size-3.5 shrink-0" />
        {mark.text ? (
          <span
            className={cn(
              worded ? "max-w-32 truncate text-xs font-normal" : "sr-only",
              mark.ok && "text-emerald-700 dark:text-emerald-400",
            )}
          >
            {mark.text}
          </span>
        ) : null}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={mark.title}
        className="flex flex-col gap-2.5 p-3 text-xs"
        onClick={own}
        onDoubleClick={own}
        onContextMenu={own}
        onKeyDown={own}
      >
        <p className="text-sm font-medium break-words">{mark.title}</p>
        <MarkDetails
          mark={mark}
          run={(what) => {
            setOpen(false);
            run(what);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** What a badge, a sign or a mark takes in a row, its gap included, and what its words are drawn
 * in. */
const TAKES = { icon: 24, gap: 8, most: 128, font: "500 12px sans-serif" };
const wordWidth = (text: string, most = TAKES.most) =>
  Math.min(most, widthOf(text, TAKES.font)) + TAKES.gap;

/** What a list's row tells of a file: one sign, one badge, the marks (the rest is for the places
 * that tell everything). */
const listed = (info: FileInfoEntry | undefined) => {
  const statuses = info?.statuses.filter((s) => !s.detail) ?? [];
  return {
    signed: statuses.find((s) => s.sign),
    status: statuses.find((s) => s.severity !== "ok" && !s.sign),
    marks: info?.marks?.filter((m) => !m.detail) ?? [],
  };
};

/** The least a row keeps for what a person may have to act on: its sign and its badge's icon. */
export const leastOf = (info: FileInfoEntry | undefined): number => {
  const { signed, status } = listed(info);
  return (signed ? wordWidth(signed.sign ?? "") : 0) + (status ? TAKES.icon : 0);
};

/** A row's heaviest status as a badge (a click lists them all) and its progress, a line at the
 * row's foot, beside the name in the row's own flex line. The name comes first: a sign and a badge's
 * icon always show, as someone may have to act on them; the marks, then the words, as `room` (what
 * the name leaves; undefined: all) has place for them. The row is `relative` and says where its icon
 * starts (`--file-icon`): the line starts there, and ends at the same margin in every row. */
export function RowInfo({
  info,
  name,
  room,
  statuses: { show, run },
}: {
  info: FileInfoEntry | undefined;
  name: string;
  room?: number | undefined;
  statuses: Pick<ReturnType<typeof useStatusMenu>, "show" | "run">;
}) {
  const working = useLasting(!!info?.progress);
  const { signed, status, marks } = listed(info);
  const left = room === undefined ? undefined : room - leastOf(info);
  const icons = fitting(
    left,
    marks.map(() => TAKES.icon),
  );
  const words = fitting(left === undefined ? undefined : left - icons * TAKES.icon, [
    ...(status ? [wordWidth(status.word, 96)] : []),
    ...marks.slice(0, icons).map((m) => (m.text ? wordWidth(m.text) : 0)),
  ]);
  const worded = (mark: number) => words > mark + (status ? 1 : 0);
  const list = (e: React.MouseEvent) => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    if (info) show({ x: r.left, y: r.bottom + 2 }, info.statuses);
  };
  const progress = working ? info?.progress : undefined;
  const at = progress && percent(progress);
  return (
    <>
      {progress ? (
        <>
          {/* beside a badge there is no room for words: the line's tooltip says them */}
          {status ? null : (
            <span
              className="max-w-32 min-w-0 shrink-[99999] truncate text-xs font-normal text-muted-foreground"
              title={progress.label}
            >
              {progress.label}
            </span>
          )}
          {at === undefined ? null : (
            <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
              {Math.round(at)}%
            </span>
          )}
          <Bar
            progress={progress}
            className="absolute start-(--file-icon) end-2 bottom-0 min-w-12 pb-0.5"
          />
        </>
      ) : null}
      {marks.slice(0, icons).map((mark, i) => (
        <MarkButton key={mark.title} mark={mark} name={name} worded={worded(i)} run={run} />
      ))}
      {info && status ? (
        <button
          type="button"
          data-severity={status.severity}
          aria-label={`${name}: ${status.word}`}
          aria-haspopup="menu"
          title={status.text}
          className={cn(
            "flex h-5 shrink-0 items-center gap-1 rounded-sm px-1 text-xs font-medium hover:bg-accent",
            LOOKS[status.severity].text,
          )}
          onClick={list}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <Icon name={LOOKS[status.severity].icon} plain className="size-3.5" />
          <span className={words ? "max-w-24 truncate" : "sr-only"}>{status.word}</span>
        </button>
      ) : null}
      {signed ? (
        <button
          type="button"
          data-sign={signed.sign}
          aria-label={`${name}: ${signed.word}`}
          aria-haspopup="menu"
          title={signed.text}
          className={cn(
            "flex h-5 min-w-5 shrink-0 items-center justify-center rounded-sm px-1 text-xs font-semibold tabular-nums hover:bg-accent",
            signed.tone && TONES[signed.tone],
          )}
          onClick={list}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          {signed.sign}
        </button>
      ) : null}
    </>
  );
}

/** A file's statuses as a menu at its badge: each its sentence, running its command if it has
 * one. */
export function useStatusMenu(p: Pick<ComponentProps, "client" | "surfaceId">) {
  const t = useT();
  const [open, setOpen] = useState<{ x: number; y: number; statuses: FileStatusEntry[] }>();
  return {
    show: (at: { x: number; y: number }, statuses: FileStatusEntry[]) =>
      setOpen({ ...at, statuses }),
    /** Runs a command through the view, as a menu item's. */
    run: (what: Run) => void runStatus(p, what),
    element: open ? (
      <PointMenu
        label={t("files.status", "File status")}
        at={open}
        items={open.statuses.map((s) => ({
          label: s.text,
          icon: LOOKS[s.severity].icon,
          ...(s.run ? { hint: s.run.title } : {}),
          onSelect: () => {
            if (s.run) runStatus(p, s.run);
          },
        }))}
        onClose={() => setOpen(undefined)}
      />
    ) : null,
  };
}

type Run = Omit<NonNullable<FileStatusEntry["run"]>, "title">;

/** Runs a status's command through the view, as a menu item's. */
const runStatus = (p: Pick<ComponentProps, "client" | "surfaceId">, { command, args = {} }: Run) =>
  runCommand(p.client, p.surfaceId, { command, args });

function RunButton({ run, onRun }: { run: Run & { title: string }; onRun(run: Run): void }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="h-6 px-2 text-xs"
      onClick={() => onRun(run)}
    >
      {run.title}
    </Button>
  );
}

/** An image is shown as it is, any other file by the picture a client half draws of it. */
async function pictureOf({ uri, mime }: Preview): Promise<Blob | undefined> {
  if (!mime.startsWith("image/")) return draw({ uri, mime });
  const bytes = await readContent(uri).catch(() => undefined);
  return bytes?.length ? new Blob([bytes.slice()], { type: mime }) : undefined;
}

/** The preview's image, from a blob URL; nothing until it is read, or if it cannot be. The image
 * stays while its next version is read. */
function PreviewImage({
  uri,
  mime,
  version,
  name,
}: {
  uri: string;
  mime: string;
  /** Another one: the bytes may have changed. */
  version: string;
  name: string;
}) {
  const t = useT();
  const [url, setUrl] = useState<string>();
  /** Asks for the bytes again: the reader of the effect in force. */
  const again = useRef<() => unknown>(() => {});
  // (`version` says when; before the next effect, whose first read is its own)
  useEffect(() => void again.current(), [version]);
  useEffect(() => {
    let live = true;
    let made: string | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let stale = false;
    const load = async () => {
      if (busy) {
        stale = true;
        return;
      }
      busy = true;
      stale = false;
      const picture = await pictureOf({ uri, mime });
      if (!live) return;
      if (picture) {
        const before = made;
        made = URL.createObjectURL(picture);
        setUrl(made);
        if (before) URL.revokeObjectURL(before);
      }
      timer = setTimeout(() => {
        busy = false;
        if (stale) load();
      }, REREAD_AFTER);
    };
    again.current = load;
    load();
    return () => {
      live = false;
      again.current = () => {};
      clearTimeout(timer);
      if (made) URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [uri, mime]);
  return url ? (
    <img
      src={url}
      alt={t("files.preview", "Preview of {name}", { name })}
      className="max-h-48 max-w-full self-start rounded-md border object-contain"
    />
  ) : null;
}

/** What other fragments know about the file File Properties shows. */
export function FileDetails(p: ComponentProps) {
  const model = useModel(p.client, p.surfaceId);
  return (
    <Details
      uri={String(model.uri ?? "")}
      stamp={String(model.info ?? "")}
      name={String(model.title ?? "")}
      run={(what) => void runStatus(p, what)}
    />
  );
}

/** Everything that is known about a file. */
function Details({
  uri,
  stamp,
  name,
  run,
}: {
  uri: string;
  stamp: string;
  name: string;
  run(what: Run): void;
}) {
  const info = useFileInfo(uri ? [uri] : [], stamp, true).get(uri);
  const working = useLasting(!!info?.progress);
  if (!info) return null;
  const { progress, statuses, fields, marks, preview } = info;
  const at = progress && percent(progress);
  return (
    <div className="flex flex-col gap-2 text-xs" data-file-details={uri}>
      {preview ? (
        // (`info` is `<files changed>.<what is said about them>`: only the first can change bytes)
        <PreviewImage {...preview} version={stamp.split(".")[0] ?? ""} name={name} />
      ) : null}
      {progress && working ? (
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 flex-1">
              {progress.label}
              {at === undefined ? "" : ` ${Math.round(at)}%`}
            </span>
            {progress.run ? <RunButton run={progress.run} onRun={run} /> : null}
          </span>
          <Bar progress={progress} />
        </div>
      ) : null}
      {statuses.length ? (
        <ul className="flex flex-col gap-1">
          {statuses.map((s) => (
            <li key={`${s.severity} ${s.text}`} className="flex items-center gap-1.5">
              <Icon
                name={LOOKS[s.severity].icon}
                plain
                className={cn("size-3.5 shrink-0", LOOKS[s.severity].text)}
              />
              <span className="min-w-0 flex-1">{s.text}</span>
              {s.run ? <RunButton run={s.run} onRun={run} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {marks?.map((mark) => (
        <section key={mark.title} className="flex flex-col gap-1.5" aria-label={mark.title}>
          <span className="flex items-center gap-1.5">
            <Icon name={mark.icon} plain className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">{mark.title}</span>
          </span>
          <MarkDetails mark={mark} run={run} />
        </section>
      ))}
      {fields.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
          {fields.map((f) => (
            <div key={f.id} className="contents">
              <dt>{f.title}</dt>
              <dd className="min-w-0 break-words text-foreground">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}

type About = ResultOf<typeof FileInfo>;

/** File Info: all there is to know of a file, in a panel over the files. The page asks as its
 * member; `element` is the panel, while it is open. */
export function useFileInfoPanel(p: Pick<ComponentProps, "client" | "surfaceId">, stamp: string) {
  const [uri, setUri] = useState<string>();
  return {
    /** Does the context menu's item, if it is its own. */
    own: (item: { command: string }, of: string) => {
      if (item.command !== FileInfo.id) return false;
      setUri(of);
      return true;
    },
    element: uri ? (
      <FileInfoPanel key={uri} p={p} uri={uri} stamp={stamp} onClose={() => setUri(undefined)} />
    ) : null,
  };
}

const WRITES = [{ access: "write" as const }];

function FileInfoPanel({
  p,
  uri,
  stamp,
  onClose,
}: {
  p: Pick<ComponentProps, "client" | "surfaceId">;
  uri: string;
  stamp: string;
  onClose(): void;
}) {
  const [about, setAbout] = useState<About>();
  const [problem, setProblem] = useState<string>();
  // (`stamp` says when to ask again: the file changed)
  useEffect(() => {
    let live = true;
    run(FileInfo, { uri }).then(
      (told) => {
        if (!live) return;
        setAbout(told);
        setProblem(undefined);
      },
      (e) => live && setProblem(String((e as Error)?.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [uri, stamp]);
  // what a button runs shows elsewhere: the panel makes way
  const act = (what: Run) => {
    onClose();
    runStatus(p, what);
  };
  // the panel is drawn at the page's end but is the list's in React: its keys and clicks are its own
  const own = (e: { stopPropagation(): void }) => e.stopPropagation();
  const name = about?.name ?? uri.split("/").pop() ?? uri;
  // a member who only reads is offered neither, as in the context menu: both commands ask for more
  const buttons = useAllowed(p.client, WRITES).length > 0;
  if (!about && !problem) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-md gap-3 p-4"
        data-file-info={uri}
        onClick={own}
        onDoubleClick={own}
        onContextMenu={own}
        onKeyDown={own}
        onFocus={own}
      >
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2 pe-6 text-base leading-5">
            <Icon name={about?.icon ?? "file"} className="mt-0.5 shrink-0" />
            <span className="min-w-0 text-start break-all">{name}</span>
          </DialogTitle>
        </DialogHeader>
        {problem ? (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        ) : null}
        {about ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            {about.lines.map(({ title, value }) => (
              <div key={title} className="contents">
                <dt className="text-muted-foreground">{title}</dt>
                <dd className="min-w-0 break-words">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}
        <Details uri={uri} stamp={stamp} name={name} run={act} />
        {about && buttons ? (
          <DialogFooter className="flex-row justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => runPageItem({ command: CopyPath.id, page: "copy" }, uri)}
            >
              {about.labels.copyPath}
            </Button>
            {about.file ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => act({ command: OpenResource.id, args: { uri } })}
              >
                {about.labels.open}
              </Button>
            ) : null}
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
