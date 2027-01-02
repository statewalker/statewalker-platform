// A note as it reads, drawn from its blocks with no editor: the beginning of one in a link's card, and
// a note shown inside another (`![Costs](roof.md#costs)`), which is changed in its own file.

import type { PortableTextBlock, PortableTextTextBlock } from "@portabletext/editor";
import type { InstanceContext, ResourceContent } from "@statewalker/core.sdk/client";
import { Icon } from "@statewalker/core.ui.view-shadcn";
import { isNote, nameOfNote, splitHref } from "@statewalker/system.files/addresses";
import { type EmbeddedCall, fileIn, slotOf } from "@statewalker/system.files/embeds";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { toneOf } from "./blocks.js";
import { t } from "./i18n.js";
import type { Links, Part, Place } from "./links.js";

/** The document's URI, so relative image paths resolve against it. */
export const DocumentUri = createContext<string | undefined>(undefined);
/** Resources' bytes through the runtime's content route: images next to the document. */
export const Content = createContext<ResourceContent | undefined>(undefined);
/** What shows a note inside another. */
export interface Embedding {
  links?: Links;
  watch?: InstanceContext["watch"];
  /** Draws what a call of the editor's own note shows. */
  embed?: InstanceContext["embed"];
  /** The one drawn and the notes it is in, that of the editor first. */
  inside: readonly string[];
  /** How many more notes the page draws inside this one: each may hold others. */
  room: { left: number };
}
export const Embeds = createContext<Embedding>({ inside: [], room: { left: 0 } });
/** The most notes drawn inside a note, how deep, and the most blocks of each. */
export const MAX_EMBEDS = 20;
const DEEP = 3;
const DRAWN = 200;
/** How long after a change a shown note is read again (ms): more may follow while someone types. */
const SETTLED = 300;

export const HEADINGS = { h1: "h1", h2: "h2", h3: "h3", h4: "h4", h5: "h5", h6: "h6" } as const;

/** A link's address for the browser: the web's and mail's, and a path; never a script's. */
export const safeHref = (href: string) =>
  /^(https?:|mailto:)/i.test(href) || !/^[^/?#]*:/.test(href) ? href : undefined;

export const str = (value: unknown) => (typeof value === "string" ? value : "");

/** Text blocks inside an object (callouts): their text with the common marks. */
export function StaticBlocks({ value }: { value: unknown }) {
  const { inside } = useContext(Embeds);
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
              const c = child as Record<string, unknown> & { _key?: string; marks?: string[] };
              if (c._type === "image")
                return <Picture key={c._key ?? j} node={c} className="sw-pt-inline-image" />;
              let out: ReactNode = str(c.text);
              for (const mark of c.marks ?? []) {
                if (mark === "strong") out = <strong>{out}</strong>;
                else if (mark === "em") out = <em>{out}</em>;
                else if (mark === "code") out = <code className="sw-pt-code">{out}</code>;
                else if (mark === "strike-through") out = <s>{out}</s>;
                else if (defs.get(mark)?._type === "link")
                  // a callout's are drawn alone: they are not followed while it is written
                  out =
                    inside.length > 1 ? (
                      <Followed href={str(defs.get(mark)?.href)}>{out}</Followed>
                    ) : (
                      <span className="sw-pt-link">{out}</span>
                    );
              }
              return <span key={c._key ?? j}>{out}</span>;
            })}
          </span>
        );
      })}
    </>
  );
}

/** The most blocks of a note that a preview draws. */
const PREVIEWED = 12;

