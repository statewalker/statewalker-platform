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
  DocumentOutline,
  DocumentPlace,
  DocumentProperties,
  EditorTool,
  GoToPlace,
  InstanceContext,
  SelectionPlace,
  WriteAnswer,
} from "@statewalker/core.sdk/client";
import { Button, cn, FragmentScope, Icon } from "@statewalker/core.ui.view-shadcn";
import {
  basicComponents,
  bindable,
  type ComponentProps,
  type ComponentSchema,
  createRegistry,
  useClientChanges,
} from "@statewalker/webrun-views-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AppearanceSettings } from "./appearance-settings.js";
import { BrowserDataSettings } from "./browser-data-settings.js";
import { Chart } from "./chart.js";
import { CopyValue } from "./copy-value.js";
import { pageProperties } from "./document-properties.js";
import { useLevel } from "./member.js";
import { Outline } from "./outline-view.js";
import { pageOutlines } from "./outlines.js";
import { openFile, pageTabs } from "./page-tabs.js";
import { usePanelId, useTabId } from "./panel.js";
import { PeopleSettings } from "./people-settings.js";
import { PlaceSettings } from "./place-settings.js";
import { pagePlaces } from "./places.js";
import { Properties } from "./properties-panel.js";
import { ResultView } from "./result-view.js";
import { pageSelections } from "./selections.js";
import { SettingsDialog } from "./settings-dialog.js";
import { pageItems, pageSurfaces, pageThumbnails } from "./surfaces.js";
import { pageTools } from "./tools.js";
import { UseSettings } from "./use-settings.js";
import { ClosedView, Embed, Slot } from "./view-slot.js";
import { instanceState } from "./view-states.js";
import { Toolbar, useModel, Workbench, WorkbenchDialog } from "./workbench.js";
import { YouSettings } from "./you-settings.js";

/** The value at `path` ("/text") of a surface's data model. */
const valueAt = (model: unknown, path: string) =>
  path
    .split("/")
    .filter(Boolean)
    .reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], model);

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
  const at = useRef<HTMLHeadingElement>(null);
  const focus = props.focus === true;
  // the button that made it appear had the keys, or lost them while it worked
  useEffect(() => {
    const now = document.activeElement;
    const own = now && at.current?.closest("[data-panel]")?.contains(now);
    if (focus && (!now || now === document.body || own)) at.current?.focus();
  }, [focus]);
  const text = str(props.text);
  // nothing to head yet: a heading without a text is one that is read out as empty
  if (!text) return null;
  return (
    <Tag
      ref={at}
      tabIndex={focus ? -1 : undefined}
      className={cn("font-semibold tracking-tight outline-none", size)}
    >
      {text}
    </Tag>
  );
}

