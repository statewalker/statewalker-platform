// The chat fragment's client half (statewalker/statewalker-platform#313; sandclaw's
// chat-mini.chat-react): two components of webrun-views-react's tree, each drawing its view
// object's whole data model with the shadcn kit. ChatSession: a session's events (the user's, the
// agent's, tool calls) and a composer; ChatSessions: the list, with New, Rename and Delete.

import { shownPath } from "@statewalker/core.sdk";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import {
  DRAG_TYPE,
  Embed,
  keysFollow,
  type Missing,
  MissingNote,
  openFile,
  pageFrame,
  pageGreeting,
  runOn,
  Slot,
  useInColumn,
  useInSlot,
  useListedInFront,
  useModel,
  useViewState,
} from "@statewalker/core.shell.browser";
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
  cn,
  Icon,
  Input,
  ScrollArea,
  Textarea,
  ToggleGroup,
  ToggleGroupItem,
} from "@statewalker/core.ui.view-shadcn";
import {
  answerOf,
  argsOf,
  denied,
  type GivenConnection,
  type RunChanges,
  type SessionStep,
  ShowRunChange,
  stepsOf,
  type WaitingCall,
  type WaitingFile,
  waits,
} from "@statewalker/fragment.assistant/api";
import { createRenderer, placesOf } from "@statewalker/fragment.markdown/render";
import { NewNote } from "@statewalker/fragment.notes/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  Fragment,
  type KeyboardEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  CHAT_REVIEWS,
  CHAT_SESSION,
  CHAT_SESSIONS,
  type ChosenElement,
  DRAFT,
  elementName,
  FindFiles,
  type FoundSession,
  KeepAnswer,
  LetGo,
  type Mode,
  NameFiles,
  type Rests as OnThese,
  type ReviewedChange,
  type ReviewGroup,
  SESSION_VIEW_PREFIX,
  SESSIONS_VIEW_PREFIX,
  type ChatSession as Session,
  type SessionEvent,
  SetMode,
  ShowAnswer,
  ShowReviews,
  StopSession,
  sessionView,
  UndoTurn,
  type Unsent,
  type WaitingElement,
} from "../src/api.js";
import { splitChosen, withChosen } from "../src/chosen.js";
import { mentionAt, type NamedFile, written } from "../src/mentions.js";
import { Connections } from "./connections.js";
import { noteOf } from "./note.js";
import { Rests } from "./rests.js";
import { Review, Reviews } from "./review.js";
import { Used } from "./used.js";

/** The page's context, once the client half started: what Stop runs its command through. */
let page: ClientContext | undefined;

type Labels = Record<string, string>;

/** A session of the list; `fresh`: nobody used it yet; `waiting`: how many changes wait for review
 * there. */
type ListedSession = Session & { fresh?: boolean; waiting?: number };

/** A tool call's event (`<command> <json arguments>`), split. */
const toolCall = (text: string) => {
  const space = text.indexOf(" ");
  return space < 0
    ? { name: text, args: "" }
    : { name: text.slice(0, space), args: text.slice(space + 1) };
};

/** What a call is about, in a few words: its first text argument (what was searched, asked). */
const about = (args: unknown): string =>
  String(Object.values((args ?? {}) as object).find((v) => typeof v === "string" && v) ?? "");