/** A note as it reads, not to edit: its beginning, for a preview, or `most` of its blocks. */
export function StaticNote({
  blocks,
  most = PREVIEWED,
}: {
  blocks: readonly PortableTextBlock[];
  most?: number;
}) {
  return (
    <div className="sw-pt text-sm">
      {blocks.slice(0, most).map((block) => {
        const { _key: key, _type: type } = block;
        const node = block as unknown as Record<string, unknown>;
        const text = <StaticBlocks value={[block]} />;
        if (type === "code")
          return (
            <pre key={key} className="sw-pt-pre">
              {str(node.code)}
            </pre>
          );
        if (type === "source")
          return (
            <pre key={key} className="sw-pt-pre">
              {str(node.markdown)}
            </pre>
          );
        if (type === "image") return <Picture key={key} node={node} className="sw-pt-image" />;
        if (type === "table") return <StaticTable key={key} rows={node.rows} />;
        if (type === "horizontal-rule") return <hr key={key} className="sw-pt-hr" />;
        if (type === "callout")
          return (
            <div key={key} className="sw-callout" data-tone={toneOf(str(node.tone)).id}>
              <div className="sw-callout-title">
                <Icon name={toneOf(str(node.tone)).icon} className="size-4" /> {str(node.tone)}
              </div>
              <StaticNote blocks={node.content as PortableTextBlock[]} />
            </div>
          );
        if (type !== "block") return null;
        if (node.listItem)
          return (
            <div
              key={key}
              className="sw-pt-li"
              data-list-item={node.listItem}
              data-level={Math.min(Number(node.level ?? 1), 4)}
            >
              {node.listItem === "task" ? (
                <input type="checkbox" disabled checked={!!node.checked} readOnly />
              ) : null}
              <div className="sw-pt-li-body">{text}</div>
            </div>
          );
        const Tag = HEADINGS[node.style as keyof typeof HEADINGS] ?? "p";
        return <Tag key={key}>{text}</Tag>;
      })}
    </div>
  );
}

/** The address of the note a picture's address names; empty when it is a picture. */
export const noteIn = (src: unknown): string => {
  const href = str(src);
  return !/^[a-z][a-z0-9+.-]*:/i.test(href) && isNote(splitHref(href)[0]) ? href : "";
};

