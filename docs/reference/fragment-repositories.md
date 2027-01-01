---
description: "Repositories of fragments, version ranges, consent, development builds and stable versions."
---

# Fragments from git repositories

An application gets the fragments it was not built with from git repositories, the way a Linux distribution installs packages. Its workspace has a list of repositories. An install looks there for the fragment and for everything it needs, shows the owner what it found, and applies all of it or nothing. A project of the application can be such a repository too: what is built there runs without a second copy of its files.

[`system.fragments`](../../fragments/system.fragments/README.md) has the commands and the view, [`org.statewalker.build-fragment`](../../fragments/org.statewalker.build-fragment/README.md) makes the builds, and [loading fragments at run time](run-time-loading.md) describes the archive and how the host runs it.

## What a repository is

| Repository | Its address | What is read |
| --- | --- | --- |
| A git repository on a server | `https://…` | Its tags are listed. Only the chosen release is fetched, without its history |
| A folder that is a git repository | `resource://<storage>/<folder>` | The repository where it is: `.git` inside the folder, or a bare one |
| A folder of repositories and bundles | `resource://<storage>/<folder>` | Each repository and each `*.bundle` directly in it |
| An index | `https://…` | `index.json`, which names the repositories of fragments |

The folder can be in any storage mounted in the workspace: this machine's disk, the browser's private storage, memory, S3. It is read with the rights of the person who asks.

A git bundle has to hold its whole history. One made on top of another (`main..feature`) is passed over, and the answer says why.

### A release

