---
"@statewalker/core.kernel": minor
---

A fragment declares its answer to its Durable Object classes' calls back as data, `answer: (op, args) => …` in `defineFragment` (statewalker-root#1019, ADR fragment-declaration-api: side effects become declarations); the host is handed it when the fragment contributes. `f.answer(handler)` in `contributes` still works.
