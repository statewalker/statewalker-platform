// COPIED from statewalker-shared packages/shared-views-react/src/preview.tsx at 9dc9573 (NOTES.md §13).
// What a surface shows of this client's file transfers: a status line per transfer, and the
// preview of an opened file (a dialog with a download link). Previews are client-side and
// sandboxed: see `previewKind`.

import { useEffect, useState } from "react";
import { formatSize } from "./files.ts";
import type { SurfaceMirror } from "./mirror.ts";

/** Re-renders on this mirror's transfer changes of a surface. */
function useTransfers(mirror: SurfaceMirror, surfaceId: string): void {
  const [, setN] = useState(0);
  useEffect(
    () =>
      mirror.onChange((id, change) => {
        if (id === surfaceId && change === "transfer") setN((x) => x + 1);
      }),
    [mirror, surfaceId],
  );
}

/** This client's transfers on a surface: running, and how the last ones ended. */
export function Transfers({ mirror, surfaceId }: { mirror: SurfaceMirror; surfaceId: string }) {
  useTransfers(mirror, surfaceId);
  const list = mirror.transfers(surfaceId);
  if (!list.length) return null;
  return (
    <ul className="sw-transfers" role="status">
      {list.map((t) => (
        <li key={t.id} className={`sw-transfer sw-transfer-${t.status}`}>
          {t.kind === "open" ? "Opening" : "Uploading"} {t.name}
          {t.status === "running" ? "…" : t.status === "done" ? ": done" : `: ${t.error}`}
        </li>
      ))}
    </ul>
  );
}

/** How a file is previewed: the app's choice from an allowlist by extension, never the type the
 * file claims (a Blob's type decides how the browser renders it). */
export type PreviewKind = "image" | "text" | "markdown" | "json" | "pdf" | "download";

const ALLOWED: Record<string, { kind: PreviewKind; type: string }> = {
  png: { kind: "image", type: "image/png" },
  jpg: { kind: "image", type: "image/jpeg" },
  jpeg: { kind: "image", type: "image/jpeg" },
  gif: { kind: "image", type: "image/gif" },
  webp: { kind: "image", type: "image/webp" },
  svg: { kind: "image", type: "image/svg+xml" },
  txt: { kind: "text", type: "text/plain" },
  log: { kind: "text", type: "text/plain" },
  csv: { kind: "text", type: "text/csv" },
  md: { kind: "markdown", type: "text/markdown" },
  markdown: { kind: "markdown", type: "text/markdown" },
  json: { kind: "json", type: "application/json" },
  pdf: { kind: "pdf", type: "application/pdf" },
};

/** Claimed types that do not disagree with an extension. */
const NEUTRAL = new Set(["", "application/octet-stream"]);
const DOWNLOAD = { kind: "download" as const, type: "application/octet-stream" };

/**
 * How to preview a file: by its extension's entry in the allowlist, when the type it claims agrees
 * (or claims nothing). A PDF must start with `%PDF-`. Anything else is download only, as
 * `application/octet-stream`.
 */
