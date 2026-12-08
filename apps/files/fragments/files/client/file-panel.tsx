// A file panel (the `panel` view, one instance per panel): @statewalker/files.view.react's FilePanel
// (one folder, Midnight-Commander style, as the Theia prototype's file panels show it) wired to the
// fragment. The folder and the sort are the panel's input, updated through system.workbench's
// `update-view`, so a panel comes back where it was after a reload; the folder is listed through
// the fragment's storage and again when it changes; a folder gone falls back to its nearest
// existing ancestor. Its context menu runs the files commands on its selection (it is the
// commands' selection source while the user works in it), files open through the `open` command,
// and drops go through the drop dialog (transfers.ts).
import { commands, type ViewPanel } from "@statewalker/client.core";
import {
  basenameOf,
  type EntryInfo,
  isMountRoot,
  parentOf,
  parentWithin,
  type SortState,
  sortOf,
} from "@statewalker/files.core";
import { FilePanel, type PanelSelection } from "@statewalker/files.view.react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openCommand, report } from "./commands.js";
import { list, onChange, onMountsChange, own, stat } from "./files.js";
import { onLanguage, sizeUnits, t, tp, useLanguage } from "./i18n.js";
import {
  type FilesSelection,
  onSelectRequest,
  releaseSelectionSource,
  setSelectionSource,
} from "./selection.js";
import { dropEntries } from "./transfers.js";

interface PanelInput {
  readonly uri?: string;
  readonly sort?: SortState;
}

