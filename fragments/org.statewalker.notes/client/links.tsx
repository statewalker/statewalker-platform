// The Links panel: what links to the note worked in, what it links to, and who names it without a
// link. It follows the editor in front, as the Outline does, and asks as its member: a view would
// hold what others may not read. The mentions are looked for only once they are opened.

import type { ClientContext } from "@statewalker/core.sdk/client";
import { useModel, useWorkedFile } from "@statewalker/core.shell.browser";
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";
import { isNote, nameOfNote } from "@statewalker/system.files/addresses";
import { OpenResource } from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ReactNode, useEffect, useState } from "react";
import { type LinkPlace, ListLinks, ListMentions, type NoteLink } from "../src/api.js";
import { LABELS, type LabelKey } from "../src/labels.js";

let page: ClientContext | undefined;
export const usePage = (context: ClientContext) => {
  page = context;
};

/** How long the links rest before they are asked for again, while files change. */
const SETTLE = 400;

/** What `command` answers for `uri`, asked again when `rev` changes; the last answer for the same
 * note stays meanwhile. */
function useAsked<T>(command: { id: string }, uri: string | undefined, rev: unknown) {
  const [state, setState] = useState<{ uri?: string; value?: T; error?: string }>({});
  const same = state.uri === uri;
  useEffect(() => {
    if (!uri) return;
    let live = true;
    const timer = setTimeout(
      () =>
        page?.run(command.id, { uri }).then(
          (value) => live && setState({ uri, value: value as T }),
          (e: Error) => live && setState({ uri, error: e.message }),
        ),
      same ? SETTLE : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [command, uri, rev]);
  return same ? state : {};
}

const nameAt = (uri: string) => {
  const name = uri.slice(uri.lastIndexOf("/") + 1);
  try {
    return nameOfNote(decodeURIComponent(name));
  } catch {
    return nameOfNote(name);
  }
};

function Place({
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
  return (
    <TreeItem value={id}>
      <TreeItemContent>
        <span className="flex min-w-0 flex-col py-0.5">
          <span className="truncate" dir="auto">
            {name}
            {aside ? <span className="ps-2 text-xs text-muted-foreground">{aside}</span> : null}
          </span>
          {text ? (
            <span
              className="truncate text-xs font-normal text-muted-foreground"
              dir="auto"
              title={text}
            >
              {text}
            </span>
          ) : null}
        </span>
      </TreeItemContent>
    </TreeItem>
  );
}

function Group({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <TreeItem value={id}>
      <TreeItemContent>
        <span className="min-w-0 truncate">{title}</span>
        {count ? (
          <span className="ms-auto shrink-0 ps-2 text-xs font-normal text-muted-foreground">
            {count}
          </span>
        ) : null}
      </TreeItemContent>
      <TreeGroup>{children}</TreeGroup>
    </TreeItem>
  );
}

const GROUPS = ["backlinks", "links", "mentions"];
/** An entry's id holds the file it opens. */
const entry = (group: string, i: number, uri: string) => `${group} ${i} ${uri}`;
const uriIn = (id: string) => /^\w+ \d+ (resource:.*)$/.exec(id)?.[1];

export const NoteLinks = (props: ComponentProps) => <LinksOf {...props} file={useWorkedFile()} />;

/** The panel, for `file`: the one worked in. */
export function LinksOf({
  client,
  surfaceId,
  file,
}: Pick<ComponentProps, "client" | "surfaceId"> & { file?: string }) {
  const { rev, labels } = useModel(client, surfaceId) as {
    rev?: number;
    labels?: Partial<Record<LabelKey, string>>;
  };
  const t = (key: LabelKey) => labels?.[key] ?? LABELS[key];
  const uri = file && isNote(file) ? file : undefined;
  const [open, setOpen] = useState<readonly string[]>(["backlinks", "links"]);
  const { value, error } = useAsked<{ backlinks: LinkPlace[]; links: NoteLink[]; more?: boolean }>(
    ListLinks,
    uri,
    rev,
  );
  const said = useAsked<{ mentions: LinkPlace[]; more: boolean }>(
    ListMentions,
    open.includes("mentions") ? uri : undefined,
    rev,
  );
  if (!uri) return <p className="text-sm text-muted-foreground">{t("links.none")}</p>;
  if (error) return <p className="text-sm text-muted-foreground">{error}</p>;
  if (!value) return null;
  const places = (group: string, list: readonly LinkPlace[]) =>
    list.length ? (
      list.map((p, i) => (
        <Place key={i} id={entry(group, i, p.uri)} name={nameAt(p.uri)} text={p.text} />
      ))
    ) : (
      <Place id={`${group} none`} name={t("links.empty")} />
    );
  return (
    <Tree
      key={uri}
      aria-label={t("links.label")}
      selected={[]}
      expanded={[...open]}
      onExpandedChange={setOpen}
      onActivate={(id) => {
        const target = uriIn(id);
        if (target) void page?.run(OpenResource.id, { uri: target });
        else if (GROUPS.includes(id))
          setOpen(open.includes(id) ? open.filter((g) => g !== id) : [...open, id]);
      }}
    >
      <Group id="backlinks" title={t("links.backlinks")} count={value.backlinks.length}>
        {places("backlinks", value.backlinks)}
      </Group>
      <Group id="links" title={t("links.links")} count={value.links.length}>
        {value.links.length ? (
          value.links.map((l, i) => (
            <Place
              key={i}
              id={l.exists && l.uri ? entry("links", i, l.uri) : `links ${i} -`}
              name={l.uri ? nameAt(l.uri) : l.href}
              aside={l.uri && !l.exists ? t("links.missing") : undefined}
            />
          ))
        ) : (
          <Place id="links none" name={t("links.empty")} />
        )}
      </Group>
      {value.more ? <Place id="links more" name={t("links.more")} /> : null}
      <Group id="mentions" title={t("links.mentions")} count={said.value?.mentions.length}>
        {said.value ? (
          places("mentions", said.value.mentions)
        ) : (
          <Place id="mentions wait" name={said.error ?? t("links.loading")} />
        )}
        {said.value?.more ? <Place id="mentions more" name={t("links.more")} /> : null}
      </Group>
    </Tree>
  );
}
