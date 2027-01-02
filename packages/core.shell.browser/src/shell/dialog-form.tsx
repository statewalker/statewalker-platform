// A command's dialog (system.workbench `DialogSpec`) as the page draws it: its text, a form of its
// inputs, its choices as buttons. What is typed stays here until a choice is made.

import { folderHandles } from "@statewalker/core.host.browser";
import {
  Button,
  Icon,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import type { DialogChoice, DialogInput, DialogSpec } from "@statewalker/system.workbench/api";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "./dialog.js";
import { useT } from "./workbench.js";

type Values = Record<string, string | boolean>;

type PickerWindow = {
  showDirectoryPicker?(o: { mode: string }): Promise<FileSystemDirectoryHandle>;
};

/** What a yes would change, in the colours of a comparison of files (org.statewalker.compare); the
 * signs stay for whoever does not see these. */
function Changes({ text }: { text: string }) {
  const t = useT();
  const lines = text.split("\n").map((line, n) => ({ line, n }));
  return (
    <section
      aria-label={t("dialog.changes", "Changes")}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: what scrolls is reached with the keyboard
      tabIndex={0}
      className="max-h-[50vh] overflow-auto rounded-md border text-sm"
    >
      {lines.map(({ line, n }) => (
        <div
          key={n}
          className={`min-h-5 px-3 py-0.5 break-words whitespace-pre-wrap ${
            line.startsWith("- ")
              ? "bg-destructive/10"
              : line.startsWith("+ ")
                ? "bg-[color-mix(in_oklab,oklch(0.65_0.17_150)_14%,transparent)]"
                : "text-muted-foreground"
          }`}
        >
          {line}
        </div>
      ))}
    </section>
  );
}

export function DialogView({
  dialog,
  answer,
}: {
  dialog: DialogSpec;
  answer(choice: string, values: Values): void;
}) {
  const form = useRef<HTMLFormElement>(null);
  const inputs = dialog.inputs ?? [];
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(
      inputs.map((i) => [i.name, i.value ?? (i.type === "checkbox" ? false : "")]),
    ),
  );
  /** The folder input the person was asked for and did not pick. */
  const [unpicked, setUnpicked] = useState<string>();
  const t = useT();
  const given: DialogChoice[] = dialog.choices ?? [
    { id: "ok", label: t("dialog.ok", "OK"), variant: "primary" },
    { id: "cancel", label: t("dialog.cancel", "Cancel") },
  ];
  // Cancel is the last one in every dialog
  const choices = [...given].sort((a, b) => Number(a.id === "cancel") - Number(b.id === "cancel"));
  const primary = choices.find((c) => c.variant === "primary") ?? choices[0];
  // What has the keys as the dialog opens: the main choice; the harmless one where the main one can't
  // be undone; and none for one that interrupts: the person may be typing something else.
  const harmful = choices.some((c) => c.variant === "destructive");
  const first = dialog.interrupts
    ? undefined
    : harmful
      ? choices.find((c) => c.id === "cancel")
      : primary;
  // more than three choices do not fit a row of buttons: they are a list, Cancel stays below
  const listed = choices.length > 3 ? choices.filter((c) => c.id !== "cancel") : [];
  const choose = (c: DialogChoice) => {
    if (c === primary && inputs.length) {
      // the browser points at the first field that is needed and empty; a folder is a button
      if (form.current?.reportValidity() === false) return;
      const missing = inputs.find((i) => i.type === "folder" && i.required && !values[i.name]);
      setUnpicked(missing?.name);
      if (missing) return;
    }
    answer(c.id, values);
  };
  const button = (c: DialogChoice, className?: string) => (
    <Button
      key={c.id}
      data-first={c === first || undefined}
      className={className}
      variant={
        c.variant === "primary"
          ? "default"
          : c.variant === "destructive"
            ? "destructive"
            : "outline"
      }
      onClick={() => choose(c)}
    >
      {c.label}
    </Button>
  );
  /** One of a list: its label, and under it what it means. */
  const entry = (c: DialogChoice) =>
    c.help ? (
      <Button
        key={c.id}
        data-first={c === first || undefined}
        variant="outline"
        className="h-auto w-full flex-col items-start gap-0.5 py-2 text-start whitespace-normal"
        aria-labelledby={`dlg-choice-${c.id}`}
        aria-describedby={`dlg-choice-${c.id}-help`}
        onClick={() => choose(c)}
      >
        <span id={`dlg-choice-${c.id}`}>{c.label}</span>
        <span id={`dlg-choice-${c.id}-help`} className="text-xs font-normal text-muted-foreground">
          {c.help}
        </span>
      </Button>
    ) : (
      button(c, "w-full justify-start")
    );
  return (
    <Dialog
      title={dialog.title}
      description={dialog.message}
      quiet={dialog.interrupts === true}
      onEscape={() => answer("cancel", values)}
      footer={choices.filter((c) => !listed.includes(c)).map((c) => button(c))}
    >
      {dialog.changes ? <Changes text={dialog.changes} /> : null}
      {listed.length ? <div className="grid gap-2">{listed.map(entry)}</div> : null}
      {dialog.problem ? (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
          <Icon name="alert" plain className="mt-0.5 size-4 shrink-0" />
          {dialog.problem}
        </p>
      ) : null}
      {inputs.length ? (
        <form
          ref={form}
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (primary) choose(primary);
          }}
        >
          {inputs.map((input) => (
            <Field
              key={input.name}
              input={input}
              value={values[input.name] ?? ""}
              unpicked={unpicked === input.name}
              onChange={(value, folder) =>
                setValues((v) => ({
                  ...v,
                  ...(input.names && folder && !v[input.names] ? { [input.names]: folder } : {}),
                  [input.name]: value,
                }))
              }
            />
          ))}
          <button type="submit" hidden />
        </form>
      ) : null}
    </Dialog>
  );
}

