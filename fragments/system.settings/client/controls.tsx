// A setting's control, rendered from its schema: a choice for `enum`, a checkbox for a boolean, a
// field for a string or a number; with the "modified" marker and a reset of its own.
import {
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@statewalker/ui.view.shadcn";
import { useEffect, useState } from "react";
import type { FragmentSettings, Settings, SettingsField, SettingValue } from "../src/index.js";

/**
 * One setting: its label, its control, its description, the reason a value was refused
 * (`role="alert"`), and, while its value is not the default, a marker and a reset button.
 */
export function SettingControl({
  id,
  field,
  value,
  modified,
  scoped,
  text,
}: {
  id: string;
  field: SettingsField;
  value: SettingValue | undefined;
  modified: boolean;
  scoped: FragmentSettings;
  text: Settings["text"];
}) {
  const [problem, setProblem] = useState<string>();
  function store(next: unknown) {
    try {
      scoped.set(field.key, next);
      setProblem(undefined);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    }
  }
  const describedBy = field.description ? `${id}-description` : undefined;
  const marker = modified ? (
    <span className="flex items-center gap-1">
      <span
        data-testid="setting-modified"
        title={text("view.modified", "Modified")}
        className="size-1.5 rounded-full bg-primary"
      />
      <button
        type="button"
        data-testid="setting-reset"
        className="rounded px-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        title={text("view.reset-setting", "Reset to default")}
        aria-label={text("view.reset-setting", "Reset to default")}
        onClick={() => {
          scoped.reset(field.key);
          setProblem(undefined);
        }}
      >
        ↺
      </button>
    </span>
  ) : null;
  return (
    <div
      className="relative flex flex-col gap-1.5 border-l-2 border-transparent pl-3 data-[modified]:border-primary"
      data-setting={field.key}
      data-modified={modified || undefined}
    >
      {field.type === "boolean" ? (
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="checkbox"
            className="size-4 accent-primary"
            checked={value === true}
            aria-describedby={describedBy}
            onChange={(event) => store(event.target.checked)}
          />
          <Label htmlFor={id}>{field.title}</Label>
          {marker}
        </div>
      ) : (
        <>
          <div className="flex items-center gap-2">
            <Label htmlFor={id}>{field.title}</Label>
            {marker}
          </div>
          {field.enum ? (
            <Choice
              id={id}
              field={field}
              value={value}
              onChange={store}
              placeholder={text("view.choose", "Choose")}
            />
          ) : (
            <TextField id={id} field={field} value={value} onChange={store} />
          )}
        </>
      )}
      {field.description && (
        <p id={describedBy} className="m-0 text-xs text-muted-foreground">
          {field.description}
        </p>
      )}
      {problem && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {problem}
        </p>
      )}
    </div>
  );
}

interface ControlProps {
  id: string;
  field: SettingsField;
  value: SettingValue | undefined;
  onChange: (value: unknown) => void;
}

/**
 * An `enum`: a shadcn Select over the values, each shown by its label (Radix takes strings: the
 * values are matched back by position).
 */
function Choice({
  id,
  field,
  value,
  onChange,
  placeholder,
}: ControlProps & { placeholder: string }) {
  const options = field.enum ?? [];
  const index = options.indexOf(value as string | number);
  return (
    <Select
      value={index < 0 ? "" : String(index)}
      onValueChange={(picked) => onChange(options[Number(picked)])}
    >
      <SelectTrigger id={id} className="w-64">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option, i) => (
          <SelectItem key={String(option)} value={String(i)}>
            {field.enumTitles?.[i] ?? String(option)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A string or a number: a field, its text kept while it is being typed, stored as it changes. */
function TextField({ id, field, value, onChange }: ControlProps) {
  const numeric = field.type === "number" || field.type === "integer";
  const [text, setText] = useState(value === undefined ? "" : String(value));
  // A value changed elsewhere (a reset) shows; the text being typed stays while it matches.
  useEffect(() => {
    setText((current) => {
      const shown = value === undefined ? "" : String(value);
      return numeric && current !== "" && Number(current) === value ? current : shown;
    });
  }, [value, numeric]);
  return (
    <Input
      id={id}
      className="w-64"
      type={numeric ? "number" : "text"}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        const raw = event.target.value;
        onChange(numeric ? (raw.trim() === "" ? undefined : Number(raw)) : raw);
      }}
    />
  );
}
