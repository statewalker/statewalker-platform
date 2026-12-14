// COPIED from statewalker-shared packages/shared-views-react/src/components.tsx at 9dc9573 (NOTES.md §13).
// The basic components: Card, Column, Row, Text (Markdown-lite, a notice tone), TextField,
// ChoicePicker, CheckBox and Button, rendered from A2UI 1.0's basic catalog.

import { ResolvedBinding } from "@a2ui/web_core";
import { createElement, Fragment, type ReactNode, useContext, useId } from "react";
import {
  type ActionStatus,
  actionStatusPath,
  type JsonObject,
} from "../../src/views/shared-views/index.ts";
import { A2uiNode, childNodes, SurfaceCtx, useClientChanges, useOutcomes } from "./node.tsx";
import { type ComponentMap, type ComponentProps, ComponentRegistry } from "./registry.ts";

const str = (v: unknown) =>
  v === undefined || v === null ? "" : typeof v === "string" ? v : String(v);

/** Markdown-lite: a `#` heading line, `**bold**`, nothing else (text stays text). */
function markdown(text: string): ReactNode {
  const lines = text.split("\n").map((line) => {
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const parts = (h ? (h[2] ?? "") : line).split(/\*\*(.*?)\*\*/g);
    const inline = parts.map((p, j) => (j % 2 ? createElement("b", null, p) : p));
    return createElement(h ? "h3" : "div", null, ...inline);
  });
  return createElement(Fragment, null, ...lines);
}

function Text({ props, hints }: ComponentProps) {
  const t = str(props.text);
  if (!t) return null;
  const error = hints.tone === "error";
  const cls = ["sw-text", str(props.variant), error ? "sw-tone-error" : ""].filter(Boolean);
  return (
    <div className={cls.join(" ")} role={error ? "alert" : undefined}>
      {markdown(t)}
    </div>
  );
}

