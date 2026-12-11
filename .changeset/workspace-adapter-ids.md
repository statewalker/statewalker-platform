---
"@statewalker/workspace.core": minor
---

Adapter tokens named by id, for lazy stand-ins (statewalker/statewalker-root#734): a token class may carry a static `adapterId` (`<fragment-id>/<name>`, read with `adapterIdOf`), and `AdaptersRegistry.register` / `getFactory` accept the id string in its place, so a factory registered under the id and one registered under the class take the same place. Handles follow the registry: an adapter built from a shared factory is dropped once its token's registration changes (`AdaptersRegistry.revisionOf`), so registrations added or removed later are seen. A token with an `adapterId` is a contract and is never self-hosted.
