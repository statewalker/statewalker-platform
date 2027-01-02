---
"@statewalker/core.shell.browser": patch
"@statewalker/core.host": patch
---

A storage that isn't ready doesn't hold up the page. A mounted S3 bucket whose key is in a locked vault left the page blank, since the question for the vault's password could not be drawn before the start was over.

- The page starts without a view of its layout, a tab kept from before or a client half that takes more than two seconds to open: it comes when it is there.
- A question for the vault's password that a page was closed on is put to the next page, and a file's call to a closed page fails at once. What failed while no page was there is read again once one is.
