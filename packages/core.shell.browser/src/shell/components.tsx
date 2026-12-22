// The page's component registry for @statewalker/webrun-views-react, which draws A2UI's basic
// types with shadcn/ui on Tailwind (Text, Column, Row, Card, Button, TextField, ChoicePicker, …;
// since 0.5.0 its Button shows a handler's failure in its words and draws a borderless button
// compact, as the page's own did). Here: the platform's own types, each with the JSON schema
// web_core needs to resolve its bindings: Heading, Workbench, WorkbenchDialog, Toolbar,
// SettingsDialog (the workbench's, workbench.tsx, settings-dialog.tsx), and the components
// fragments' client halves define: plain DOM (`define`: PdfViewer, CodeEditor), wrapped in a React component here, or React
// components of this registry (`component`: the explorer's FilesTree, FilePanel, MountsTable).

import type {
  ClientContext,
  ClientElement,
  ClientRenderer,
  ComponentRender,
} from "@statewalker/core.sdk/client";
import { Button, cn, Icon } from "@statewalker/core.ui.view-shadcn";
import {
  basicComponents,
  bindable,
  type ComponentProps,
  type ComponentSchema,
  createRegistry,
  useClientChanges,
} from "@statewalker/webrun-views-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { BrowserDataSettings } from "./browser-data-settings.js";
import { SettingsDialog } from "./settings-dialog.js";
import { pageItems, pageSurfaces } from "./surfaces.js";
import { Toolbar, Workbench, WorkbenchDialog } from "./workbench.js";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const def = (name: string) => ({
  $ref: `https://a2ui.org/specification/v1_0/common_types.json#/$defs/${name}`,
});
const schema = (
  type: string,
  properties: Record<string, unknown>,
  required: string[] = [],
): ComponentSchema => ({
  type: "object",
  properties: { component: { const: type }, ...properties },
  required: ["component", ...required],
});

// ---- the app's own types --------------------------------------------------------------------

function Heading({ props }: ComponentProps) {
  const level = Math.min(4, Math.max(1, Number(props.level) || 3));
  const Tag = `h${level + 1}` as "h2";
  const size = ["text-xl", "text-lg", "text-base", "text-sm"][level - 1];
  return <Tag className={cn("font-semibold tracking-tight", size)}>{str(props.text)}</Tag>;
}

/** A2UI's Text, webrun-views-react's own, in a box that lets a long unbroken value (a share link,
 * a peer id) break anywhere: it wraps inside its panel instead of running past its edge
 * (statewalker-platform#370). The box is `display: contents`, so the layout is the Text's. */
const BasicText = basicComponents.Text as (p: ComponentProps) => ReturnType<typeof Heading>;
function Text(p: ComponentProps) {
  return (
    <div className="contents [overflow-wrap:anywhere]">
      <BasicText {...p} />
    </div>
  );
}

/** A value meant to be copied (a share link): the value, wrapping anywhere, and a Copy button
 * that puts it on the clipboard and says so for a moment. */
function CopyText({ props }: ComponentProps) {
  const text = str(props.text);
  const label = str(props.label);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  if (!text) return null;
  return (
    <div className="flex min-w-0 items-start gap-2" data-slot="copy-text">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 font-mono text-xs [overflow-wrap:anywhere]">
        {text}
      </code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={copied ? "Copied" : `Copy ${label}`.trim()}
        onClick={() =>
          void navigator.clipboard?.writeText(text).then(
            () => setCopied(true),
            () => undefined,
          )
        }
      >
        <Icon name={copied ? "check" : "copy"} />
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

/** A2UI's Image, webrun-views-react's own (`max-w-full`), in a row box that keeps a Column from
 * stretching it to its width: a small image shows at its natural size at the top left, a large one
 * scales down to fit its panel (statewalker-platform#360). */
/** A button that puts its `text` on the clipboard in the click (a browser allows a write only in
 * a user gesture, so not through a command on the runtime) and says so for a moment. */
function CopyButton({ props }: ComponentProps) {
  const text = str(props.text);
  const label = str(props.label) || "Copy";
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={!text}
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => undefined,
        )
      }
    >
      {copied ? <Icon name="check" /> : null}
      {copied ? "Copied" : label}
    </Button>
  );
}

