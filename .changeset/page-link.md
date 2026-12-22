---
"@statewalker/core.shell.browser": patch
---

The page reconnects however long its server was away, and signs in again when a connection is refused for its token: its views and its storages stopped trying after the first failed attempt. The header says how the connection stands, and while the server does not answer, a toast says what that means, with Try again. `@statewalker/core.shell.browser/connection` exports `pageLink` (`PageLink`, `LinkState`).
