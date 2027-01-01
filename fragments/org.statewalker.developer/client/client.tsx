// The start page (src/start.ts): where a person says what they want to make. The sentence, what the
// project starts from, and examples that fill the field; or why no agent would answer, with the way
// to put it right and the way without one.

import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { MissingNote, useModel } from "@statewalker/core.shell.browser";
import { Button, Icon, NativeSelect, Textarea } from "@statewalker/core.ui.view-shadcn";
import { NewProject } from "@statewalker/fragment.build/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type KeyboardEvent, useId, useRef, useState } from "react";
import { MAX_SENTENCE, Make, START_PANEL } from "../src/api.js";
import type { StartModel } from "../src/start.js";

/** The page, which runs commands as its member. */
let run: ClientContext["run"] | undefined;
const call = (command: { id: string }, args: object = {}) =>
  run?.(command.id, args) ?? Promise.reject(new Error("The page is not ready"));
const reasonOf = (e: unknown) => String((e as Error)?.message ?? e);

export function StartPanel({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Partial<StartModel>;
  const { templates = [], examples = [], usual = "", missing, labels = {} } = model;
  const [text, setText] = useState("");
  const [template, setTemplate] = useState("");
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const go = async () => {
    if (!text.trim() || making || missing) return;
    setFailed("");
    setMaking(true);
    try {
      // the page goes with its view, once the chat is there
      await call(Make, { text, ...(template ? { template } : {}) });
    } catch (e) {
      setFailed(reasonOf(e));
    } finally {
      setMaking(false);
    }
  };
  const other = (command: { id: string }, args?: object) =>
    void call(command, args).catch((e) => setFailed(reasonOf(e)));
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    void go();
  };

  return (
    <div className="sw-chat mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 py-8 sm:pt-[14vh]">
      <h1 id={id} className="sw-greeting pb-3 text-center text-2xl text-balance sm:text-3xl">
        {labels.title}
      </h1>
      <MissingNote
        missing={missing}
        onAct={() => {
          const [act] = missing?.actions ?? [];
          if (act) other({ id: act.command }, act.args);
        }}
      />
      <div className="sw-composer relative flex items-end gap-2">
        <Textarea
          ref={field}
          value={text}
          rows={3}
          maxLength={MAX_SENTENCE}
          readOnly={making}
          placeholder={labels.placeholder}
          aria-labelledby={id}
          className="max-h-60 min-h-10 flex-1 resize-none"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
        />
        <Button
          aria-label={labels.send}
          disabled={!text.trim() || making || !!missing}
          onClick={() => void go()}
        >
          <Icon name="send" plain />
        </Button>
      </div>
      <div role="status" className="text-sm text-muted-foreground empty:hidden">
        {making ? labels.making : null}
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-destructive">
          {failed}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {templates.length > 1 ? (
          <div className="flex min-w-0 max-w-full items-center gap-2">
            <label htmlFor={`${id}-from`} className="shrink-0 text-muted-foreground">
              {labels.template}
            </label>
            <NativeSelect
              id={`${id}-from`}
              value={template || usual}
              disabled={making}
              onChange={(e) => setTemplate(e.target.value)}
            >
              {templates.map(({ id, title, description }) => (
                <option key={id} value={id}>
                  {`${title}: ${description}`}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : null}
      </div>
      {examples.length ? (
        <section
          aria-label={labels.examples}
          className="flex flex-wrap items-center justify-center gap-2 pt-4"
        >
          {examples.map((example) => (
            <Button
              key={example}
              size="sm"
              variant="outline"
              className="h-auto max-w-full whitespace-normal py-1.5"
              disabled={making}
              onClick={() => {
                setText(example);
                field.current?.focus();
              }}
            >
              {example}
            </Button>
          ))}
        </section>
      ) : null}
      <div className="flex flex-wrap items-center justify-center gap-x-2 pt-2 text-sm text-muted-foreground">
        <span>{labels.ownWhy}</span>
        <Button size="sm" variant="link" disabled={making} onClick={() => other(NewProject)}>
          {labels.own}
        </Button>
      </div>
    </div>
  );
}

/** Called once by the page. */
export function start(context: ClientContext): void {
  run = context.run;
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(START_PANEL, StartPanel);
}
