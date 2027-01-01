// What the panels beside the document share: they ask as their member (a view would hold what others
// may not read), and list places in notes.

import type { ClientContext } from "@statewalker/core.sdk/client";
import { useModel } from "@statewalker/core.shell.browser";
import { TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";
import { nameOfNote, plainLine } from "@statewalker/system.files/addresses";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { LABELS, type LabelKey } from "../src/labels.js";

/** A panel, for `file`: the one worked in. */
export type PanelProps = Pick<ComponentProps, "client" | "surfaceId"> & { file?: string };

/** Its view's texts, and what changes when it is to ask again. */
export function usePanel({ client, surfaceId }: PanelProps) {
  const { rev, labels } = useModel(client, surfaceId) as {
    rev?: number;
    labels?: Partial<Record<LabelKey, string>>;
  };
  return { rev, t: (key: LabelKey) => labels?.[key] ?? LABELS[key] };
}

export const Said = ({ children }: { children?: string }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

let page: ClientContext | undefined;
export const usePage = (context: ClientContext) => {
  page = context;
};

/** How long the links rest before they are asked for again, while files change. */
const SETTLE = 400;

/** What `command` answers for `args` (it isn't asked without them), asked again when `rev` changes;
 * the last answer for the same ones stays meanwhile. */
export function useAsked<T>(
  command: { id: string },
  args: Record<string, string> | undefined,
  rev: unknown,
) {
  const key = args && JSON.stringify(args);
  const [state, setState] = useState<{ key?: string; value?: T; error?: string }>({});
  const same = state.key === key;
  useEffect(() => {
    if (!key) return;
    let live = true;
    const timer = setTimeout(
      () =>
        page?.run(command.id, JSON.parse(key)).then(
          (value) => live && setState({ key, value: value as T }),
          (e: Error) => live && setState({ key, error: e.message }),
        ),
      same ? SETTLE : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [command, key, rev]);
  return same ? state : {};
}

/** A note's name, from its address. */
export const nameAt = (uri: string) => {
  const name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return nameOfNote(decodeURIComponent(name));
  } catch {
    return nameOfNote(name);
  }
};

/** An entry of a panel's tree. */
export function Place({
  id,
  name,
  text,
  aside,
}: {
  id: string;
  name: string;
  text?: string;
  aside?: string;
}) {
  const words = text && plainLine(text);
  return (
    <TreeItem value={id}>
      <TreeItemContent>
        <span className="flex min-w-0 flex-col py-0.5">
          <span className="truncate" dir="auto">
            {name}
            {aside ? <span className="ps-2 text-xs text-muted-foreground">{aside}</span> : null}
          </span>
          {words ? (
            <span
              className="truncate text-xs font-normal text-muted-foreground"
              dir="auto"
              title={words}
            >
              {words}
            </span>
          ) : null}
        </span>
      </TreeItemContent>
    </TreeItem>
  );
}

/** The id of a tree's entry holds the file it opens. */
export const entry = (group: string, i: number, uri: string) => `${group} ${i} ${uri}`;
export const uriIn = (id: string) => /^.* \d+ (resource:.*)$/.exec(id)?.[1];
