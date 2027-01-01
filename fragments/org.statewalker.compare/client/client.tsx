// The compare fragment's client half: the two versions side by side in CodeMirror's merge view, as
// the code editor looks, read-only; in a narrow panel or on a phone one text, what went above what
// came. The page asks for each side's text as its member, so a view
// holds none of it. (folders.tsx compares folders.)

import {
  getChunks,
  goToNextChunk,
  goToPreviousChunk,
  MergeView,
  unifiedMergeView,
} from "@codemirror/merge";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { ClientContext, ClientRenderer, EditorTool } from "@statewalker/core.sdk/client";
import { ToolControls, useDocument, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button, cn } from "@statewalker/core.ui.view-shadcn";
import { codeAppearance, languageOf } from "@statewalker/system.files/code-editor";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { COMPARISON, FOLDERS, ReadSide, type Side, type SideText } from "../src/api.js";
import { LABELS, type LabelKey } from "../src/labels.js";
import { FolderComparison, startFolders } from "./folders.js";

interface Model {
  before?: Side;
  after?: Side;
  /** A new one when a file changed: both sides are read again. */
  rev?: number;
  labels?: Partial<Record<LabelKey, string>>;
}

/** The page's context, once the page shows its runtime. */
let page: ClientContext | undefined;

type Reading =
  | { status: "loading" }
  | { status: "failed"; message: string }
  | { status: "read"; before: SideText; after: SideText };

export function FileComparison({ client, surfaceId }: ComponentProps) {
  const { before, after, rev, labels } = useModel(client, surfaceId) as Model;
  const t = (key: LabelKey) => labels?.[key] ?? LABELS[key];
  // with tools or without: a key pressed here is not for the file selected in the explorer
  const [tools, setTools] = useState<readonly EditorTool[]>();
  useDocument(surfaceId, { tools });
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  const sides = JSON.stringify([before, after]);
  useEffect(() => {
    const [older, newer] = JSON.parse(sides) as [Side?, Side?];
    if (!older || !newer) return;
    let live = true;
    const read = (side: Side) => page?.run(ReadSide.id, { side }) as Promise<SideText>;
    Promise.all([read(older), read(newer)])
      .then(([b, a]) => live && setReading({ status: "read", before: b, after: a }))
      .catch((e: Error) => live && setReading({ status: "failed", message: e.message }));
    return () => {
      live = false;
    };
  }, [sides, rev]);

  if (reading.status === "failed" || !after || !before)
    return reading.status === "failed" ? (
      <Alert variant="destructive">
        <AlertDescription>{reading.message}</AlertDescription>
      </Alert>
    ) : null;
  if (reading.status === "loading")
    return (
      <p role="status" className="p-3 text-sm text-muted-foreground">
        {t("compare.loading")}
      </p>
    );
  const kinds = [reading.before.kind, reading.after.kind];
  const why = kinds.includes("too-large")
    ? t("compare.too-large")
    : kinds.includes("binary")
      ? t("compare.binary")
      : undefined;
  if (why) return <p className="p-3 text-sm text-muted-foreground">{why}</p>;
  return (
    <Sides
      surfaceId={surfaceId}
      name={after.uri}
      before={reading.before}
      after={reading.after}
      labels={[before.label ?? t("compare.now"), after.label ?? t("compare.now")]}
      t={t}
      onTools={setTools}
    />
  );
}

/** The colours of what went and what came. */
const REMOVED = "color-mix(in oklab, var(--destructive) 28%, transparent)";
const ADDED = "color-mix(in oklab, oklch(0.65 0.17 150) 35%, transparent)";

/** Marks as the page's other signs of added and removed: green and red, light over the text. */
const MARKS = EditorView.theme({
  "&.cm-merge-a .cm-changedLine, .cm-deletedChunk": {
    backgroundColor: "color-mix(in oklab, var(--destructive) 10%, transparent)",
  },
  "&.cm-merge-b .cm-changedLine": {
    backgroundColor: "color-mix(in oklab, oklch(0.65 0.17 150) 14%, transparent)",
  },
  "&.cm-merge-a .cm-changedText": {
    background: REMOVED,
  },
  ".cm-deletedChunk .cm-deletedText": {
    background: REMOVED,
  },
  "&.cm-merge-b .cm-changedText": {
    background: ADDED,
  },
  ".cm-collapsedLines": {
    background: "var(--muted)",
    color: "var(--muted-foreground)",
    padding: "2px 12px",
  },
});

/** Two texts side by side need this much (px); in less they are one. */
const SIDE_BY_SIDE = 640;

/** Whether an element is too narrow for two texts; undefined until it is measured. */
function useTooNarrow(box: RefObject<HTMLElement | null>): boolean | undefined {
  const [narrow, setNarrow] = useState<boolean>();
  useEffect(() => {
    const at = box.current;
    if (!at) return;
    // (a hidden tab has no width: it keeps what it was)
    const measure = () => at.clientWidth && setNarrow(at.clientWidth < SIDE_BY_SIDE);
    const seen = new ResizeObserver(measure);
    seen.observe(at);
    if (!at.clientWidth) setNarrow((was) => was ?? false);
    measure();
    return () => seen.disconnect();
  }, [box]);
  return narrow;
}

