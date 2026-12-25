# statewalker-search's text embeddings, pinned until their first release

`indexer-model2vec-0.0.0-9ace2b5.tgz` is `@statewalker/indexer-model2vec` packed from
[statewalker-search](https://github.com/statewalker/statewalker-search) at commit
`9ace2b5a9b4455074b52b669c84badcf24e4bd09`. Its first version is not on npm yet; the other packages
of statewalker-search are, and come from there.

The private fragment `@statewalker/fragment.search` takes it through the catalog
(`pnpm-workspace.yaml`, `"@statewalker/indexer-model2vec": 0.0.0`), and the root `package.json`'s
`pnpm.overrides` installs this tarball in its place. Only private packages may depend on it
(`tests/vendor.test.ts` checks that no published package does). Once 0.1.0 is published, the
catalog entry becomes the npm range, and the override and this folder go.

To vendor another commit (it replaces the tarball, the override and the commit above, then runs
`pnpm install`):

```sh
node scripts/vendor.mjs @statewalker/indexer-model2vec <full commit id of statewalker-search>
```