A release is a commit with the tag `<fragment id>@<version>`. Its tree has `fragment.json` and [the files it names](run-time-loading.md#archives), at the root. One repository can hold the releases of several fragments.

A release never changes. When a tag names another commit than the one installed, the install stops and says that it moved.

### An index

A repository with no release may hold an `index.json`:

```json
{
  "fragments": [
    {
      "id": "org.example.maps",
      "repository": "https://git.example.org/maps.git",
      "title": "Maps",
      "description": "Shows places on a map.",
      "publisher": "Example"
    }
  ]
}
```

## Which repository is asked

The list has three parts, asked in this order. **The first repository that has a version that fits wins**, also when a later one has a newer version.

1. **The workspace's**, which its owner sets.
2. **The owner's own**, which hold in all their workspaces.
3. **The application's**, which it comes with: the default of the setting `system.fragments/repositories`.

An installed fragment stays tied to its repository: updates come from there alone, so another repository cannot take its place with a higher number. To change it, remove the fragment and install it again. Its data stays.

A repository that cannot be read is passed over, and each answer lists it under `problems`.

## Which versions are taken

A fragment names what it needs in its manifest, each with a range. The ranges are those of npm: `^1.4.0` takes `1.x` from `1.4.0` on, and below `1.0.0` a new minor version is a breaking one (`^0.2.0` takes `0.2.x`).

- The newest version that fits every range is taken, for all fragments together.
- One that is installed stays as it is while it fits.
- A fragment that comes with the application is never replaced. When its version does not fit, the install says so.
- Test versions (`1.5.0-beta.1`) are taken only when asked for.
- Each fragment also names the platform's version and the hosts it runs on. What does not fit there is passed over.

When nothing fits, the answer names the fragment, who needs which range and which versions there are.

## What the owner agrees to

`plan` shows every release an install brings: its version, the repository and commit, its size, who needs it, what the host gives it, and what its publisher says it does. For an update it lists what is new. `install` takes that list back. When a repository has something else by then, nothing is installed, and the owner looks again.

- **Only the owner installs**, with their own token. Editors and agents look, plan and propose.
- **Releases are not signed yet.** The plan says so. An installed fragment can do in the workspace [what the runtime can](run-time-loading.md#supervisors), so install only what you trust that much.
- After an update, `rollback` goes back to the version before it, while the data allows that.
- A removal also takes away [what came along](#applications).
- `block` keeps a fragment out, whoever needs it.

The host keeps its own copy of what is installed. It starts without the repositories, and removing one from the list removes no fragment.

## Applications

An application is installed the same way, into the workspace that is open: a fragment whose manifest names the fragments it is made of, as a package group does in a Linux distribution. It may add the views it opens and defaults for the settings of its fragments:

```ts
// src/index.ts
export default defineFragment({
  id: "org.example.studio",
  title: "Studio",
  application: {
    layout: [{ command: "org.example.maps/show", zone: "side" }],
    settings: { "org.example.maps/zoom": 12 },
  },
});
```

```json
{
  "name": "@example/studio",
  "version": "1.0.0",
  "statewalker": {
    "requires": { "org.example.maps": "^1.2.0", "org.example.notes": "^2.0.0" }
  }
}
```

- Its views open after those of the workspace's own application, and that application's defaults win over its own. What a person set wins over both.
- The brand and the texts of the page stay those of the workspace's own application.
- It may bring `places`, with a `title` and an `icon`: a perspective, which each person may choose in the page's switch ([One application](../guide/12-one-application.md#a-person-chooses-a-perspective)). `org.statewalker.household`, `.research` and `.development` are made so. Nobody's page changes by the install alone.
- Removing it removes what came along with it and nothing else needs. A fragment the owner asked for stays. The question before the removal names what leaves.
- All data stays, unless its owner says otherwise.

The same holds for any fragment: what came along because it was needed leaves with the last fragment that needs it.

## Builds of a project

The builder of fragments writes what it builds straight into a git repository of its own, in the hidden folder `.git-dist` of the project. The built files are the objects of that repository: there is no output folder, and nothing to commit to the sources.

| In `.git-dist` | What it is | How long it stays |
| --- | --- | --- |
| The branch `builds/<n>` | A development build. `HEAD` names the newest | Until the next build, unless it runs here |
| The tag `<id>@<version>` | A stable version | For good |

`.git-dist` is a bare repository that git's own tools read:

```sh
git --git-dir .git-dist show HEAD:fragment.json
```

The sources' own repository, searches, folder synchronization and agents all leave it out. A `.gitignore` inside it does that for git.

### Running builds as they are made

1. Someone who may change the project runs `run-here`. It only asks.
2. The owner sees the proposal in the Fragments view, and agrees **once**.
3. The newest build is installed. From then on, each new build replaces it, and the workspace reloads with its data kept.

The owner's consent covers that repository, the host bindings the first build needs (`permissions.enforced`) and, if it has them, its own views in the page. A build that needs more is not taken, and a warning of the build says so: the owner agrees again. What a build adds to its declared permissions, such as network addresses, is not asked about. **Everyone who may change the project, its agents too, then decides what runs in the workspace.**

A development build has the version of `package.json`, which may stay the same from one to the next. A build that is replaced is removed at once. When a build is ready before the one ahead of it has started, it takes its place, so the last one always runs. `rollback` goes back to the release that ran before the builds.

Installing a stable version ends it: new builds are no longer taken.

### Stable versions

`release` keeps the newest build as a stable version:

- The project has to be a git repository with **all its sources committed**. Otherwise the error names what is not.
- `package.json` has to have a new version, other than `0.0.0`.
- `source` in `fragment.json` names the commit it was built from.

A stable version is a release like any other. Give the address of `.git-dist` as a repository, or copy the version to a folder of releases with `publish`: it is the same commit and the same tag there. To offer it on a server, push the tag with git:

```sh
git --git-dir .git-dist push https://git.example.org/hello.git 'refs/tags/org.example.hello@1.0.0'
```

## Limits

- A repository on a server is read without a password. A host in a browser cannot read one on GitHub or GitLab, which do not allow it: use a bundle or a mounted folder there.
- What a server answered is used again for a minute, so a new release may take that long to appear.
- Of a folder, the first 1,000 entries are looked at. A file of a release has at most 32 MB, `fragment.json` and `index.json` 4 MB.
- Repositories with SHA-256 names are not read from bundles.
- A host that loads no code (Node without a supervisor) lists the repositories, and installs nothing. So does a CellB server until [its operator allows it](run-time-loading.md#servers-where-installing-is-off).
