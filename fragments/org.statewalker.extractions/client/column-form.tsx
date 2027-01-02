// A column as a person describes it: its name, what to find, its type and what the type takes. And the
// columns that a model proposes, to choose from.

import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useId, useState } from "react";
import { FIELD_TYPES, type Field, type FieldType } from "../src/api.js";
import { nameFrom } from "./cells.js";
import type { Say } from "./panel.js";

/** What is typed, as texts. */
interface Draft {
  name: string;
  description: string;
  type: FieldType;
  options: string;
  unit: string;
  digits: string;
  minimum: string;
  maximum: string;
  example: string;
  list: boolean;
  required: boolean;
}
const draftOf = (f?: Field): Draft => ({
  name: f?.name ?? "",
  description: f?.description ?? "",
  type: f?.type ?? "text",
  options: (f?.options ?? []).join("\n"),
  unit: f?.unit ?? "",
  digits: f?.digits?.toString() ?? "",
  minimum: f?.minimum?.toString() ?? "",
  maximum: f?.maximum?.toString() ?? "",
  example: f?.example ?? "",
  list: f?.list ?? false,
  required: f?.required ?? false,
});

const isNumber = (type: FieldType) => type === "integer" || type === "decimal";

/** The column of a draft: only what its type takes. */
export function fieldOf(d: Draft): Field {
  const text = (key: "description" | "unit" | "example") =>
    d[key].trim() ? { [key]: d[key].trim() } : {};
  const number = (key: "digits" | "minimum" | "maximum") =>
    d[key].trim() ? { [key]: Number(d[key].trim().replace(",", ".")) } : {};
  const options = [...new Set(d.options.split("\n").map((o) => o.trim()))].filter(Boolean);
  return {
    name: nameFrom(d.name),
    type: d.type,
    ...text("description"),
    ...(d.type === "choice" && options.length ? { options } : {}),
    ...text("example"),
    ...(d.required ? { required: true } : {}),
    ...(isNumber(d.type) ? { ...text("unit"), ...number("minimum"), ...number("maximum") } : {}),
    ...(d.type === "decimal" ? number("digits") : {}),
    ...(d.list && d.type !== "boolean" ? { list: true } : {}),
  };
}

