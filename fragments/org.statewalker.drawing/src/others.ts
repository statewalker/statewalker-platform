// The kinds of objects that other fragments add (`ObjectKinds`, api.ts), asked by the runtime half:
// what a step says of them is checked before it is made, and after a change their fragments say what
// became of them. The server part knows their objects by what was said.

import { failed, type Workspace } from "@statewalker/core.sdk";
import { validate } from "@statewalker/core.sdk/schema";
import { L10n } from "@statewalker/system.l10n/api";
import {
  type Completed,
  type DrawingObject,
  type NotMade,
  ObjectKinds,
  type ObjectKindsApi,
  type OtherKind,
  type Step,
} from "./api.js";

interface Said {
  source: string;
  api: ObjectKindsApi;
}
const said = (workspace: Workspace): Said[] =>
  workspace.registry.match(workspace, ObjectKinds.id).map((provider) => ({
    source: provider.source,
    api: provider.create(workspace) as ObjectKindsApi,
  }));

/** A kind as the page names it, and makes it with a tool of its own. */
export interface NamedKind {
  kind: string;
  title: string;
  tool?: OtherKind["tool"];
}
export async function namesOf(workspace: Workspace): Promise<NamedKind[]> {
  const out: NamedKind[] = [];
  const all = said(workspace);
  if (!all.length) return out;
  const texts = workspace.requireFor(L10n, undefined);
  for (const { source, api } of all) {
    const t = await texts.translator(source);
    for (const [kind, { title, tool }] of Object.entries(api.kinds))
      out.push({ kind, title: t(`kinds.${kind}`, title), ...(tool && { tool }) });
  }
  return out;
}

export function othersOf(workspace: Workspace) {
  const all = said(workspace);
  const kinds = all.flatMap(({ api }) => Object.keys(api.kinds));
  const kindOf = (name: string) =>
    all.find(({ api }) => Object.hasOwn(api.kinds, name))?.api.kinds[name];
  return {
    kinds,
    /** Why one of `steps` can't make what it says; of what it changes, `is` tells how it is. */
    async check(
      steps: readonly Step[],
      is: (ids: string[]) => Promise<DrawingObject[]>,
    ): Promise<NotMade | undefined> {
      if (!kinds.length) return undefined;
      // as the steps before it leave them
      const now = new Map<string, { kind: string; props: Record<string, unknown> }>();
      const changed = steps.flatMap((step) => (step.do === "set" && step.props ? step.ids : []));
      if (changed.length)
        for (const { id, kind, props } of await is([...new Set(changed)]))
          now.set(id, { kind, props });
      for (const [i, step] of steps.entries()) {
        const made =
          step.do === "create"
            ? [{ id: step.id, kind: step.kind, props: step.props ?? {} }]
            : step.do === "set" && step.props
              ? step.ids.flatMap((id) => {
                  const was = now.get(id);
                  return was
                    ? [{ id, kind: was.kind, props: { ...was.props, ...step.props } }]
                    : [];
                })
              : [];
        for (const { id, kind, props } of made) {
          if (id) now.set(id, { kind, props });
          const its = kindOf(kind);
          const [problem] = its ? validate(its.props, props) : [];
          if (problem)
            return failed("bad-step", {
              step: i + 1,
              reason: `${kind} props: ${problem.message}`,
            });
        }
      }
      return undefined;
    },
    /** What the fragments make of `objects`, all those of their kinds, after a change. */
    async complete(
      objects: readonly DrawingObject[],
      changed: readonly { id: string; kind: string }[],
    ): Promise<Completed[]> {
      const out: Completed[] = [];
      for (const { source, api } of all) {
        const ids = changed.filter(({ kind }) => Object.hasOwn(api.kinds, kind)).map((c) => c.id);
        if (!ids.length) continue;
        const own = objects.filter(({ kind }) => Object.hasOwn(api.kinds, kind));
        try {
          out.push(...(await api.complete(own, new Set(ids))));
        } catch (e) {
          // what they look like stays as it was: the change itself is made
          console.error(`${source}: its objects in a drawing were not worked out:`, e);
        }
      }
      return out;
    },
  };
}
