---
"@statewalker/fragment.build": patch
---

Reading the files of a project goes on whatever one file does (#1139). Files are read four at once, the next as soon as one ends; one that fails, takes over three minutes or ends the server is set aside, and no step of the job waits for a slow one, which ended the whole job before.
