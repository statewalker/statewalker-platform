// The Markdown editor's Format and Insert menus: marks around the selection, what the selected
// lines are (a heading, a list, a quote), and blocks put under the line of the cursor. The same
// tools, under the same names and keys, as the rich-text editor's of the same files.

import { startCompletion } from "@codemirror/autocomplete";
import { EditorSelection, Prec } from "@codemirror/state";
import { type EditorView, keymap } from "@codemirror/view";
import type { EditorTool } from "@statewalker/core.sdk/client";

type Act = (editor: EditorView) => void;

/** Puts marks around each selection, or takes them off when it has them already. */
const around =
  (before: string, after = before): Act =>
  (editor) => {
    const { state } = editor;
    editor.dispatch(
      state.changeByRange(({ from, to }) => {
        const has =
          state.sliceDoc(from - before.length, from) === before &&
          state.sliceDoc(to, to + after.length) === after;
        const shift = has ? -before.length : before.length;
        return {
          changes: has
            ? [
                { from: from - before.length, to: from },
                { from: to, to: to + after.length },
              ]
            : [
                { from, insert: before },
                { from: to, insert: after },
              ],
          range: EditorSelection.range(from + shift, to + shift),
        };
      }),
      { userEvent: "input", scrollIntoView: true },
    );
  };