/** What a field or a view inside the document keeps from the document's editor. */
export const OWN_EVENTS = [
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

/** The application's keys (Ctrl+P, Alt+E) work in a view inside the document too: one that the view
 * left alone is given to the page again, from beside the text, so that its editor does not take it. */
function passOn(event: Event): void {
  if (!(event instanceof KeyboardEvent) || event.type !== "keydown" || event.defaultPrevented)
    return;
  const { target, ctrlKey, metaKey, altKey, key } = event;
  if (!(target instanceof Element) || !(ctrlKey || metaKey || altKey || /^F\d+$/.test(key))) return;
  const { code, shiftKey, repeat } = event;
  const held = { ctrlKey, metaKey, altKey, shiftKey };
  const again = new KeyboardEvent("keydown", {
    ...held,
    key,
    code,
    repeat,
    bubbles: true,
    cancelable: true,
  });
  const typed = target.closest("input, textarea, select, [contenteditable]");
  let text = target.closest(".sw-pt");
  // a note shown in another is in the text of that one
  for (let up = text; up; up = up.parentElement?.closest(".sw-pt") ?? null) text = up;
  if (text?.parentElement && (!typed || typed.getAttribute("contenteditable") === "false")) {
    text.parentElement.dispatchEvent(again);
  } else {
    // typed in a field, which the page asks for: a field keeps the keys that change a text
    Object.defineProperty(again, "target", { value: target });
    window.dispatchEvent(again);
  }
  if (again.defaultPrevented) event.preventDefault();
}

/** The view that a call of the note shows (`ViewSlot.call`); `children` where the page can't. */
export function ShownCall({ call, children }: { call: EmbeddedCall; children: ReactNode }) {
  const { embed } = useContext(Embeds);
  const place = useRef<HTMLDivElement>(null);
  const slot = slotOf(call);
  useEffect(() => (place.current ? embed?.(place.current, slot) : undefined), [embed, slot]);
  // the document's editor listens above, and would take a view's clipboard and typing for its own
  useEffect(() => {
    const element = place.current;
    const own = (event: Event) => {
      event.stopPropagation();
      passOn(event);
    };
    for (const type of OWN_EVENTS) element?.addEventListener(type, own);
    return () => {
      for (const type of OWN_EVENTS) element?.removeEventListener(type, own);
    };
  }, [embed, slot]);
  // its own element for each call: what is in it is the page's
  return embed ? <div key={slot} ref={place} className="min-w-0" /> : children;
}

/** A picture's address that is a file but no picture, as a call that shows it. */
export function useFile(src: unknown): EmbeddedCall | undefined {
  const from = useContext(DocumentUri);
  return from ? fileIn(str(src), from) : undefined;
}

/** A picture on its own lines: a note, a file, or a picture. */
export function ShownPicture({ node }: { node: Record<string, unknown> }) {
  const src = str(node.src);
  const alt = str(node.alt);
  const file = useFile(src);
  if (noteIn(src)) return <Embedded src={noteIn(src)} alt={alt} />;
  if (!file) return <FileImage src={src} alt={alt} className="sw-pt-image" />;
  return (
    <ShownCall call={file}>
      <Followed href={src}>{alt || src}</Followed>
    </ShownCall>
  );
}

function Picture({ node, className }: { node: Record<string, unknown>; className: string }) {
  const note = noteIn(node.src);
  const alt = str(node.alt);
  // in a note inside another, its name alone: only the note itself has places for files
  if (useFile(node.src) && !note)
    return <Followed href={str(node.src)}>{alt || str(node.src)}</Followed>;
  if (!note) return <FileImage src={str(node.src)} alt={alt} className={className} />;
  return className === "sw-pt-image" ? (
    <Embedded src={note} alt={alt} />
  ) : (
    <Followed href={note}>{alt || note}</Followed>
  );
}

function StaticTable({ rows }: { rows: unknown }) {
  if (!Array.isArray(rows)) return null;
  type Row = { _key?: string; cells?: { _key?: string; value?: unknown }[] };
  return (
    <table className="sw-pt-table">
      <tbody>
        {(rows as Row[]).map((row, i) => (
          <tr key={row._key ?? i}>
            {row.cells?.map((cell, j) => {
              // Markdown's tables have one row of names, the first
              const Tag = i ? "td" : "th";
              return (
                <Tag key={cell._key ?? j}>
                  <StaticBlocks value={cell.value} />
                </Tag>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A link of a note that is only drawn: its address is read from where that note is. */
function Followed({ href, children }: { href: string; children: ReactNode }) {
  const { links } = useContext(Embeds);
  const from = useContext(DocumentUri);
  const follow = (newTab: boolean) => void links?.follow(href, from, newTab).catch(() => undefined);
  return (
    <a
      className="sw-pt-link"
      href={safeHref(href)}
      title={href}
      onClick={(event) => {
        event.preventDefault();
        follow(event.ctrlKey || event.metaKey);
      }}
      onAuxClick={(event) => {
        if (event.button !== 1) return;
        event.preventDefault();
        follow(true);
      }}
    >
      {children}
    </a>
  );
}

/** The note at `src`, or its part under a heading, drawn in the place of a picture. It follows its
 * file; its name opens it. */
export function Embedded({ src, alt }: { src: string; alt: string }) {
  const embeds = useContext(Embeds);
  const { links, watch, inside, room } = embeds;
  const from = useContext(DocumentUri);
  const [shown, setShown] = useState<{ place: Place; part?: Part }>();
  const deep = inside.length > DEEP;
  useEffect(() => {
    if (!links || deep || room.left <= 0) return;
    room.left--;
    let live = true;
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let turn = 0;
    const read = async (place: Place) => {
      const mine = ++turn;
      const part = await links.part(place).catch(() => undefined);
      // a later read knows better, whichever answers first
      if (live && mine === turn) setShown({ place, part });
    };
    links
      .placeOf(src, from)
      .then((place) => {
        if (!live || !place) return;
        stop = watch?.(place.uri, () => {
          links.forget(place.uri);
          clearTimeout(timer);
          timer = setTimeout(() => void read(place), SETTLED);
        });
        return read(place);
      })
      .catch(() => undefined);
    return () => {
      live = false;
      room.left++;
      clearTimeout(timer);
      stop?.();
    };
  }, [links, watch, room, deep, src, from]);
  const place = shown?.place;
  const name = place ? nameOfNote(place.path) : alt || src;
  // one that holds itself is drawn once
  const again = !!place && inside.includes(place.uri);
  const part = again ? undefined : shown?.part;
  return (
    <section className="sw-pt-embed" aria-label={name}>
      <div className="sw-pt-embed-name">
        <Followed href={src}>{part?.label ? `${name} › ${part.label}` : name}</Followed>
        {shown && !again && !part ? <span> {t("embed.missing", {}, "Not found")}</span> : null}
      </div>
      {place && part ? (
        <Embeds.Provider value={{ ...embeds, inside: [...inside, place.uri] }}>
          <DocumentUri.Provider value={place.uri}>
            <StaticNote blocks={part.blocks} most={DRAWN} />
          </DocumentUri.Provider>
        </Embeds.Provider>
      ) : null}
      {part && (part.more || part.blocks.length > DRAWN) ? (
        <div className="sw-pt-embed-name">
          <Followed href={src}>{t("embed.more", {}, "There is more in this note")}</Followed>
        </div>
      ) : null}
    </section>
  );
}

/** An image's source: web and data URLs as they are, paths read through the files commands. */
export function FileImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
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
