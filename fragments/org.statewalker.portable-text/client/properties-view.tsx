// The note's properties above its text (./properties.ts): a line each, its name and its value,
// with no frame. They are outside the editor's blocks, so that selecting everything in the text,
// or deleting it, leaves them alone.
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { t } from "./i18n.js";
import {
  type Entry,
  itemOf,
  newProperty,
  readProperties,
  type Value,
  withValue,
  writeProperties,
} from "./properties.js";

const FIELD =
  "min-w-0 rounded-sm bg-transparent px-1.5 py-0.5 outline-none hover:bg-muted/60 focus:bg-muted/60 disabled:hover:bg-transparent";

/** The names the application itself writes (a kept web page's, a site's contents), as a person reads
 * them; the file keeps its own. Any other is shown as it is. */
const NAMES: Readonly<Record<string, () => string>> = {
  title: () => t("property.title", {}, "Title"),
  address: () => t("property.address", {}, "Address"),
  read: () => t("property.read", {}, "Read on"),
  added: () => t("property.added", {}, "Added on"),
  sources: () => t("property.sources", {}, "Sources"),
  "when-files-change": () => t("property.when-files-change", {}, "When files change"),
};
const nameOf = (key: string) => (Object.hasOwn(NAMES, key) ? NAMES[key]?.() : undefined) ?? key;

const MOMENT = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)$/;
/** A moment as a person reads it, in the page's language; any other text as it is. */
const readable = (text: string) => {
  const at = MOMENT.test(text) ? new Date(text) : undefined;
  return at && !Number.isNaN(at.getTime())
    ? new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
        dateStyle: "long",
        timeStyle: "short",
      }).format(at)
    : text;
};

/** What is typed is the field's own while it has the focus: a text that YAML spells another way
 * (a space at its end) is not taken back under the cursor. */
function useTyped(value: string, onChange: (value: string) => void) {
  const [typed, setTyped] = useState<string>();
  return {
    value: typed ?? value,
    onChange: (e: { currentTarget: { value: string } }) => {
      setTyped(e.currentTarget.value);
      onChange(e.currentTarget.value);
    },
    onBlur: () => setTyped(undefined),
  };
}

function TextValue({
  value,
  label,
  reading,
  set,
}: {
  value: Value & { kind: "text" };
  label: string;
  reading: boolean;
  set(value: Value): void;
}) {
  // a date keeps its field while it is being typed, half of it no date
  const [type] = useState(() => (/^\d{4}-\d\d-\d\d$/.test(value.text) ? "date" : "text"));
  // the spelling the line had, so that a text quoted for a moment does not stay so
  const quote = useRef(value.quote);
  const field = useTyped(value.text, (text) =>
    set({ kind: "text", text: quote.current ? text : text.trim(), quote: quote.current }),
  );
  // a moment is spelled as the file has it while one is in its field
  const [inside, setInside] = useState(false);
  return (
    <input
      type={type}
      className={`${FIELD} ${type === "date" ? "justify-self-start" : "w-full"}`}
      aria-label={label}
      placeholder={reading ? "" : t("properties.empty", {}, "Empty")}
      disabled={reading}
      {...field}
      value={inside ? field.value : readable(field.value)}
      onFocus={() => setInside(true)}
      onBlur={() => {
        setInside(false);
        field.onBlur();
      }}
    />
  );
}

function ListValue({
  value,
  label,
  reading,
  set,
}: {
  value: Value & { kind: "list" };
  label: string;
  reading: boolean;
  set(value: Value): void;
}) {
  const [adding, setAdding] = useState("");
  const add = () => {
    const text = adding.trim();
    setAdding("");
    if (text && !value.items.some((item) => item.text === text))
      set({ ...value, items: [...value.items, itemOf(text)] });
  };
  const without = (at: number) => set({ ...value, items: value.items.filter((_, i) => i !== at) });
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1 px-1.5 py-0.5">
      {value.items.map((item, i) => (
        <span
          key={i}
          className="inline-flex items-center gap-0.5 rounded-full bg-muted px-2 leading-5"
        >
          {item.text}
          {reading ? null : (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("properties.remove-item", { item: item.text }, "Remove {item}")}
              onClick={() => without(i)}
            >
              <Icon name="x" className="size-3" />
            </button>
          )}
        </span>
      ))}
      {reading ? null : (
        <input
          className="min-w-16 flex-1 bg-transparent outline-none"
          aria-label={label}
          placeholder={value.items.length ? "" : t("properties.empty", {}, "Empty")}
          value={adding}
          onChange={(e) => setAdding(e.currentTarget.value)}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !adding && value.items.length)
              without(value.items.length - 1);
          }}
        />
      )}
    </div>
  );
}

/** YAML as text: a value that is more than a line, or a front matter that is no list of keys. */
function YamlValue({
  yaml,
  label,
  reading,
  set,
}: {
  yaml: string;
  label: string;
  reading: boolean;
  set(yaml: string): void;
}) {
  const field = useTyped(yaml, set);
  return (
    <textarea
      className={`${FIELD} w-full resize-none font-mono text-[0.9em]`}
      aria-label={label}
      spellCheck={false}
      disabled={reading}
      rows={field.value.split("\n").length}
      {...field}
    />
  );
}