/** One input: its label, its control and its help. `folder`: the name of the folder picked. */
function Field({
  input,
  value,
  unpicked,
  onChange,
}: {
  input: DialogInput;
  value: string | boolean;
  unpicked: boolean;
  onChange(value: string | boolean, folder?: string): void;
}) {
  const id = `dlg-${input.name}`;
  /** Its text was selected: once, as the dialog opens. */
  const selected = useRef(false);
  const help = input.help ? (
    <p id={`${id}-help`} className="text-xs text-muted-foreground">
      {input.help}
    </p>
  ) : null;
  const described = input.help ? { "aria-describedby": `${id}-help` } : {};
  if (input.type === "checkbox")
    return (
      <div className="grid gap-1.5">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={!!value}
            onChange={(e) => onChange(e.target.checked)}
            {...described}
          />
          {input.label}
        </label>
        {help}
      </div>
    );
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{input.label}</Label>
      {input.type === "select" ? (
        <Select value={String(value)} onValueChange={(v) => onChange(String(v))}>
          <SelectTrigger id={id} className="w-full" {...described}>
            {/* the value of none is no value to the control: its words stand there all the same */}
            <SelectValue placeholder={input.options?.find((o) => o.value === "")?.label} />
          </SelectTrigger>
          <SelectContent className="z-[1100]">
            {(input.options ?? []).map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : input.type === "folder" ? (
        <FolderInput
          id={id}
          label={input.label}
          value={String(value)}
          missing={unpicked}
          onChange={onChange}
        />
      ) : input.type === "multiline" ? (
        <Textarea
          id={id}
          name={input.name}
          className="max-h-[50vh] min-h-40"
          placeholder={input.placeholder}
          required={input.required}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          {...described}
        />
      ) : (
        <Input
          id={id}
          name={input.name}
          type={input.type === "password" ? "password" : "text"}
          autoComplete={input.type === "password" ? "new-password" : "off"}
          placeholder={input.placeholder}
          required={input.required}
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
          onFocus={(e) => {
            if (input.select !== "stem" || selected.current) return;
            selected.current = true;
            const dot = e.target.value.lastIndexOf(".");
            e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
          }}
          {...described}
        />
      )}
      {help}
    </div>
  );
}

/** A folder of this computer, picked in the click (the browser asks for one). Its handle is kept in
 * this browser under a new key, the input's value; one kept in another browser has no name here. */
function FolderInput({
  id,
  label,
  value,
  missing,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  missing: boolean;
  onChange(value: string, folder: string): void;
}) {
  const t = useT();
  const [name, setName] = useState("");
  const [failed, setFailed] = useState("");
  const pick = (window as PickerWindow).showDirectoryPicker;
  useEffect(() => {
    if (!value) return;
    let gone = false;
    folderHandles.get(value).then(
      (handle) =>
        gone || setName(handle?.name ?? t("dialog.folderElsewhere", "In another browser")),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [value, t]);
  const choose = async () => {
    setFailed("");
    try {
      const folder = await pick?.call(window, { mode: "readwrite" });
      if (!folder) return;
      const key = await folderHandles.keep(folder);
      setName(folder.name);
      onChange(key, folder.name);
    } catch (e) {
      // the picker closed without a choice
      if ((e as Error)?.name !== "AbortError") setFailed(String((e as Error)?.message ?? e));
    }
  };
  const pickIt = t("dialog.chooseFolder", "Choose a Folder…");
  const said =
    failed ||
    (pick
      ? missing && !value
        ? t("dialog.folderMissing", "Choose a folder first")
        : ""
      : t("dialog.folderUnsupported", "This browser cannot open a folder of the computer"));
  return (
    <>
      <div className="flex min-w-0 items-center gap-2">
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={!pick}
          aria-label={`${label}: ${pickIt}`}
          onClick={() => void choose()}
        >
          <Icon name="folder-open" plain />
          {pickIt}
        </Button>
        <span className="min-w-0 truncate text-sm" data-folder={name || undefined}>
          {value ? name : ""}
        </span>
      </div>
      {said ? (
        <p role="alert" className="text-xs text-destructive">
          {said}
        </p>
      ) : null}
    </>
  );
}
