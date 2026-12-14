// COPIED from statewalker-shared packages/shared-views-react/src/node.tsx at 9dc9573 (NOTES.md §13).
// Rendering one resolved web_core node with the registered component of its type.

import {
  type A2uiMetadata,
  type ComponentNode,
  effect,
  getValue,
  isComponentNode,
  isWritable,
  peekValue,
  ResolvedBinding,
  type Signal,
  type WritableBinding,
} from "@a2ui/web_core";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { type ClientStub, PROFILE_KEY } from "../../src/views/shared-views/index.ts";
import type { SurfaceMirror } from "./mirror.ts";
import type { ComponentRegistry } from "./registry.ts";

export interface SurfaceContext {
  mirror: SurfaceMirror;
  client: ClientStub;
  surfaceId: string;
  registry: ComponentRegistry;
}

export const SurfaceCtx = createContext<SurfaceContext | null>(null);

/** A web_core signal's value, re-rendering when it changes. */
export function useSignal<T>(s: Signal<T>): T {
  const subscribe = useCallback(
    (onChange: () => void) => {
      let first = true;
      return effect(() => {
        getValue(s);
        if (!first) onChange();
        first = false;
      });
    },
    [s],
  );
  const get = () => peekValue(s);
  return useSyncExternalStore(subscribe, get, get);
}

/** Re-renders on every change the client stub reports for a surface (pending writes, refusals,
 * runs); returns a counter. */
export function useClientChanges(client: ClientStub, surfaceId: string): number {
  const [n, setN] = useState(0);
  useEffect(
    () =>
      client.onChange((id) => {
        if (id === surfaceId) setN((x) => x + 1);
      }),
    [client, surfaceId],
  );
  return n;
}

function unwrap(v: unknown): unknown {
  if (v instanceof ResolvedBinding) return v.value;
  if (Array.isArray(v)) {
    const out = v.map(unwrap);
    return out.every((x, i) => x === v[i]) ? v : out;
  }
  return v;
}

/** Re-renders when a write or a run through the surface's mirror settles. */
export function useOutcomes(mirror: SurfaceMirror | undefined, surfaceId: string): void {
  const [, setN] = useState(0);
  useEffect(
    () =>
      mirror?.onChange((id, change) => {
        if (id === surfaceId && change === "outcome") setN((x) => x + 1);
      }),
    [mirror, surfaceId],
  );
}

/** A child node of a container (`props.child`, an item of `props.children`). */
export function A2uiNode({ node }: { node: unknown }) {
  if (!isComponentNode(node)) return null;
  return <ResolvedNode node={node} />;
}

/** The children of a container (`props.children`). */
export const childNodes = (children: unknown): ReactNode =>
  Array.isArray(children)
    ? children.map((c, i) => (
        <A2uiNode key={(c as { instanceId?: string } | undefined)?.instanceId ?? i} node={c} />
      ))
    : null;

/** What renders a type nobody registered: visible, never a crash. */
export function Fallback({ node }: { node: ComponentNode }) {
  return (
    <div className="sw-unknown" role="note" data-component={node.componentId}>
      Unsupported component: {node.type}
    </div>
  );
}

function ResolvedNode({ node }: { node: ComponentNode }) {
  const ctx = useContext(SurfaceCtx);
  const raw = useSignal(node.props);
  const meta = useSignal(node.metadata) as A2uiMetadata | undefined;
  if (!ctx) return null;
  if (node.state === "pending") return <span data-a2ui-pending={node.componentId} />;
  const Impl = node.state === "resolved" ? ctx.registry.get(node.type) : undefined;
  if (!Impl) return <Fallback node={node} />;
  const { client, mirror, surfaceId } = ctx;
  const hints = (meta?.extensions?.[PROFILE_KEY] as Record<string, unknown> | undefined) ?? {};
  const readOnly = hints.readOnly === true;
  const props = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, unwrap(v)]));
  const binding = (prop: string): WritableBinding<unknown> | undefined => {
    const b = Object.hasOwn(raw, prop) ? raw[prop] : undefined;
    return b instanceof ResolvedBinding && isWritable(b) ? b : undefined;
  };
  return (
    <Impl
      props={props}
      node={node}
      client={client}
      surfaceId={surfaceId}
      hints={hints}
      readOnly={readOnly}
      pathOf={(prop) => binding(prop)?.path}
      write={(prop, value) => {
        const b = binding(prop);
        // web_core's own `b.set` would write only its local model: the stub sends the write.
        return b && !readOnly ? mirror.write(surfaceId, b.path, value) : undefined;
      }}
    />
  );
}

export function RootNode({ node }: { node: ComponentNode }) {
  return <ResolvedNode node={node} />;
}
