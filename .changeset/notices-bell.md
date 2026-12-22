---
"@statewalker/core.shell.browser": patch
"@statewalker/core.ui.view-shadcn": patch
---

A bell in the page's header lists the notifications after their toasts are gone: how many are new, what each said and when, and its buttons while the runtime still holds it. The list is kept in this browser, for 30 days and at most 100. A runtime that started again no longer has its first notifications taken for ones already shown. The kit has the `bell` icon.
