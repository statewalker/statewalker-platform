// This host's page: the platform's page (@statewalker/core.workbench.view-shadcn) on this build,
// its runtime `alice/files` of the Files application unless the address names another
// (`?runtime=`, `?app=`), named by the application's brand, seeded with a few files when new if
// the application has the files fragment (page-start.ts).
import { startPage } from "@statewalker/core.workbench.view-shadcn";
import { WriteFile } from "@statewalker/system.files/api";
import { filesApp } from "../apps/files.ts";
import { type DirectoryLike, migrateFilesAppData } from "./files-app-data.ts";
import { applicationOf, firstFiles } from "./page-start.ts";

// this module runs as build/app.js: the build is beside it
startPage({
  base: new URL(".", import.meta.url),
  runtime: "alice/files",
  application: filesApp.id,
  // a new runtime's first files
  async onCreate({ run, application }) {
    for (const [uri, text] of Object.entries(firstFiles(applicationOf(application))))
      await run(WriteFile, { uri, text });
  },
  // a file of the notes project says only its path in its tab
  homeProject: "notes",
  brand: applicationOf(new URLSearchParams(location.search).get("app")).branding?.title ?? "Files",
  // apps/files' data in this browser (served at its origin), carried over once (files-app-data.ts)
  async afterStart({ rt, hasOpfs, application }) {
    if (application !== filesApp.id) return;
    const opfs = hasOpfs ? await navigator.storage.getDirectory() : undefined;
    await migrateFilesAppData({
      storage: localStorage,
      opfs: opfs as unknown as DirectoryLike | undefined,
      run: (command, args) => rt("run", command.id, args),
      taken: async () => {
        const { projects } = (await rt("describe")) as {
          projects: (string | { name: string; mountPoint?: string })[];
        };
        return projects.flatMap((p) =>
          typeof p === "string" ? [p] : [p.name, p.mountPoint ?? p.name],
        );
      },
    }).then(
      (report) => report && console.info("apps/files' data carried over:", report),
      (error) => console.error("apps/files' data not carried over:", error),
    );
  },
});
