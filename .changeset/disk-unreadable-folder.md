---
"@statewalker/core.host.node": minor
---

A disk's folder that cannot be read is no longer reported as an empty one when everything under it is asked for (`list` with `recursive`): the storage answers with the error. So copying such a folder fails instead of copying nothing, and a synchronized folder never loses its files because the other one became unreadable. Folders below the one asked about that cannot be read are still left out.
