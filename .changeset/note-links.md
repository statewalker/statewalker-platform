---
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
---

A panel can follow the file worked in, and a fragment can follow the files a member moves.

- `useWorkedFile()` (`@statewalker/core.shell.browser`): the file whose editor or viewer is the one worked in, as the Outline follows it.
- `FileMoves` (`@statewalker/system.files/api`): a fragment that provides it on the workspace hears of each rename and move a member's command made, and acts as that member.
