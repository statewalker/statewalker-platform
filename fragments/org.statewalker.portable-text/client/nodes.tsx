// How the editor draws each type of the schema: text blocks by style and list item, the marks,
// links, and the block objects Markdown gives (code blocks, tables, images, rules, HTML,
// callouts), the objects as non-editable blocks; the Markdown none of them holds as its text, to
// edit in place. Registered once through NodePlugin (module
// scope: a new array would re-register on every keystroke).
import {
  defineAnnotation,
  defineBlockObject,
  defineDecorator,
  defineInlineObject,
  defineTextBlock,
  type PortableTextObject,
  type PortableTextTextBlock,
  useEditor,
} from "@portabletext/editor";
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { callIn, type EmbeddedCall, isViewBlock } from "@statewalker/system.files/embeds";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { cellOf } from "./cells/note.js";
import { CellBlock } from "./cells/page.js";
import { languageOf } from "./document.js";
import { t } from "./i18n.js";
import {
  FileImage,
  HEADINGS,
  noteIn,
  ShownCall,
  ShownPicture,
  StaticBlocks,
  safeHref,
  str,
  useFile,
} from "./static.js";

/** Whether the note is only read, what opens a link's target, and what shows it beside the link
 * while the pointer rests there. */
export const Page = createContext<{
  reading: boolean;
  follow(href: string, link: HTMLElement, newTab?: boolean): void;
  rest(href: string, link: HTMLElement | undefined): void;
}>({
  reading: false,
  follow() {},
  rest() {},
});

const textBlock = defineTextBlock({
  type: "block",
  render: ({ attributes, children, node, path }) => {
    const block = node as PortableTextTextBlock & { checked?: boolean };
    const style = block.style ?? "normal";
    if (block.listItem) {
      return (
        <div
          {...attributes}
          className="sw-pt-li"
          data-list-item={block.listItem}
          data-level={Math.min(block.level ?? 1, 4)}
          data-style={style}
        >
          {block.listItem === "task" && <TaskBox checked={!!block.checked} path={path} />}
          <div className="sw-pt-li-body">{children}</div>
        </div>
      );
    }
    const heading = HEADINGS[style as keyof typeof HEADINGS];
    if (heading) {
      const Tag = heading;
      return (
        <Tag {...attributes} className="sw-pt-block">
          {children}
        </Tag>
      );
    }
    if (style === "blockquote") {
      return (
        <blockquote {...attributes} className="sw-pt-block">
          {children}
        </blockquote>
      );
    }
    return (
      <p {...attributes} className="sw-pt-block">
        {children}
      </p>
    );
  },
});

/** A task item's checkbox: toggles the block's `checked`, while reading too. */
function TaskBox({ checked, path }: { checked: boolean; path: unknown }) {
  const editor = useEditor();
  const { reading } = useContext(Page);
  return (
    <span contentEditable={false} className="sw-pt-task">
      <input
        type="checkbox"
        checked={checked}
        aria-label={checked ? t("task.done", {}, "Done") : t("task.todo", {}, "To do")}
        onChange={() => {
          // the editor takes no change while it is read-only
          if (reading) editor.send({ type: "update readOnly", readOnly: false });
          editor.send({
            type: "block.set",
            at: path as never,
            props: { checked: !checked },
          });
          if (reading) editor.send({ type: "update readOnly", readOnly: true });
        }}
      />
    </span>
  );
}

const decorators = [
  defineDecorator({ type: "strong", render: ({ children }) => <strong>{children}</strong> }),
  defineDecorator({ type: "em", render: ({ children }) => <em>{children}</em> }),
  defineDecorator({
    type: "code",
    render: ({ children }) => <code className="sw-pt-code">{children}</code>,
  }),
  defineDecorator({ type: "strike-through", render: ({ children }) => <s>{children}</s> }),
  defineDecorator({ type: "underline", render: ({ children }) => <u>{children}</u> }),
];

const link = defineAnnotation({
  type: "link",
  render: ({ annotation, children }) => <LinkText href={str(annotation.href)}>{children}</LinkText>,
});

/** A link: a click follows it in the note's own tab, Ctrl+click (⌘ on a Mac) or the middle button in
 * a new one. A click that ends a selection of text selects it. */
