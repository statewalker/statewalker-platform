---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
"@statewalker/devkit.app.node": minor
"@statewalker/system.workbench": minor
---

Passkeys, and keys that are harder to lose.

- A person adds a passkey in Settings > You and signs in with it on a new browser, without an invite or another device. The browser gets a key of its own, which the passkey vouches for once (`/auth/passkeys/add`, `/remove`, `/open`; `@statewalker/core.sdk/access/passkey`).
- The page asks the browser to keep its data once it holds a person's key, and says once when that browser is the only way into the name.
- **Changed:** an invite made with `--recover` (`issueInvite` with `recover`) keeps what others shared with the person. To give a name to somebody else, who gets nothing shared with the person before, use the new `--reassign` (`reassign`).
- **Changed:** a key is the person of one name only, also once it is lost: `POST /auth/enroll` answers 422 for another name, and the page then makes a new key. Of two names that had the same key already, the first to sign in keeps it. The other needs a recovery link. For a name made before, the rule holds from its next sign-in: if its person has lost their browser, recover the name before inviting anybody new.
- `POST /auth/devices` answers with `passkeys` beside `devices`. `person.devices()` of the page is now `person.ways()`.
