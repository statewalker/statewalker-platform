---
"@statewalker/core.shell.browser": minor
"@statewalker/system.files": minor
---

A link to a file opens it at the section after its `#`: a heading, a page of a PDF, a slide, a sheet (`offers.pdf#page-3`). `openFile(uri, { place: { section } })` looks its place up; `system.files/open` takes a `section` and answers its `place`; `sectionIn(href)` of `./addresses` reads it from a link.
