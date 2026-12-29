---
"@statewalker/system.explorer": patch
"@statewalker/system.files": patch
"@statewalker/core.sdk": minor
"@statewalker/core.host": patch
---

A file or a folder whose name holds `#`, `?` or `%` is the same file for every fragment: `Resource.uri`, `ResourceView.uri`, the change stream and a project's `uri` are addresses with these characters escaped, so each leads back to its file. Builds, git's status, versions of documents, wikis, the search, sites and TypeScript follow such files, and projects in such folders.

`core.sdk`: `childUri` escapes the name (or path) it is given and `nameOf` gives the name as it is; new `pathIn` (the path of a URI in a folder), `uriPath` and `plainUri`. Code that cut a `uri` into a path by its length, or joined one with a path, uses `pathIn` and `childUri`.
