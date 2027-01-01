---
"@statewalker/core.shell.browser": patch
"@statewalker/core.host": patch
"@statewalker/system.files": patch
---

A storage that isn't ready holds up neither the page nor the runtime. A mounted S3 bucket whose key is in a locked vault left the page blank, since the question for the vault's password could not be drawn before the start was over.

- The page starts without a view of its layout, a tab kept from before or a client half that takes more than two seconds to open: it comes when it is there.
- Whatever reads a storage while its owner is asked for the vault's password is refused after 1.5 s, and reads it again once the vault is open.
- What the runtime asked a page that is closed since fails at once, so the next page asks for the password again.
