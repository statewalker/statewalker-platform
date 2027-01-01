// The kitchen sink's page: the platform's page (@statewalker/core.shell.browser) on this build, its
// runtime `alice/kitchen-sink` unless the address names another (`?runtime=`, `?app=`). A new
// workspace starts with the sample files of web/assets/samples: one of every kind the fragments open.
import { startPage } from "@statewalker/core.shell.browser";
import { Build } from "@statewalker/fragment.build/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import { kitchenSinkApp } from "../application.ts";

// this module runs as build/app.js: the build is beside it
const base = new URL(".", import.meta.url);
const samples = new URL("assets/samples/", base);

/** A sample's bytes, as `WriteFile` takes them. */
async function sample(path: string): Promise<string> {
  const res = await fetch(new URL(path, samples));
  if (!res.ok) throw new Error(`No sample ${path}: ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The page made this workspace just now. */
let created = false;

startPage({
  base,
  runtime: "alice/kitchen-sink",
  application: kitchenSinkApp.id,
  homeProject: "notes",
  async onCreate({ run, application }) {
    if (application !== kitchenSinkApp.id) return;
    created = true;
    try {
      const paths: string[] = await (await fetch(new URL("index.json", samples))).json();
      for (const path of paths)
        await run(WriteFile, { uri: `resource://notes/${path}`, base64: await sample(path) });
    } catch (error) {
      // the workspace works without them
      console.error("the sample files were not all written:", error);
    }
  },
  // the first time: what the samples are, and the web app built and running beside it
  async afterStart({ run }) {
    if (!created) return;
    try {
      await run(OpenResource, { uri: "resource://notes/welcome.md" });
      await run(ShowPreview, { project: "web" });
      await run(Build, { project: "web", unasked: true });
    } catch (error) {
      console.error("the samples were not opened:", error);
    }
  },
});