export function FilePanelView({ panel }: { panel: ViewPanel }) {
  const language = useLanguage();
  const input = (panel.input ?? {}) as PanelInput;
  const [mounts, setMounts] = useState<EntryInfo[]>([]);
  const folder = typeof input.uri === "string" ? input.uri : mounts[0]?.uri;
  const sort = sortOf(input.sort);
  const [entries, setEntries] = useState<EntryInfo[]>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [selection, setSelection] = useState<PanelSelection>({ uris: [] });
  const selected = selection.uris;
  const { cursor } = selection;
  const [version, setVersion] = useState(0);

  // The commands' selection while the user works in this panel (selection.ts).
  const latest = useRef<FilesSelection>({ uris: [] });
  latest.current = { uris: selected, ...(folder ? { folder } : {}) };
  const source = useCallback(() => latest.current, []);
  const claim = useCallback(() => setSelectionSource(source), [source]);
  useEffect(() => {
    if (panel.isActive()) claim();
    const off = panel.onDidChangeActive((active) => active && claim());
    return () => {
      off();
      releaseSelectionSource(source);
    };
  }, [panel, claim, source]);

  // The mounts (their titles in the interface language: listed again when it changes, and when a
  // contributed mount comes, changes or goes).
  const [mountsVersion, setMountsVersion] = useState(0);
  useEffect(() => onMountsChange(() => setMountsVersion((v) => v + 1)), []);
  useEffect(() => {
    void language;
    void mountsVersion;
    void list("file:///").then(setMounts, () => {});
  }, [language, mountsVersion]);

  /** Show another folder (and sort): the panel's input and title follow, so a reload keeps it. */
  const navigate = useCallback(
    async (uri: string, next: SortState = sort, keepNotice = false) => {
      if (!keepNotice) setNotice(undefined);
      const name = (await stat(uri).catch(() => undefined))?.name || basenameOf(uri) || uri;
      await commands
        .call("system.workbench/update-view", {
          id: panel.id,
          input: { uri, sort: next },
          title: name,
        })
        .catch((e: unknown) => report(t("failed.show-folder", {}, "Could not show the folder"), e));
    },
    [panel, sort],
  );

  // A mount's root is titled by the mount, in the interface language: titled again when it changes.
  useEffect(
    () =>
      onLanguage(() => {
        if (folder && isMountRoot(folder)) void navigate(folder, sort, true);
      }),
    [folder, navigate, sort],
  );

  // List the folder; a folder gone falls back to its nearest existing ancestor, with a notice.
  useEffect(() => {
    if (!folder) return;
    let live = true;
    void (async () => {
      const there = await stat(folder).catch(() => undefined);
      if (there?.kind !== "directory") {
        let up = parentWithin(folder);
        while (up && !(await stat(up).catch(() => undefined))) up = parentWithin(up);
        const fallback = up ?? mounts[0]?.uri;
        if (live && fallback && fallback !== folder) {
          setNotice(
            t(
              "panel.gone",
              { name: basenameOf(folder), fallback: basenameOf(fallback) || fallback },
              "“{name}” no longer exists — showing “{fallback}”",
            ),
          );
          void navigate(fallback, sort, true);
        }
        return;
      }
      try {
        const listed = await list(folder);
        if (!live) return;
        setEntries(listed);
        setError(undefined);
        const names = new Set(listed.map((e) => e.uri));
        setSelection((s) =>
          s.uris.every((u) => names.has(u))
            ? s
            : { ...s, uris: s.uris.filter((u) => names.has(u)) },
        );
      } catch (e) {
        if (!live) return;
        setEntries([]);
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [folder, version, mounts]);

  // The folder's listing changed (a command, another panel, an editor's save): list it again.
  useEffect(
    () =>
      onChange((folders) => {
        if (folder && folders.includes(folder)) setVersion((v) => v + 1);
      }),
    [folder],
  );
  useEffect(() => {
    let first = true;
    return own.observe(() => {
      if (first) first = false;
      else setVersion((v) => v + 1);
    });
  }, []);

  // A command created or wrote entries here: select them.
  useEffect(
    () =>
      onSelectRequest((uris) => {
        const here = uris.filter((u) => folder && parentOf(u) === folder);
        if (here.length === 0) return;
        setSelection({ uris: here, cursor: here[0], anchor: here[0] });
      }),
    [folder],
  );

  const byUri = useMemo(() => new Map((entries ?? []).map((e) => [e.uri, e])), [entries]);
  const count = entries?.length ?? 0;

  // The panel's context: the item the menus are about, and a summary for the status bar.
  const describe = useCallback(
    (uri: string | undefined, uris: readonly string[]) => {
      const entry = uri ? byUri.get(uri) : undefined;
      panel.setContext({
        filesItemKind: entry ? (entry.kind === "directory" ? "folder" : "file") : "panel",
        filesUri: entry?.uri ?? folder,
        filesPanelInfo:
          uris.length > 0
            ? tp(
                "panel.selected",
                count,
                { one: "{selected} of {count} selected", other: "{selected} of {count} selected" },
                { selected: uris.length },
              )
            : tp("items", count, { one: "{count} item", other: "{count} items" }),
      });
    },
    // The summary is in the interface language: described again when it changes.
    [panel, byUri, count, folder, language],
  );
  useEffect(() => {
    describe(cursor && selected.includes(cursor) ? cursor : selected[0], selected);
  }, [describe, cursor, selected]);

  return (
    <FilePanel
      folder={folder}
      sort={sort}
      entries={entries}
      selection={selection}
      mounts={mounts}
      {...(error ? { error } : {})}
      {...(notice ? { notice } : {})}
      locale={language}
      sizeUnits={sizeUnits()}
      label={t}
      onEnter={(uri) => void navigate(uri)}
      onGoUp={(uri) => void navigate(uri)}
      onOpen={(uri) => void openCommand({ uri }).catch(() => {})}
      onSortChange={(next) => void navigate(folder ?? "", next)}
      onSelectionChange={setSelection}
      onContextMenu={(uri, uris) => describe(uri, uris)}
      onDrop={(target, uris, op) => void dropEntries(uris, target, op)}
      onRetry={() => setVersion((v) => v + 1)}
      onActivate={claim}
      listFolder={(uri) => list(uri)}
    />
  );
}