function LinkText({ href, children }: { href: string; children: ReactNode }) {
  const { follow, rest } = useContext(Page);
  return (
    <a
      className="sw-pt-link"
      href={safeHref(href)}
      title={href}
      onMouseEnter={(event) => rest(href, event.currentTarget)}
      onMouseLeave={() => rest(href, undefined)}
      onClick={(event) => {
        event.preventDefault();
        const newTab = event.ctrlKey || event.metaKey;
        if (newTab || getSelection()?.isCollapsed !== false)
          follow(href, event.currentTarget, newTab);
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        follow(href, event.currentTarget, true);
      }}
    >
      {children}
    </a>
  );
}

/** A non-editable block: the drawing, then the engine's caret anchor. */
function ObjectBlock({
  attributes,
  children,
  selected,
  label,
  body,
}: {
  attributes: Record<string, unknown>;
  children: ReactNode;
  selected: boolean;
  label?: string;
  body: ReactNode;
}) {
  return (
    <div {...attributes} className="sw-pt-object" data-selected={selected || undefined}>
      <div contentEditable={false}>
        {label && <div className="sw-pt-object-label">{label}</div>}
        {body}
      </div>
      {children}
    </div>
  );
}

/** A code block: its language and its code are fields of the document. One marked as a cell shows
 * what its code gives. */
function CodeBlock({ node, path }: { node: PortableTextObject; path: unknown }) {
  const { reading } = useContext(Page);
  const cell = cellOf(str(node.language));
  const code = reading ? (
    <pre className="sw-pt-pre">{str(node.code) || " "}</pre>
  ) : (
    <>
      <OwnField
        value={str(node.language)}
        field="language"
        label={t("code.language", {}, "Language")}
        placeholder={t("code.label", {}, "code")}
        path={path}
        line
      />
      <OwnField
        value={str(node.code)}
        field="code"
        label={t("code.code", {}, "Code")}
        path={path}
      />
    </>
  );
  const call = isViewBlock(str(node.language)) ? callIn(str(node.code)) : undefined;
  if (call) return <ViewBlock call={call} code={code} />;
  if (!cell) return code;
  return <CellBlock id={node._key} empty={!str(node.code)} echo={cell.echo} code={code} />;
}

/** A block that names a call: the view it shows, its code behind a button. */
function ViewBlock({ call, code }: { call: EmbeddedCall; code: ReactNode }) {
  const [open, setOpen] = useState(false);
  const label = open ? t("cells.hide", {}, "Hide code") : t("cells.show", {}, "Show code");
  return (
    <div className="sw-pt-cell">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="sw-pt-cell-code size-6 text-muted-foreground"
        aria-label={label}
        aria-expanded={open}
        title={label}
        onClick={() => setOpen(!open)}
      >
        <Icon name="code-xml" className="size-4" />
      </Button>
      <ShownCall call={call}>{open ? null : code}</ShownCall>
      {open ? code : null}
    </div>
  );
}

