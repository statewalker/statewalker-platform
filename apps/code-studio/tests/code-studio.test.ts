// The code studio (statewalker/statewalker-root#860): its fragments, its catalog with their
// languages, its layout, and its scenario on the Node host (scripts/code-studio.ts): a web-app
// project opens, is edited, builds, previews, commits and pushes, and an agent edits it after a
// checkpoint. The browser host runs the same scenario through the page (`node scripts/run.ts
// browser`, the CI job `code-studio (browser)`).

import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { catalog } from "../catalog.ts";
import { app } from "../scripts/build.ts";
import { codeStudioScenario, RT } from "../scripts/code-studio.ts";
import { serveGit } from "../scripts/git-server.ts";

test("the code studio: explorer and editors, builders and the previewer, chats, git, search, HTTPeers", () => {
  expect(codeStudioApp.id).toBe("org.statewalker.app.code-studio");
  expect(codeStudioApp.fragments).toEqual([
    "system.files",
    "system.l10n",
    "system.workbench",
    "system.help",
    "system.explorer",
    "system.fragments",
    "org.statewalker.folder-sync",
    "org.statewalker.typescript",
    "org.statewalker.markdown",
    "org.statewalker.portable-text",
    "org.statewalker.build",
    "org.statewalker.build-bundle",
    "org.statewalker.build-fragment",
    "org.statewalker.build-modules",
    "org.statewalker.build-notebooks",
    "org.statewalker.build-tests",
    "org.statewalker.preview",
    "org.statewalker.scripts",
    "org.statewalker.workers",
    "org.statewalker.deploy",
    "system.agents",
    "org.statewalker.assistant",
    "org.statewalker.chat",
    "org.statewalker.mcp-servers",
    "org.statewalker.developer",
    "org.statewalker.git",
    "org.statewalker.compare",
    "org.statewalker.search",
    "org.statewalker.wiki",
    "system.jobs",
    "org.statewalker.sites",
    "org.statewalker.collections",
    "org.statewalker.reports",
    "system.peers",
    "org.statewalker.peershare",
    "org.statewalker.file-sync",
  ]);
  expect(catalog.applications.get(codeStudioApp.id)).toBe(codeStudioApp);
  for (const id of codeStudioApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  for (const id of codeStudioApp.fragments) {
    const sidecar = `${id}.l10n`;
    const exists = [
      "system.agents",
      "system.files",
      "system.l10n",
      "system.workbench",
      "system.help",
      "system.explorer",
      "system.fragments",
      "org.statewalker.folder-sync",
      "org.statewalker.typescript",
      "org.statewalker.markdown",
      "org.statewalker.build",
      "org.statewalker.build-bundle",
      "org.statewalker.build-fragment",
      "org.statewalker.build-modules",
      "org.statewalker.build-notebooks",
      "org.statewalker.build-tests",
      "org.statewalker.preview",
      "org.statewalker.scripts",
      "org.statewalker.workers",
      "org.statewalker.deploy",
      "org.statewalker.assistant",
      "org.statewalker.chat",
      "org.statewalker.mcp-servers",
      "org.statewalker.developer",
      "org.statewalker.git",
      "org.statewalker.compare",
      "org.statewalker.search",
      "org.statewalker.wiki",
      "system.jobs",
      "org.statewalker.sites",
      "org.statewalker.collections",
      "org.statewalker.reports",
      "org.statewalker.peershare",
      "org.statewalker.file-sync",
      "org.statewalker.portable-text",
      "org.statewalker.todos",
      "system.peers",
    ].includes(id);
    expect(catalog.fragments.has(sidecar), sidecar).toBe(exists);
  }
  expect(codeStudioApp.layout?.map((l) => l.command)).toEqual([
    "org.statewalker.developer/start",
    "system.explorer/show-explorer",
    "org.statewalker.git/show",
    "org.statewalker.preview/show",
    "org.statewalker.chat/sessions",
    "org.statewalker.build/show",
    "org.statewalker.build-tests/show",
  ]);
});

test("on the Node host: open, edit, build, preview, commit, push, and edit again", {
  timeout: 240_000,
}, async () => {
  const root = mkdtempSync(join(tmpdir(), "code-studio-remote-"));
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", join(root, "web.git")]);
  const git = await serveGit(root);
  const log = () =>
    execFileSync("git", ["--git-dir", join(root, "web.git"), "log", "--format=%H %s", "main"], {
      encoding: "utf8",
    });
  try {
    await runOnHost(app, "node", async (run) => {
      await run.api("runtime", RT, "create", {
        id: RT,
        owner: "alice",
        application: codeStudioApp.id,
      });
      await codeStudioScenario(run, git.url("web.git"), log);
    });
    expect(log()).toMatch(/A web app/);
  } finally {
    await git.close();
  }
});
