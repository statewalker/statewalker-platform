// COPIED from statewalker-platform apps/files fragments/org.statewalker.portable-text/client/nodes.tsx, images read through the runtime.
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
import type { ResourceContent } from "@statewalker/core.sdk/client";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { t } from "./i18n.js";

/** This fragment's texts in the interface language (its bundles in fragment.client.jsonc). */

/** The document's URI, so relative image paths resolve against it. */
export const DocumentUri = createContext<string | undefined>(undefined);
/** Resources' bytes through the runtime's content route: images next to the document. */
export const Content = createContext<ResourceContent | undefined>(undefined);

const HEADINGS = { h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6" } as const;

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

/** A task item's checkbox: toggles the block's `checked`. */
function TaskBox({ checked, path }: { checked: boolean; path: unknown }) {
  const editor = useEditor();
  return (
    <span contentEditable={false} className="sw-pt-task">
      <input
        type="checkbox"
        checked={checked}
        aria-label={checked ? t("task.done", {}, "Done") : t("task.todo", {}, "To do")}
        onChange={() => {
          editor.send({
            type: "block.set",
            at: path as never,
            props: { checked: !checked },
          });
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
  render: ({ annotation, children }) => (
    <a
      className="sw-pt-link"
      href={typeof annotation.href === "string" ? annotation.href : undefined}
      title={typeof annotation.href === "string" ? annotation.href : undefined}
      onClick={(event) => event.preventDefault()}
    >
      {children}
    </a>
  ),
});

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

const str = (value: unknown) => (typeof value === "string" ? value : "");

/** Text blocks inside an object (table cells, callouts): their text with the common marks. */
export function StaticBlocks({ value }: { value: unknown }) {
  if (!Array.isArray(value)) return null;
  return (
    <>
      {value.map((block, i) => {
        const b = block as PortableTextTextBlock & { _key?: string };
        if (b._type !== "block" || !Array.isArray(b.children)) return null;
        const defs = new Map((b.markDefs ?? []).map((def) => [def._key, def]));
        return (
          <span key={b._key ?? i} className="sw-pt-static">
            {b.children.map((child, j) => {
              const c = child as { _key?: string; text?: string; marks?: string[] };
              let out: ReactNode = c.text ?? "";
              for (const mark of c.marks ?? []) {
                if (mark === "strong") out = <strong>{out}</strong>;
                else if (mark === "em") out = <em>{out}</em>;
                else if (mark === "code") out = <code className="sw-pt-code">{out}</code>;
                else if (mark === "strike-through") out = <s>{out}</s>;
                else if (defs.get(mark)?._type === "link")
                  out = <span className="sw-pt-link">{out}</span>;
              }
              return <span key={c._key ?? j}>{out}</span>;
            })}
          </span>
        );
      })}
    </>
  );
}

const codeBlock = defineBlockObject({
  type: "code",
  render: ({ attributes, children, node, selected }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      label={str(node.language) || t("code.label", {}, "code")}
      body={<pre className="sw-pt-pre">{str(node.code) || " "}</pre>}
    >
      {children}
    </ObjectBlock>
  ),
});

interface TableNode extends PortableTextObject {
  headerRows?: number;
  rows?: { _key?: string; cells?: { _key?: string; value?: unknown }[] }[];
}

const table = defineBlockObject({
  type: "table",
  render: ({ attributes, children, node, selected }) => {
    const t = node as TableNode;
    const header = t.headerRows ?? 1;
    return (
      <ObjectBlock
        attributes={attributes}
        selected={selected}
        body={
          <table className="sw-pt-table">
            <tbody>
              {(t.rows ?? []).map((row, r) => (
                <tr key={row._key ?? r}>
                  {(row.cells ?? []).map((cell, c) => {
                    const Cell = r < header ? "th" : "td";
                    return (
                      <Cell key={cell._key ?? c}>
                        <StaticBlocks value={cell.value} />
                      </Cell>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        }
      >
        {children}
      </ObjectBlock>
    );
  },
});

/** An image's source: web and data URLs as they are, paths read through the files commands. */
function FileImage({ src, alt, className }: { src: string; alt: string; className: string }) {
  const base = useContext(DocumentUri);
  const content = useContext(Content);
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    if (/^(https?|data|blob):/i.test(src)) {
      setUrl(src);
      return;
    }
    let target: string | undefined;
    try {
      target = base ? new URL(src, base).href : undefined;
    } catch {
      target = undefined;
    }
    if (!target?.startsWith("resource:") || !content) return;
    let current = true;
    const ext = target.split(".").pop()?.toLowerCase();
    const type = ext === "svg" ? "image/svg+xml" : ext === "jpg" ? "image/jpeg" : `image/${ext}`;
    content
      .read(decodeURI(target))
      .then((bytes) => {
        if (current && bytes) setUrl(URL.createObjectURL(new Blob([bytes.slice()], { type })));
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [src, base, content]);
  return url ? (
    <img src={url} alt={alt} className={className} />
  ) : (
    <span className="sw-pt-missing">{alt || src}</span>
  );
}

const image = defineBlockObject({
  type: "image",
  render: ({ attributes, children, node, selected }) => (
    <ObjectBlock
      attributes={attributes}
      selected={selected}
      body={<FileImage src={str(node.src)} alt={str(node.alt)} className="sw-pt-image" />}
    >
      {children}
    </ObjectBlock>
  ),
});

const inlineImage = defineInlineObject({
  type: "image",
  render: ({ attributes, children, node }) => (
    <span {...attributes}>
      <span contentEditable={false}>
        <FileImage src={str(node.src)} alt={str(node.alt)} className="sw-pt-inline-image" />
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

/** Markdown edited as text inside the document, which has what is typed at once; Escape and
 * Mod-Enter leave the field. */
function SourceField({
  markdown,
  label,
  path,
}: {
  markdown: string;
  label: string;
  path: unknown;
}) {
  const editor = useEditor();
  const field = useRef<HTMLTextAreaElement>(null);
  const editing = useRef({ editor, markdown, path });
  editing.current = { editor, markdown, path };
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    if (el.value !== markdown && document.activeElement !== el) el.value = markdown;
    el.rows = el.value.split("\n").length;
  }, [markdown]);
  // The document's editor listens above this field, and would take its keys, its clipboard and
  // its input for the document's: they stop here, so they are heard here and not through React.
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const commit = () => {
      const now = editing.current;
      if (el.value === now.markdown) return;
      now.editor.send({
        type: "block.set",
        at: now.path as never,
        props: { markdown: el.value },
      });
    };
    const heard = (event: Event) => {
      if (event.type === "input") {
        el.rows = el.value.split("\n").length;
        commit();
      }
      if (event instanceof KeyboardEvent && event.type === "keydown") {
        const mod = event.ctrlKey || event.metaKey;
        // Mod-S saves the document with what is typed here
        if (mod && event.key.toLowerCase() === "s") return commit();
        if (event.key === "Escape" || (mod && event.key === "Enter")) {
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
  }, []);
  return (
    <textarea
      ref={field}
      className="sw-pt-pre sw-pt-source"
      aria-label={label}
      spellCheck={false}
      defaultValue={markdown}
      rows={markdown.split("\n").length}
    />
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

const source = defineBlockObject({
  type: "source",
  render: ({ attributes, children, node, selected, path }) => {
    const label = node.properties
      ? t("schema.block.properties", {}, "Properties")
      : t("schema.block.source", {}, "Markdown");
    return (
      <ObjectBlock
        attributes={attributes}
        selected={selected}
        label={label}
        body={<SourceField markdown={str(node.markdown)} label={label} path={path} />}
      >
        {children}
      </ObjectBlock>
    );
  },
});

export const nodes = [
  textBlock,
  ...decorators,
  link,
  codeBlock,
  table,
  image,
  inlineImage,
  rule,
  html,
  callout,
  source,
];
