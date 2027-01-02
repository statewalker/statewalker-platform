---
"@statewalker/core.sdk": minor
"@statewalker/core.shell.browser": minor
"@statewalker/system.workbench": patch
---

When a person opens a file, the Outline comes forward beside it with the document's structure. It stays away once they close it or fold its side, until they show it again; it covers no panel in use and never the document. Beside the titles it has a section of page thumbnails for PDF files, Word documents and presentations: an editor or a viewer gives them as `pages` of `DocumentOutline` (`@statewalker/core.sdk/client`), and each is drawn when it comes in sight. The strip of thumbnails in the slides' viewer is off until its button is pressed.
