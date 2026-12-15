// The editor's toolbar, on @portabletext/toolbar's hooks (state, keyboard shortcuts) and the
// shadcn buttons: undo and redo, the block style (paragraph, headings 1-4, more in its menu),
// bold, italic, strikethrough, inline code, link (the workbench's link dialog), bulleted,
// numbered and task lists, quote, code block and rule. A selected code block gets an edit strip
// under the toolbar (its language and code).
import { type PortableTextObject, useEditor } from "@portabletext/editor";
import {
  type ExtendAnnotationSchemaType,
  type ExtendBlockObjectSchemaType,
  type ExtendDecoratorSchemaType,
  type ExtendListSchemaType,
  type ExtendStyleSchemaType,
  type ToolbarAnnotationSchemaType,
  type ToolbarBlockObjectSchemaType,
  type ToolbarDecoratorSchemaType,
  type ToolbarListSchemaType,
  type ToolbarStyleSchemaType,
  useAnnotationButton,
  useAnnotationPopover,
  useBlockObjectButton,
  useBlockObjectPopover,
  useDecoratorButton,
  useHistoryButtons,
  useListButton,
  useStyleSelector,
  useToolbarSchema,
} from "@portabletext/toolbar";
import { dialogs } from "@statewalker/client.core";
import { textIn, useLanguage } from "@statewalker/file-editor.view.react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@statewalker/ui.view.shadcn";
import {
  Bold,
  ChevronDown,
  Code,
  CodeXml,
  Italic,
  Link,
  List,
  ListChecks,
  ListOrdered,
  type LucideIcon,
  Minus,
  Quote,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

const FRAGMENT = "org.statewalker.fragment-portable-text";
/** This fragment's texts in the interface language (its bundles in fragment.client.jsonc). */
export const t = textIn(FRAGMENT);

/** What a schema type is: its texts are `schema.<kind>.<name>` (`code` is a decorator and a block). */
export type SchemaKind = "style" | "decorator" | "list" | "annotation" | "block";

/** A schema type's name in the interface language, its title the fallback. */
export const schemaTitle = (
  type: { readonly name: string; readonly title?: string },
  kind: SchemaKind,
) => t(`schema.${kind}.${type.name}`, {}, type.title ?? type.name);

/** A keyboard shortcut as @portabletext/keyboard-shortcuts describes one: Ctrl (⌘ on a Mac). */
export function shortcut(key: string, modifiers: { shift?: boolean; alt?: boolean } = {}) {
  const apple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const shift = modifiers.shift ?? false;
  const alt = modifiers.alt ?? false;
  return {
    guard: (
      event: Pick<KeyboardEvent, "key" | "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">,
    ) =>
      (apple ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) &&
      event.shiftKey === shift &&
      event.altKey === alt &&
      (event.key.toLowerCase() === key.toLowerCase() ||
        event.code.toLowerCase() === `key${key}`.toLowerCase() ||
        event.code.toLowerCase() === `digit${key}`.toLowerCase()),
    keys: [
      apple ? "⌘" : "Ctrl",
      ...(alt ? ["Alt"] : []),
      ...(shift ? ["Shift"] : []),
      key.toUpperCase(),
    ],
  };
}

const keysOf = (s?: { keys: readonly string[] }) => (s ? s.keys.join("+") : undefined);

const DECORATORS: Record<string, { icon: LucideIcon; shortcut: ReturnType<typeof shortcut> }> = {
  strong: { icon: Bold, shortcut: shortcut("b") },
  em: { icon: Italic, shortcut: shortcut("i") },
  "strike-through": { icon: Strikethrough, shortcut: shortcut("x", { shift: true }) },
  code: { icon: Code, shortcut: shortcut("e") },
  underline: { icon: Underline, shortcut: shortcut("u") },
};

const STYLE_KEYS: Record<string, string> = {
  normal: "0",
  h1: "1",
  h2: "2",
  h3: "3",
  h4: "4",
  h5: "5",
  h6: "6",
};

const LISTS: Record<string, LucideIcon> = { bullet: List, number: ListOrdered, task: ListChecks };

const extendDecorator: ExtendDecoratorSchemaType = (decorator) => ({
  ...decorator,
  ...DECORATORS[decorator.name],
});
const extendStyle: ExtendStyleSchemaType = (style) =>
  STYLE_KEYS[style.name]
    ? { ...style, shortcut: shortcut(STYLE_KEYS[style.name] as string, { alt: true }) }
    : style.name === "blockquote"
      ? { ...style, icon: Quote, shortcut: shortcut("q", { alt: true }) }
      : style;
const extendList: ExtendListSchemaType = (list) => ({ ...list, icon: LISTS[list.name] });
const extendAnnotation: ExtendAnnotationSchemaType = (annotation) =>
  annotation.name === "link" ? { ...annotation, icon: Link, shortcut: shortcut("k") } : annotation;
const extendBlockObject: ExtendBlockObjectSchemaType = (object) =>
  object.name === "code"
    ? { ...object, icon: CodeXml, defaultValues: { language: "", code: "" } }
    : object.name === "horizontal-rule"
      ? { ...object, icon: Minus }
      : object;

/** A toolbar button: an icon, a tooltip with its shortcut, pressed when active. */
function ToolButton({
  label,
  keys,
  icon: Icon,
  active,
  disabled,
  onClick,
  testId,
}: {
  label: string;
  keys?: string;
  icon?: LucideIcon | React.ComponentType<{ className?: string }>;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={keys ? `${label} (${keys})` : label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      data-testid={testId}
      // Keep the editor's selection: a toolbar button never takes the focus on press.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`pointer-coarse:size-11! ${active ? "bg-accent text-accent-foreground" : "text-muted-foreground"}`}
    >
      {Icon ? <Icon className="size-4" /> : label}
    </Button>
  );
}

const Separator = () => <div aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border" />;

function HistoryButtons() {
  const editor = useEditor();
  const history = useHistoryButtons();
  const disabled = history.snapshot.matches("disabled");
  return (
    <>
      <ToolButton
        label={t("toolbar.undo", {}, "Undo")}
        keys={keysOf(shortcut("z"))}
        icon={Undo2}
        disabled={disabled}
        onClick={() => {
          history.send({ type: "history.undo" });
          editor.send({ type: "focus" });
        }}
      />
      <ToolButton
        label={t("toolbar.redo", {}, "Redo")}
        keys={keysOf(shortcut("z", { shift: true }))}
        icon={Redo2}
        disabled={disabled}
        onClick={() => {
          history.send({ type: "history.redo" });
          editor.send({ type: "focus" });
        }}
      />
    </>
  );
}

function StyleMenu({ styles }: { styles: readonly ToolbarStyleSchemaType[] }) {
  const editor = useEditor();
  const selector = useStyleSelector({ schemaTypes: styles });
  const active = selector.snapshot.context.activeStyle;
  const current = styles.find((s) => s.name === active);
  const choices = styles.filter((s) => s.name !== "blockquote");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={selector.snapshot.matches("disabled")}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 w-32 justify-between px-2 font-normal pointer-coarse:h-11!"
          aria-label={t("toolbar.block-style", {}, "Block style")}
          data-testid="pt-style"
          onMouseDown={(event) => event.preventDefault()}
        >
          <span className="truncate">
            {current
              ? schemaTitle(current, "style")
              : active
                ? active
                : t("schema.style.normal", {}, "Paragraph")}
          </span>
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-52"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editor.send({ type: "focus" });
        }}
      >
        {choices.map((style) => (
          <DropdownMenuItem
            key={style.name}
            data-active={style.name === active || undefined}
            className={style.name === active ? "bg-accent/60" : undefined}
            onSelect={() => selector.send({ type: "toggle", style: style.name })}
          >
            <span className={`sw-pt-style-${style.name}`}>{schemaTitle(style, "style")}</span>
            {style.shortcut && (
              <DropdownMenuShortcut>{keysOf(style.shortcut)}</DropdownMenuShortcut>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The quote button: the `blockquote` style toggled through the style selector. */
function QuoteButton({ styles }: { styles: readonly ToolbarStyleSchemaType[] }) {
  const editor = useEditor();
  const selector = useStyleSelector({ schemaTypes: styles });
  const quote = styles.find((s) => s.name === "blockquote");
  if (!quote) return null;
  return (
    <ToolButton
      label={schemaTitle(quote, "style")}
      keys={keysOf(quote.shortcut)}
      icon={Quote}
      active={selector.snapshot.context.activeStyle === "blockquote"}
      disabled={selector.snapshot.matches("disabled")}
      onClick={() => {
        selector.send({ type: "toggle", style: "blockquote" });
        editor.send({ type: "focus" });
      }}
    />
  );
}

function DecoratorButton({ schemaType }: { schemaType: ToolbarDecoratorSchemaType }) {
  const editor = useEditor();
  const button = useDecoratorButton({ schemaType });
  return (
    <ToolButton
      label={schemaTitle(schemaType, "decorator")}
      keys={keysOf(schemaType.shortcut)}
      icon={schemaType.icon}
      testId={`pt-${schemaType.name}`}
      active={button.snapshot.matches({ enabled: "active" })}
      disabled={button.snapshot.matches("disabled")}
      onClick={() => {
        button.send({ type: "toggle" });
        editor.send({ type: "focus" });
      }}
    />
  );
}

function ListButton({ schemaType }: { schemaType: ToolbarListSchemaType }) {
  const editor = useEditor();
  const button = useListButton({ schemaType });
  return (
    <ToolButton
      label={schemaTitle(schemaType, "list")}
      icon={schemaType.icon}
      testId={`pt-list-${schemaType.name}`}
      active={button.snapshot.matches({ enabled: "active" })}
      disabled={button.snapshot.matches("disabled")}
      onClick={() => {
        button.send({ type: "toggle" });
        editor.send({ type: "focus" });
      }}
    />
  );
}

/** The link button: the workbench's link dialog to add, change or remove a link. */
function LinkButton({ schemaType }: { schemaType: ToolbarAnnotationSchemaType }) {
  const editor = useEditor();
  const button = useAnnotationButton({ schemaType });
  const popover = useAnnotationPopover({ schemaTypes: [schemaType] });
  const asking = useRef(false);
  const existing = popover.snapshot.context.annotations.find((a) => a.value._type === "link");
  const active = button.snapshot.matches({ enabled: "active" }) || existing !== undefined;

  const ask = async () => {
    if (asking.current) return;
    asking.current = true;
    // The dialog takes the focus: the selection to link is the one before it.
    const at = editor.getSnapshot().context.selection;
    try {
      const href = typeof existing?.value.href === "string" ? existing.value.href : "";
      const answer = await dialogs.show(`${FRAGMENT}/link`, { href });
      const value = (answer.value ?? "").trim();
      if (answer.action === "remove" && existing) {
        popover.send({ type: "remove", schemaType });
      } else if (answer.action === "apply" && value) {
        if (existing) popover.send({ type: "edit", at: existing.at, props: { href: value } });
        else if (at)
          editor.send({
            type: "annotation.add",
            annotation: { name: schemaType.name, value: { href: value } },
            at,
          });
      }
    } finally {
      asking.current = false;
      editor.send({ type: "focus" });
    }
  };

  // Ctrl+K: the hook opens its own dialog state; ours is the workbench's dialog.
  const showing = button.snapshot.matches({ enabled: { inactive: "showing dialog" } });
  const askRef = useRef(ask);
  askRef.current = ask;
  useEffect(() => {
    if (!showing) return;
    button.send({ type: "close dialog" });
    void askRef.current();
  }, [showing, button]);

  return (
    <ToolButton
      label={
        active ? t("toolbar.edit-link", {}, "Edit link") : schemaTitle(schemaType, "annotation")
      }
      keys={keysOf(schemaType.shortcut)}
      icon={Link}
      testId="pt-link"
      active={active}
      disabled={button.snapshot.matches("disabled") && !existing}
      onClick={() => void ask()}
    />
  );
}

function InsertButton({
  schemaType,
  label,
}: {
  schemaType: ToolbarBlockObjectSchemaType;
  label: string;
}) {
  const editor = useEditor();
  const button = useBlockObjectButton({ schemaType });
  return (
    <ToolButton
      label={label}
      icon={schemaType.icon}
      testId={`pt-insert-${schemaType.name}`}
      disabled={button.snapshot.matches("disabled")}
      onClick={() => {
        button.send({ type: "insert", value: schemaType.defaultValues ?? {}, placement: "auto" });
        editor.send({ type: "focus" });
      }}
    />
  );
}

/** The selected code block's language and code, edited in a strip under the toolbar. */
function CodeBlockStrip({ schemaType }: { schemaType: ToolbarBlockObjectSchemaType }) {
  const editor = useEditor();
  const popover = useBlockObjectPopover({ schemaTypes: [schemaType] });
  const selected = popover.snapshot.context.blockObjects[0];
  const value = selected?.value as
    | (PortableTextObject & { code?: string; language?: string })
    | undefined;
  const [draft, setDraft] = useState({ code: "", language: "" });
  const key = value?._key;
  useEffect(() => {
    setDraft({ code: value?.code ?? "", language: value?.language ?? "" });
    // A new block selected: start from its value.
  }, [key]);
  if (!selected || !value) return null;
  const apply = (next: { code: string; language: string }) => {
    setDraft(next);
    editor.send({ type: "block.set", at: selected.at, props: next });
  };
  return (
    <div
      className="flex items-start gap-2 border-b bg-muted/40 px-3 py-2"
      data-testid="pt-code-strip"
    >
      <input
        aria-label={t("code.language", {}, "Language")}
        placeholder={t("code.language-placeholder", {}, "language")}
        value={draft.language}
        onChange={(event) => apply({ ...draft, language: event.target.value })}
        className="h-8 w-28 rounded-md border bg-background px-2 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <textarea
        aria-label={t("code.code", {}, "Code")}
        value={draft.code}
        rows={Math.min(12, Math.max(3, draft.code.split("\n").length))}
        spellCheck={false}
        onChange={(event) => apply({ ...draft, code: event.target.value })}
        className="min-h-8 flex-1 resize-y rounded-md border bg-background px-2 py-1 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => popover.send({ type: "remove", at: selected.at })}
      >
        {t("code.remove", {}, "Remove")}
      </Button>
    </div>
  );
}

const TOOLBAR_DECORATORS = ["strong", "em", "strike-through", "code"];

export function Toolbar({ end }: { end?: ReactNode }) {
  useLanguage();
  const schema = useToolbarSchema({
    extendDecorator,
    extendStyle,
    extendList,
    extendAnnotation,
    extendBlockObject,
  });
  const styles = schema.styles;
  const link = schema.annotations.find((a) => a.name === "link");
  const code = schema.blockObjects.find((o) => o.name === "code");
  const rule = schema.blockObjects.find((o) => o.name === "horizontal-rule");
  return (
    <>
      <div
        role="toolbar"
        aria-label={t("toolbar.label", {}, "Formatting")}
        data-testid="pt-toolbar"
        className="flex shrink-0 flex-wrap items-center gap-0.5 border-b bg-background px-2 py-1"
      >
        <HistoryButtons />
        <Separator />
        <StyleMenu styles={styles} />
        <Separator />
        {TOOLBAR_DECORATORS.map((name) => {
          const decorator = schema.decorators.find((d) => d.name === name);
          return decorator ? <DecoratorButton key={name} schemaType={decorator} /> : null;
        })}
        {link && <LinkButton schemaType={link} />}
        <Separator />
        {schema.lists.map((list) => (
          <ListButton key={list.name} schemaType={list} />
        ))}
        <QuoteButton styles={styles} />
        <Separator />
        {code && <InsertButton schemaType={code} label={schemaTitle(code, "block")} />}
        {rule && <InsertButton schemaType={rule} label={schemaTitle(rule, "block")} />}
        {end && <div className="ml-auto flex items-center gap-1">{end}</div>}
      </div>
      {code && <CodeBlockStrip schemaType={code} />}
    </>
  );
}
