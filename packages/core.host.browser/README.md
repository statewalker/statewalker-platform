# @statewalker/core.host.browser

What a browser host adds (CellB in a Dedicated Worker): `./backends`, the `opfs` and `local` files backends (OPFS, and folders the user picked on the page), and `folderHandles`, the picked folders' handles in IndexedDB, shared by the page and the worker.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S8).
