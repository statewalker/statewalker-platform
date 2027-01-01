// What a person enters on a page: the fields and the page numbers that its queries use, and the forms
// that run an action of the project (statewalker/statewalker-root#1252, #1253).

import {
  Alert,
  AlertDescription,
  Button,
  Card,
  Checkbox,
  Icon,
  Input,
  Label,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import { RunScript } from "@statewalker/fragment.scripts/api";
import { run } from "@statewalker/fragment.sql-tables/page-engine";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import type { BlockOf, Field } from "../src/api.js";
import { entered } from "../src/page.js";
import type { Say } from "../src/texts.js";

type Choose = (name: string, value: string) => void;

/** How long after the last key a text is asked for (ms). */
const RESTS = 300;

const written = (value: unknown) => (value === null || value === undefined ? "" : String(value));

/** A field whose value the queries below it use, as it is typed. */
export function Entry({ block, choose }: { block: BlockOf<"input">; choose: Choose }) {
  const id = useId();
  // what is typed stays as it is while answers come for what was typed before
  const [typed, setTyped] = useState<string>();
  const waits = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(waits.current), []);
  const now = (value: string) => {
    clearTimeout(waits.current);
    choose(block.name, value);
  };
  if (block.kind === "checkbox")
    return (
      <div className="flex items-center gap-2 self-end pb-2">
        <Checkbox
          id={id}
          checked={block.value === true}
          onCheckedChange={(on) => now(String(on === true))}
        />
        <Label htmlFor={id}>{block.label}</Label>
      </div>
    );
  const type = block.kind === "text" ? "search" : block.kind;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{block.label}</Label>
      <Input
        id={id}
        type={type}
        step="any"
        className="h-8 w-56 max-w-full"
        value={typed ?? written(block.value)}
        placeholder={block.placeholder}
        onChange={(e) => {
          const { value } = e.currentTarget;
          setTyped(value);
          clearTimeout(waits.current);
          waits.current = setTimeout(() => choose(block.name, value), RESTS);
        }}
        onKeyDown={(e) => e.key === "Enter" && now(e.currentTarget.value)}
      />
    </div>
  );
}

/** The pages of a long result. */
export function Pages({
  block: { name, value, last, rows },
  say,
  choose,
}: {
  block: BlockOf<"pages">;
  say: Say;
  choose: Choose;
}) {
  const step = (to: number, icon: string, label: string) => (
    <Button
      size="icon-sm"
      variant="outline"
      aria-label={label}
      title={label}
      disabled={to < 1 || to > last}
      onClick={() => choose(name, String(to))}
    >
      <Icon name={icon} plain />
    </Button>
  );
  return (
    <nav className="flex flex-wrap items-center gap-3 text-sm">
      {step(value - 1, "chevron-left", say("view.previous"))}
      <span className="tabular-nums">{say("view.page", { page: value, last })}</span>
      {step(value + 1, "chevron-right", say("view.next"))}
      <span className="text-muted-foreground tabular-nums">
        {say("view.rows", { count: rows.toLocaleString() })}
      </span>
    </nav>
  );
}

type Told = { text: string; wrong?: boolean };

/** How long after an action the page is given to ask its queries again (ms). */
const FOLLOWS = 1500;