/** The line that adds a property: its name, then Enter. */
function NewProperty({
  taken,
  focused,
  add,
  leave,
}: {
  taken: ReadonlySet<string>;
  focused: boolean;
  add(key: string): void;
  leave(): void;
}) {
  const [key, setKey] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focused) field.current?.focus();
  }, [focused]);
  const done = () => {
    const name = key.trim();
    setKey("");
    if (name && !taken.has(name)) add(name);
    else leave();
  };
  return (
    <input
      ref={field}
      className={`${FIELD} w-full text-muted-foreground`}
      aria-label={t("properties.new", {}, "New property")}
      placeholder={t("properties.name", {}, "Property name")}
      value={key}
      onChange={(e) => setKey(e.currentTarget.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === "Escape") {
          setKey("");
          leave();
        }
      }}
    />
  );
}

/** The properties of a note: `markdown` is its front matter, "" when it has none. `adding` shows
 * the line for a new one, which the editor's "Add Property" opens. */
export function Properties({
  markdown,
  reading,
  adding,
  setAdding,
  onChange,
}: {
  markdown: string;
  reading: boolean;
  adding: boolean;
  setAdding(on: boolean): void;
  onChange(markdown: string): void;
}) {
  const added = useRef<string | undefined>(undefined);
  const list = useRef<HTMLDivElement>(null);
  // a new property's value is typed next
  useEffect(() => {
    const key = added.current;
    if (key === undefined) return;
    added.current = undefined;
    [...(list.current?.querySelectorAll<HTMLElement>("[data-property]") ?? [])]
      .find((row) => row.dataset.property === key)
      ?.querySelector<HTMLElement>("input:not([type=checkbox])")
      ?.focus();
  });
  const entries = markdown ? readProperties(markdown) : [];
  if (!entries)
    return (
      <Frame>
        <YamlValue
          yaml={markdown}
          label={t("schema.block.properties", {}, "Properties")}
          reading={reading}
          set={onChange}
        />
      </Frame>
    );
  const has = (key: string) => entries.some((entry) => entry.key === key);
  // the code by which a kept web page is known to be unchanged is no property for a person
  const marked = has("address") && has("read");
  const shown = entries.filter(({ key }) => key !== undefined && !(marked && key === "mark"));
  if (!shown.length && !adding) return null;
  const put = (entry: Entry, value: Value) =>
    onChange(writeProperties(entries.map((e) => (e === entry ? withValue(entry, value) : e))));
  return (
    <Frame>
      <div ref={list} className="grid gap-px">
        {shown.map((entry) => {
          const key = entry.key as string;
          const value = entry.value as Value;
          const set = (next: Value) => put(entry, next);
          return (
            <div
              key={key}
              data-property={key}
              className="group/property grid grid-cols-[minmax(5rem,9rem)_minmax(0,1fr)_1.5rem] items-start gap-2 pointer-coarse:items-center"
            >
              <span className="truncate py-0.5 text-muted-foreground" title={key}>
                {nameOf(key)}
              </span>
              {value.kind === "check" ? (
                <input
                  type="checkbox"
                  className="ms-1.5 mt-1.5 size-3.5 justify-self-start accent-primary"
                  aria-label={nameOf(key)}
                  checked={value.on}
                  disabled={reading}
                  onChange={(e) => set({ kind: "check", on: e.currentTarget.checked })}
                />
              ) : value.kind === "list" ? (
                <ListValue value={value} label={nameOf(key)} reading={reading} set={set} />
              ) : value.kind === "yaml" ? (
                <YamlValue
                  // the lines under the key, without the end of the key's own
                  yaml={value.yaml.replace(/^\n/, "")}
                  label={nameOf(key)}
                  reading={reading}
                  set={(yaml) =>
                    set({ kind: "yaml", yaml: value.yaml.startsWith("\n") ? `\n${yaml}` : yaml })
                  }
                />
              ) : (
                <TextValue value={value} label={nameOf(key)} reading={reading} set={set} />
              )}
              {reading ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 min-w-6 text-muted-foreground opacity-0 focus-visible:opacity-100 group-hover/property:opacity-100 pointer-coarse:opacity-100"
                  aria-label={t("properties.remove", { key: nameOf(key) }, "Remove {key}")}
                  onClick={() => onChange(writeProperties(entries.filter((e) => e !== entry)))}
                >
                  <Icon name="x" className="size-3.5" />
                </Button>
              )}
            </div>
          );
        })}
      </div>
      {adding && !reading ? (
        <NewProperty
          taken={new Set(entries.flatMap((entry) => entry.key ?? []))}
          focused
          leave={() => setAdding(false)}
          add={(key) => {
            added.current = key;
            setAdding(false);
            onChange(writeProperties([...entries, newProperty(key)]));
          }}
        />
      ) : null}
    </Frame>
  );
}

const Frame = ({ children }: { children: ReactNode }) => (
  <section
    className="mb-4 text-sm"
    aria-label={t("schema.block.properties", {}, "Properties")}
    data-testid="pt-properties"
  >
    {children}
  </section>
);
