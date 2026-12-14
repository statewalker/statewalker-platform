// COPIED from statewalker-shared packages/shared-views/src/a2ui/ui.ts at 9dc9573 (NOTES.md §13).
// Builders of A2UI 1.0 basic-catalog components. Every id they emit, their own and the ids they
// refer to, goes through `ui.id`, so it is a UAX #31 identifier: web_core refuses a whole surface
// over one other id.

import type { FieldSchema } from "../objects/schema.ts";
import {
  type A2uiComponent,
  bind,
  type DataBinding,
  type FunctionCall,
  PROFILE_KEY,
  VERSION_PATH,
} from "./profile.ts";

type Props = Record<string, unknown>;

const ID_START = /^[\p{XID_Start}_]$/u;
const ID_CONTINUE = /^\p{XID_Continue}$/u;

/** `raw` as a UAX #31 identifier: each other character becomes `_`, and `_` goes first when
 * the first character cannot start one. A valid identifier is returned unchanged. */
function id(raw: string): string {
  const chars = Array.from(raw, (ch) => (ID_CONTINUE.test(ch) ? ch : "_"));
  const first = chars[0];
  if (first === undefined || !ID_START.test(first)) chars.unshift("_");
  return chars.join("");
}

const c = (componentId: string, component: string, props: Props): A2uiComponent => ({
  id: id(componentId),
  component,
  ...props,
});

export const ui = {
  id,
  card: (cardId: string, child: string) => c(cardId, "Card", { child: id(child) }),
  column: (columnId: string, children: string[]) =>
    c(columnId, "Column", { children: children.map(id) }),
  row: (rowId: string, children: string[]) => c(rowId, "Row", { children: children.map(id) }),
  /** Text is Markdown in A2UI 1.0 (headings with `##`). */
  text: (textId: string, text: string | DataBinding | FunctionCall, props: Props = {}) =>
    c(textId, "Text", { text, ...props }),
  /** A caption renderers show as a notice line (an error tone in the component's metadata). */
  notice: (noticeId: string, path: string) =>
    c(noticeId, "Text", {
      text: bind(path),
      variant: "caption",
      metadata: { extensions: { [PROFILE_KEY]: { tone: "error" } } },
    }),
  /** A TextField bound to a field's path, the field's schema turned into A2UI `checks`. */
  textField: (
    fieldId: string,
    path: string,
    label: string,
    schema: FieldSchema,
    opts: { required?: boolean; long?: boolean; placeholder?: string } = {},
  ) =>
    c(fieldId, "TextField", {
      label,
      value: bind(path),
      variant: opts.long
        ? "longText"
        : schema.type === "number" || schema.type === "integer"
          ? "number"
          : "shortText",
      ...(opts.placeholder ? { placeholder: opts.placeholder } : {}),
      checks: checksFor(path, label, schema, opts.required),
    }),
  /** A ChoicePicker bound to a field holding a list of strings (A2UI 1.0's value of a choice):
   * one of the options (a list of one), or several with `multiple`. */
  choicePicker: (
    pickerId: string,
    path: string,
    label: string,
    options: Array<{ value: string; label?: string }>,
    opts: { multiple?: boolean; required?: boolean } = {},
  ) =>
    c(pickerId, "ChoicePicker", {
      label,
      variant: opts.multiple ? "multipleSelection" : "mutuallyExclusive",
      options: options.map((o) => ({ label: o.label ?? o.value, value: o.value })),
      value: bind(path),
      ...(opts.required
        ? {
            checks: [
              {
                condition: { "@call": "required", args: { value: bind(path) } },
                message: `${label} is required`,
              },
            ],
          }
        : {}),
    }),
  /** A CheckBox bound to a boolean field. */
  checkBox: (boxId: string, path: string, label: string) =>
    c(boxId, "CheckBox", { label, value: bind(path) }),
  /** A Button and its label (two components); its event carries the object version it was
   * pressed on, as `base`. */
  button: (buttonId: string, label: string, event: string, opts: { primary?: boolean } = {}) => {
    const labelId = id(`${id(buttonId)}Label`);
    return [
      c(buttonId, "Button", {
        child: labelId,
        variant: opts.primary ? "primary" : "default",
        action: { event: { name: event, context: { base: bind(VERSION_PATH) } } },
      }),
      c(labelId, "Text", { text: label }),
    ];
  },
};

/** A field's schema as A2UI 1.0 checks (`required`, `numeric`, `length`): what a renderer shows
 * as validation, and what an agent reads as the field's schema. */
function checksFor(path: string, label: string, schema: FieldSchema, required?: boolean): Props[] {
  const value = bind(path);
  const checks: Props[] = [];
  if (required) {
    checks.push({
      condition: { "@call": "required", args: { value } },
      message: `${label} is required`,
    });
  }
  if (schema.type === "number" || schema.type === "integer") {
    const { minimum: min, maximum: max } = schema;
    if (min !== undefined || max !== undefined) {
      checks.push({
        condition: {
          "@call": "numeric",
          args: {
            value,
            ...(min !== undefined ? { min } : {}),
            ...(max !== undefined ? { max } : {}),
          },
        },
        message:
          min === undefined
            ? `${label} must be a number up to ${max}`
            : max === undefined
              ? `${label} must be a number from ${min}`
              : `${label} must be a number from ${min} to ${max}`,
      });
    }
  }
  if (schema.type === "string" && (schema.minLength || schema.maxLength)) {
    const { minLength: min, maxLength: max } = schema;
    checks.push({
      condition: {
        "@call": "length",
        args: { value, ...(min ? { min } : {}), ...(max ? { max } : {}) },
      },
      message: !min
        ? `${label} must be at most ${max} characters`
        : !max
          ? `${label} must be at least ${min} characters`
          : `${label} must be ${min} to ${max} characters`,
    });
  }
  return checks;
}