function TextField({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const id = useId();
  const variant = props.variant;
  const value = str(props.value);
  const path = pathOf("value");
  const pending = path ? client.hasPending(surfaceId, path) : false;
  const errors = (props.validationErrors as string[] | undefined) ?? [];
  const onText = (t: string) => {
    // a number field writes a number when the text reads back as the same number
    const n = Number(t.trim());
    void write("value", variant === "number" && t.trim() !== "" && String(n) === t.trim() ? n : t);
  };
  const required = ((props.checks as Array<{ condition?: { "@call"?: string } }>) ?? []).some(
    (c) => c.condition?.["@call"] === "required",
  );
  const invalid = value !== "" && errors.length > 0;
  const common = {
    id,
    value,
    disabled: readOnly || !path,
    "aria-invalid": invalid || undefined,
    "data-pending": pending || undefined,
    placeholder: str(props.placeholder) || undefined,
  };
  return (
    <div className="sw-field">
      <label htmlFor={id}>
        {str(props.label)}
        {required ? <i className="sw-required">*</i> : null}
      </label>
      {variant === "longText" ? (
        <textarea {...common} onChange={(e) => onText(e.target.value)} />
      ) : (
        <input
          {...common}
          type={variant === "obscured" ? "password" : "text"}
          inputMode={variant === "number" ? "decimal" : undefined}
          onChange={(e) => onText(e.target.value)}
        />
      )}
      {invalid ? <span className="sw-error">{errors[0]}</span> : null}
    </div>
  );
}

const getAt = (model: JsonObject, path: string): unknown =>
  path
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce<unknown>(
      (v, key) => (v && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined),
      model,
    );

/** A button: pressing it runs its event through web_core, which resolves the event's context
 * (the version shown, as `base`) and hands it to the client stub. While the run is out it shows
 * busy; a failed run shows its error to the runner, and so does a run interrupted by a reconnection
 * (its outcome is unknown). */
function Button({ props, node, client, surfaceId }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const mirror = useContext(SurfaceCtx)?.mirror;
  useOutcomes(mirror, surfaceId);
  const raw = client.surface(surfaceId)?.components.find((c) => c.id === node.componentId) as
    | { action?: { event?: { name?: string } } }
    | undefined;
  const event = raw?.action?.event?.name;
  const status = event
    ? (getAt(client.model(surfaceId), actionStatusPath(event)) as ActionStatus | undefined)
    : undefined;
  const busy = status?.status === "running";
  const outcome = event && !busy ? mirror?.runOutcome(surfaceId, event) : undefined;
  const problem =
    status?.status === "failed" && status.error
      ? status.error
      : outcome && !outcome.accepted && "interrupted" in outcome
        ? `interrupted: ${outcome.detail}`
        : undefined;
  return (
    <span className="sw-button">
      <button
        type="button"
        className={props.variant === "primary" ? "primary" : "secondary"}
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void (typeof props.action === "function" ? props.action() : undefined)}
      >
        <A2uiNode node={props.child} />
      </button>
      {problem ? (
        <span className="sw-action-error" role="status">
          {problem}
        </span>
      ) : null}
    </span>
  );
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(str) : v === undefined || v === null || v === "" ? [] : [str(v)];

/** A ChoicePicker: radio buttons (`mutuallyExclusive`, the default) or checkboxes
 * (`multipleSelection`). Its value is a list of strings, as A2UI 1.0 holds a choice; a pick writes
 * the whole list (a list of one for mutually exclusive options). */
function ChoicePicker({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const name = useId();
  const multiple = props.variant === "multipleSelection";
  const selected = strings(props.value);
  const path = pathOf("value");
  const disabled = readOnly || !path;
  const options = (props.options as Array<{ label?: unknown; value: string }> | undefined) ?? [];
  const errors = (props.validationErrors as string[] | undefined) ?? [];
  const pick = (value: string, on: boolean) => {
    const rest = selected.filter((v) => v !== value);
    void write("value", !multiple ? [value] : on ? [...rest, value] : rest);
  };
  return (
    <fieldset
      className="sw-field sw-choices"
      role={multiple ? "group" : "radiogroup"}
      aria-label={str(props.label) || undefined}
      data-pending={(path && client.hasPending(surfaceId, path)) || undefined}
    >
      {props.label ? <legend>{str(props.label)}</legend> : null}
      {options.map((o) => (
        <label key={o.value} className="sw-choice">
          <input
            type={multiple ? "checkbox" : "radio"}
            name={name}
            value={o.value}
            checked={selected.includes(o.value)}
            disabled={disabled}
            onChange={(e) => pick(o.value, e.target.checked)}
          />
          {str(o.label instanceof ResolvedBinding ? o.label.value : (o.label ?? o.value))}
        </label>
      ))}
      {selected.length && errors.length ? <span className="sw-error">{errors[0]}</span> : null}
    </fieldset>
  );
}

/** A CheckBox: its value is a boolean. */
function CheckBox({ props, write, pathOf, client, surfaceId, readOnly }: ComponentProps) {
  useClientChanges(client, surfaceId);
  const path = pathOf("value");
  return (
    <label
      className="sw-field sw-checkbox"
      data-pending={(path && client.hasPending(surfaceId, path)) || undefined}
    >
      <input
        type="checkbox"
        checked={props.value === true}
        disabled={readOnly || !path}
        onChange={(e) => void write("value", e.target.checked)}
      />
      {str(props.label)}
    </label>
  );
}

/** The basic components by type. */
export const basicComponents: ComponentMap = {
  Text,
  TextField,
  Button,
  ChoicePicker,
  CheckBox,
  Card: ({ props }) => (
    <div className="sw-card">
      <A2uiNode node={props.child} />
    </div>
  ),
  Column: ({ props }) => <div className="sw-column">{childNodes(props.children)}</div>,
  Row: ({ props }) => <div className="sw-row">{childNodes(props.children)}</div>,
};

/** A registry with the basic components and `extra` over them. */
export function createRegistry(extra: ComponentMap = {}): ComponentRegistry {
  return new ComponentRegistry(basicComponents).register(extra);
}
