// PROTOTYPE: what a fragment's client half gets from the page: a renderer to define catalog
// components on, and the page's runtime API (the same JSON API every host answers). A client half
// builds plain DOM, so it needs no React of its own: the page wraps each element in a React
// component of its registry (web/components.tsx).

export interface ClientContext {
  /** A method of the app runtime the page is attached to: call, open, run, action, … */
  runtime(method: string, ...args: unknown[]): Promise<unknown>;
}

export type ComponentRender<P> = (props: P, context: ClientContext) => HTMLElement;

export interface ClientRenderer {
  /** Defines a component type the runtime's surfaces may send. `props` names its properties,
   * each a string or a binding to one: the page declares them to web_core, which resolves the
   * bindings (a type it has no schema for renders a fallback). The element `render` returns is
   * built again when a property changes. */
  // biome-ignore lint/suspicious/noExplicitAny: each component declares its own props
  define(name: string, render: ComponentRender<any>, props: readonly string[]): void;
}

/** A fragment's client module: `activate` defines its components. */
export interface ClientModule {
  activate(renderer: ClientRenderer): void;
}
