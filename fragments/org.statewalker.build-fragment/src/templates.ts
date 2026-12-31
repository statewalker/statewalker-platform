// The project a new feature of the application starts from: one command in the View menu, and a page
// that says how to run it here and what to add. Two small files of code, no server part.

import type { ProjectTemplateSpec } from "@statewalker/fragment.build/api";
import { ID } from "./api.js";

/** `name` as a part of an id: small letters, digits and hyphens, a letter first. */
export const slugOf = (name: string) => {
  const slug = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[-0-9]+|-+$/g, "");
  return slug || "feature";
};

export const FEATURE: ProjectTemplateSpec = {
  id: `${ID}/feature`,
  title: "Feature of this application (fragment)",
  description: "a command in the View menu, to run in this workspace",
  order: 60,
  open: "README.md",
  files: (name) => {
    const slug = slugOf(name);
    const json = (value: object) => `${JSON.stringify(value, null, 2)}\n`;
    return {
      ".project/manifest.json": json({ name, builders: [ID] }),
      "package.json": json({ name: `@local/${slug}`, version: "0.1.0" }),
      "src/api.ts": `// What the feature offers: its id, and its commands with their titles.
import { declare } from "@statewalker/core.sdk/schema";

export const ID = "local.${slug}";

export const SayHello = declare(ID).command("say-hello", {
  title: ${JSON.stringify(`${name}: say hello`)},
  access: "read",
  input: {},
});
`,
      "src/index.ts": `// What the feature does: each command's work, and where it stands in the menus.
import { command, defineFragment } from "@statewalker/core.sdk";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID, SayHello } from "./api.js";

export default defineFragment({
  id: ID,
  title: ${JSON.stringify(name)},
  requires: [Workbench],
  contributes: [
    command(
      SayHello,
      async (ctx) => {
        ctx.get(Workbench).notify("info", ${JSON.stringify(`Hello from ${name}!`)});
      },
      { menu: { menu: "view", group: "development", icon: "package" } },
    ),
  ],
});
`,
      "README.md": `# ${name}

A feature of this application, written here. It adds one command to the View menu: **${name}: say hello**.

1. Choose **Run in This Workspace** in the Run menu. The owner of the workspace agrees once, in the Fragments view.
2. Open the View menu and choose **${name}: say hello**.
3. Change \`src/index.ts\` and save: the new version replaces the one that runs.

- \`src/api.ts\` says what the feature offers: its id and its commands.
- \`src/index.ts\` says what they do, and where they are in the menus.
- \`.project/manifest.json\` tells the application how to build the project. Files whose names start with a dot are hidden in the explorer.

When it is ready, commit it and choose **Make a Stable Version** in the Run menu.
`,
    };
  },
};
