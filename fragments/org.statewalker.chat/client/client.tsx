// The chat fragment's client half (statewalker/statewalker-platform#313; sandclaw's
// chat-mini.chat-react): two components of webrun-views-react's tree, each drawing its view
// object's whole data model with the shadcn kit. ChatSession: a session's events (the user's, the
// agent's, tool calls) and a composer; ChatSessions: the list, with New, Rename and Delete.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  cn,
  Icon,
  Input,
  ScrollArea,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  CHAT_SESSION,
  CHAT_SESSIONS,
  SESSIONS_VIEW_PREFIX,
  type ChatSession as Session,
  type SessionEvent,
  StopSession,
} from "../src/api.js";

/** The page's context, once the client half started: what Stop runs its command through. */
let page: ClientContext | undefined;

type Labels = Record<string, string>;

/** A tool call's event (`<command> <json arguments>`), split. */
const toolCall = (text: string) => {
  const space = text.indexOf(" ");
  return space < 0
    ? { name: text, args: "" }
    : { name: text.slice(0, space), args: text.slice(space + 1) };
};

function ToolCall({ text, label }: { text: string; label: string }) {
  const { name, args } = toolCall(text);
  return (
    <Collapsible className="max-w-[85%] self-start rounded-md border bg-card px-3 py-2 text-sm">
      <CollapsibleTrigger className="flex items-center gap-2 text-start">
        <Badge variant="secondary">{label}</Badge>
        <span className="font-mono text-xs">{name}</span>
      </CollapsibleTrigger>
      {args && (
        <CollapsibleContent>
          <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-muted-foreground">
            {args}
          </pre>
        </CollapsibleContent>
      )}
    </Collapsible>
  );
}

function Message({ event, labels }: { event: SessionEvent; labels: Labels }) {
  if (event.role === "tool") return <ToolCall text={event.text} label={labels.tool ?? "Tool"} />;
  const mine = event.role === "user";
  return (
    <div
      className={cn(
        "max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm",
        mine ? "self-end bg-primary text-primary-foreground" : "self-start bg-muted",
      )}
    >
      <span className="sr-only">{mine ? labels.you : labels.agent}: </span>
      {event.text}
    </div>
  );
}

/** A session: its events, oldest first, the newest in sight, then the turn running now
 * (`current`, its text growing as it streams); a composer that runs `send`,
 * and in its place Stop while a turn runs: the command, not an action of the view, which would
 * wait for `send` to end. */
export function ChatSession({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const events = (model.events ?? []) as SessionEvent[];
  const current = (Array.isArray(model.current) ? model.current : []) as SessionEvent[];
  const busy = model.busy === true;
  // the agent's text of the running turn, once it starts to come
  const answering = current.some((e) => e.role !== "user" && e.text);
  const streamed = current.map((e) => e.text).join("\n").length;
  const [text, setText] = useState("");
  const [failed, setFailed] = useState("");
  const end = useRef<HTMLDivElement>(null);
  // scrolls to the newest when the events change
  useEffect(() => {
    // a block, not an expression: Chromium's scrollIntoView answers a promise, which React would
    // take for the effect's cleanup
    end.current?.scrollIntoView?.({ block: "end" });
  }, [events.length, busy, streamed]);
  const send = () => {
    if (busy || !text.trim()) return;
    setFailed("");
    runOn(client, surfaceId, "send", { text });
    setText("");
  };
  const stop = () => {
    page
      ?.run(StopSession.id, { id: String(model.session ?? "") })
      .then(() => setFailed(""))
      .catch((e: unknown) => setFailed(String((e as Error)?.message ?? e)));
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  return (
    <div className="flex h-full min-h-64 flex-col gap-2">
      <ScrollArea className="min-h-0 flex-1 rounded-md border">
        <div className="flex flex-col gap-3 p-3">
          {events.length === 0 && !busy && current.length === 0 && (
            <p className="py-8 text-center text-sm text-muted-foreground">{labels.empty}</p>
          )}
          {events.map((event, i) => (
            <Message key={`${event.at}-${i}`} event={event} labels={labels} />
          ))}
          {current.map((event, i) => (
            <Message key={`current-${i}`} event={event} labels={labels} />
          ))}
          {busy && !answering && (
            <p className="animate-pulse self-start text-sm text-muted-foreground">
              {labels.thinking}
            </p>
          )}
          <div ref={end} />
        </div>
      </ScrollArea>
      {failed || model.status ? (
        <p role="alert" className="text-sm text-destructive">
          {failed || String(model.status)}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <Textarea
          value={text}
          placeholder={labels.placeholder}
          aria-label={labels.placeholder}
          className="max-h-40 min-h-10 flex-1 resize-none"
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        {busy ? (
          <Button aria-label={labels.stop} variant="outline" onClick={stop}>
            <Icon name="square" plain />
          </Button>
        ) : (
          <Button aria-label={labels.send} disabled={!text.trim()} onClick={send}>
            <Icon name="send" plain />
          </Button>
        )}
      </div>
    </div>
  );
}

function SessionRow({
  session,
  labels,
  run,
}: {
  session: Session;
  labels: Labels;
  run: (name: string, context?: object) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(session.title);
  const [confirm, setConfirm] = useState(false);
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
    <li className="group flex items-center gap-1">
      <Button
        variant="ghost"
        className="flex-1 justify-start truncate"
        onClick={() => run("open", { id: session.id })}
      >
        {session.title}
      </Button>
      <Button
        size="icon"
        variant="ghost"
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
        aria-label={`${labels.delete} ${session.title}`}
        onClick={() => setConfirm(true)}
      >
        <Icon name="trash-2" plain />
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {labels.delete} «{session.title}»
            </AlertDialogTitle>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{labels.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => run("delete", { id: session.id })}>
              {labels.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

/** The sessions, the last changed first: New, and per session Open, Rename and Delete. */
export function ChatSessions({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const sessions = (model.sessions ?? []) as Session[];
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
  return (
    <div className="flex flex-col gap-2">
      <Button size="sm" variant="outline" onClick={() => run("new")}>
        <Icon name="messages-square" plain />
        {labels.new}
      </Button>
      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{labels.empty}</p>
      ) : (
        <ul className="flex flex-col">
          {sessions.map((s) => (
            <SessionRow key={s.id} session={s} labels={labels} run={run} />
          ))}
        </ul>
      )}
      {model.status ? (
        <p role="alert" className="text-sm text-destructive">
          {String(model.status)}
        </p>
      ) : null}
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(CHAT_SESSION, ChatSession);
  renderer.component?.(CHAT_SESSIONS, ChatSessions);
  // the Sessions view's place: the aside column (its title and icon are its view type's too)
  renderer.surface?.({
    match: (id) => id.startsWith(SESSIONS_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "Chats"),
    icon: "messages-square",
    zone: "aside",
    width: 280,
  });
  // each session's tab is its view type's: its title (the session's, as its load says) and icon
}

export function start(context: ClientContext): void {
  page = context;
}
