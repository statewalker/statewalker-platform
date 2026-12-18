// The preview's session origin in a real page (tests/browser.test.ts serves it): PeerShare's
// session shell on `ps-<name>.localhost`, opened by this page as the preview's client half opens
// it, answering every request with `serveOutput` over an output folder kept here in memory (a
// stand-in for the content route). The frame shows it; `rebuild` changes a file of it and
// reloads the frame, as a new build's version does.

import {
  APP_SERVICE_KEY,
  openSession,
  sessionOrigins,
} from "@statewalker/fragment.peershare/session";
import { serveOutput } from "../../client/serve.js";

const OUTPUT = "resource://w/web/build";
const enc = new TextEncoder();
const files = new Map<string, string>([
  [
    `${OUTPUT}/index.html`,
    '<!doctype html><title>preview</title><p id="v">one</p><script type="module" src="./main.js"></script>',
  ],
  [`${OUTPUT}/main.js`, "document.body.dataset.isolated = String(globalThis.crossOriginIsolated);"],
]);
const read = async (uri: string) => {
  const text = files.get(uri);
  return text === undefined ? undefined : enc.encode(text);
};

async function main() {
  const origins = sessionOrigins(new URL(location.href));
  if (!origins) throw new Error("no session origins on this page");
  const session = await openSession({
    name: "pv-test",
    origin: origins,
    services: [
      {
        key: APP_SERVICE_KEY,
        path: "/",
        handler: (r: Request) =>
          serveOutput(read, OUTPUT, r, globalThis.crossOriginIsolated === true),
      },
    ],
  });
  const frame = document.createElement("iframe");
  frame.id = "preview";
  // a cross-origin frame is isolated only when its parent allows it
  frame.allow = "cross-origin-isolated";
  document.body.append(frame);
  const load = (url: string) =>
    new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.src = url;
    });
  await load(session.url("/"));
  Object.assign(globalThis, {
    rebuild: async () => {
      files.set(
        `${OUTPUT}/index.html`,
        (files.get(`${OUTPUT}/index.html`) ?? "").replace(">one<", ">two<"),
      );
      await load(session.url(`/?v=2`));
    },
    result: { origin: session.origin, isolated: globalThis.crossOriginIsolated },
  });
}

main().catch((e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }));
