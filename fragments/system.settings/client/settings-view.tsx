// The settings surfaces: the workbench's settings view and the settings dialog, one window
// (./settings-window.tsx) in both; and the fragment's client module: what the host resolves its
// references to (the view, the commands' handlers).
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@statewalker/ui.view.shadcn";
import { type ComponentType, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  APPEARANCE_CATEGORY,
  KEYBOARD_SHORTCUTS_CATEGORY,
  LANGUAGE_CATEGORY,
  type Settings,
} from "../src/index.js";
import { SettingsWindow } from "./settings-window.js";

/**
 * The settings view: the settings window in a workbench tab (a search, the categories' tree, and
 * every category's view and settings on the right).
 */
export function SettingsView({ settings }: { settings: Settings }) {
  return <SettingsWindow settings={settings} surface="view" />;
}

/** The settings dialog, while the model says it is open: the same window, modal. */
export function SettingsDialog({ settings }: { settings: Settings }) {
  const [open, setOpen] = useState(() => settings.dialog().open);
  useEffect(() => settings.observeDialog((state) => setOpen(state.open)), [settings]);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? settings.openDialog() : settings.closeDialog())}
    >
      <DialogContent
        data-testid="settings-dialog"
        className="flex h-[82vh] max-w-[min(1100px,92vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1100px,92vw)]"
      >
        <div className="border-b px-4 py-3 pr-12">
          <DialogTitle className="text-base">{settings.text("view.title", "Settings")}</DialogTitle>
          <DialogDescription className="sr-only">
            {settings.text("view.search", "Search settings")}
          </DialogDescription>
        </div>
        <div className="min-h-0 flex-1">
          {open && <SettingsWindow settings={settings} surface="dialog" />}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's own React root, made once per model in the page's body. */
const dialogRoots = new WeakMap<Settings, () => void>();

function mountDialog(settings: Settings): void {
  if (dialogRoots.has(settings) || typeof document === "undefined") return;
  const host = document.createElement("div");
  host.dataset.fragment = "system.settings";
  host.dataset.testid = "settings-dialog-root";
  document.body.append(host);
  const root = createRoot(host);
  root.render(<SettingsDialog settings={settings} />);
  dialogRoots.set(settings, () => {
    root.unmount();
    host.remove();
  });
}

type Target = { readonly category?: string; readonly query?: string } | undefined;

/**
 * The fragment's client module, bound to the model: what its references resolve to in the
 * host — the view (`SettingsView`) and the commands' handlers (`open`, `openDialog`,
 * `openKeyboardShortcuts`, `openColorTheme`, `openLanguage`). The dialog mounts in a root of its
 * own the first time it opens.
 */
export function settingsModule(settings: Settings): Record<string, unknown> {
  const View: ComponentType = () => <SettingsView settings={settings} />;
  settings.observeDialog((state) => {
    if (state.open) mountDialog(settings);
  });
  const open = (target: Target) => ({ surface: settings.open(target ?? {}) });
  return {
    SettingsView: View,
    open: (input?: Target) => open(input),
    openDialog: (input?: Target) => {
      settings.openDialog(input ?? {});
      return { surface: "dialog" };
    },
    openKeyboardShortcuts: () => open({ category: KEYBOARD_SHORTCUTS_CATEGORY }),
    openColorTheme: () => open({ category: APPEARANCE_CATEGORY }),
    openLanguage: () => open({ category: LANGUAGE_CATEGORY }),
  };
}
