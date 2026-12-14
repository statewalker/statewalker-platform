// COPIED from statewalker-shared packages/shared-views-react/src/catalog.ts at 9dc9573 (NOTES.md §13).
// The web_core catalog the renderer resolves surfaces with: A2UI 1.0's basic catalog (the
// components the shared-views `ui.*` builders emit, and the check and format functions), plus the
// components an app registers with a schema, all under the views catalog id the surfaces name.

import { Catalog, type ComponentApi, type FunctionImplementation } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { VIEWS_CATALOG_ID } from "../../src/views/shared-views/index.ts";

/** The basic-catalog components the renderer draws itself. */
export const BASIC_COMPONENT_TYPES = [
  "Text",
  "Column",
  "Row",
  "Card",
  "Button",
  "TextField",
  "ChoicePicker",
  "CheckBox",
] as const;

/** The basic-catalog functions surfaces may call (in checks and formatted text). */
const BASIC_FUNCTIONS = ["required", "numeric", "length", "formatString", "and", "not", "or"];

/** A component's JSON schema in an A2UI 1.0 catalog document (its `component` property is the
 * component's type, as `{ const: "<type>" }`). */
export type ComponentSchema = Record<string, unknown>;

/** A JSON schema property that takes a value or a data binding (`{ "@path": ... }`). */
export function bindable(schema: Record<string, unknown>): Record<string, unknown> {
  return {
    anyOf: [
      schema,
      { $ref: "https://a2ui.org/specification/v1_0/common_types.json#/$defs/DataBinding" },
    ],
  };
}

/** The views catalog: the basic components and functions, `extra` components by type, and
 * `functions` (the renderer's client functions, `openFile` and `uploadFile`). */
export function viewsCatalog(
  extra: Readonly<Record<string, ComponentSchema>> = {},
  catalogId: string = VIEWS_CATALOG_ID,
  functions: readonly FunctionImplementation[] = [],
): Catalog<ComponentApi> {
  const basic = basicCatalog as unknown as Catalog<ComponentApi>;
  const types = Object.keys(extra).filter(
    (type) => !(BASIC_COMPONENT_TYPES as readonly string[]).includes(type),
  );
  const custom = types.length
    ? Catalog.fromJson({
        catalogId: `${catalogId}#app`,
        protocolVersion: "1.0",
        components: Object.fromEntries(types.map((type) => [type, extra[type]])),
      })
    : undefined;
  const basicFunctions = BASIC_FUNCTIONS.filter((name) => basic.functions.has(name));
  return basic.derive({
    catalogId,
    components: [
      ...BASIC_COMPONENT_TYPES,
      ...types.map((type) => custom?.components.get(type) as ComponentApi),
    ],
    functions: [...basicFunctions, ...functions],
  });
}