/** The arguments the folded line does not say, or not whole: one line each. */
const others = (args: unknown): string => {
  const said = about(args);
  return Object.entries((args ?? {}) as object)
    .filter(([, v]) => v !== said || said.length > 60 || said.includes("\n"))
    .map(([name, v]) => `${name}: ${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join("\n");
};

const PLAIN =
  "overflow-auto whitespace-pre-wrap break-words font-mono text-muted-foreground text-xs";

/** A tool's call, folded: unfolded, what it answered, drawn as its command's results are (in the
 * call's slot), or as text where the runtime can't draw it. */
function ToolCall({
  step,
  labels,
  chosen,
  toggle,
  view,
}: {
  step: SessionStep;
  labels: Labels;
  /** Whether it was unfolded here; not touched yet, it is as the runtime has it. */
  chosen?: boolean;
  toggle: (open: boolean) => void;
  view: ComponentProps;
}) {
  const { event, answer, call = "" } = step;
  const { name, args } = toolCall(event.text);
  const title = event.tool?.title;
  const given = event.tool ? argsOf(event) : undefined;
  const more = others(given);
  const { client, surfaceId } = view;
  const drawable = answerOf(step) !== undefined;
  const filled = useInSlot(view, call);
  const shown = filled.length > 0;
  // shown already (in another tab of the member's, or before the page was loaded again)
  const open = chosen ?? shown;
  const [plain, setPlain] = useState(false);
  const ask = open && drawable && !shown && !plain;
  useEffect(() => {
    if (!ask) return;
    let live = true;
    Promise.resolve(page?.run(ShowAnswer.id, { view: surfaceId, call }))
      .then((r) => live && !(r as { shown?: boolean } | undefined)?.shown && setPlain(true))
      .catch(() => live && setPlain(true));
    return () => {
      live = false;
    };
  }, [ask, surfaceId, call]);
  const change = (next: boolean) => {
    toggle(next);
    setPlain(false);
    // folded, it leaves its room to others
    if (!next) for (const id of filled) runOn(client, id, "close");
  };
  return (
    <Collapsible open={open} onOpenChange={change} className="w-full min-w-0 self-start text-sm">
      <CollapsibleTrigger className="flex max-w-full items-center gap-2 rounded-md px-1 py-0.5 text-start text-muted-foreground hover:text-foreground">
        <Icon name={open ? "chevron-down" : "chevron-right"} plain />
        <span className="sr-only">{labels.tool}: </span>
        <span className={cn("shrink-0", !title && "font-mono text-xs")}>{title ?? name}</span>
        <span className="truncate">{about(given)}</span>
        {answer?.tool?.ok === false && (
          <Badge variant={denied(step) ? "outline" : "destructive"} className="shrink-0">
            {denied(step) ? labels.refused : labels.failed}
          </Badge>
        )}
        {waits(step) && (
          <Badge variant="outline" className="shrink-0">
            {labels.forReview}
          </Badge>
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="ps-7 pt-1">
        {drawable && !plain ? (
          <div className="flex min-w-0 flex-col gap-2">
            {more && <pre className={cn(PLAIN, "max-h-40")}>{more}</pre>}
            <Slot {...view} props={{ name: call }} />
          </div>
        ) : (
          <pre className={cn(PLAIN, "max-h-80")}>
            {[args, answer?.text].filter(Boolean).join("\n")}
          </pre>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** The agent's words, written in Markdown; its `view` blocks are drawn as the views they name. */
function Words({ text, view }: { text: string; view: ComponentProps }) {
  const { client, surfaceId } = view;
  const element = useRef<HTMLDivElement>(null);
  const [embeds, setEmbeds] = useState<readonly { id: number; at: HTMLElement; slot: string }[]>(
    [],
  );
  const made = useRef(0);
  const [draw] = useState(() => ({
    // what an agent read may have it name a picture elsewhere, whose address tells what else it
    // read: none is loaded by itself
    html: createRenderer(undefined, { embeds: true, remote: false }),
    places: placesOf((at, slot) => {
      at.replaceChildren();
      const id = ++made.current;
      setEmbeds((all) => [...all, { id, at, slot }]);
      return () => setEmbeds((all) => all.filter((e) => e.id !== id));
    }),
  }));
  useLayoutEffect(() => {
    if (!element.current) return;
    element.current.innerHTML = draw.html(text);
    draw.places.drawn(element.current);
  }, [text, draw]);
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: its links hear the keys */}
      <div
        ref={element}
        className="sw-markdown min-w-0 break-words"
        onClick={(e) => {
          const { fileUri: uri, fileSection: section } =
            (e.target as HTMLElement).closest("a")?.dataset ?? {};
          // a view among the words follows its own links
          if (!uri || e.defaultPrevented) return;
          e.preventDefault();
          void openFile(uri, section ? { place: { section } } : {});
        }}
      />
      {embeds.map(({ id, at, slot }) =>
        createPortal(<Embed client={client} surfaceId={surfaceId} name={slot} />, at, id),
      )}
    </>
  );
}

/** Keeps an answer as a quick note, a file the person owns; a notification says so, with Undo. */
function SaveAsNote({ text, labels }: { text: string; labels: Labels }) {
  const [saved, setSaved] = useState<"saving" | "saved">();
  const [failed, setFailed] = useState("");
  const save = () => {
    setSaved("saving");
    setFailed("");
    const run = async (command: string, args: object) => page?.run(command, args);
    noteOf(text, run, labels.sources ?? "Sources")
      .then((note) => run(NewNote.id, { text: note }))
      .then(() => setSaved("saved"))
      .catch((e: unknown) => {
        setSaved(undefined);
        setFailed(String((e as Error)?.message ?? e));
      });
  };
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Button size="sm" variant="ghost" className="-ms-2" disabled={!!saved} onClick={save}>
        <Icon name={saved === "saved" ? "check" : "notebook-pen"} plain />
        {saved === "saved" ? labels.noted : labels.note}
      </Button>
      {failed ? (
        <span role="alert" className="text-destructive">
          {failed}
        </span>
      ) : null}
    </div>
  );
}

/** The elements of a previewed page that a message is about: each opens the file it is written in. */
function Chosen<E extends ChosenElement>({
  elements,
  labels,
  letGo,
}: {
  elements: readonly E[];
  labels: Labels;
  /** Takes one out of the message; none: it is sent. */
  letGo?: (element: E) => void;
}) {
  return (
    <ul aria-label={labels.chosen} className="flex flex-wrap gap-1">
      {elements.map((element, i) => {
        const name = elementName(element);
        const [place] = element.places;
        const file = place && `${shownPath(place.uri)}${place.line ? `:${place.line}` : ""}`;
        return (
          <li
            key={(element as { key?: string }).key ?? i}
            className="flex max-w-full items-center rounded-md border bg-background text-foreground text-xs"
          >
            <button
              type="button"
              disabled={!place}
              title={file}
              className="flex min-w-0 items-center gap-1 px-2 py-1 enabled:cursor-pointer enabled:hover:underline"
              onClick={() =>
                place &&
                void openFile(place.uri, place.line ? { place: { startLine: place.line } } : {})
              }
            >
              <Icon name="mouse-pointer-click" plain />
              <span className="truncate">{name}</span>
            </button>
            {letGo && (
              <button
                type="button"
                aria-label={labels.letGo?.replace("{name}", name)}
                className="cursor-pointer rounded-sm px-1 py-1 text-muted-foreground hover:text-foreground"
                onClick={() => letGo(element)}
              >
                <Icon name="x" plain />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** A message of the user's: their words, and what they pointed at. */
function Mine({ text: message, labels }: { text: string; labels: Labels }) {
  const { text, chosen } = splitChosen(message);
  return (
    <>
      {text}
      {chosen.length > 0 && (
        <div className="mt-2 whitespace-normal">
          <Chosen elements={chosen} labels={labels} />
        </div>
      )}
    </>
  );
}

/** What can be done with a plan: `edited`, its text as its reader changes it. */
interface PlanToBuild {
  edited?: string;
  edit: (text: string | undefined) => void;
  build: (text: string) => void;
  /** A turn is running. */
  disabled: boolean;
}

/** Has a plan carried out, as it is or as its reader changed it. */
function PlanActions({ plan, text, labels }: { plan: PlanToBuild; text: string; labels: Labels }) {
  const { edited, edit, build, disabled } = plan;
  const changed = edited !== undefined && edited.trim() !== text.trim();
  return (
    <div className="flex flex-wrap items-center gap-2 py-2">
      <Button
        size="sm"
        disabled={disabled || edited?.trim() === ""}
        onClick={() =>
          // as it is, the agent knows it: it need not be said again
          build(changed ? `${labels.carryOutEdited}\n\n${edited}` : (labels.carryOut ?? ""))
        }
      >
        <Icon name="hammer" plain />
        {labels.buildThis}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => edit(edited === undefined ? text : undefined)}
      >
        {edited === undefined ? labels.editPlan : labels.cancelEdit}
      </Button>
    </div>
  );
}

/** What the next message is for: the work, or a plan of it. */
function ModeSwitch({
  mode,
  labels,
  choose,
}: {
  mode: Mode;
  labels: Labels;
  choose: (mode: Mode) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        aria-label={labels.mode}
        value={mode}
        onValueChange={(m) => m && choose(m as Mode)}
      >
        {(["build", "plan"] as const).map((m) => (
          <ToggleGroupItem key={m} value={m} className="h-7 px-2 text-xs">
            {labels[m]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {mode === "plan" && <span className="text-muted-foreground">{labels.planning}</span>}
    </div>
  );
}

function Message({
  event,
  labels,
  view,
  keep,
  noting,
  plan,
}: {
  event: SessionEvent;
  labels: Labels;
  view: ComponentProps;
  /** Saves it as a page; none: it is no answer to keep (yet). */
  keep?: () => void;
  /** It can be kept as a note: an answer that is whole. */
  noting?: boolean;
  /** It is a plan to carry out: the last word of its conversation. */
  plan?: PlanToBuild;
}) {
  const mine = event.role === "user";
  return (
    <div
      className={cn(
        "break-words text-sm",
        mine
          ? "max-w-[85%] self-end whitespace-pre-wrap rounded-message bg-message px-3 py-2 text-message-foreground ring-1 ring-message-border ring-inset"
          : "w-full min-w-0 self-start px-1",
      )}
    >
      <span className="sr-only">{mine ? labels.you : labels.agent}: </span>
      {mine ? (
        <Mine text={event.text} labels={labels} />
      ) : plan?.edited !== undefined ? (
        <Textarea
          autoFocus
          value={plan.edited}
          aria-label={labels.editPlan}
          className="max-h-[60dvh] min-h-40"
          onChange={(e) => plan.edit(e.target.value)}
        />
      ) : (
        <Words text={event.text} view={view} />
      )}
      {plan && <PlanActions plan={plan} text={event.text} labels={labels} />}
      {noting && !mine ? (
        <SaveAsNote text={event.text} labels={labels} />
      ) : keep ? (
        <Button
          size="sm"
          variant="ghost"
          className="-ms-2 mt-1 text-muted-foreground"
          onClick={keep}
        >
          <Icon name="file-plus" plain />
          {labels.keep}
        </Button>
      ) : null}
    </div>
  );
}

/** The files a turn changed: how many, which ones (each opens its change), and Undo. Undone, the way
 * back. */
function Changed({
  changes,
  labels,
  session,
  disabled,
}: {
  changes: RunChanges;
  labels: Labels;
  session: string;
  /** A turn is running, and may be writing. */
  disabled: boolean;
}) {
  const { by, mark, count, files, undone } = changes;
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [since, setSince] = useState<string[]>([]);
  const [failed, setFailed] = useState("");
  const list = useId();
  // another change of the same turn: what was asked about the last one is over
  useEffect(() => setSince([]), [mark]);
  const undo = (answer: { over?: string[]; leave?: string[] } = {}) => {
    setWorking(true);
    setFailed("");
    Promise.resolve(page?.run(UndoTurn.id, { id: session, mark, ...answer }))
      .then((done) => setSince((done as { since?: string[] } | undefined)?.since ?? []))
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)))
      .finally(() => setWorking(false));
  };
  const show = (uri: string) => {
    setFailed("");
    Promise.resolve(page?.run(ShowRunChange.id, { by, mark, uri }))
      // where nothing compares two versions, the file as it is now
      .catch(() => openFile(uri))
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)));
  };
  const say = (label: string | undefined, n: number) => label?.replace("{count}", String(n));
  return (
    <div className="flex flex-col gap-1 self-stretch px-1 text-sm text-muted-foreground">
      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          variant="ghost"
          className="-ms-2"
          aria-expanded={open}
          aria-controls={open ? list : undefined}
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "chevron-down" : "chevron-right"} plain />
          {say(undone ? labels.undone : labels.changed, count)}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={disabled || working || since.length > 0}
          onClick={() => undo()}
        >
          <Icon name={undone ? "redo-2" : "undo-2"} plain />
          {undone ? labels.redo : labels.undo}
        </Button>
      </div>
      {open && (
        <div id={list}>
          <ul>
            {files.map((uri) => (
              <li key={uri}>
                <Button
                  size="sm"
                  variant="link"
                  className="h-auto max-w-full justify-start whitespace-normal break-all py-0.5 text-start"
                  onClick={() => show(uri)}
                >
                  {shownPath(uri)}
                </Button>
              </li>
            ))}
            {count > files.length && (
              <li className="px-3">{say(labels.moreFiles, count - files.length)}</li>
            )}
          </ul>
          <p className="px-3 text-xs">{labels.notUndone}</p>
        </div>
      )}
      {since.length > 0 && (
        <div role="alert" className="flex flex-col items-start gap-2 text-foreground">
          <p>{labels.since}</p>
          <ul className="list-disc break-all ps-6">
            {since.map((uri) => (
              <li key={uri}>{shownPath(uri)}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || working}
              onClick={() => undo({ over: since })}
            >
              {labels.over}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={disabled || working}
              onClick={() => undo({ leave: since })}
            >
              {labels.leave}
            </Button>
          </div>
        </div>
      )}
      {failed && (
        <p role="alert" className="text-destructive">
          {failed}
        </p>
      )}
    </div>
  );
}

/** A message of the user's that is not in the conversation (queued, or not answered): why, and
 * what can be done with it. */
function Waiting({
  labels,
  text,
  note,
  actions,
}: {
  labels: Labels;
  text: string;
  note?: string;
  actions: { label?: string; disabled?: boolean; run: () => void }[];
}) {
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1 self-end">
      <div className="whitespace-pre-wrap break-words rounded-message bg-message px-3 py-2 text-sm text-message-foreground opacity-60 ring-1 ring-message-border ring-inset">
        <Mine text={text} labels={labels} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1 text-xs text-muted-foreground">
        {note}
        {actions.map((a) => (
          <Button key={a.label} size="sm" variant="ghost" disabled={a.disabled} onClick={a.run}>
            {a.label}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** The files a mention being typed may mean, asked from the runtime a moment after the last key:
 * undefined while none is typed or they cannot be asked. `pending`: they are still those of what was
 * typed before, shown so that the list does not blink, and not to be picked. */
function useFiles(
  query: string | undefined,
  id: string,
): { files?: NamedFile[]; pending: boolean } {
  const [found, setFound] = useState<{ query: string; files?: NamedFile[] }>();
  useEffect(() => {
    if (query === undefined) return setFound(undefined);
    let live = true;
    const timer = setTimeout(() => {
      Promise.resolve(page?.run(FindFiles.id, { query, ...(id ? { id } : {}) }))
        .then((r) => live && setFound({ query, ...(r as { files: NamedFile[] }) }))
        .catch(() => live && setFound({ query }));
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, id]);
  if (query === undefined) return { pending: false };
  return { files: found?.files, pending: found?.query !== query };
}

/** The list over the composer while `@` is typed. */
function Files({
  files,
  active,
  labels,
  pick,
}: {
  files: NamedFile[];
  active: string;
  labels: Labels;
  pick: (file: NamedFile) => void;
}) {
  return (
    <Command
      shouldFilter={false}
      value={active}
      className="absolute inset-x-0 bottom-full z-10 mb-1 h-auto border shadow-md"
      // the text keeps the focus
      onMouseDown={(e) => e.preventDefault()}
    >
      <CommandList>
        <CommandEmpty>{labels.noFiles}</CommandEmpty>
        <CommandGroup heading={files.length ? labels.files : undefined}>
          {files.map((file) => (
            <CommandItem key={file.path} value={file.path} onSelect={() => pick(file)}>
              <Icon name={file.folder ? "folder" : "file"} plain />
              <span className="truncate">{file.path.split("/").at(-1)}</span>
              <span className="ms-auto truncate text-xs text-muted-foreground">
                {file.path.split("/").slice(0, -1).join("/")}
              </span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

/** A session: its events, oldest first, the newest in sight, then the turn running now
 * (`current`, its text growing as it streams), then what is not answered or waits its turn; a
 * composer that runs `send`, and beside it Stop while a turn runs: the command, not an action of
 * the view, which would wait for `send` to end. */
export function ChatSession(view: ComponentProps) {
  const { client, surfaceId } = view;
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const events = (model.events ?? []) as SessionEvent[];
  const current = (Array.isArray(model.current) ? model.current : []) as SessionEvent[];
  const steps = stepsOf([...events, ...current]);
  // the tool calls folded or unfolded here, by name: they stay so when their turn ends
  const [unfolded, setUnfolded] = useViewState<Record<string, boolean>>(surfaceId, "unfolded", {});
  const unfold = (call: string, open: boolean) => setUnfolded((all) => ({ ...all, [call]: open }));
  const questions = (model.questions ?? []) as string[];
  const busy = model.busy === true;
  // the agent's text of the running turn, once it starts to come
  const answering = current.some((e) => e.role !== "user" && e.text);
  const streamed = current.map((e) => e.text).join("\n").length;
  const stopped = model.stopped === true;
  const pointed = (model.chosen ?? []) as WaitingElement[];
  const letGo = (elements: readonly WaitingElement[]) => {
    if (!elements.length) return;
    Promise.resolve(
      page?.run(LetGo.id, { view: surfaceId, keys: elements.map(({ key }) => key) }),
    ).catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)));
  };
  const unsent = (model.unsent ?? []) as Unsent[];
  // what its agent wants to change, until the member said
  const waiting = (model.waiting ?? []) as WaitingCall[];
  const waitingFiles = (model.waitingFiles ?? []) as WaitingFile[];
  // nobody would answer here (yet): why, and whether the settings change it
  const silent = model.silent as Missing | null | undefined;
  // what is typed and not sent; and, for a view drawn again, what waited to be: it is not sent by
  // itself then, as another page of its member may start from it too
  const [draft, keepDraft] = useViewState(surfaceId, DRAFT, "");
  const [text, setText] = useState(draft);
  const [failed, setFailed] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  // the mention put away with Escape, by where it starts
  const [closed, setClosed] = useState<number>();
  const typed = mentionAt(text, caret);
  const mention = typed && typed.start !== closed ? typed : undefined;
  const { files, pending } = useFiles(mention?.query, String(model.session ?? ""));
  const [chosen, setChosen] = useState("");
  const active = files?.find((f) => f.path === chosen) ?? files?.[0];
  const pick = (file: NamedFile) => {
    if (!mention) return;
    const before = `${text.slice(0, mention.start)}${written(file)} `;
    setText(before + text.slice(caret).replace(/^ /, ""));
    setCaret(before.length);
    // once the new text is drawn
    requestAnimationFrame(() => box.current?.setSelectionRange(before.length, before.length));
  };
  /** Names the files dragged from the explorer where the caret is, as `@` does. */
  const [over, setOver] = useState(false);
  const name = (uris: string[]) => {
    Promise.resolve(page?.run(NameFiles.id, { uris }))
      .then((r) => {
        const named = ((r as { files: NamedFile[] } | undefined)?.files ?? []).map(written);
        if (!named.length) return;
        const at = box.current?.selectionStart ?? caret;
        setText((now) => {
          const before = now.slice(0, at);
          const space = before && !/\s$/.test(before) ? " " : "";
          return `${before}${space}${named.join(" ")} ${now.slice(at).replace(/^ /, "")}`;
        });
        box.current?.focus();
      })
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)));
  };
  // what the next message is for: as chosen here, until the session says so
  const kept: Mode = model.mode === "plan" ? "plan" : "build";
  const [picked, setPicked] = useState<Mode>();
  const mode = picked ?? kept;
  useEffect(() => setPicked((now) => (now === kept ? undefined : now)), [kept]);
  const choose = (mode: Mode) => {
    setPicked(mode);
    // one about a page is not there before its first message, which says it
    const id = String(model.session ?? "");
    if (!id) return;
    Promise.resolve(page?.run(SetMode.id, { id, mode })).catch((e: unknown) => {
      setPicked(undefined);
      setFailed(String((e as Error)?.message ?? e));
    });
  };
  // the plan as its reader changes it, and which one that is
  const [edited, setEdited] = useViewState<{ at: number; text: string } | null>(
    surfaceId,
    "plan",
    null,
  );
  // what was sent while a turn runs waits here, in the page, so that it can still be taken back
  const [queue, setQueue] = useState<{ id: number; text: string; mode: Mode }[]>([]);
  const nextId = useRef(0);
  // a message on its way, until its turn ends
  const [sending, setSending] = useState(false);
  // what the runtime did not take: refused, or (`since`: the last event then) the connection was
  // lost before its outcome came, and it may have been sent
  const [lost, setLost] = useState<{ id: number; text: string; mode: Mode; since?: number }[]>([]);
  useEffect(() => {
    const refused = lost.filter((m) => m.since === undefined);
    keepDraft([...[...refused, ...queue].map((m) => m.text), text].filter(Boolean).join("\n\n"));
  }, [text, queue, lost, keepDraft]);
  const sent = (m: { text: string; since?: number }) => {
    const { text: said, since } = m;
    if (since === undefined) return false;
    const same = (other: string) => other.trim() === said.trim();
    return (
      unsent.some((u) => same(u.text)) ||
      current.some((e) => e.role === "user" && same(e.text)) ||
      events.some((e) => e.role === "user" && e.at > since && same(e.text))
    );
  };
  useEffect(() => {
    if (lost.some(sent)) setLost((all) => all.filter((m) => !sent(m)));
  });
  const content = useRef<HTMLDivElement>(null);
  // scrolls to the newest when the events change
  useEffect(() => {
    // the conversation's own area alone: a page it is in stays where its reader is
    const area = content.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (area) area.scrollTop = area.scrollHeight;
  }, [
    events.length,
    busy,
    streamed,
    queue.length,
    unsent.length,
    lost.length,
    waiting.length,
    waitingFiles.length,
  ]);
  // what an answer shows comes later than its words: whoever reads the end stays there
  useEffect(() => {
    const area = content.current?.closest<HTMLElement>("[data-radix-scroll-area-viewport]");
    if (!content.current || !area || typeof ResizeObserver === "undefined") return;
    let height = area.scrollHeight;
    const grown = new ResizeObserver(() => {
      const wasAtEnd = area.scrollTop + area.clientHeight > height - 40;
      height = area.scrollHeight;
      if (wasAtEnd) area.scrollTop = height;
    });
    grown.observe(content.current);
    return () => grown.disconnect();
  }, []);
  const post = (context: { text: string; mode: Mode; retry?: string }) => {
    setFailed("");
    setSending(true);
    const since = events.at(-1)?.at ?? 0;
    void client.run(surfaceId, { name: "send", context }).then((outcome) => {
      setSending(false);
      if (outcome.accepted) return;
      const interrupted = "interrupted" in outcome;
      if (!interrupted) setFailed(outcome.detail ?? outcome.refusal);
      // one sent again and refused is still among those not answered
      if (interrupted || context.retry === undefined)
        setLost((all) => [
          ...all,
          {
            id: nextId.current++,
            text: context.text,
            mode: context.mode,
            ...(interrupted ? { since } : {}),
          },
        ]);
    });
  };
  const send = () => {
    if (!text.trim()) return;
    const message = withChosen(
      text,
      pointed.map(({ key: _, ...element }) => element),
    );
    letGo(pointed);
    if (busy || sending || queue.length)
      setQueue((q) => [...q, { id: nextId.current++, text: message, mode }]);
    else post({ text: message, mode });
    setText("");
    setCaret(0);
    setClosed(undefined);
  };
  const stop = () => {
    page
      ?.run(StopSession.id, { id: String(model.session ?? "") })
      .then(() => setFailed(""))
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)));
  };
  /** Saves an answer as a page, and opens it. */
  const keep = async (event: SessionEvent) => {
    try {
      const made = await page?.run(KeepAnswer.id, {
        id: String(model.session ?? ""),
        event: events.indexOf(event),
      });
      setFailed("");
      if (made) await openFile((made as { uri: string }).uri);
    } catch (e) {
      setFailed(String((e as Error)?.message ?? e));
    }
  };
  /** What was accepted for review after an answer: its files alone, no words and no call. */
  const accepted = ({ role, text, changes }: SessionEvent) => role === "tool" && !text && !!changes;
  // the last words of a turn that ended are its answer
  const isAnswer = (i: number) => {
    const { event } = steps[i] as SessionStep;
    const next = steps.slice(i + 1).find((step) => !accepted(step.event))?.event;
    return event.role === "agent" && events.includes(event) && (!next || next.role === "user");
  };
  /** What the reader of a plan does with it. */
  const planOf = ({ at }: SessionEvent): PlanToBuild => ({
    ...(edited?.at === at ? { edited: edited.text } : {}),
    edit: (text) => setEdited(text === undefined ? null : { at, text }),
    build: (text) => {
      setEdited(null);
      if (mode !== "build") choose("build");
      post({ text, mode: "build" });
    },
    disabled: busy || sending || queue.length > 0,
  });
  // the next in the queue once the turn ends; one not answered holds the rest back
  const [next] = queue;
  useEffect(() => {
    if (busy || sending || unsent.length || lost.length || !next) return;
    setQueue((q) => q.filter((m) => m.id !== next.id));
    post({ text: next.text, mode: next.mode });
  });
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && e.key === "Escape") {
      e.preventDefault();
      return setClosed(mention.start);
    }
    // the list of what is typed now is about to come: a quick Enter must not take from the last one
    if (pending && ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab"))
      return e.preventDefault();
    if (files && active) {
      const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (step) {
        e.preventDefault();
        const next = files[(files.indexOf(active) + step + files.length) % files.length];
        return setChosen(next?.path ?? "");
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        return pick(active);
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  const nothing =
    !busy && !(events.length + current.length + unsent.length + lost.length + queue.length);
  // in a page it is as high as what was said, up to a point: only where to write, at first
  const inPage = !!model.about && !!(model.surface as { in?: unknown } | undefined)?.in;
  // the assistant's page starts with where to write in its middle, what to ask under it
  const starts = nothing && !inPage && pageFrame() === "assistant";
  const suggestions = (
    <Suggestions questions={questions} disabled={sending} ask={(text) => post({ text, mode })} />
  );
  const notice = silent?.why ? (
    <MissingNote missing={silent} onAct={() => void runOn(client, surfaceId, "choose", {})} />
  ) : failed || model.status ? (
    <p role="alert" className="text-sm text-destructive">
      {failed || String(model.status)}
    </p>
  ) : null;
  const rests = model.choosing === true && page && (
    <Rests
      session={String(model.session)}
      rests={(model.rests ?? null) as OnThese | null}
      labels={labels}
      run={page.run}
    />
  );
  // one on chosen documents answers from them alone
  const ways = (model.connections ?? []) as GivenConnection[];
  const connections = ways.length > 0 && !model.rests && page && (
    <Connections
      thread={String(model.thread ?? "")}
      connections={ways}
      labels={labels}
      run={page.run}
    />
  );
  return (
    <div
      className={cn(
        "flex flex-col gap-2",
        !inPage && "sw-chat sw-fill min-h-64",
        starts && "justify-center pb-[12vh]",
      )}
      data-chat-start={starts ? (model.fresh ? "new" : "named") : undefined}
    >
      {starts ? (
        <h1 className="sw-greeting whitespace-pre-line pb-5 text-center text-3xl text-balance">
          {pageGreeting(document.documentElement.lang) ?? labels.greeting}
        </h1>
      ) : null}
      {/* a scroll area lays its content out as a table, as wide as its longest line */}
      <ScrollArea
        className={cn(
          "min-h-0 flex-1 [&>div>div]:!block",
          inPage && "[&>[data-radix-scroll-area-viewport]]:max-h-[min(24rem,50dvh)]",
          (starts || (inPage && nothing)) && "hidden",
        )}
      >
        <div ref={content} className="flex flex-col gap-3 py-1 pe-3">
          {events.length === 0 &&
            !busy &&
            current.length === 0 &&
            !unsent.length &&
            !lost.length && (
              <div className="flex flex-col items-center gap-2 py-8 text-center text-sm">
                <p className="text-muted-foreground">
                  {questions.length ? labels.suggest : labels.empty}
                </p>
                {suggestions}
              </div>
            )}
          {steps.flatMap((step, i) => {
            const changes = step.event.changes ?? step.answer?.changes;
            const drawn =
              step.event.role === "tool" ? (
                <ToolCall
                  key={step.call ?? `tool-${i}`}
                  step={step}
                  labels={labels}
                  chosen={unfolded[step.call ?? `tool-${i}`]}
                  toggle={(open) => unfold(step.call ?? `tool-${i}`, open)}
                  view={view}
                />
              ) : (
                <Message
                  key={`${step.event.at}-${i}`}
                  event={step.event}
                  labels={labels}
                  view={view}
                  noting={
                    model.noting === true &&
                    !!step.event.text.trim() &&
                    !current.includes(step.event)
                  }
                  {...(isAnswer(i) ? { keep: () => void keep(step.event) } : {})}
                  {...(step.event.plan && isAnswer(i) && i === steps.length - 1
                    ? { plan: planOf(step.event) }
                    : {})}
                />
              );
            const { used } = step.event;
            const sources = used && page && (
              <Used
                key={`used-${used.turn}`}
                {...used}
                thread={String(model.thread ?? "")}
                labels={labels}
                run={page.run}
              />
            );
            if (!changes) return [drawn, sources];
            return [
              // what was accepted for review says nothing itself
              ...(accepted(step.event) ? [] : [drawn, sources]),
              <Changed
                // the row stays while its changes are undone and made again
                key={`changed-${step.event.at}-${i}`}
                changes={changes}
                labels={labels}
                session={String(model.session ?? "")}
                disabled={busy || sending}
              />,
            ];
          })}
          {stopped && !busy && (
            <p className="self-start text-xs text-muted-foreground">{labels.stopped}</p>
          )}
          {unsent.map((m) => (
            <Waiting
              labels={labels}
              key={m.id}
              text={m.text}
              note={labels.unsent}
              actions={[
                {
                  label: labels.retry,
                  disabled: busy || sending,
                  run: () => post({ text: m.text, mode: m.mode ?? mode, retry: m.id }),
                },
                {
                  label: labels.remove,
                  // the view's actions run one at a time: it would wait for the turn
                  disabled: busy || sending,
                  run: () => runOn(client, surfaceId, "forget", { id: m.id }),
                },
              ]}
            />
          ))}
          {!busy &&
            lost.map((m) => {
              const drop = () => setLost((all) => all.filter((other) => other.id !== m.id));
              return (
                <Waiting
                  labels={labels}
                  key={m.id}
                  text={m.text}
                  note={labels.unsent}
                  actions={[
                    {
                      label: labels.retry,
                      disabled: sending,
                      run: () => {
                        drop();
                        post({ text: m.text, mode: m.mode });
                      },
                    },
                    { label: labels.remove, run: drop },
                  ]}
                />
              );
            })}
          {busy && !answering && (
            <p className="animate-pulse self-start text-sm text-muted-foreground">
              {labels.thinking}
            </p>
          )}
          {queue.map((m) => (
            <Waiting
              labels={labels}
              key={m.id}
              text={m.text}
              note={labels.queued}
              actions={[
                {
                  label: labels.remove,
                  run: () => setQueue((q) => q.filter((other) => other.id !== m.id)),
                },
              ]}
            />
          ))}
        </div>
      </ScrollArea>
      {starts ? null : notice}
      {page && (
        <Review
          session={String(model.session ?? "")}
          calls={waiting}
          files={waitingFiles}
          labels={labels}
          run={page.run}
        />
      )}
      {starts ? null : rests}
      {starts ? null : connections}
      {model.restricted ? (
        <p className="flex items-baseline gap-2 px-1 text-sm text-muted-foreground">
          <Icon name="lock" plain />
          {labels.restricted?.replace("{by}", String(model.restricted))}
        </p>
      ) : null}
      {pointed.length > 0 && (
        <Chosen elements={pointed} labels={labels} letGo={(element) => letGo([element])} />
      )}
      <ModeSwitch mode={mode} labels={labels} choose={choose} />
      <div className="sw-composer relative flex items-end gap-2">
        {files && (
          <Files
            files={files}
            active={active?.path ?? ""}
            labels={labels}
            pick={(file) => !pending && pick(file)}
          />
        )}
        <Textarea
          ref={box}
          value={text}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          className={cn(
            "max-h-40 min-h-10 flex-1 resize-none",
            over && "border-primary ring-2 ring-primary/40",
          )}
          rows={2}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            setOver(false);
            const uris = e.dataTransfer.getData(DRAG_TYPE);
            if (!uris) return;
            e.preventDefault();
            e.stopPropagation();
            name(uris.split("\n"));
          }}
          onFocus={() => {
            // a model may be chosen by now
            if (silent?.actions?.length) runOn(client, surfaceId, "look", {});
          }}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart);
            setChosen("");
            if (!mentionAt(e.target.value, e.target.selectionStart)) setClosed(undefined);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKey}
        />
        {busy && (
          <Button aria-label={labels.stop} variant="outline" onClick={stop}>
            <Icon name="square" plain />
          </Button>
        )}
        <Button aria-label={labels.send} disabled={!text.trim()} onClick={send}>
          <Icon name="send" plain />
        </Button>
      </div>
      {starts ? (
        <>
          {rests}
          {connections}
          {notice}
          {questions.length ? (
            <div className="flex flex-wrap justify-center gap-2 pt-2">{suggestions}</div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Questions to start with, each sent by its button. */
function Suggestions({
  questions,
  disabled,
  ask,
}: {
  questions: readonly string[];
  disabled: boolean;
  ask(question: string): void;
}) {
  return questions.map((question) => (
    <Button
      key={question}
      size="sm"
      variant="outline"
      className="h-auto max-w-full whitespace-normal py-1.5"
      disabled={disabled}
      onClick={() => ask(question)}
    >
      {question}
    </Button>
  ));
}

function SessionRow({
  session,
  passage,
  labels,
  run,
  name,
  shown,
}: {
  /** Its name alone, the buttons once it is pointed at. */
  name: boolean;
  /** Whether it is the chat on show. */
  shown: boolean;
  session: ListedSession;
  /** What was said there, where the list is narrowed to a search. */
  passage?: string;
  labels: Labels;
  run: (name: string, context?: object) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  // in a list of names a row's buttons take their room as it is pointed at or used by the keys;
  // a touch screen has them at once
  const quiet = name
    ? "size-7 overflow-hidden text-muted-foreground [@media(hover:hover)]:not-group-hover:not-group-focus-within:w-0"
    : undefined;
  const save = () => {
    setEditing(false);
    if (title.trim() && title !== session.title) run("rename", { id: session.id, title });
  };
  if (editing)
    return (
      <li className="flex items-center gap-1">
        <Input
          autoFocus
          value={title}
          aria-label={labels.rename}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") setEditing(false);
          }}
          className="h-8"
        />
        <Button size="sm" variant="ghost" onClick={save}>
          {labels.save}
        </Button>
      </li>
    );
  return (
    <li
      className={cn(
        "group flex items-center",
        name ? "rounded-row hover:bg-accent" : "gap-1",
        name && shown && "bg-selected hover:bg-selected",
      )}
    >
      <Button
        variant="ghost"
        className={cn(
          "h-auto min-w-0 flex-1 flex-col items-stretch gap-0 whitespace-normal py-1.5 text-start",
          name ? "rounded-row px-2.5 font-normal hover:bg-transparent" : "px-2",
        )}
        aria-label={[
          session.title,
          session.waiting && labels.review?.replace("{count}", String(session.waiting)),
        ]
          .filter(Boolean)
          .join(", ")}
        aria-current={shown || undefined}
        onClick={() => run("open", { id: session.id })}
      >
        <span className="flex items-baseline gap-2">
          <span dir="auto" className="min-w-0 truncate">
            {session.title}
          </span>
          {session.waiting ? (
            <Badge
              className="ms-auto"
              title={labels.review?.replace("{count}", String(session.waiting))}
            >
              {session.waiting}
            </Badge>
          ) : null}
          {name ? null : (
            <time
              dateTime={new Date(session.updated).toISOString()}
              className={cn(
                "shrink-0 text-xs font-normal text-muted-foreground",
                !session.waiting && "ms-auto",
              )}
            >
              {when(session.updated)}
            </time>
          )}
        </span>
        {passage ? (
          <span dir="auto" className="line-clamp-2 text-xs font-normal text-muted-foreground">
            {passage}
          </span>
        ) : null}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className={quiet}
        aria-label={`${labels.rename} ${session.title}`}
        onClick={() => {
          setTitle(session.title);
          setEditing(true);
        }}
      >
        <Icon name="pencil" plain />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        className={quiet}
        aria-label={`${labels.delete} ${session.title}`}
        onClick={() => run("delete", { id: session.id })}
      >
        <Icon name="trash-2" plain />
      </Button>
    </li>
  );
}

/** The day `days` before today, from its first moment. */
const dayStart = (days: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).getTime();
};

/** The time of today's, the day of the others', in the page's language. */
const when = (at: number) => {
  const locale = document.documentElement.lang || undefined;
  return at >= dayStart(0)
    ? new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(at)
    : new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(at);
};

/** The groups of the list, each from a day on. */
const GROUPS = [
  { label: "today", days: 0 },
  { label: "yesterday", days: 1 },
  { label: "week", days: 7 },
  { label: "earlier", days: Number.POSITIVE_INFINITY },
];
const groupOf = (at: number) =>
  GROUPS.find(({ days }) => days === Number.POSITIVE_INFINITY || at >= dayStart(days))?.label;

/** The wait after the last letter typed, before the search runs. */
const TYPING_MS = 200;

/** The sessions, the last changed first, by day: New, a search in what was said, and per session
 * Open, Rename and Delete. */
export function ChatSessions({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const sessions = (model.sessions ?? []) as ListedSession[];
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
  const [typed, setTyped] = useViewState(surfaceId, "find", "");
  const query = typed.trim();
  // asked again when the sessions change: a chat may say it now, or be gone
  const changed = sessions.map((s) => `${s.id}@${s.updated}`).join();
  useEffect(() => {
    if (!query) return;
    const timer = setTimeout(() => runOn(client, surfaceId, "find", { query }), TYPING_MS);
    return () => clearTimeout(timer);
  }, [client, surfaceId, query, changed]);
  // the answer to what is typed here (the view is the member's, open perhaps in another tab too),
  // kept until the next one comes: the list does not jump back to all of them at each letter
  const answer = model.found as { query: string; sessions: FoundSession[] } | null | undefined;
  const kept = useRef<FoundSession[]>(undefined);
  if (!query) kept.current = undefined;
  else if (answer?.query === query) kept.current = answer.sessions;
  const found = kept.current;
  const passages = new Map(found?.map((f) => [f.id, f.passage]));
  // in the page's column New Chat stands above it, and one where nothing was said is behind that
  const inColumn = useInColumn();
  const user = surfaceId.slice(SESSIONS_VIEW_PREFIX.length);
  const shown = useListedInFront();
  const own = inColumn ? sessions.filter((s) => !s.fresh) : sessions;
  const listed = found ? own.filter((s) => passages.has(s.id)) : own;
  if (inColumn && !own.length && !Number(model.waiting)) return null;
  return (
    <div className="flex flex-col gap-2">
      {inColumn ? null : (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            keysFollow();
            run("new");
          }}
        >
          <Icon name="messages-square" plain />
          {labels.new}
        </Button>
      )}
      {Number(model.waiting) > 0 && (
        <Button size="sm" variant="secondary" onClick={() => void page?.run(ShowReviews.id, {})}>
          <Icon name="shield-check" plain />
          {labels.review?.replace("{count}", String(model.waiting))}
        </Button>
      )}
      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        <>
          <Input
            type="search"
            className="h-8"
            value={typed}
            placeholder={labels.find}
            aria-label={labels.find}
            onChange={(e) => setTyped(e.target.value)}
          />
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {listed.length === 0 ? labels.none : ""}
          </p>
          <ul className="flex flex-col">
            {listed.map((s, i) => {
              const group = groupOf(s.updated);
              const before = listed[i - 1];
              return (
                <Fragment key={s.id}>
                  {before && groupOf(before.updated) === group ? null : (
                    <li className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                      {labels[group ?? ""]}
                    </li>
                  )}
                  <SessionRow
                    session={s}
                    passage={passages.get(s.id)}
                    labels={labels}
                    run={run}
                    name={inColumn}
                    shown={sessionView(user, s.id) === shown}
                  />
                </Fragment>
              );
            })}
          </ul>
        </>
      )}
      {model.status ? (
        <p role="alert" className="text-sm text-destructive">
          {String(model.status)}
        </p>
      ) : null}
    </div>
  );
}

/** What waits for the member's review in all their chats. */
export function ChatReviews({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  return page ? (
    <Reviews
      groups={(model.groups ?? []) as ReviewGroup[]}
      lately={(model.lately ?? []) as ReviewedChange[]}
      labels={(model.labels ?? {}) as Labels}
      run={page.run}
    />
  ) : null;
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(CHAT_SESSION, ChatSession);
  renderer.component?.(CHAT_SESSIONS, ChatSessions);
  renderer.component?.(CHAT_REVIEWS, ChatReviews);
  // the Sessions view's place: the aside column (its title and icon are its view type's too)
  renderer.surface?.({
    match: (id) => id.startsWith(SESSIONS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Chats"),
    icon: "messages-square",
    zone: "aside",
    width: 280,
  });
  // each session's tab is its view type's: its title (the session's, as its load says) and icon;
  // the Sessions view lists them
  renderer.surface?.({
    match: (id) =>
      id.startsWith(SESSION_VIEW_PREFIX) && !id.startsWith(`${SESSION_VIEW_PREFIX}about-`),
    listed: true,
  });
}

export function start(context: ClientContext): void {
  page = context;
}
