// The chat application (statewalker/statewalker-platform#313, #762 step 6): sandclaw's chat-mini on
// the platform. The files, the explorer and the viewers, agent sessions (the chat fragment, their
// turns run by the assistant on statewalker-ai's harness) and the wikis. Its agent, told about the
// wikis and searching them, on CellB: tests/agents.test.ts.

import { expect, test } from "vitest";
import { chatApp } from "../application.ts";
import { catalog } from "../catalog.ts";

test("the chat application is the files app's fragments but the editors, plus the team, chat, outside MCP servers, collections, the wiki, its search, the sites and the reports", () => {
  expect(chatApp.id).toBe("org.statewalker.app.chat");
  expect(chatApp.fragments).toEqual([
    "system.files",
    "system.l10n",
    "system.workbench",
    "system.help",
    "system.members",
    "system.explorer",
    "org.statewalker.markdown",
    "org.statewalker.image",
    "org.statewalker.office",
    "org.statewalker.pdf",
    "org.statewalker.web-pages",
    "org.statewalker.charts",
    "org.statewalker.compare",
    "org.statewalker.ocr",
    "system.agents",
    "org.statewalker.assistant",
    "org.statewalker.chat",
    "org.statewalker.mcp-servers",
    "org.statewalker.search",
    "org.statewalker.collections",
    "org.statewalker.summaries",
    "org.statewalker.wiki",
    "system.jobs",
    "org.statewalker.build",
    "org.statewalker.sites",
    "org.statewalker.reports",
  ]);
  expect(catalog.applications.get(chatApp.id)).toBe(chatApp);
  for (const id of chatApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  for (const sidecar of [
    "org.statewalker.chat.l10n",
    "org.statewalker.collections.l10n",
    "org.statewalker.reports.l10n",
    "org.statewalker.search.l10n",
    "org.statewalker.sites.l10n",
    "org.statewalker.wiki.l10n",
  ])
    expect(catalog.fragments.has(sidecar), sidecar).toBe(true);
});
