// PROTOTYPE: what a fragment's client half gets from the page: a renderer to define catalog
// components on, and what the runtime's edge offers a client (src/hosts/edge.ts): its commands,
// and resources' bytes by URI. Never an adapter's method: the runtime's edge is closed. A client half
// builds plain DOM (or renders into it with the page's React, a shared chunk of the page's build),
// so it needs no framework of the page's: the page wraps each element in a React component of
// its registry (core.workbench.view-shadcn/src/components.tsx).

import type { Contribution, RuntimeLink } from "@statewalker/core.kernel";

export interface ClientContext extends RuntimeLink {
  /** Runs a command of the app runtime the page is attached to; its reply is JSON. */
  run(command: string, args?: unknown): Promise<unknown>;
  /** Resources' bytes, by URI, through the runtime's content route. */
  content: ResourceContent;
}

export interface ResourceContent {
  /** The bytes; undefined when the resource has none. */
  read(uri: string): Promise<Uint8Array | undefined>;
  write(uri: string, bytes: Uint8Array): Promise<void>;
}

/** What one instance of a component gets: the page's context, and its surface's input. */
export interface InstanceContext extends ClientContext {
  /** Writes a bound property's value into its view object (a draft field every connection
   * shares): what a TextField does with what is typed. */
  write(prop: string, value: unknown): void;
  /** Runs an action of the component's view object (`save`). */
  action(name: string, context?: Record<string, unknown>): void;
}

/** A component's instance: its element, and, when it can, an update in place (an editor keeps its
 * cursor and history while its text echoes back). Without `update`, a change of a property builds
 * the element again. */
export interface ClientElement {
  element: HTMLElement;
  update?(props: Record<string, string>): void;
  dispose?(): void;
}

export type ComponentRender<P> = (
  props: P,
  context: InstanceContext,
) => HTMLElement | ClientElement;

export interface ClientRenderer {
  /** Defines a component type the runtime's surfaces may send. `props` names its properties,
   * each a string or a binding to one: the page declares them to web_core, which resolves the
   * bindings (a type it has no schema for renders a fallback). */
  // biome-ignore lint/suspicious/noExplicitAny: each component declares its own props
  define(name: string, render: ComponentRender<any>, props: readonly string[]): void;
}

/** A fragment's client module: `activate` defines its components; `contributes` gives the
 * adapters it provides on the client's Workspace (statewalker/statewalker-root#739), with the
 * same tokens as the runtime's, each working locally or over the runtime's commands
 * (`proxyCommand`). Only adapters: commands, views and menus live in the runtime. */
export interface ClientModule {
  activate?(renderer: ClientRenderer): void;
  contributes?(link: RuntimeLink): Contribution[];
}

/** A text property bound to a draft field, edited in place (an editor's document): `local` sends
 * what was typed (batched, `flush` at once), `remote` takes a value from the surface and calls
 * `apply` only for another writer's text, never for the echo of this one's own writes, which may
 * arrive after newer typing. */
export function draftText(
  context: InstanceContext,
  prop: string,
  initial: string,
  apply: (text: string) => void,
) {
  const sent: string[] = [];
  let last = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    clearTimeout(timer);
    timer = undefined;
    if (sent.at(-1) === last) return;
    sent.push(last);
    if (sent.length > 64) sent.shift();
    context.write(prop, last);
  };
  return {
    get text() {
      return last;
    },
    local(text: string) {
      last = text;
      clearTimeout(timer);
      timer = setTimeout(flush, 120);
    },
    flush,
    remote(text: string) {
      const echo = sent.indexOf(text);
      if (echo >= 0) {
        sent.splice(0, echo + 1);
        return;
      }
      if (text === last) return;
      last = text;
      apply(text);
    },
    dispose: () => clearTimeout(timer),
  };
}
