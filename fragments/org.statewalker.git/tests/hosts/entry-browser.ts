// The git fragment's repository code in a browser page (tests/browser.test.ts bundles it): a
// project's files in memory, made a repository, committed and read by the fragment's own
// functions (`openRepository`, `statusOf`, `logOf`), and a checkpoints repository beside them in
// a CompositeFilesApi, as the fragment's instance keeps it. Answers the results and every file of
// the project's `.git`, which the test hands to the git CLI.

import { Git } from "@statewalker/vcs-commands";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { CHECKPOINTS } from "../../src/api.js";
import { logOf, statusOf } from "../../src/commands.js";
import { GIT_DIR, openRepository } from "../../src/repo.js";

const enc = new TextEncoder();
const write = (files: FilesApi, path: string, text: string) =>
  files.write(path, [enc.encode(text)]);

async function bytes(files: FilesApi, path: string) {
  const parts: Uint8Array[] = [];
  for await (const p of files.read(path)) parts.push(p);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const base64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

async function run() {
  const files = new MemFilesApi();
  (
    await Git.init().setFilesApi(files).setWorktree(true).setInitialBranch("main").call()
  ).git.close();
  await write(files, "/a.txt", "one\n");
  await write(files, "/docs/readme.md", "# Readme\n");
  const project = { name: "p" } as never;
  let git = await openRepository(files);
  const before = await statusOf({
    git,
    files,
    project,
    visible: () => true,
    tells: async () => true,
  });
  await git.add().addFilepattern(".").call();
  const first = await git.commit().setMessage("first").setAuthor("page", "page@example.com").call();
  await write(files, "/a.txt", "one\ntwo\n");
  await git.add().addFilepattern(".").call();
  const second = await git
    .commit()
    .setMessage("second")
    .setAuthor("page", "page@example.com")
    .call();
  git.close();
  git = await openRepository(files);
  const after = await statusOf({
    git,
    files,
    project,
    visible: () => true,
    tells: async () => true,
  });
  const log = await logOf({ git, files, project, visible: () => true, tells: async () => true });
  git.close();

  // a checkpoints repository: its git directory in another storage, mounted beside the files
  const storage = new MemFilesApi();
  const both = new CompositeFilesApi(files).mount(`/${CHECKPOINTS}`, storage, "/p");
  (
    await Git.init()
      .setFilesApi(both)
      .setGitDir(CHECKPOINTS)
      .setWorktree(true)
      .setInitialBranch("checkpoints")
      .call()
  ).git.close();
  await write(both, `/${CHECKPOINTS}/info/exclude`, `/${CHECKPOINTS}/\n.git/\n`);
  const cp = await openRepository(both, "p", {}, CHECKPOINTS);
  await cp.add().addFilepattern(".").call();
  const checkpoint = await cp.commit().setMessage("checkpoint").setAuthor("c", "c@x").call();
  const checkpointClean = (await cp.status().call()).isClean();
  cp.close();
  const untouched = !(await files.exists(`/${GIT_DIR}/refs/heads/checkpoints`));

  const dotGit: Record<string, string> = {};
  for await (const e of files.list(`/${GIT_DIR}`, { recursive: true }))
    if (e.kind === "file") dotGit[e.path] = base64(await bytes(files, e.path));
  return {
    before,
    after,
    log: log.map((c) => ({ id: c.id, message: c.message })),
    ids: [second.id, first.id],
    checkpoint: checkpoint.id,
    checkpointClean,
    untouched,
    dotGit,
  };
}

(globalThis as { gitResult?: Promise<unknown> }).gitResult = run().catch((e) => ({
  error: String(e?.stack ?? e),
}));