/** The mark a line begins with, after its indentation: a heading's or a list item's. */
const LEAD = /^(\s*)(#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/;
const QUOTE = /^(\s*)(>\s?)?/;

/** Begins each selected line with `mark`, in place of the one it has (`lead`); with every line
 * already so (`is`), takes it off. Empty lines among others stay so. */
const lines =
  (mark: (n: number) => string, is: RegExp, lead = LEAD): Act =>
  (editor) => {
    const { state } = editor;
    const numbers = new Set<number>();
    for (const { from, to } of state.selection.ranges) {
      const end = state.doc.lineAt(to);
      // a whole line selected ends where the next one starts: that one is not selected
      const last = to > from && to === end.from ? end.number - 1 : end.number;
      for (let n = state.doc.lineAt(from).number; n <= last; n++) numbers.add(n);
    }
    const all = [...numbers].map((n) => state.doc.line(n));
    const written = all.filter((line) => line.text.trim());
    const chosen = written.length ? written : all;
    const off = chosen.every((line) => is.test(line.text));
    const changes = state.changes(
      chosen.map((line, i) => {
        const [, indent = "", had = ""] = lead.exec(line.text) ?? [];
        const from = line.from + indent.length;
        return { from, to: from + had.length, insert: off ? "" : mark(i + 1) };
      }),
    );
    editor.dispatch({
      changes,
      // what is typed next goes after the mark, also from the line's start
      selection: state.selection.map(changes, 1),
      userEvent: "input",
      scrollIntoView: true,
    });
  };

/** Puts a block under the line of the cursor, empty lines around it; the cursor goes to
 * `HERE` in it. */
const HERE = "\u0000";
const block =
  (text: string): Act =>
  (editor) => {
    const { doc, selection } = editor.state;
    const line = doc.lineAt(selection.main.head);
    const empty = !line.text.trim();
    const from = empty ? line.from : line.to;
    const above = empty ? line.number === 1 || !doc.line(line.number - 1).text.trim() : false;
    const below = line.number === doc.lines || !doc.line(line.number + 1).text.trim();
    const before = empty ? (above ? "" : "\n") : "\n\n";
    const cursor = text.indexOf(HERE);
    editor.dispatch({
      changes: {
        from,
        to: line.to,
        insert: `${before}${text.replace(HERE, "")}${below ? "" : "\n"}`,
      },
      selection: { anchor: from + before.length + cursor },
      userEvent: "input",
      scrollIntoView: true,
    });
  };

/** A link, or a picture, whose address is chosen next: the cursor goes where it stands, and the
 * project's files are listed there (./linking.ts). Without a selection the word is the link's; without
 * a word, what is chosen names it. */
const target =
  (mark: "" | "!"): Act =>
  (editor) => {
    const { state } = editor;
    const { main } = state.selection;
    const word = main.empty && !mark ? state.wordAt(main.head) : null;
    const { from, to } = word ?? main;
    const text = state.sliceDoc(from, to);
    const before = `${mark}[${text}](`;
    editor.dispatch({
      changes: { from, to, insert: `${before})` },
      selection: { anchor: from + before.length },
      userEvent: "input",
      scrollIntoView: true,
    });
    startCompletion(editor);
  };

interface Format {
  id: string;
  title: string;
  icon?: string;
  group: string;
  menu?: string;
  key?: string;
  act: Act;
}

const FORMATS: readonly Format[] = [
  { id: "bold", title: "Bold", icon: "bold", group: "marks", key: "Ctrl+B", act: around("**") },
  {
    id: "italic",
    title: "Italic",
    icon: "italic",
    group: "marks",
    key: "Ctrl+I",
    act: around("_"),
  },
  {
    id: "strikethrough",
    title: "Strikethrough",
    icon: "strikethrough",
    group: "marks",
    key: "Ctrl+Shift+X",
    act: around("~~"),
  },
  {
    id: "code",
    title: "Code",
    icon: "code",
    group: "marks",
    key: "Ctrl+Shift+E",
    act: around("`"),
  },
  {
    id: "link",
    title: "Link",
    icon: "link",
    group: "marks",
    key: "Ctrl+K",
    act: target(""),
  },
  ...[1, 2, 3, 4, 5, 6].map((n) => ({
    id: `heading-${n}`,
    title: `Heading ${n}`,
    group: "styles",
    key: `Ctrl+Alt+${n}`,
    act: lines(() => `${"#".repeat(n)} `, new RegExp(`^\\s*#{${n}}\\s`)),
  })),
  {
    id: "bulleted-list",
    title: "Bulleted List",
    icon: "list",
    group: "lists",
    act: lines(() => "- ", /^\s*[-*+]\s+(?!\[[ xX]\]\s)/),
  },
  {
    id: "numbered-list",
    title: "Numbered List",
    icon: "list-ordered",
    group: "lists",
    act: lines((n) => `${n}. `, /^\s*\d+[.)]\s/),
  },
  {
    id: "task-list",
    title: "Task List",
    icon: "list-checks",
    group: "lists",
    act: lines(() => "- [ ] ", /^\s*[-*+]\s+\[[ xX]\]\s/),
  },
  {
    id: "quote",
    title: "Quote",
    icon: "quote",
    group: "lists",
    key: "Ctrl+Alt+Q",
    act: lines(() => "> ", /^\s*>/, QUOTE),
  },
  {
    id: "table",
    title: "Table",
    icon: "table",
    group: "insert",
    menu: "insert",
    act: block(`| ${HERE} |  |\n| --- | --- |\n|  |  |\n|  |  |`),
  },
  {
    id: "picture",
    title: "Picture…",
    icon: "image",
    group: "insert",
    menu: "insert",
    act: target("!"),
  },
  {
    id: "code-block",
    title: "Code Block",
    icon: "code-xml",
    group: "insert",
    menu: "insert",
    act: block(`\`\`\`\n${HERE}\n\`\`\``),
  },
  {
    id: "cell",
    title: "Live Cell",
    icon: "play",
    group: "insert",
    menu: "insert",
    act: block(`\`\`\`js cell\n${HERE}\n\`\`\``),
  },
  {
    id: "rule",
    title: "Horizontal Rule",
    icon: "minus",
    group: "insert",
    menu: "insert",
    act: block(`---\n${HERE}`),
  },
  // the special blocks, as GitHub names them
  ...(
    [
      ["note", "Note", "info"],
      ["tip", "Tip", "check"],
      ["important", "Important", "message-square"],
      ["warning", "Warning", "alert"],
      ["caution", "Caution", "octagon-x"],
    ] as const
  ).map(([id, title, icon]) => ({
    id,
    title,
    // the toolbox has room for one: the others are in the menu
    ...(id === "note" ? { icon } : {}),
    group: "insert",
    menu: "insert",
    act: block(`> [!${id.toUpperCase()}]\n> ${HERE}`),
  })),
];

/** The tools of the editor `view` gives. */
export function formatting(view: () => EditorView): EditorTool[] {
  return FORMATS.map(({ id, title, icon, group, menu = "format", key, act }) => ({
    id,
    label: [`tools.${id}`, title],
    ...(icon ? { icon } : { menuOnly: true }),
    group,
    menu,
    ...(key ? { key } : {}),
    // the deeper headings are in the menu
    ...(menu === "format" && !/^heading-[4-6]$/.test(id) ? { atSelection: true } : {}),
    run() {
      act(view());
      view().focus();
    },
  }));
}

/** Their keys while the text is typed in, before the editor's own. */
export const formattingKeys = Prec.high(
  keymap.of(
    FORMATS.flatMap(({ key, act }) =>
      key
        ? [
            {
              key: key
                .replace("Ctrl", "Mod")
                .replaceAll("+", "-")
                .replace(/[A-Z]$/, (letter) => letter.toLowerCase()),
              preventDefault: true,
              run(editor: EditorView) {
                act(editor);
                return true;
              },
            },
          ]
        : [],
    ),
  ),
);
