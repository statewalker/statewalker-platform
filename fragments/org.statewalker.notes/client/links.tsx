// The Links panel: what links to the note worked in, what it links to, and who names it without a
// link. It follows the editor in front, as the Outline does. The mentions are looked for only once they are opened.

import { openFile, useModel, useViewState, useWorkedFile } from "@statewalker/core.shell.browser";
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";
import { isNote } from "@statewalker/system.files/addresses";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { ReactNode } from "react";
import { type LinkPlace, ListLinks, ListMentions, type NoteLink } from "../src/api.js";
import { entry, nameAt, type PanelProps, Place, Said, uriIn, useAsked, usePanel } from "./panel.js";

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

export const NoteLinks = (props: ComponentProps) => <LinksOf {...props} file={useWorkedFile()} />;

/** Those of the note its view is of. */
export const LinksOfNote = (props: ComponentProps) => (
  <LinksOf {...props} file={String(useModel(props.client, props.surfaceId).uri ?? "")} />
);

/** The panel, for `file`: the one worked in. */
export function LinksOf(props: PanelProps) {
  const { file } = props;
  const { rev, t } = usePanel(props);
  const uri = file && isNote(file) ? file : undefined;
  const [open, setOpen] = useViewState<readonly string[]>(props.surfaceId, "open", [
    "backlinks",
    "links",
  ]);
  const { value, error } = useAsked<{ backlinks: LinkPlace[]; links: NoteLink[]; more?: boolean }>(
    ListLinks,
    uri ? { uri } : undefined,
    rev,
  );
  const said = useAsked<{ mentions: LinkPlace[]; more: boolean }>(
    ListMentions,
    uri && open.includes("mentions") ? { uri } : undefined,
    rev,
  );
  if (!uri) return <Said>{t("links.none")}</Said>;
  if (error) return <Said>{error}</Said>;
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
        if (target) void openFile(target);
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
