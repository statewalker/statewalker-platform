// The files fragment's client half: `CodeEditor`, the text editor on CodeMirror
// (./code-editor.ts, also the package's `./code-editor` entry), the language from the file's name. Its text is the view object's draft field,
// shared by every connection: what is typed is written there, another connection's typing is
// applied as the smallest change, Mod-S runs `save`.
// Source: statewalker-platform apps/files fragments/text-editor (CodeMirror, one tab per file).

import { fromBase64 } from "@statewalker/core.sdk";
import { type ClientContext, type ClientRenderer, draftText } from "@statewalker/core.sdk/client";
import {
  CODE_EDITOR,
  type CodeEditorProps,
  DOWNLOAD_BUTTON,
  Download,
  OpenResource,
} from "./api.js";
import { baselineOf, createCodeEditor, labelOf, languageOf } from "./code-editor.js";

/** A button that saves the file `uri` on the person's computer. */
function downloadButton({ text, uri }: { text?: string; uri: string }, page: ClientContext) {
  const element = document.createElement("div");
  const button = document.createElement("button");
  button.type = "button";
  // the page's own button, as A2UI's are drawn
  button.className =
    "inline-flex h-9 w-fit items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
  button.textContent = text ?? "";
  const failed = document.createElement("p");
  failed.setAttribute("role", "alert");
  failed.className = "text-sm text-destructive";
  element.append(button, failed);
  button.onclick = async () => {
    button.disabled = true;
    failed.textContent = "";
    try {
      const file = (await page.run(Download.id, { uri })) as {
        name: string;
        base64?: string;
        uri?: string;
      };
      // a large one has its bytes at its address
      const bytes = file.uri ? await page.content.read(file.uri) : fromBase64(file.base64 ?? "");
      if (!bytes) throw new Error(`${file.name} is no longer there`);
      const href = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
      Object.assign(document.createElement("a"), { href, download: file.name }).click();
      URL.revokeObjectURL(href);
    } catch (e) {
      failed.textContent = String((e as Error)?.message ?? e);
    } finally {
      button.disabled = false;
    }
  };
  return {
    element,
    update: (props: { text?: string }) => {
      button.textContent = props.text ?? "";
    },
  };
}

export function activate(renderer: ClientRenderer): void {
  renderer.opensFiles?.(OpenResource.id);
  renderer.define(DOWNLOAD_BUTTON, downloadButton, ["text", "uri"]);
  renderer.define(
    CODE_EDITOR,
    ({ text, uri, base: first }: CodeEditorProps, context) => {
      let base = first;
      const element = document.createElement("div");
      element.className = "code-editor sw-fill min-h-64 overflow-hidden";
      const draft = draftText(context, "text", text ?? "", (t) => editor.setText(t));
      const editor = createCodeEditor(
        element,
        text ?? "",
        languageOf(uri),
        {
          onChange: (t) => draft.local(t),
          onSave: () => {
            draft.sent(() => context.action("save"));
          },
        },
        {
          label: labelOf(uri),
          readOnly: context.reading,
          baseline: baselineOf(context, uri),
          outline: (o) => context.outline?.(o),
          state: context.state,
          tools: (tools) => context.tools?.(tools),
          places: (go) => context.places?.(go),
        },
      );
      return {
        element,
        update: (props) => {
          draft.remote(props.text ?? "");
          if (props.base !== base) editor.rebase();
          base = props.base;
        },
        dispose: () => {
          draft.flush();
          draft.dispose();
          editor.dispose();
        },
      };
    },
    ["text", "uri", "base"],
  );
}
