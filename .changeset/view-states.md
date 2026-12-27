---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": minor
"@statewalker/system.files": minor
---

A view keeps its state when its tab goes behind another, and starts from it wherever it is drawn again.

- The page keeps where every view is scrolled, with no work from its fragment, and puts it back: another tab, Back and Forward, a phone's tabs, a page loaded again, another page of the same member.
- The runtime holds each state in a view object of the member's own (`viewStateId`), which no other member sees. It is told soon after a change, and at once when the view loses the focus, is hidden or closes. `ViewsApi` has `keepState`, `openStates` and `moveStates`; the workbench has the commands `keep-view-state` and `open-view-states`. At most 100 states and 1 MiB are kept for a member, 64 KiB for a state.
- A client half keeps its own parts with `InstanceContext.state`, a React component with `useViewState` or `useInstanceState` (`@statewalker/core.shell.browser`).
- Code editors keep their selection, their folds and what can be undone (`createCodeEditor`'s `state` option); the rich-text editor its cursor and its reading view; the PDF and Office viewers their page, zoom, turn, thumbnails and sheet; forms what is typed in them and not sent.
