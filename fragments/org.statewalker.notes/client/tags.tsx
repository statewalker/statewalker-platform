// The Tags panel: the tags of the project worked in, the narrower ones under the wider, and the
// notes with each. A tag's notes are asked for once it is opened.

import { openFile, useViewState, useWorkedFile } from "@statewalker/core.shell.browser";
import { Tree, TreeGroup, TreeItem, TreeItemContent } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ReactNode, useEffect, useState } from "react";
import { type LinkPlace, ListTagged, ListTags, type NoteTag } from "../src/api.js";
import { entry, nameAt, type PanelProps, Place, Said, uriIn, useAsked, usePanel } from "./panel.js";

interface Branch extends NoteTag {
  under: Branch[];
}
/** Each tag with those under it; the list has the wider ones before. */
function treeOf(tags: readonly NoteTag[]): Branch[] {
  const top: Branch[] = [];
  const known = new Map<string, Branch>();
  for (const tag of tags) {
    const key = tag.tag.toLowerCase();
    const branch = { ...tag, under: [] };
    known.set(key, branch);
    (known.get(key.slice(0, Math.max(0, key.lastIndexOf("/"))))?.under ?? top).push(branch);
  }
  return top;
}

export const NoteTags = (props: ComponentProps) => <TagsOf {...props} file={useWorkedFile()} />;

/** The panel, for the project of `file`; the last one stays while no file is worked in. */
export function TagsOf(props: PanelProps) {
  const { rev, t } = usePanel(props);
  const [file, setFile] = useState(props.file);
  useEffect(() => {
    if (props.file) setFile(props.file);
  }, [props.file]);
  // another file of the same project has the same tags: they stay while they are asked for again
  const uri = file && /^resource:\/\/[^/]+/.exec(file)?.[0];
  const [open, setOpen] = useViewState<readonly string[]>(props.surfaceId, "open", []);
  const { value, error } = useAsked<{ tags: NoteTag[]; more: boolean }>(
    ListTags,
    file ? { uri: file } : undefined,
    rev,
  );
  const [last, setLast] = useState<{ uri?: string; tags: NoteTag[]; more: boolean }>();
  useEffect(() => {
    if (value) setLast({ uri, ...value });
  }, [value, uri]);
  if (!file) return <Said>{t("tags.none")}</Said>;
  if (error) return <Said>{error}</Said>;
  const shown = value ?? (last?.uri === uri ? last : undefined);
  if (!shown) return null;
  if (!shown.tags.length) return <Said>{t("tags.empty")}</Said>;
  const branches = (list: readonly Branch[]): ReactNode =>
    list.map(({ tag, notes, under }) => {
      const id = `#${tag.toLowerCase()}`;
      return (
        <TreeItem key={id} value={id}>
          <TreeItemContent>
            <span className="min-w-0 truncate" dir="auto">
              {tag.slice(tag.lastIndexOf("/") + 1)}
            </span>
            <span className="ms-auto shrink-0 ps-2 text-xs font-normal text-muted-foreground">
              {notes}
            </span>
          </TreeItemContent>
          <TreeGroup>
            {branches(under)}
            {open.includes(id) ? <Tagged file={file} tag={tag} rev={rev} t={t} /> : null}
          </TreeGroup>
        </TreeItem>
      );
    });
  return (
    <Tree
      aria-label={t("tags.label")}
      selected={[]}
      expanded={[...open]}
      onExpandedChange={setOpen}
      onActivate={(id) => {
        const target = uriIn(id);
        if (target) void openFile(target);
        else if (id.startsWith("#"))
          setOpen(open.includes(id) ? open.filter((o) => o !== id) : [...open, id]);
      }}
    >
      {branches(treeOf(shown.tags))}
      {shown.more ? <Place id="more" name={t("links.more")} /> : null}
    </Tree>
  );
}

/** The lines that have `tag` itself. */
function Tagged({
  file,
  tag,
  rev,
  t,
}: { file: string; tag: string } & ReturnType<typeof usePanel>) {
  const { value, error } = useAsked<{ places: LinkPlace[]; more: boolean }>(
    ListTagged,
    { uri: file, tag },
    rev,
  );
  if (!value) return <Place id={`wait ${tag}`} name={error ?? t("links.loading")} />;
  return (
    <>
      {value.places.map((p, i) => (
        <Place key={i} id={entry(tag, i, p.uri)} name={nameAt(p.uri)} text={p.text} />
      ))}
      {value.more ? <Place id={`more ${tag}`} name={t("links.more")} /> : null}
    </>
  );
}
