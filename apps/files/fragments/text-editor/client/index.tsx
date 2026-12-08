// The client half of the text editor: one CodeMirror tab per file (the `editor` view, opened by
// org.statewalker.files for text files through the `editors` point) and its `save` command.
// React and the client API come from the shell's import map; CodeMirror is bundled here.
import type { ViewProps } from "@statewalker/client.core";
import { FileEditor, saveCommand } from "./editor/file-editor.js";
import { SessionRegistry } from "./editor/session.js";

const TEXT_EDITOR = "org.statewalker.text-editor";
const registry = new SessionRegistry();
const options = { fragment: TEXT_EDITOR, registry };

export function TextEditorView({ panel }: ViewProps) {
  return <FileEditor panel={panel} options={options} />;
}

/** Save the active text editor (or the panel `id` names). */
export const save = saveCommand(TEXT_EDITOR, registry);