export function previewKind(
  name: string,
  claimed: string,
  head: Uint8Array,
): { kind: PreviewKind; type: string } {
  const ext = /\.([A-Za-z0-9]+)$/.exec(name)?.[1]?.toLowerCase();
  const entry = ext ? ALLOWED[ext] : undefined;
  if (!entry) return DOWNLOAD;
  const type = claimed.split(";")[0]?.trim().toLowerCase() ?? "";
  const agrees =
    NEUTRAL.has(type) ||
    type === entry.type ||
    (entry.kind !== "image" &&
      entry.kind !== "pdf" &&
      type.startsWith("text/") &&
      type !== "text/html");
  if (!agrees) return DOWNLOAD;
  if (entry.kind === "pdf" && new TextDecoder().decode(head.slice(0, 5)) !== "%PDF-")
    return DOWNLOAD;
  return entry;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Markdown as HTML, escaped first: headings, paragraphs, lists, code, bold and italic. Links stay
 * text (a preview never navigates). */
export function renderMarkdown(markdown: string): string {
  const inline = (t: string) =>
    t
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
  const out: string[] = [];
  let list = false;
  let code = false;
  for (const raw of escapeHtml(markdown).split("\n")) {
    if (raw.startsWith("```")) {
      out.push(code ? "</pre>" : "<pre>");
      code = !code;
      continue;
    }
    if (code) {
      out.push(raw);
      continue;
    }
    const item = /^\s*[-*]\s+(.*)$/.exec(raw);
    if (!item && list) {
      out.push("</ul>");
      list = false;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (heading)
      out.push(`<h${heading[1]?.length}>${inline(heading[2] ?? "")}</h${heading[1]?.length}>`);
    else if (item) {
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inline(item[1] ?? "")}</li>`);
    } else if (raw.trim()) out.push(`<p>${inline(raw)}</p>`);
  }
  if (list) out.push("</ul>");
  if (code) out.push("</pre>");
  return out.join("\n");
}

/** A sandboxed document of escaped content: no script, no requests, an opaque origin. */
function srcdoc(body: string): string {
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>body{font:14px/1.4 system-ui,sans-serif;margin:8px}pre{white-space:pre-wrap}</style>${body}`;
}

const MAX_TEXT = 2 * 1024 * 1024;

/** A preview's body: an image in an `img` (no script runs in one), text, Markdown and JSON in a
 * sandboxed `srcdoc` frame, a PDF in a frame of the blob the app typed (browsers refuse PDFs in
 * sandboxed frames), and nothing else. */
export function PreviewBody(props: {
  kind: PreviewKind;
  url: string | undefined;
  text: string | undefined;
  name: string;
}) {
  const { kind, url, text, name } = props;
  if (kind === "image")
    return url ? <img className="sw-preview-image" src={url} alt={name} /> : null;
  if (kind === "pdf") {
    return url ? <iframe className="sw-preview-frame" title={name} src={url} /> : null;
  }
  if (kind === "download") return <p className="sw-preview-none">No preview for this file.</p>;
  if (text === undefined) return null;
  let body: string;
  if (kind === "markdown") body = renderMarkdown(text);
  else if (kind === "json") {
    let shown = text;
    try {
      shown = JSON.stringify(JSON.parse(text), null, 2);
    } catch {}
    body = `<pre>${escapeHtml(shown)}</pre>`;
  } else body = `<pre>${escapeHtml(text)}</pre>`;
  return <iframe className="sw-preview-frame" title={name} sandbox="" srcDoc={srcdoc(body)} />;
}

/** An object URL for a blob, revoked when the blob changes or the component goes. */
function useObjectUrl(blob: Blob | undefined): string | undefined {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => {
      URL.revokeObjectURL(u);
      setUrl(undefined);
    };
  }, [blob]);
  return url;
}

/**
 * How an opened file is shown. Every URL the page holds may be opened as a top-level document
 * (a link's or an image's "open in new tab"), where a blob URL runs in the app's origin: the
 * download is an `application/octet-stream` blob; an SVG shows through a `data:` URL (an opaque
 * origin, and browsers refuse top-level `data:` navigation); only types that never run script
 * (raster images, a PDF) get a typed blob.
 */
type Shown = { kind: PreviewKind; download: Blob; typed?: Blob; dataUrl?: string; text?: string };

const toBase64 = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};

/** How an opened file is shown: its kind, the blob retyped by the app, its text when needed. */
function useShown(preview: { name: string; type: string; blob: Blob } | undefined) {
  const [shown, setShown] = useState<Shown>();
  useEffect(() => {
    setShown(undefined);
    if (!preview) return;
    let live = true;
    void (async () => {
      const head = new Uint8Array(await preview.blob.slice(0, 8).arrayBuffer());
      const { kind, type } = previewKind(preview.name, preview.type, head);
      const download = new Blob([preview.blob], { type: "application/octet-stream" });
      const svg = type === "image/svg+xml";
      const dataUrl = svg
        ? `data:${type};base64,${toBase64(new Uint8Array(await preview.blob.arrayBuffer()))}`
        : undefined;
      const typed =
        (kind === "image" && !svg) || kind === "pdf"
          ? new Blob([preview.blob], { type })
          : undefined;
      const textual = kind === "text" || kind === "markdown" || kind === "json";
      const text = textual
        ? kind !== "json" && preview.blob.size > MAX_TEXT
          ? `${await preview.blob.slice(0, MAX_TEXT).text()}\n…`
          : await preview.blob.text()
        : undefined;
      if (live) {
        setShown({
          kind,
          download,
          ...(typed ? { typed } : {}),
          ...(dataUrl ? { dataUrl } : {}),
          ...(text !== undefined ? { text } : {}),
        });
      }
    })();
    return () => {
      live = false;
    };
  }, [preview]);
  return shown;
}

/** The file opened on a surface: its name, size, a download link (an `application/octet-stream`
 * blob: opened in a new tab it never renders) and its preview. */
export function FilePreview({ mirror, surfaceId }: { mirror: SurfaceMirror; surfaceId: string }) {
  useTransfers(mirror, surfaceId);
  const preview = mirror.preview(surfaceId);
  const shown = useShown(preview);
  const downloadUrl = useObjectUrl(shown?.download);
  const typedUrl = useObjectUrl(shown?.typed);
  if (!preview) return null;
  return (
    <div className="sw-preview" role="dialog" aria-label={`Preview of ${preview.name}`}>
      <header>
        <strong>{preview.name}</strong> <span>{formatSize(preview.blob.size)}</span>
        {downloadUrl ? (
          <a href={downloadUrl} download={preview.name}>
            Download
          </a>
        ) : null}
        <button type="button" onClick={() => mirror.closePreview(surfaceId)}>
          Close
        </button>
      </header>
      {shown ? (
        <PreviewBody
          kind={shown.kind}
          url={shown.dataUrl ?? typedUrl}
          text={shown.text}
          name={preview.name}
        />
      ) : null}
    </div>
  );
}
