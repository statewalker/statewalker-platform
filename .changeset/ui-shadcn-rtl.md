---
"@statewalker/core.ui.view-shadcn": minor
---

Right-to-left: the components use logical utilities (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`) and follow the nearest `dir`; `Tree` swaps ArrowLeft and ArrowRight under `dir="rtl"`; `Icon` mirrors the directional icons; new `isRtl(el)`, `inlineKey(key, el)`, and Radix's `DirectionProvider` and `useDirection` for the primitives.
