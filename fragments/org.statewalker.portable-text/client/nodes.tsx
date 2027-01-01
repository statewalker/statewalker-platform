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
import { cellOf } from "@statewalker/system.files/cells";
import { diagramsDrawer, isDiagram } from "@statewalker/system.files/diagrams";
import { callIn, type EmbeddedCall, isViewBlock } from "@statewalker/system.files/embeds";
import { type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { BlockHandle, callout, DropLine } from "./block-tools.js";
import { focusCode, type Path, setCell } from "./blocks.js";
import { CodeBehind } from "./cells/behind.js";
import { summaryOf } from "./cells/note.js";
import { CellBlock } from "./cells/page.js";
import { CodeField } from "./code-field.js";
import { languageOf } from "./document.js";
import { t } from "./i18n.js";
import { Page } from "./page-context.js";
import {
  FileImage,
  HEADINGS,
  noteIn,
  OWN_EVENTS,
  ShownCall,
  ShownPicture,
  safeHref,
  str,
  useFile,
} from "./static.js";

/** What stands beside a block of the document while it is written. */
function Around({ path }: { path: unknown }) {
  const { reading } = useContext(Page);
  return (
    <>
      <BlockHandle path={path as readonly unknown[]} reading={reading} />
      <DropLine path={path} />
    </>
  );
}

const textBlock = defineTextBlock({
  type: "block",
  render: ({ attributes, children, node, path, focused, readOnly }) => {
    const around = <Around path={path} />;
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
          {around}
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
          {around}
          {children}
        </Tag>
      );
    }
    if (style === "blockquote") {
      return (
        <blockquote {...attributes} className="sw-pt-block">
          {around}
          {children}
        </blockquote>
      );
    }
    const alone = block.children.length === 1 && block.children[0]?.text === "";
    const hint =
      focused && alone && !readOnly && path.length === 1
        ? t("block.hint", {}, "Write, or type / to insert")
        : undefined;
    return (
      <p {...attributes} className="sw-pt-block" data-hint={hint}>
        {around}
        {children}
      </p>
    );
  },
});

/** A task item's checkbox: toggles the block's `checked`, in the reading view too; not for
 * who may only read the file. */
function TaskBox({ checked, path }: { checked: boolean; path: unknown }) {
  const editor = useEditor();
  const { reading, fixed } = useContext(Page);
  return (
    <span contentEditable={false} className="sw-pt-task">
      <input
        type="checkbox"
        checked={checked}
        disabled={fixed}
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
  path,
}: {
  path: unknown;
  attributes: Record<string, unknown>;
  children: ReactNode;
  selected: boolean;
  label?: string;
  body: ReactNode;
}) {
  return (
    <div {...attributes} className="sw-pt-object" data-selected={selected || undefined}>
      <Around path={path} />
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
function CodeBlock({
  node,
  path,
  selected,
}: {
  node: PortableTextObject;
  path: unknown;
  selected: boolean;
}) {
  const editor = useEditor();
  const { reading } = useContext(Page);
  const box = useRef<HTMLDivElement>(null);
  const language = str(node.language);
  // one inside a special block is a sample
  const cell = (path as Path).length === 1 ? cellOf(language) : undefined;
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
      <CodeField
        value={str(node.code)}
        language={str(node.language)}
        label={t("code.code", {}, "Code")}
        path={path}
        id={node._key}
      />
    </>
  );
  const opened = reading
    ? undefined
    : () => focusCode(box.current?.parentElement ?? undefined, node._key);
  const drawn = isViewBlock(language) ? (
    <ViewBlock call={callIn(str(node.code))} code={code} />
  ) : cell ? (
    <CellBlock
      id={node._key}
      empty={!str(node.code)}
      echo={cell.echo}
      hidden={cell.hidden}
      selected={selected && !reading}
      summary={summaryOf(str(node.code))}
      code={code}
      {...(reading
        ? {}
        : {
            opened,
            pin: (echo: boolean) => setCell(editor, path as Path, language, { echo }),
          })}
    />
  ) : isDiagram(language) && diagramsDrawer() ? (
    <CodeBehind
      code={code}
      stays={!str(node.code).trim()}
      pinned={false}
      selected={selected && !reading}
      opened={opened}
    >
      {(show) => <Diagram text={str(node.code)} onPress={show} />}
    </CodeBehind>
  ) : (
    code
  );
  return (
    <div ref={box} data-code-of={node._key}>
      {drawn}
    </div>
  );
}

/** How long after a change of its text a diagram is drawn again. */
const DRAWN_AFTER = 400;

/** The picture of a diagram's text; a press on it opens the text. */
function Diagram({ text, onPress }: { text: string; onPress(): void }) {
  const box = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const draw = async () => {
      first.current = false;
      // drawn apart, so that the one before stays until this one is there
      const place = document.createElement("div");
      place.dataset.diagram = "";
      place.append(document.createElement("pre"));
      place.firstElementChild?.append(document.createElement("code"));
      const code = place.querySelector("code");
      if (code) code.textContent = text;
      await diagramsDrawer()?.([place]);
      if (live) box.current?.replaceChildren(place);
    };
    let live = true;
    const timer = setTimeout(draw, first.current ? 0 : DRAWN_AFTER);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [text]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: its button in the margin does the same with the keys
    <div ref={box} onClick={onPress} />
  );
}

/** A block that names a call: the view it shows, its code behind a button; its code alone while it
 * names none. Code being written stays there when it comes to name one. */
function ViewBlock({ call, code }: { call: EmbeddedCall | undefined; code: ReactNode }) {
  const [open, setOpen] = useState(!call);
  if (!call && !open) setOpen(true);
  const label = open ? t("cells.hide", {}, "Hide code") : t("cells.show", {}, "Show code");
  return (
    <div className="sw-pt-cell">
      {call ? (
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
      ) : null}
      {call ? <ShownCall call={call}>{open ? null : code}</ShownCall> : null}
      {open ? code : null}
    </div>
  );
}

const codeBlock = defineBlockObject({
  type: "code",
  render: ({ attributes, children, node, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      path={path}
      selected={selected}
      body={<CodeBlock node={node} path={path} selected={selected} />}
    >
      {children}
    </ObjectBlock>
  ),
});

const image = defineBlockObject({
  type: "image",
  render: ({ attributes, children, node, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      path={path}
      selected={selected}
      body={<ShownPicture node={node} />}
    >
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
  render: ({ attributes, children, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      path={path}
      selected={selected}
      body={<hr className="sw-pt-hr" />}
    >
      {children}
    </ObjectBlock>
  ),
});

const html = defineBlockObject({
  type: "html",
  render: ({ attributes, children, node, selected, path }) => (
    <ObjectBlock
      attributes={attributes}
      path={path}
      selected={selected}
      label={t("schema.block.html", {}, "HTML")}
      body={<pre className="sw-pt-pre">{str(node.html)}</pre>}
    >
      {children}
    </ObjectBlock>
  ),
});

/** A block's own text (its Markdown, its language) edited inside the document, which has what is
 * typed at once; Escape and Mod-Enter leave the field. */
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
  field: "markdown" | "language";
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
      path={path}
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
