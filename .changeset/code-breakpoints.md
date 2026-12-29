---
"@statewalker/system.files": minor
---

Breakpoints of the code editors, and a code editor's own acts.

- `@statewalker/system.files/breakpoints` keeps the lines marked in the code files in the browser, per runtime (`breakpointsOf`, `toggleBreakpoint`, `onBreakpoints`), and `./breakpoint-gutter` shows and sets them beside the line numbers.
- `createCodeEditor` takes `acts` (tools that run on the editor, each with its key and its menu item) and `status`. The status bar shows the line, the column and the language, and brackets close as they are typed.
