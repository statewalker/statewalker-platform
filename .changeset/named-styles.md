---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/core.ui.view-shadcn": minor
"@statewalker/devkit.app.node": minor
---

An application's brand may start from a named style: `branding: { title, style: "mono" }`, one of `paper`, `mono`, `ember` and `aurora`, each with its colours for light and dark, its fonts and its shapes. The brand's own accent, tokens, fonts and the new `shape` win over it. The page's bars draw their content in the bars' own colours, so they may be dark beside white documents. The build copies the style's fonts, and the node page server serves `.woff2` with its type. New utilities: `rounded-control`, `rounded-row`, `rounded-message`, `bg-message`.
