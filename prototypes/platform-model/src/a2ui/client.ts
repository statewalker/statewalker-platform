// PROTOTYPE: what a fragment's client half gets from the page: a renderer to define catalog
// components on, and the page's runtime API (the same JSON API every host answers).

export interface ClientContext {
  /** A method of the app runtime the page is attached to: call, open, run, action, … */
  runtime(method: string, ...args: unknown[]): Promise<unknown>;
}

export type ComponentRender<P> = (props: P, context: ClientContext) => HTMLElement;

export interface ClientRenderer {
  // biome-ignore lint/suspicious/noExplicitAny: each component declares its own props
  define(name: string, render: ComponentRender<any>): void;
}

/** A fragment's client module: `activate` defines its components. */
export interface ClientModule {
  activate(renderer: ClientRenderer): void;
}
