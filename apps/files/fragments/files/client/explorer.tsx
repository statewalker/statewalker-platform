// The Explorer view (left zone): an A2UI surface of the user's own (origin `user`) holding the
// FilesTree catalog component, its `roots` bound to the data model's `/roots` (the mounts, with
// their titles), its events routed by system.a2ui to the files commands. The view hands its
// workbench panel to the tree through a React context, so the tree can describe the item under
// the pointer (`setContext`) before the workbench shows the `view/context` menu.
import type { ViewPanel } from "@statewalker/client.core";
import type { MountInfo } from "@statewalker/files.core";
import { type A2ui, installedA2ui } from "@statewalker/system.a2ui";
import { A2uiSurface, createRegistry } from "@statewalker/system.a2ui/client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { welcomeOnce } from "./commands.js";
import { FILES, mountTitle, onMountsChange, own, storage } from "./files.js";
import { onLanguage, t } from "./i18n.js";
import { PanelContext } from "./panel.js";
import { refresh, startExplorer } from "./state.js";

export const EXPLORER_SURFACE = `${FILES}/explorer`;

/** Follow system.a2ui's state (components and surfaces) in React. */
export function useA2ui(a2ui: A2ui) {
  const [store] = useState(() => {
    let current = { components: a2ui.components(), surfaces: a2ui.surfaces() };
    return {
      subscribe: (onChange: () => void) =>
        a2ui.observe((s) => {
          current = s;
          onChange();
        }),
      get: () => current,
    };
  });
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/**
 * Create a surface of this fragment's once (the catalog may still be resolving: retried while it
 * refuses an unknown component). Resolves with web_core's errors, none on success.
 */
export async function ensureSurface(
  a2ui: A2ui,
  surfaceId: string,
  create: () => unknown,
  title: string,
): Promise<string | undefined> {
  if (a2ui.surface(surfaceId)) return undefined;
  await a2ui.ready();
  let last = "";
  for (let attempt = 0; attempt < 20; attempt++) {
    if (a2ui.surface(surfaceId)) return undefined;
    const { errors } = await a2ui.process(create(), { origin: "user", title });
    if (errors.length === 0 || a2ui.surface(surfaceId)) return undefined;
    last = JSON.stringify(errors);
    await new Promise((r) => setTimeout(r, 100));
  }
  return last;
}

/** The explorer's roots: the mounts, titled in the interface language. */
function rootsOf(mounts: readonly MountInfo[]): { uri: string; name: string }[] {
  return mounts.map((m) => ({ uri: `file:///${m.id}`, name: mountTitle(m) }));
}

/** What keeps Browser Storage's files, for the status bar (`Storage: {filesStorage}`). */
function storageName(mounts: readonly MountInfo[]): string {
  return mounts[0]?.backend === "opfs" ? "OPFS" : t("storage.memory", {}, "memory");
}

function explorerSurface(a2ui: A2ui, roots: { uri: string; name: string }[]) {
  return {
    version: "1.0",
    createSurface: {
      surfaceId: EXPLORER_SURFACE,
      catalogId: a2ui.catalogId,
      components: [{ id: "root", component: "FilesTree", roots: { "@path": "/roots" } }],
      dataModel: { roots },
    },
  };
}

export function ExplorerView({ panel }: { panel?: ViewPanel }) {
  const a2ui = installedA2ui();
  const state = useA2ui(a2ui);
  const registry = useMemo(() => createRegistry(state.components), [state.components]);
  const [error, setError] = useState<string>();
  const surface = state.surfaces.some((s) => s.id === EXPLORER_SURFACE)
    ? a2ui.surface(EXPLORER_SURFACE)
    : undefined;

  useEffect(() => {
    let live = true;
    void (async () => {
      const { mounts } = await storage();
      panel?.setContext({ filesStorage: storageName(mounts) });
      const failure = await ensureSurface(
        a2ui,
        EXPLORER_SURFACE,
        () => explorerSurface(a2ui, rootsOf(mounts)),
        t("views.explorer.title", {}, "Explorer"),
      );
      if (live) setError(failure);
      await startExplorer();
      await welcomeOnce();
    })().catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [a2ui, panel]);

  // Another interface language, or the mounts changed (a contributed one came, changed or went):
  // the roots and their titles, and the storage's name.
  useEffect(() => {
    const update = () => {
      void (async () => {
        const { mounts } = await storage();
        panel?.setContext({ filesStorage: storageName(mounts) });
        if (!a2ui.surface(EXPLORER_SURFACE)) return;
        await a2ui.process(
          {
            version: "1.0",
            updateDataModel: {
              surfaceId: EXPLORER_SURFACE,
              path: "/roots",
              value: rootsOf(mounts),
            },
          },
          { origin: "user" },
        );
      })();
    };
    const offLanguage = onLanguage(update);
    const offMounts = onMountsChange(update);
    return () => {
      offLanguage();
      offMounts();
    };
  }, [a2ui, panel]);

  // Showing hidden files or another order lists the folders again.
  useEffect(() => {
    let first = true;
    return own.observe(() => {
      if (first) first = false;
      else void refresh();
    });
  }, []);

  return (
    <PanelContext.Provider value={panel}>
      <div data-testid="files-explorer" className="files-explorer h-full overflow-auto">
        {error && (
          <div role="alert" className="p-2 text-sm text-destructive">
            {error}
          </div>
        )}
        {surface ? <A2uiSurface surface={surface} registry={registry} /> : null}
      </div>
    </PanelContext.Provider>
  );
}
