---
"@statewalker/core.sdk": patch
"@statewalker/core.host.browser": patch
"@statewalker/core.shell.browser": patch
---

A page open for longer than its session (an hour) keeps working (statewalker-platform#599): it signs in again ten minutes before the session ends, or when a call is refused for its token after the computer slept, and its views' connection moves to the new session once what runs on it is answered. The links it narrowed (a sandbox's) follow. A person the host does not know any more is told that they have no access, instead of a server that does not answer. A tab that runs the platform itself gets a token that lasts as long as the tab. `SESSION_TTL` (core.sdk) says how long a session holds.
