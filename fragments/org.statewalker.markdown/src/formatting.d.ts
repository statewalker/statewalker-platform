import { type EditorView } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";
/** The tools of the editor `view` gives. */
export declare function formatting(view: () => EditorView): EditorTool[];
/** Their keys while the text is typed in, before the editor's own. */
export declare const formattingKeys: import("@codemirror/state").Extension;
//# sourceMappingURL=formatting.d.ts.map