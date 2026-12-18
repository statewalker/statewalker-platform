# @statewalker/fragment.chat

The fragment `org.statewalker.chat`: many agent sessions, each turn run through the assistant, with a Sessions view and a view per session drawn by its React client half. It is sandclaw's chat-mini on the platform (statewalker-platform#313).

## Provides

- Commands, `org.statewalker.chat/<local>`: `new` (`{ title? }`: a session, opened in its view; untitled until its first message names it), `list` (the sessions, the last changed first), `send` (`{ id, text }`: runs a turn, answers the events it added), `history` (`{ id }`), `rename` (`{ id, title }`), `delete` (`{ id }`: closes its view), `open` (`{ id }`), `sessions` (the Sessions view). None is exposed to agents: no agent drives a chat.
- Each turn runs through the assistant's `RunTurn`. Its tools are the commands fragments expose to agents. Its calls follow the user's Allow/Ask/Block policy, with approvals in the workbench's dialogs. It uses the assistant's agent plugins and its model provider (the model proxy; with none set, the fake model).
- Sessions are each member's own. A command works on its caller's sessions, so another member of the runtime neither lists, reads nor changes them. The view objects are per member: `chat-list-<user>` (type `org.statewalker.chat/sessions`) and `chat-session-<user>-<id>` (type `org.statewalker.chat/session`, `params.user` and `params.session`). A view loads as the member it was opened for; each is one component of the client half.
- The client half (`client/client.tsx`). `ChatSession` draws the session's messages and tool calls (a collapsible badge with the arguments) and a composer: Enter sends, Shift+Enter starts a new line. `ChatSessions` draws the list with New, Rename and Delete (Delete is confirmed in an alert dialog). Both are drawn with `ui.view.shadcn`, inside `webrun-views-react`'s tree.
- Menus: View › Chats, File › New Chat (Ctrl+Alt+C).
- A server half (`server.ts`): each member's sessions and each one's last 500 events, which survive the runtime's sleep.

## Requires

- `@statewalker/fragment.assistant` (`RunTurn`), `@statewalker/system.l10n` (`L10n`), the runtime's `Views`: the tokens in its `requires`.
- `@statewalker/core.kernel`; client half: `@statewalker/core.workbench.view-shadcn` (`useModel`, `runOn`), `@statewalker/ui.view.shadcn`, `@statewalker/webrun-views-react`.

## Use

The chat application (`apps/platform-model/apps/chat.ts`) includes it, beside the assistant and the model proxy. Its texts in other languages are in the sidecar `org.statewalker.chat.l10n`.

## Test

`tests/contract.test.ts`: the fragment and its api, with no agent exposure. `tests/client.test.tsx`: the client half in jsdom. `tests/app.test.ts`, on its own test application (the fragment, the assistant, system.l10n, system.workbench and the model proxy; `@statewalker/core.host.node/testing`), through its commands: sessions created, kept apart and kept across a sleep; their tools and the assistant's policy; renamed and deleted; the sessions view and a session's view; each member's own sessions. Its language, with its sidecar, runs in `apps/chat/tests/chat.test.ts`. Run them with `pnpm test`.