const BasicImage = basicComponents.Image as (p: ComponentProps) => ReturnType<typeof Heading>;
function Image(p: ComponentProps) {
  return (
    <div className="flex min-w-0 items-start" data-slot="image-box">
      <BasicImage {...p} />
    </div>
  );
}

/** A client half's DOM component as a React component of the registry: one per type, made once
 * when the client half defines it (never during a render). The element is built once; a change
 * of a property updates it in place when it can, else builds it again. */
function domComponent(render: ComponentRender<Record<string, string>>, context: ClientContext) {
  return function Dom(p: ComponentProps) {
    useClientChanges(p.client, p.surfaceId);
    const host = useRef<HTMLDivElement>(null);
    const live = useRef<ClientElement | undefined>(undefined);
    const latest = useRef(p);
    latest.current = p;
    const values = Object.fromEntries(
      Object.entries(p.props).flatMap(([k, v]) =>
        typeof v === "string" || typeof v === "number" ? [[k, String(v)]] : [],
      ),
    );
    const key = JSON.stringify(values);
    const instance = useMemo(
      () => ({
        ...context,
        write: (prop: string, value: unknown) => void latest.current.write(prop, value),
        action: (name: string, ctx: Record<string, unknown> = {}) =>
          void latest.current.client.run(latest.current.surfaceId, { name, context: ctx }),
      }),
      [],
    );
    // biome-ignore lint/correctness/useExhaustiveDependencies: rebuilt or updated when a property changes (key)
    useEffect(() => {
      if (live.current?.update) return live.current.update(values);
      live.current?.dispose?.();
      const made = render(values, instance);
      live.current = made instanceof HTMLElement ? { element: made } : made;
      host.current?.replaceChildren(live.current.element);
    }, [key]);
    useEffect(
      () => () => {
        live.current?.dispose?.();
        live.current = undefined;
      },
      [],
    );
    return <div ref={host} className="h-full min-w-0" />;
  };
}

/** The page's registry, and `define` for the fragments' client halves (`@statewalker/core.sdk/client`, the client half's contract). */
export function pageRegistry(context: ClientContext): ClientRenderer & {
  readonly registry: ReturnType<typeof createRegistry>;
} {
  let registry = createRegistry({
    Image: { render: Image },
    Heading: {
      render: Heading,
      schema: schema("Heading", { text: def("DynamicString"), level: { type: "number" } }, [
        "text",
      ]),
    },
    Text: { render: Text },
    CopyText: {
      render: CopyText,
      schema: schema("CopyText", { text: def("DynamicString"), label: def("DynamicString") }, [
        "text",
      ]),
    },
    CopyButton: {
      render: CopyButton,
      schema: schema("CopyButton", { text: def("DynamicString"), label: def("DynamicString") }, [
        "text",
      ]),
    },
    // Components that draw their view object's whole data model (no bound properties)
    Workbench: { render: Workbench, schema: schema("Workbench", {}) },
    WorkbenchDialog: { render: WorkbenchDialog, schema: schema("WorkbenchDialog", {}) },
    Toolbar: { render: Toolbar, schema: schema("Toolbar", { menu: { type: "string" } }) },
    SettingsDialog: { render: SettingsDialog, schema: schema("SettingsDialog", {}) },
    // … and one that draws what only this page can read (no data)
    BrowserData: { render: BrowserDataSettings, schema: schema("BrowserData", {}) },
  });
  return {
    get registry() {
      return registry;
    },
    define(
      name: string,
      render: ComponentRender<Record<string, string>>,
      props: readonly string[],
    ) {
      const properties = Object.fromEntries(props.map((p) => [p, bindable({ type: "string" })]));
      registry = registry.extend({
        [name]: { render: domComponent(render, context), schema: schema(name, properties) },
      });
    },
    component(name: string, component: unknown) {
      registry = registry.extend({
        [name]: { render: component as typeof Heading, schema: schema(name, {}) },
      });
    },
    surface: (info) => pageSurfaces.add(info),
    pageItems: (menu, items) => pageItems.add(menu, items),
  };
}
