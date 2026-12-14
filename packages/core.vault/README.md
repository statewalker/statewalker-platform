# @statewalker/core.vault

The client half of the platform's vault (a browser or a CLI), WebCrypto only: a random AES-GCM data key wrapped by a PBKDF2 password key, and values sealed with the data key.

Split out of `apps/platform-model`
([statewalker-root#759](https://github.com/statewalker/statewalker-root/issues/759), S5).
