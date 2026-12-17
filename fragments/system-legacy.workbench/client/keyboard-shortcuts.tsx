// The Keyboard Shortcuts category of the settings window (system.settings' `settings-categories`
// point), Theia's keybindings editor read-only: every command the chrome can run, its title, its
// chords and the context they need, searchable (also by the fragment declaring them).
import { Input } from "@statewalker/ui.view.shadcn";
import { type ComponentType, useEffect, useState } from "react";
import { formatChord, type Workbench } from "../src/index.js";

/** What system.settings gives a category's view (its `SettingsCategoryProps`). */
export interface KeyboardShortcutsProps {
  /** The settings window's search: the table starts filtered by it. */
  readonly search: string;
  /** system.workbench's texts in the interface language. */
  readonly text: (
    key: string,
    fallback: string,
    params?: Readonly<Record<string, unknown>>,
  ) => string;
}

/** One row: a command and one of its chords (none when it has no keybinding). */
interface Row {
  readonly command: string;
  readonly title: string;
  readonly description: string;
  readonly key?: string;
  readonly when?: string;
  readonly fragment: string;
}

/** The rows: every command of the palette with each of its chords, by title, bound first. */
function rowsOf(workbench: Workbench): Row[] {
  const bindings = workbench.keybindings();
  return workbench.palette().flatMap((entry): Row[] => {
    const own = bindings.filter((binding) => binding.command === entry.command);
    const base = {
      command: entry.command,
      title: entry.title,
      description: entry.description,
      fragment: entry.fragment,
    };
    return own.length === 0
      ? [base]
      : own.map((binding) => ({
          ...base,
          key: binding.key,
          ...(binding.when !== undefined ? { when: binding.when } : {}),
        }));
  });
}

/** Whether the row holds every word of `query` (title, id, chord as typed or shown, context). */
function matches(row: Row, query: string): boolean {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const text = [
    row.title,
    row.description,
    row.command,
    row.key ?? "",
    row.key ? formatChord(row.key) : "",
    row.when ?? "",
    row.fragment,
  ]
    .join("\n")
    .toLocaleLowerCase();
  return words.every((word) => text.includes(word));
}

export function KeyboardShortcutsSettings({
  workbench,
  search,
  text,
}: KeyboardShortcutsProps & { workbench: Workbench }) {
  const [, setTick] = useState(0);
  useEffect(() => workbench.observe(() => setTick((n) => n + 1)), [workbench]);
  const [query, setQuery] = useState(search);
  useEffect(() => setQuery(search), [search]);
  const rows = rowsOf(workbench);
  const shown = rows.filter((row) => matches(row, query));
  return (
    <div data-testid="keyboard-shortcuts" className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Input
          type="search"
          data-testid="keyboard-shortcuts-search"
          aria-label={text("shortcuts.search", "Search keybindings")}
          placeholder={text("shortcuts.search", "Search keybindings")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className="h-8 max-w-sm"
        />
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {text("shortcuts.count", "{shown} of {total}", {
            shown: shown.length,
            total: rows.length,
          })}
        </span>
      </div>
      <div className="overflow-hidden rounded-md border">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <colgroup>
            <col className="w-[42%]" />
            <col className="w-[22%]" />
            <col className="w-[36%]" />
          </colgroup>
          <thead className="bg-muted text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-1.5 font-medium">{text("shortcuts.command", "Command")}</th>
              <th className="px-3 py-1.5 font-medium">
                {text("shortcuts.keybinding", "Keybinding")}
              </th>
              <th className="px-3 py-1.5 font-medium">{text("shortcuts.when", "When")}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr
                key={`${row.command} ${row.key ?? ""} ${row.when ?? ""}`}
                data-command={row.command}
                className="border-t align-top hover:bg-accent/50"
              >
                <td className="px-3 py-1.5">
                  <div title={row.description}>{row.title}</div>
                  <div className="break-all font-mono text-xs text-muted-foreground">
                    {row.command}
                  </div>
                </td>
                <td className="px-3 py-1.5">
                  {row.key?.split(" ").map((stroke) => (
                    <kbd
                      key={stroke}
                      className="mr-1 inline-block whitespace-nowrap rounded border bg-muted px-1.5 py-0.5 font-mono text-xs"
                    >
                      {formatChord(stroke)}
                    </kbd>
                  ))}
                </td>
                <td className="break-all px-3 py-1.5 font-mono text-xs text-muted-foreground">
                  {row.when}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="m-0 px-3 py-2 text-sm text-muted-foreground">
            {text("shortcuts.empty", "No keybinding matches.")}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * system.workbench's React client module, bound to the model: the Keyboard Shortcuts category's
 * view (`KeyboardShortcutsSettings`). The host merges it with the headless `module` (the
 * commands' handlers) for the fragment's references.
 */
export function workbenchSettingsModule(workbench: Workbench): Record<string, unknown> {
  const View: ComponentType<KeyboardShortcutsProps> = (props) => (
    <KeyboardShortcutsSettings {...props} workbench={workbench} />
  );
  return { KeyboardShortcutsSettings: View };
}