/** An editor's title (`editorHead`): drawn in another view's slot; in a panel its tab says it. */
function EditorHead({ props }: ComponentProps) {
  return (
    <h2 className="sr-only text-base font-semibold tracking-tight in-data-in-slot:not-sr-only">
      {str(props.text)}
    </h2>
  );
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

/** A value meant to be copied (a share link), as `CopyValue` draws it; with `opens`, an address that
 * is a link too. */
function CopyText({ props }: ComponentProps) {
  return <CopyValue text={str(props.text)} label={str(props.label)} opens={props.opens === true} />;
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
function domComponent(
  render: ComponentRender<Record<string, string>>,
  context: Parameters<typeof pageRegistry>[0],
) {
  return function Dom(p: ComponentProps) {
    useClientChanges(p.client, p.surfaceId);
    const host = useRef<HTMLDivElement>(null);
    const live = useRef<ClientElement | undefined>(undefined);
    const latest = useRef(p);
    latest.current = p;
    const panel = useRef("");
    panel.current = usePanelId(p.surfaceId);
    const tab = useRef("");
    tab.current = useTabId(p.surfaceId);
    const values = Object.fromEntries(
      Object.entries(p.props).flatMap(([k, v]) =>
        typeof v === "string" || typeof v === "number" ? [[k, String(v)]] : [],
      ),
    );
    const key = JSON.stringify(values);
    const level = useLevel(p.client);
    // nobody types in a file of a place that is only read (its view says so)
    const locked = useModel(p.client, p.surfaceId).locked === true;
    const reading = level === "read" || locked;
    /** Whom the instance shown now was made for. */
    const madeFor = useRef(reading);
    /** The slots it draws in elements of its own (`InstanceContext.embed`). */
    const [embeds, setEmbeds] = useState<
      readonly { id: number; at: HTMLElement; name: string; instead: string }[]
    >([]);
    const made = useRef(0);
    const instance = useMemo(
      () => ({
        ...context,
        write: (prop: string, value: unknown) =>
          latest.current.write(prop, value) as Promise<WriteAnswer> | undefined,
        server: (prop: string) => {
          const { client, surfaceId, pathOf } = latest.current;
          const path = pathOf(prop);
          return path === undefined ? undefined : valueAt(client.serverModel(surfaceId), path);
        },
        action: (name: string, ctx: Record<string, unknown> = {}) =>
          void latest.current.client.run(latest.current.surfaceId, { name, context: ctx }),
        open: (uri: string, options: { newTab?: boolean; place?: DocumentPlace } = {}) =>
          openFile(uri, { from: tab.current, ...options }),
        outline: (outline: DocumentOutline | undefined) =>
          pageOutlines.publish(panel.current, host, outline),
        tools: (tools: readonly EditorTool[] | undefined) =>
          pageTools.publish(panel.current, host, tools),
        properties: (properties: DocumentProperties | undefined) =>
          pageProperties.publish(panel.current, host, properties),
        selection: (place: SelectionPlace | undefined) =>
          pageSelections.publish(panel.current, host, place),
        places: (go: GoToPlace | undefined) =>
          pagePlaces.publish(
            { panelId: panel.current, surfaceId: latest.current.surfaceId },
            host,
            go,
          ),
        state: instanceState(() => latest.current.surfaceId),
        embed: (at: HTMLElement, name: string) => {
          const id = ++made.current;
          const instead = at.textContent ?? "";
          at.replaceChildren();
          setEmbeds((all) => [...all, { id, at, name, instead }]);
          return () => setEmbeds((all) => all.filter((e) => e.id !== id));
        },
      }),
      [],
    );
    // biome-ignore lint/correctness/useExhaustiveDependencies: rebuilt or updated when a property changes (key)
    useEffect(() => {
      if (live.current?.update && madeFor.current === reading) return live.current.update(values);
      live.current?.dispose?.();
      madeFor.current = reading;
      // one that only reads may tell of no selection
      pageSelections.retire(host);
      pageProperties.retire(host);
      const made = render(values, { ...instance, reading });
      live.current = made instanceof HTMLElement ? { element: made } : made;
      host.current?.replaceChildren(live.current.element);
    }, [key, reading]);
    useEffect(
      () => () => {
        live.current?.dispose?.();
        live.current = undefined;
        pageOutlines.retire(host);
        pageTools.retire(host);
        pagePlaces.retire(host);
        pageSelections.retire(host);
        pageProperties.retire(host);
      },
      [],
    );
    return (
      <>
        <div ref={host} className="h-full min-w-0" />
        {embeds.map(({ id, at, name, instead }) =>
          createPortal(
            <Embed client={p.client} surfaceId={p.surfaceId} name={name}>
              <pre className="whitespace-pre-wrap text-muted-foreground text-xs">{instead}</pre>
            </Embed>,
            at,
            id,
          ),
        )}
      </>
    );
  };
}

/** The page's registry, and `define` for the fragments' client halves (`@statewalker/core.sdk/client`, the client half's contract). */
export function pageRegistry(
  context: ClientContext & Pick<InstanceContext, "watch">,
): ClientRenderer & {
  readonly registry: ReturnType<typeof createRegistry>;
  /** The page as an installed fragment's client half takes it: what it defines is drawn in its
   * scope, which its own styles are for. */
  installed(id: string): ClientRenderer;
} {
  let registry = createRegistry({
    Image: { render: Image },
    Heading: {
      render: Heading,
      // `focus`: it takes the keys as it appears (a question that an action of its view asks)
      schema: schema(
        "Heading",
        { text: def("DynamicString"), level: { type: "number" }, focus: { type: "boolean" } },
        ["text"],
      ),
    },
    EditorHead: {
      render: EditorHead,
      schema: schema("EditorHead", { text: def("DynamicString") }, ["text"]),
    },
    Text: { render: Text },
    CopyText: {
      render: CopyText,
      schema: schema(
        "CopyText",
        { text: def("DynamicString"), label: def("DynamicString"), opens: { type: "boolean" } },
        ["text"],
      ),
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
    // the views other calls showed in this view, and the link that stands for one not shown
    Slot: { render: Slot, schema: schema("Slot", { name: { type: "string" } }, ["name"]) },
    ClosedView: { render: ClosedView, schema: schema("ClosedView", {}) },
    // what a command answered, when its fragment draws it in no way of its own
    ResultView: { render: ResultView, schema: schema("ResultView", {}) },
    // rows as a chart, and as their table
    Chart: {
      render: Chart,
      schema: schema("Chart", { spec: bindable({ type: "object" }) }, ["spec"]),
    },
    // … and those that draw what only this page knows (no data)
    Outline: { render: Outline, schema: schema("Outline", {}) },
    Properties: { render: Properties, schema: schema("Properties", {}) },
    BrowserData: { render: BrowserDataSettings, schema: schema("BrowserData", {}) },
    Place: { render: () => <PlaceSettings />, schema: schema("Place", {}) },
    People: { render: () => <PeopleSettings />, schema: schema("People", {}) },
    You: { render: () => <YouSettings />, schema: schema("You", {}) },
    Use: { render: () => <UseSettings />, schema: schema("Use", {}) },
    Appearance: { render: AppearanceSettings, schema: schema("Appearance", {}) },
  });
  type Render = (p: ComponentProps) => ReactNode;
  const rendererWith = (scoped: (component: Render) => Render): ClientRenderer => ({
    define(
      name: string,
      render: ComponentRender<Record<string, string>>,
      props: readonly string[],
    ) {
      const properties = Object.fromEntries(props.map((p) => [p, bindable({ type: "string" })]));
      const drawn = scoped(domComponent(render, context)) as typeof Heading;
      registry = registry.extend({ [name]: { render: drawn, schema: schema(name, properties) } });
    },
    component(name: string, component: unknown) {
      const drawn = scoped(component as Render) as typeof Heading;
      registry = registry.extend({ [name]: { render: drawn, schema: schema(name, {}) } });
    },
    surface: (info) => pageSurfaces.add(info),
    pageItems: (menu, items) => pageItems.add(menu, items),
    thumbnail: (mime, draw) => pageThumbnails.add(mime, draw),
    opensFiles: (command) => pageTabs.opensWith(command),
  });
  return Object.defineProperty(
    {
      ...rendererWith((component) => component),
      installed: (id: string) =>
        rendererWith(
          (Component) =>
            function Installed(p: ComponentProps) {
              return (
                <FragmentScope id={id}>
                  <Component {...p} />
                </FragmentScope>
              );
            },
        ),
      registry,
    },
    "registry",
    { get: () => registry },
  );
}
