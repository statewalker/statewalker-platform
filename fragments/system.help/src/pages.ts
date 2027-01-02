// The help's own pages: the workbench every application has. English here; the other languages are
// the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const workbenchHelp: HelpContribution = {
  groups: [{ id: "start", title: "First steps", order: 0 }],
  topics: [
    {
      id: "windows",
      group: "start",
      title: "Arrange the windows",
      text: `Each view (a file, the explorer, this help) is a tab. Click a tab to bring its view to the front.

- Drag a tab to another side of the page, or onto other tabs.
- The arrow on a tab, or a right click, opens a menu that moves the view to the left, the centre or the right.
- **Float** makes it a window over the others. This help opens that way.
- **Reset location** puts the view back where it opens by itself.

Each window has its own tabs of files. A link in a file opens in the same tab: the arrows before the tabs go back (\`Ctrl+Alt+Left\`) and forward (\`Ctrl+Alt+Right\`). Ctrl+click opens the link in a new tab, and \`Alt+W\` closes the tab.

The page remembers where you put your views. The button at each end of the header folds the views at that side away, and brings them back.

When you open a file, the Outline comes forward beside it with the document's structure. Close it or fold its side away, and it stays away until you open it again from the View menu.

On a phone the files you opened are in the row at the top, and the bar at the bottom opens the explorer and the other views over them.`,
      keywords: [
        "tab",
        "panel",
        "layout",
        "dock",
        "float",
        "move",
        "split",
        "back",
        "forward",
        "close",
      ],
      related: ["commands"],
    },
    {
      id: "commands",
      group: "start",
      title: "Find a command",
      text: `Press \`Ctrl+P\` and type a few letters of what you want to do. The list holds every command of the menus, with the menu it is in and its key; below them come files, chats and other things of that name. \`Enter\` runs the one chosen.

The Edit menu and the tools under the menu bar follow the document you work in. Without a document they are grey or absent.

Press \`F1\` for help on the view in front. On a Mac, use Cmd where a key says Ctrl.`,
      keywords: ["shortcut", "shortcuts", "keyboard", "key", "keys", "menu", "palette"],
      related: ["settings"],
    },
    {
      id: "tools",
      group: "start",
      title: "Use a document's tools",
      text: `The tools of a document are in the row above it. Those that find no room are behind its **…** button, and all of them are in the menus.

- In a text, a small handle stands in the margin beside the paragraph with the cursor. Click it, or press \`Alt+F10\`, for the tools of that paragraph. \`Escape\` closes them.
- To have some tools beside your work, drag one of them out of the row, or choose **Float These Tools** in the menu of its right button (\`Shift+F10\`). Its whole group then floats over the document: move it by its handle, or with the arrow keys. Its **×**, or dropping it on the row, puts it back.
- **Outline**, in the View menu, lists the headings or other parts of the document. Click one to go there. For a drawing it is called **Layers**, where a part can be hidden, locked or moved.
- **Properties**, in the View menu, shows the values of what is selected, or of the document itself, and lets you change them.`,
      keywords: ["toolbar", "toolbox", "outline", "headings", "layers", "properties", "paragraph"],
      commands: ["system.workbench/outline", "system.workbench/properties"],
      related: ["commands"],
    },
    {
      id: "keys",
      group: "start",
      title: "Work with the keyboard",
      text: `Every command is in the list of \`Ctrl+P\`, with its key beside it. These keys work wherever you are:

- \`F6\` goes to the next area of the page (the menus, the bar of icons, each window, the line at the foot), \`Shift+F6\` to the one before.
- \`Alt+E\` goes to the files, \`F1\` opens the help on the view in front.
- \`Alt+W\` closes the tab, \`Ctrl+Alt+Left\` and \`Ctrl+Alt+Right\` go back and forward in it.
- \`Shift+F10\` opens the menu that a right click opens.
- \`Ctrl+Enter\` in a note being written adds it; in a page it opens the link that the cursor is in.

\`Tab\` goes to the next button or field. Where you write Markdown, code or the cells of a spreadsheet, it belongs to the text: press \`Escape\` first, then \`Tab\`.`,
      keywords: ["keyboard", "shortcut", "shortcuts", "tab", "focus", "accessibility"],
      related: ["commands"],
    },
    {
      id: "settings",
      group: "start",
      title: "Change the settings",
      text: `The settings are in groups. Search finds one by its name, its description or its key.

- **For me** holds your own, in every workspace of yours.
- **For everyone here** holds this workspace's, for all who work in it. Where both are set, this one wins.
- The round arrow beside a setting puts it back to what it was by default.

The group Notifications says what shows as it happens and what the bell only lists.`,
      keywords: [
        "preferences",
        "options",
        "theme",
        "dark mode",
        "language",
        "notifications",
        "bell",
      ],
      commands: [
        "system.workbench/settings",
        "system.workbench/toggle-theme",
        "system.workbench/set-language",
      ],
    },
  ],
  terms: [
    {
      id: "view",
      term: "View",
      definition: "A part of the page with its own tab: a file, the explorer, a list.",
      synonyms: ["panel", "pane", "tab", "window"],
    },
    {
      id: "workspace",
      term: "Workspace",
      definition:
        "Where you and the people you invite work: its files, its views and its own settings.",
      synonyms: ["project space"],
    },
  ],
};