/** A form, whose values its action gets when it is sent: what is entered stays until that went well. */
export function Form({
  block,
  say,
  writes,
  busy,
  shown,
  asked,
}: {
  block: BlockOf<"form">;
  say: Say;
  writes: boolean;
  /** The page is being read or asked. */
  busy: boolean;
  /** The turn of the page's queries that is shown, and the last one that began. */
  shown: number;
  asked(): number;
}) {
  const id = useId();
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [told, setTold] = useState<Told>();
  const { fields, project, action, title, contents } = block;

  // a field that the page fills with another value: what was entered was not for that one
  const filled = JSON.stringify(fields.map((f) => [f.name, f.value]));
  const last = useRef(filled);
  useEffect(() => {
    if (last.current === filled) return;
    const before = new Map<string, unknown>(JSON.parse(last.current));
    last.current = filled;
    const other = (JSON.parse(filled) as [string, unknown][])
      .filter(([name, value]) => before.get(name) !== value)
      .map(([name]) => name);
    setEdited((all) => Object.fromEntries(Object.entries(all).filter(([n]) => !other.includes(n))));
  }, [filled]);

  // it went well: what was sent stays, and is not sent again, until the page shows the changed data
  const [sent, setSent] = useState<number>();
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (sent === undefined) return;
    const timer = setTimeout(() => setWaited(true), FOLLOWS);
    return () => clearTimeout(timer);
  }, [sent]);
  useEffect(() => {
    if (sent === undefined || (shown <= sent && (busy || !waited))) return;
    setSent(undefined);
    setWaited(false);
    setEdited({});
    setSending(false);
  }, [sent, shown, busy, waited]);

  const askedNow = useRef(asked);
  askedNow.current = asked;
  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setTold(undefined);
    const input = Object.fromEntries(
      fields.map(({ name, kind, value, options }) => {
        const text = edited[name];
        if (text === undefined) return [name, value];
        const option = options?.find((o) => written(o.value) === text);
        return [name, option ? option.value : entered(kind, text)];
      }),
    );
    try {
      const { state, answer, error, outdated } = await run(RunScript, {
        project,
        file: action,
        input,
      });
      if (state !== "ok") throw new Error(error?.message ?? state);
      const said = answer === undefined ? undefined : JSON.parse(answer);
      const text = typeof said === "string" && said ? said : say("view.sent");
      setTold({ text: outdated ? `${text} ${say("view.older")}` : text });
      // one that began before may have asked the data as they were
      setSent(askedNow.current());
    } catch (e) {
      setTold({ text: (e as Error).message, wrong: true });
      setSending(false);
    }
  };
  return (
    <Card className="gap-4 px-4 py-4 shadow-none">
      <form
        className="flex max-w-xl flex-col gap-4"
        {...(title && { "aria-labelledby": id })}
        onSubmit={(e) => void send(e)}
      >
        {title ? (
          <h3 id={id} className="font-medium text-sm">
            {title}
          </h3>
        ) : null}
        {contents ? <p className="text-muted-foreground text-sm">{contents}</p> : null}
        <fieldset disabled={!writes || sending} className="flex min-w-0 flex-col gap-3">
          {fields.map((field) =>
            field.kind === "hidden" ? null : (
              <FormField
                key={field.name}
                field={field}
                value={edited[field.name] ?? written(field.value)}
                change={(value) => setEdited((all) => ({ ...all, [field.name]: value }))}
              />
            ),
          )}
          <Button type="submit" size="sm" className="self-start">
            {sending ? say("view.sending") : (block.button ?? say("view.send"))}
          </Button>
        </fieldset>
        {writes ? null : <p className="text-muted-foreground text-xs">{say("view.reader")}</p>}
        {told?.wrong ? (
          <Alert variant="destructive">
            <AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">
              {told.text}
            </AlertDescription>
          </Alert>
        ) : (
          <output className="block text-muted-foreground text-sm empty:hidden">{told?.text}</output>
        )}
      </form>
    </Card>
  );
}

function FormField({
  field: { label, kind, required, placeholder, options },
  value,
  change,
}: {
  field: Field;
  value: string;
  change(value: string): void;
}) {
  const id = useId();
  const on = { id, value, required, placeholder };
  if (kind === "checkbox")
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={value === "true"}
          required={required ?? false}
          onCheckedChange={(now) => change(String(now === true))}
        />
        <Label htmlFor={id}>{label}</Label>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {options ? (
        <NativeSelect
          id={id}
          size="sm"
          required={required}
          value={value}
          onChange={(e) => change(e.currentTarget.value)}
        >
          {options.some((o) => written(o.value) === value) ? null : (
            // none is chosen for the person
            <NativeSelectOption value={value}>{value}</NativeSelectOption>
          )}
          {options.map((o) => (
            <NativeSelectOption key={written(o.value)} value={written(o.value)}>
              {o.label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : kind === "long" ? (
        <Textarea {...on} onChange={(e) => change(e.currentTarget.value)} />
      ) : (
        <Input {...on} type={kind} step="any" onChange={(e) => change(e.currentTarget.value)} />
      )}
    </div>
  );
}
