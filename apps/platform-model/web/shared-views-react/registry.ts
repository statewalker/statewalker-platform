// COPIED from statewalker-shared packages/shared-views-react/src/registry.ts at 9dc9573 (NOTES.md §13).
// The component registry: the React component that renders each A2UI component type. The basic
// ones (Card, Column, Row, Text, TextField, ChoicePicker, CheckBox, Button) come with the renderer; an app adds its own
// (a map, an editor) with `registerComponent`, or passes them as a catalog object. A type with no
// component renders a visible fallback.

import type { Catalog, ComponentApi, ComponentNode, FunctionImplementation } from "@a2ui/web_core";
import type { ComponentType } from "react";
import type { ClientStub, WriteOutcome } from "../../src/views/shared-views/index.ts";
import { BASIC_COMPONENT_TYPES, type ComponentSchema, viewsCatalog } from "./catalog.ts";

/** What a registered component gets. */
export interface ComponentProps {
  /** The component's properties, bindings resolved to their values (children stay nodes,
   * actions are functions). */
  props: Record<string, unknown>;
  /** The resolved node (its `componentId`, `type`, raw signals). */
  node: ComponentNode;
  client: ClientStub;
  surfaceId: string;
  /** The component's `metadata.extensions.sw_views` (`readOnly`, `tone`). */
  hints: Record<string, unknown>;
  /** Whether the component is bound to a field this subscriber may not write: render it
   * disabled. */
  readOnly: boolean;
  /** The data path a property is bound to (undefined: not bound). */
  pathOf(prop: string): string | undefined;
  /** Writes a bound property's value through the client stub (undefined: the property is not
   * bound, or the component is read-only). */
  write(prop: string, value: unknown): Promise<WriteOutcome> | undefined;
}

export type ComponentRenderer = ComponentType<ComponentProps>;

/** A registered type: its React component, and, for a type outside A2UI's basic catalog, its
 * JSON schema (web_core resolves the bindings the schema declares; without one, the type renders
 * the fallback). */
export interface ComponentEntry {
  render: ComponentRenderer;
  schema?: ComponentSchema;
}

/** Components by type: a component alone, or with its schema. */
export type ComponentMap = Readonly<Record<string, ComponentRenderer | ComponentEntry>>;

const entryOf = (v: ComponentRenderer | ComponentEntry): ComponentEntry =>
  typeof v === "object" && v !== null && "render" in v ? v : { render: v as ComponentRenderer };

export class ComponentRegistry {
  private readonly entries = new Map<string, ComponentEntry>();

  constructor(catalog: ComponentMap = {}) {
    this.register(catalog);
  }

  /** Registers (or replaces) the component of a type. */
  registerComponent(type: string, render: ComponentRenderer, schema?: ComponentSchema): this {
    this.entries.set(type, schema ? { render, schema } : { render });
    return this;
  }

  /** Registers every component of a catalog object. */
  register(catalog: ComponentMap): this {
    for (const [type, value] of Object.entries(catalog)) {
      const { render, schema } = entryOf(value);
      this.registerComponent(type, render, schema);
    }
    return this;
  }

  /** The component of a type (undefined: none registered). */
  get(type: string): ComponentRenderer | undefined {
    return this.entries.get(type)?.render;
  }

  types(): string[] {
    return [...this.entries.keys()];
  }

  /** A registry with these components and `extra` over them. */
  extend(extra: ComponentMap = {}): ComponentRegistry {
    return new ComponentRegistry(Object.fromEntries(this.entries)).register(extra);
  }

  /** The web_core catalog for these components: the basic catalog, the registered schemas, and
   * the client `functions` given. */
  catalog(functions: readonly FunctionImplementation[] = []): Catalog<ComponentApi> {
    const schemas: Record<string, ComponentSchema> = {};
    for (const [type, { schema }] of this.entries) {
      if (schema && !(BASIC_COMPONENT_TYPES as readonly string[]).includes(type))
        schemas[type] = schema;
    }
    return viewsCatalog(schemas, undefined, functions);
  }
}