const codeBlock = defineBlockObject({
  type: "code",
  render: ({ attributes, children, node, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      body={<CodeBlock node={node} path={path} />}
    >
      {children}
    </ObjectBlock>
  ),
});

const image = defineBlockObject({
  type: "image",
  render: ({ attributes, children, node, selected }) => (
    <ObjectBlock attributes={attributes} selected={selected} body={<ShownPicture node={node} />}>
      {children}
    </ObjectBlock>
  ),
});

/** A picture among words; for a note or another file there is room for its name alone. */
function AmongWords({ node }: { node: PortableTextObject }) {
  const src = str(node.src);
  const file = useFile(src);
  return noteIn(src) || file ? (
    <LinkText href={src}>{str(node.alt) || src}</LinkText>
  ) : (
    <FileImage src={src} alt={str(node.alt)} className="sw-pt-inline-image" />
  );
}

const inlineImage = defineInlineObject({
  type: "image",
  render: ({ attributes, children, node }) => (
    <span {...attributes}>
      <span contentEditable={false}>
        <AmongWords node={node} />
      </span>
      {children}
    </span>
  ),
});

const rule = defineBlockObject({
  type: "horizontal-rule",
  render: ({ attributes, children, selected }) => (
    <ObjectBlock attributes={attributes} selected={selected} body={<hr className="sw-pt-hr" />}>
      {children}
    </ObjectBlock>
  ),
});

const html = defineBlockObject({
  type: "html",
  render: ({ attributes, children, node, selected }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      label={t("schema.block.html", {}, "HTML")}
      body={<pre className="sw-pt-pre">{str(node.html)}</pre>}
    >
      {children}
    </ObjectBlock>
  ),
});

const callout = defineBlockObject({
  type: "callout",
  render: ({ attributes, children, node, selected }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      body={
        <div className="sw-pt-callout" data-tone={str(node.tone)}>
          <div className="sw-pt-object-label">{str(node.tone) || "note"}</div>
          <StaticBlocks value={node.content} />
        </div>
      }
    >
      {children}
    </ObjectBlock>
  ),
});

/** A block's own text (its Markdown, its code) edited inside the document, which has what is
 * typed at once; Escape and Mod-Enter leave the field, Tab indents code. */
function OwnField({
  value,
  field: name,
  label,
  placeholder,
  path,
  line = false,
}: {
  value: string;
  /** The block's field it edits. */
  field: "markdown" | "code" | "language";
  label: string;
  placeholder?: string;
  path: unknown;
  /** One line, not a text. */
  line?: boolean;
}) {
  const editor = useEditor();
  const field = useRef<HTMLTextAreaElement & HTMLInputElement>(null);
  const editing = useRef({ editor, value, path });
  editing.current = { editor, value, path };
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    if (el.value !== value && document.activeElement !== el) el.value = value;
    if (!line) el.rows = el.value.split("\n").length;
  }, [value, line]);
  // The document's editor listens above this field, and would take its keys, its clipboard and
  // its input for the document's: they stop here, so they are heard here and not through React.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const commit = () => {
      const now = editing.current;
      if (name === "language" && el.value !== languageOf(el.value)) {
        const at = languageOf(el.value.slice(0, el.selectionStart ?? undefined)).length;
        el.value = languageOf(el.value);
        el.setSelectionRange(at, at);
      }
      if (el.value === now.value) return;
      now.editor.send({
        type: "block.set",
        at: now.path as never,
        props: { [name]: el.value },
      });
    };
    const typed = () => {
      if (!line) el.rows = el.value.split("\n").length;
      commit();
    };
    const heard = (event: Event) => {
      if (event.type === "input") typed();
      if (event instanceof KeyboardEvent && event.type === "keydown") {
        const mod = event.ctrlKey || event.metaKey;
        // Mod-S saves the document with what is typed here
        if (mod && event.key.toLowerCase() === "s") return commit();
        if (event.key === "Escape" || (event.key === "Enter" && (mod || line))) {
          event.preventDefault();
          el.blur();
        } else if (event.key === "Tab" && name === "code" && !event.shiftKey && !mod) {
          event.preventDefault();
          el.setRangeText("  ", el.selectionStart ?? 0, el.selectionEnd ?? 0, "end");
          typed();
        }
      }
      event.stopPropagation();
    };
    for (const type of OWN_EVENTS) el.addEventListener(type, heard);
    el.addEventListener("blur", commit);
    return () => {
      for (const type of OWN_EVENTS) el.removeEventListener(type, heard);
      el.removeEventListener("blur", commit);
    };
  }, [line, name]);
  const props = {
    ref: field,
    "aria-label": label,
    placeholder,
    spellCheck: false,
    defaultValue: value,
  };
  return line ? (
    <input {...props} className="sw-pt-language" />
  ) : (
    <textarea {...props} className="sw-pt-pre sw-pt-source" rows={value.split("\n").length} />
  );
}

const OWN_EVENTS = [
  "beforeinput",
  "input",
  "keydown",
  "keyup",
  "copy",
  "cut",
  "paste",
  "mousedown",
  "pointerdown",
  "dragstart",
  "drop",
  "compositionstart",
  "compositionend",
];

/** Markdown the editor has no blocks for, as its text. */
function Source({ node, path }: { node: PortableTextObject; path: unknown }) {
  const { reading } = useContext(Page);
  const markdown = str(node.markdown);
  if (reading) return <pre className="sw-pt-pre">{markdown}</pre>;
  return (
    <OwnField
      value={markdown}
      field="markdown"
      label={t("schema.block.source", {}, "Markdown")}
      path={path}
    />
  );
}

const source = defineBlockObject({
  type: "source",
  render: ({ attributes, children, node, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      label={t("schema.block.source", {}, "Markdown")}
      body={<Source node={node} path={path} />}
    >
      {children}
    </ObjectBlock>
  ),
});

export const nodes = [
  textBlock,
  ...decorators,
  link,
  codeBlock,
  image,
  inlineImage,
  rule,
  html,
  callout,
  source,
];