function Sides(p: {
  surfaceId: string;
  name: string;
  before: SideText;
  after: SideText;
  labels: [string, string];
  t(key: LabelKey): string;
  /** Hears the comparison's entries of the menus. */
  onTools(tools: readonly EditorTool[] | undefined): void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const narrow = useTooNarrow(box);
  /** The text the changes are gone through in: the newer one. */
  const editor = useRef<EditorView>(null);
  const [count, setCount] = useState<number>();
  const before = p.before.text ?? "";
  const after = p.after.text ?? "";
  const { name } = p;
  const document = p.after.kind === "document" || p.before.kind === "document";
  const unchanged = p.t("compare.unchanged");
  useEffect(() => {
    if (narrow === undefined) return;
    let view: { destroy(): void } | undefined;
    let live = true;
    void codeAppearance(languageOf(document ? "text.txt" : name)).then((appearance) => {
      if (!live || !box.current) return;
      const extensions = [
        appearance,
        MARKS,
        EditorView.lineWrapping,
        EditorState.readOnly.of(true),
        EditorState.phrases.of({ "$ unchanged lines": unchanged }),
      ];
      // a long text is compared for at most this long, then more coarsely
      const diffConfig = { scanLimit: 5000, timeout: 1500 };
      const collapseUnchanged = { margin: 3, minSize: 6 };
      if (narrow) {
        const one = new EditorView({
          parent: box.current,
          doc: after,
          extensions: [
            extensions,
            unifiedMergeView({
              original: before,
              mergeControls: false,
              collapseUnchanged,
              diffConfig,
            }),
          ],
        });
        view = one;
        editor.current = one;
        setCount(getChunks(one.state)?.chunks.length ?? 0);
        return;
      }
      const two = new MergeView({
        parent: box.current,
        a: { doc: before, extensions },
        b: { doc: after, extensions },
        collapseUnchanged,
        diffConfig,
      });
      view = two;
      editor.current = two.b;
      setCount(two.chunks.length);
    });
    return () => {
      live = false;
      editor.current = null;
      view?.destroy();
    };
  }, [before, after, name, document, unchanged, narrow]);
  const go = (to: typeof goToNextChunk) => {
    if (editor.current) to(editor.current);
  };
  const [previous, next] = [p.t("compare.previous"), p.t("compare.next")];
  const { onTools } = p;
  const step = useRef(go);
  step.current = go;
  const tools = useMemo<EditorTool[]>(
    () =>
      [
        { id: "previous-change", label: previous, icon: "arrow-up", to: goToPreviousChunk },
        { id: "next-change", label: next, icon: "arrow-down", to: goToNextChunk },
      ].map(({ to, ...tool }) => ({
        ...tool,
        group: "changes",
        menu: "view",
        menuOnly: true,
        enabled: !!count,
        run: () => step.current(to),
      })),
    [previous, next, count],
  );
  useEffect(() => {
    onTools(tools);
    return () => onTools(undefined);
  }, [onTools, tools]);
  return (
    <div className="sw-fill flex min-w-0 flex-col overflow-hidden">
      <ToolControls surfaceId={p.surfaceId}>
        <span role="status" className="text-sm text-muted-foreground">
          {count === undefined || (count === 0 && p.before.kind !== p.after.kind)
            ? ""
            : count > 0
              ? p.t("compare.count").replace("{count}", String(count))
              : p.t(
                  document
                    ? "compare.sameText"
                    : before !== after
                      ? "compare.lineEnds"
                      : p.before.encoding !== p.after.encoding
                        ? "compare.encoding"
                        : "compare.same",
                )}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!count}
          aria-label={p.t("compare.previous")}
          title={p.t("compare.previous")}
          onClick={() => go(goToPreviousChunk)}
        >
          <ArrowUpIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!count}
          aria-label={p.t("compare.next")}
          title={p.t("compare.next")}
          onClick={() => go(goToNextChunk)}
        >
          <ArrowDownIcon />
        </Button>
      </ToolControls>
      <div
        className={cn(
          "border-b bg-muted/40 text-sm font-medium",
          narrow ? "flex flex-wrap" : "grid grid-cols-2",
        )}
      >
        {p.labels.map((label, i) => (
          <div key={i === 0 ? "before" : "after"} className="min-w-0 truncate px-3 py-1">
            {
              // one text: the colour its lines have, not a side, tells which version they are of
              narrow ? (
                <span
                  aria-hidden
                  className="me-2 inline-block w-5 rounded-sm text-center"
                  style={{ backgroundColor: i ? ADDED : REMOVED }}
                >
                  {i ? "+" : "−"}
                </span>
              ) : null
            }
            {label}
            {(i ? p.after : p.before).kind === "absent" ? (
              <span className="ms-2 font-normal text-muted-foreground">
                {p.t("compare.absent")}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <div
        ref={box}
        className="min-h-0 flex-1 overflow-auto [&_.cm-mergeView]:min-h-full [&_.cm-mergeViewEditor+.cm-mergeViewEditor]:border-s"
      />
    </div>
  );
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(COMPARISON, FileComparison);
  renderer.component?.(FOLDERS, FolderComparison);
}

export function start(context: ClientContext): void {
  page = context;
  startFolders(context);
}
