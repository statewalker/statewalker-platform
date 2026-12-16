// PROTOTYPE: the page's component registry for @statewalker/webrun-views-react, which draws A2UI's
// basic types with shadcn/ui on Tailwind (Text, Column, Row, Card, Divider, Image, ChoicePicker,
// CheckBox). Here: the page's Button (a compact borderless variant, a failed handler's message
// without its prefix) and TextField (an editor's long text in a monospace font), and the app's
// own types, each with the JSON schema web_core needs to resolve its bindings: Heading,
// Workbench, Toolbar, FilePanel, FilesTree, MountsTable, SettingsDialog (web/workbench.tsx,
// web/files-components.tsx), and the components fragments' client halves define (PdfViewer,
// FileTransfer), whose plain DOM is wrapped in a React component here.

import type { ClientContext, ClientElement, ComponentRender } from "@statewalker/core.a2ui";
import { cn, Input, Label, Textarea, Button as UiButton } from "@statewalker/ui.view.shadcn";
import { type ActionStatus, actionStatusPath } from "@statewalker/webrun-views";
import {
  A2uiNode,
  bindable,
  type ComponentProps,
  type ComponentSchema,
  createRegistry,
  SurfaceCtx,
  useClientChanges,
  useOutcomes,
} from "@statewalker/webrun-views-react";
import { useContext, useEffect, useId, useMemo, useRef } from "react";
import { FilePanel, FilesTree, MountsTable } from "./files-components.tsx";
import { SettingsDialog } from "./settings-dialog.tsx";
import { Toolbar, Workbench } from "./workbench.tsx";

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

// biome-ignore lint/suspicious/noExplicitAny: the data model is any JSON
const getAt = (model: any, path: string): unknown =>
  path
    .split("/")
    .filter(Boolean)
    .reduce((o, k) => o?.[k.replace(/~1/g, "/").replace(/~0/g, "~")], model);

// ---- A2UI 1.0's Button and TextField, the page's way -----------------------------------------

/** The A2UI event name of a component, from the surface's raw components. */
function useEvent({ node, client, surfaceId }: ComponentProps) {
  const raw = client.surface(surfaceId)?.components.find((c) => c.id === node.componentId) as
    | { action?: { event?: { name?: string } } }
    | undefined;
  return raw?.action?.event?.name;
}

/** A run of `event` on this surface: running, or failed (shown to its runner only). The logic of
 * webrun-views-react's basic Button. */
function useRun(p: ComponentProps, event: string | undefined) {
  useClientChanges(p.client, p.surfaceId);
  const mirror = useContext(SurfaceCtx)?.mirror;
  useOutcomes(mirror, p.surfaceId);
  const status = event
    ? (getAt(p.client.model(p.surfaceId), actionStatusPath(event)) as ActionStatus | undefined)
    : undefined;
  const busy = status?.status === "running";
  const outcome = event && !busy ? mirror?.runOutcome(p.surfaceId, event) : undefined;
  const problem =
    status?.status === "failed" && status.error
      ? status.error
      : outcome && !outcome.accepted && "interrupted" in outcome
        ? `interrupted: ${outcome.detail}`
        : undefined;
  return {
    busy,
    problem,
    run: () => void (typeof p.props.action === "function" && p.props.action()),
  };
}

const VARIANT = { primary: "default", borderless: "ghost", default: "outline" } as const;

function Button(p: ComponentProps) {
  const { busy, problem, run } = useRun(p, useEvent(p));
  const variant = VARIANT[str(p.props.variant) as keyof typeof VARIANT] ?? "outline";
  return (
    <span className="inline-flex flex-col gap-1">
      <UiButton
        type="button"
        size="sm"
        variant={variant}
        className={cn(variant === "ghost" && "h-7 justify-start px-2 font-normal")}
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={run}
      >
        <A2uiNode node={p.props.child} />
      </UiButton>
      {problem ? (
        <span role="status" className="max-w-64 text-xs text-destructive">
          {problem.replace(/^unhandled: the handler failed: /, "")}
        </span>
      ) : null}
    </span>
  );
}

function TextField({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const id = useId();
  const value = str(props.value);
  const path = pathOf("value");
  const pending = path ? client.hasPending(surfaceId, path) : false;
  const common = {
    id,
    value,
    disabled: readOnly || !path,
    "data-pending": pending || undefined,
    placeholder: str(props.placeholder) || undefined,
    onChange: (e: { target: { value: string } }) => void write("value", e.target.value),
  };
  return (
    <div className="flex min-w-48 flex-1 flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {str(props.label)}
      </Label>
      {props.variant === "longText" ? (
        <Textarea {...common} className="min-h-72 font-mono text-[13px] leading-relaxed" />
      ) : (
        <Input {...common} type={props.variant === "obscured" ? "password" : "text"} />
      )}
    </div>
  );
}

// ---- the app's own types --------------------------------------------------------------------

function Heading({ props }: ComponentProps) {
  const level = Math.min(4, Math.max(1, Number(props.level) || 3));
  const Tag = `h${level + 1}` as "h2";
  const size = ["text-xl", "text-lg", "text-base", "text-sm"][level - 1];
  return <Tag className={cn("font-semibold tracking-tight", size)}>{str(props.text)}</Tag>;
}

/** A client half's DOM component as a React component of the registry: one per type, made once
 * when the client half defines it (never during a render). The element is built once; a change
 * of a property updates it in place when it can, else builds it again. */
function domComponent(render: ComponentRender<Record<string, string>>, context: ClientContext) {
  // biome-ignore lint/correctness/noComponentHookFactories: made once per defined type, at load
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

/** The page's registry, and `define` for the fragments' client halves (`@statewalker/core.a2ui`'s client contract). */
export function pageRegistry(context: ClientContext) {
  let registry = createRegistry({
    Button,
    TextField,
    Heading: {
      render: Heading,
      schema: schema("Heading", { text: def("DynamicString"), level: { type: "number" } }, [
        "text",
      ]),
    },
    // Components that draw their view object's whole data model (no bound properties)
    Workbench: { render: Workbench, schema: schema("Workbench", {}) },
    Toolbar: { render: Toolbar, schema: schema("Toolbar", { menu: { type: "string" } }) },
    FilePanel: { render: FilePanel, schema: schema("FilePanel", {}) },
    FilesTree: { render: FilesTree, schema: schema("FilesTree", {}) },
    MountsTable: { render: MountsTable, schema: schema("MountsTable", {}) },
    SettingsDialog: { render: SettingsDialog, schema: schema("SettingsDialog", {}) },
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
  };
}
