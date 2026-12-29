---
"@statewalker/core.host.node": minor
"@statewalker/system.files": patch
---

A disk's folder that cannot be read is no longer reported as an empty one when everything under it is asked for (`list` with `recursive`): the storage answers with the error. So copying such a folder to another storage is refused instead of making an empty copy (it is still renamed, moved and deleted as the disk allows), and a synchronized folder never loses its files because the other one became unreadable. Folders below the one asked about that cannot be read are still left out.
