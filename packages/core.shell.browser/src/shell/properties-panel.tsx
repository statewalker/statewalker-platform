// The Properties panel: the values of what is selected in the document worked in, or of the document
// itself, each a field in a row. An editor gives them (core.sdk/client's `properties`); of one that
// gives none, the tools of its paragraph or shape are shown.

import type { DocumentProperties, EditorTool, ToolValue } from "@statewalker/core.sdk/client";
import {
  Button,
  Checkbox,
  cn,
  Icon,
  Input,
  NativeSelect,
  Toolbar as ToolbarRow,
} from "@statewalker/core.ui.view-shadcn";
import { useState, useSyncExternalStore } from "react";
import { pageProperties } from "./document-properties.js";
import { ColorValue } from "./tool-color.js";
import { NumberValue } from "./tool-number.js";
import { ToolItem } from "./toolbox.js";
import { pageTools, titleOfTool } from "./tools.js";
import { useT } from "./workbench.js";

/** The registry's component: what this page's documents tell. */
export const Properties = () => <PropertiesPanel />;

export function PropertiesPanel({
  properties = pageProperties,
  tools = pageTools,
}: {
  properties?: typeof pageProperties;
  tools?: typeof pageTools;
}) {
  const t = useT();
  const followed = useSyncExternalStore(tools.subscribe, tools.followed);
  const told = useSyncExternalStore(properties.subscribe, properties.current);
  const document = useSyncExternalStore(tools.subscribe, tools.current);
  const acting = document?.value.filter((tool) => tool.atSelection) ?? [];
  // what the last document told is not of this one
  const shown = told?.panelId === followed ? told : undefined;
  if (shown) return <Fields key={shown.panelId} shown={shown.value} />;
  if (acting.length)
    return (
      <ToolbarRow aria-label={t("tools.ofParagraph", "Paragraph Tools")} className="gap-0.5">
        {acting.map((tool, i) => (
          <ToolItem
            key={tool.id}
            tool={tool}
            apart={i > 0 && acting[i - 1]?.group !== tool.group}
          />
        ))}
      </ToolbarRow>
    );
  return (
    <p className="text-sm text-muted-foreground">
      {t("properties.none", "No properties to show. Open a document, or select something in it.")}
    </p>
  );
}

function Fields({ shown }: { shown: DocumentProperties }) {
  const t = useT();
  const { fields, remove, add } = shown;
  return (
    <section
      aria-label={shown.of ?? t("properties.title", "Properties")}
      className="flex flex-col gap-2 text-sm"
    >
      {shown.of ? (
        <h3 className="truncate font-medium" title={shown.of}>
          {shown.of}
        </h3>
      ) : null}
      {fields.map((field, i) => {
        const title = titleOfTool(field, t);
        return (
          <div
            key={field.id}
            data-property={field.id}
            className={cn(
              "flex flex-wrap items-center gap-x-2 gap-y-0.5",
              i > 0 && fields[i - 1]?.group !== field.group && "border-t pt-2",
            )}
          >
            <span className="w-24 shrink-0 truncate text-muted-foreground" title={title}>
              {title}
            </span>
            <span className="min-w-28 flex-1">
              <Field field={field} title={title} />
            </span>
            {remove ? (
              <Button
                variant="ghost"
                size="icon"
                className="size-6 text-muted-foreground pointer-coarse:size-11"
                aria-label={t("properties.remove", "Remove {name}", { name: title })}
                title={t("properties.remove", "Remove {name}", { name: title })}
                onClick={() => remove(field.id)}
              >
                <Icon name="x" className="size-3.5" />
              </Button>
            ) : null}
          </div>
        );
      })}
      {add ? <Entered label={t("properties.add", "Add Property")} done={add} /> : null}
    </section>
  );
}

function Field({ field, title }: { field: EditorTool; title: string }) {
  const t = useT();
  const { value } = field;
  const off = field.enabled === false;
  if (!value)
    return (
      <Checkbox
        aria-label={title}
        checked={!!field.pressed}
        disabled={off}
        onCheckedChange={() => field.run?.()}
      />
    );
  switch (value.type) {
    case "choice":
      return (
        <NativeSelect
          aria-label={title}
          className="h-7 w-full py-0 text-sm"
          value={value.is}
          disabled={off}
          onChange={(e) => value.set(e.target.value)}
        >
          {value.choices.some((c) => c.id === value.is) ? null : <option value={value.is} />}
          {value.choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </NativeSelect>
      );
    case "number":
      return <NumberValue title={title} value={value} enabled={!off} />;
    case "color":
      return (
        <span className="flex items-center gap-1">
          <ColorValue
            title={t("properties.choose", "Choose {name}", { name: title })}
            value={value}
            enabled={!off}
          />
          <TextField title={title} is={value.is} set={value.set} off={off} />
        </span>
      );
    case "list":
      return <ListField title={title} value={value} off={off} />;
    default:
      return value.set ? (
        <TextField title={title} is={value.is} set={value.set} off={off} />
      ) : (
        <span className="break-words">{value.is}</span>
      );
  }
}

/** A text taken on Enter or as the field is left; Escape leaves it as it was. */
function TextField(p: { title: string; is: string; set(value: string): void; off: boolean }) {
  const [typed, setTyped] = useState<string>();
  const take = () => {
    if (typed !== undefined && typed !== p.is) p.set(typed);
    setTyped(undefined);
  };
  return (
    <Input
      aria-label={p.title}
      className="h-7 px-2 text-sm"
      value={typed ?? p.is}
      disabled={p.off}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={take}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Enter") take();
        else if (e.key === "Escape") setTyped(undefined);
      }}
    />
  );
}

function ListField(p: {
  title: string;
  value: Extract<ToolValue, { type: "list" }>;
  off: boolean;
}) {
  const t = useT();
  const { is, set } = p.value;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {is.map((word, i) => (
        <span
          key={word}
          className="inline-flex items-center gap-0.5 rounded-full bg-muted px-2 leading-5"
        >
          {word}
          {p.off ? null : (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              aria-label={t("properties.remove", "Remove {name}", { name: word })}
              onClick={() => set(is.filter((_, at) => at !== i))}
            >
              <Icon name="x" className="size-3" />
            </button>
          )}
        </span>
      ))}
      {p.off ? null : (
        <Entered
          label={t("properties.addTo", "Add to {name}", { name: p.title })}
          done={(word) => is.includes(word) || set([...is, word])}
        />
      )}
    </span>
  );
}

/** A field whose words are taken on Enter, and which is empty again. */
function Entered({ label, done }: { label: string; done(text: string): void }) {
  const [typed, setTyped] = useState("");
  return (
    <Input
      aria-label={label}
      placeholder={label}
      className="h-7 min-w-24 flex-1 px-2 text-sm"
      value={typed}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.key !== "Enter") return;
        e.preventDefault();
        const text = typed.trim();
        setTyped("");
        if (text) done(text);
      }}
    />
  );
}