export function ColumnForm(p: {
  field?: Field | undefined;
  say: Say;
  /** Fails with what is wrong, in words. */
  onSave(field: Field): Promise<void>;
  onClose(): void;
}) {
  const { say, field } = p;
  const id = useId();
  const [d, setD] = useState(() => draftOf(field));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const name = nameFrom(d.name);
  const row = (key: keyof Draft, label: string, control: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
      {control}
    </div>
  );
  const input = (
    key: "unit" | "digits" | "minimum" | "maximum" | "example",
    label: string,
    numeric?: boolean,
  ) =>
    row(
      key,
      label,
      <Input
        id={`${id}-${key}`}
        value={d[key]}
        {...(numeric ? { inputMode: "decimal" as const, pattern: "\\s*-?\\d*[.,]?\\d*\\s*" } : {})}
        onChange={(e) => setD({ ...d, [key]: e.target.value })}
      />,
    );
  const check = (key: "list" | "required", label: string) => (
    <div className="flex items-center gap-2">
      <Checkbox
        id={`${id}-${key}`}
        checked={d[key]}
        onCheckedChange={(v) => setD({ ...d, [key]: v === true })}
      />
      <Label htmlFor={`${id}-${key}`}>{label}</Label>
    </div>
  );
  const save = async () => {
    if (!name) return setError(say("column.latin"));
    setSaving(true);
    setError("");
    try {
      await p.onSave(fieldOf(d));
      p.onClose();
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && p.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {field ? say("column.title", { name: field.name }) : say("column.new")}
          </DialogTitle>
          <DialogDescription>{say("column.again")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {row(
            "name",
            say("column.name"),
            <>
              <Input
                id={`${id}-name`}
                value={d.name}
                required
                autoFocus
                onChange={(e) => setD({ ...d, name: e.target.value })}
              />
              {name && name !== d.name.trim() ? (
                <p className="text-xs text-muted-foreground">{say("column.named", { name })}</p>
              ) : null}
            </>,
          )}
          {row(
            "description",
            say("column.prompt"),
            <>
              <Textarea
                id={`${id}-description`}
                rows={3}
                maxLength={2000}
                value={d.description}
                aria-describedby={`${id}-hint`}
                onChange={(e) => setD({ ...d, description: e.target.value })}
              />
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {say("column.prompt.hint")}
              </p>
            </>,
          )}
          {row(
            "type",
            say("column.type"),
            <NativeSelect
              id={`${id}-type`}
              value={d.type}
              onChange={(e) => setD({ ...d, type: e.currentTarget.value as FieldType })}
            >
              {FIELD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {say(`column.type.${type}`)}
                </option>
              ))}
            </NativeSelect>,
          )}
          {d.type === "choice"
            ? row(
                "options",
                say("column.options"),
                <Textarea
                  id={`${id}-options`}
                  rows={4}
                  required
                  value={d.options}
                  onChange={(e) => setD({ ...d, options: e.target.value })}
                />,
              )
            : null}
          {isNumber(d.type) ? (
            <div className="grid grid-cols-2 gap-3">
              {input("unit", say("column.unit"))}
              {d.type === "decimal" ? input("digits", say("column.digits"), true) : <span />}
              {input("minimum", say("column.minimum"), true)}
              {input("maximum", say("column.maximum"), true)}
            </div>
          ) : null}
          {input("example", say("column.example"))}
          {d.type === "boolean" ? null : check("list", say("column.list"))}
          {check("required", say("column.required"))}
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={p.onClose}>
              {say("column.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {say("column.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Suggestions(p: {
  say: Say;
  ask(wish: string): Promise<Field[]>;
  add(fields: Field[]): Promise<void>;
  onClose(): void;
}) {
  const { say } = p;
  const id = useId();
  const [wish, setWish] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Field[]>();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const during = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const some = fields?.filter((f) => chosen.has(f.name)) ?? [];
  return (
    <Dialog open onOpenChange={(open) => !open && p.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{say("suggest.title")}</DialogTitle>
          <DialogDescription>{say("suggest.hint")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void during(async () => {
              if (some.length) {
                await p.add(some);
                return p.onClose();
              }
              const found = await p.ask(wish.trim());
              setFields(found);
              setChosen(new Set(found.map((f) => f.name)));
            });
          }}
        >
          {fields?.length ? (
            <ul className="flex flex-col gap-2">
              {fields.map((f) => (
                <li key={f.name} className="flex items-start gap-2">
                  <Checkbox
                    id={`${id}-${f.name}`}
                    className="mt-0.5"
                    checked={chosen.has(f.name)}
                    onCheckedChange={(on) => {
                      const now = new Set(chosen);
                      if (on === true) now.add(f.name);
                      else now.delete(f.name);
                      setChosen(now);
                    }}
                  />
                  <Label htmlFor={`${id}-${f.name}`} className="flex min-w-0 flex-col gap-0.5">
                    <span>
                      {f.name}{" "}
                      <span className="font-normal text-muted-foreground">
                        {say(`column.type.${f.type}`)}
                      </span>
                    </span>
                    {f.description ? (
                      <span className="text-xs font-normal text-muted-foreground">
                        {f.description}
                      </span>
                    ) : null}
                  </Label>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <Label htmlFor={`${id}-wish`}>{say("suggest.wish")}</Label>
              <Textarea
                id={`${id}-wish`}
                rows={2}
                maxLength={2000}
                value={wish}
                onChange={(e) => setWish(e.target.value)}
              />
            </>
          )}
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {busy && !fields?.length
              ? say("suggest.going")
              : fields && !fields.length && !busy
                ? say("suggest.none")
                : null}
          </p>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={p.onClose}>
              {say("column.cancel")}
            </Button>
            <Button type="submit" disabled={busy || (!!fields?.length && !some.length)}>
              {fields?.length ? say("suggest.add") : say("suggest.do")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
