---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
"@statewalker/core.shell.browser": minor
---

A view type says where its views would like to open: `viewType({ place })` takes one wish or a list, a zone (`main`, `side`, `aside`, `floating`) or a side of another view type's open view, and the page uses the first that can be met. The hub sends every surface its view type's name, and its `place`, at `/surface`.
