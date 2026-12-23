---
"@statewalker/core.sdk": minor
"@statewalker/core.host": minor
---

The host reads `?token=` only in a WebSocket's address. Every other request needs `Authorization: Bearer`: with a token in its address it gets a 401. `bearer` reads the header only; `socketBearer` also reads the address.
