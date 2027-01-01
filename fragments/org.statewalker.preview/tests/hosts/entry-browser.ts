// The preview's session origin in a real page (tests/browser.test.ts serves it): PeerShare's
// session shell on `ps-<name>.localhost`, opened by this page as the preview's client half opens
// it, answering every request with `serveOutput` over an output folder kept here in memory (a
// stand-in for the content route). The frame shows it, with the studio's script in it: `told` holds
// what it tells, `rebuild` changes a file of it and has the frame load itself again, and `restyle`
// changes its stylesheet and has it replaced in place, as a new build does.

import {
  APP_SERVICE_KEY,
  openSession,
  sessionOrigins,
} from "@statewalker/fragment.peershare/session";
import { withDrawn } from "../../client/choose.js";
import { type FrameMessage, frameScript, MESSAGE, told } from "../../client/frame.js";
import { type Live, serveOutput, servePage } from "../../client/serve.js";
import { withBreakpoints } from "../../client/stops.js";
import { pageAnswer, pageRequest } from "../../src/pages.js";

const OUTPUT = "resource://w/web/build";
const enc = new TextEncoder();
const files = new Map<string, string>([
  [
    `${OUTPUT}/index.html`,
    '<!doctype html><title>preview</title><link rel="stylesheet" href="./site.css"><p id="v">one</p><script type="module" src="./main.js"></script>',
  ],
  [
    `${OUTPUT}/main.js`,
    'document.body.dataset.isolated = String(globalThis.crossOriginIsolated);\nconsole.log("started", { n: 1 });\nsetTimeout(() => {\n  throw new Error("late");\n});\n',
  ],
  // what a React page is once built, with a stand-in for React
  [
    `${OUTPUT}/app.html`,
    '<!doctype html><title>app</title><main></main><p data-source-file="notes/a.md"><i data-source-line="7">cell</i></p><script type="module" src="./app.js"></script>',
  ],
  [`${OUTPUT}/jsx-dev-runtime.js`, "export const jsxDEV = (type, props) => ({ type, props });"],
  [
    `${OUTPUT}/app.js`,
    `import {jsxDEV as _jsxDEV} from "./jsx-dev-runtime.js";
const used = _jsxDEV("Button", {}, void 0, false, {fileName: "src/app.tsx", lineNumber: 40});
const button = _jsxDEV("button", {children: "Add"}, void 0, false, {fileName: "src/ui/button.tsx", lineNumber: 12});
const node = Object.assign(document.createElement("button"), {
  id: "add",
  innerHTML: "<b>Add</b>",
  __reactProps$x: button.props,
  __reactFiber$x: { return: { type: () => {}, memoizedProps: used.props, return: null } },
});
addEventListener("click", () => (document.title = "pressed"));
node.onpointerdown = () => (document.title = "pressed");
document.querySelector("main").append(node);
`,
  ],
  // what an agent uses: fields whose changes only an input event tells, as React's
  [
    `${OUTPUT}/use.html`,
    `<!doctype html><title>use</title>
<form id="f"><label>Name <input id="name"></label><label>Secret <input type="password" value="s3cret"></label>
<label>Size <select id="size"><option value="s">Small</option><option value="l">Large</option></select></label>
<label><input type="checkbox" id="gift"> Gift</label><input type="number" aria-label="Count"><button>Add</button></form>
<button disabled>Pay</button><button style="display:none">Ghost</button>
<ul><li>Row <button>Remove</button><li>Row <button>Remove</button></ul>
<a href="https://example.com/x">Out</a><a href="/app.html">Next</a><div id="card" onclick="log('card')">Card</div><p id="out"></p>
<script>
const seen = [];
const log = (what) => { seen.push(what); document.querySelector("#out").textContent = seen.join(" "); };
document.querySelector("#name").addEventListener("input", (e) => log("name=" + e.target.value));
document.querySelector("#size").addEventListener("change", (e) => log("size=" + e.target.value));
document.querySelector("#gift").addEventListener("change", (e) => log("gift=" + e.target.checked));
document.querySelector("#f").addEventListener("submit", (e) => { e.preventDefault(); log("sent"); });
document.querySelectorAll("li button").forEach((b, i) => b.addEventListener("pointerdown", () => log("removed" + i)));
</script>`,
  ],
  [`${OUTPUT}/site.css`, "body { color: rgb(1, 2, 3); }"],
]);
/** A breakpoint on the module's second line. */
const live: Live = {
  script: frameScript(location.origin),
  module: async (path, code) =>
    withDrawn(
      await withBreakpoints(
        code,
        async () => undefined,
        { project: "resource://w/web", output: OUTPUT, path },
        { "resource://w/web/main.js": [2] },
      ),
    ),
};
const read = async (uri: string) => {
  const text = files.get(uri);
  return text === undefined ? undefined : enc.encode(text);
};

/** A page that a fragment answers itself: a form, and what it sent. Its server part is here. */
const sent: string[] = [];
const notes: Parameters<typeof servePage>[0] = async (url, { method, headers, body }) => {
  const asked = pageRequest({
    method,
    path: "page",
    query: Object.fromEntries(new URL(url, location.origin).searchParams),
    headers,
    body,
  });
  if (!asked) return new Response(null, { status: 404 });
  const { body: bytes, method: verb } = asked;
  if (verb === "POST") {
    sent.push(new URLSearchParams(new TextDecoder().decode(bytes)).get("text") ?? "");
    if (asked.url.endsWith("/back")) {
      const headers: [string, string][] = [["location", "/?back"]];
      return new Response(pageAnswer({ status: 303, headers }).body as BodyInit);
    }
  }
  const form = `<form method="post" action="/${asked.url.endsWith("?back") ? "" : "back"}"><input name="text"><button>Send</button></form>`;
  const html = `<!doctype html><title>notes</title><p id="sent">${verb}:${sent.join()}</p>${form}`;
  const page = {
    status: 200,
    headers: [["content-type", "text/html"]] as [string, string][],
    body: enc.encode(html),
  };
  return new Response(pageAnswer(page).body as BodyInit);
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
          serveOutput(read, OUTPUT, r, globalThis.crossOriginIsolated === true, live),
      },
    ],
  });
  const frame = document.createElement("iframe");
  frame.id = "preview";
  // a cross-origin frame is isolated only when its parent allows it
  frame.allow = "cross-origin-isolated";
  document.body.append(frame);
  const heard: FrameMessage[] = [];
  addEventListener("message", (e) => {
    const message = told(e, frame.contentWindow, session.origin);
    if (message) heard.push(message);
  });
  const ask = (request: object) =>
    frame.contentWindow?.postMessage({ [MESSAGE]: request }, session.origin);
  const load = (url: string) =>
    new Promise<void>((resolve) => {
      frame.onload = () => resolve();
      frame.src = url;
    });
  await load(session.url("/"));
  const pages = await openSession({
    name: "pv-page",
    origin: origins,
    services: [
      {
        key: APP_SERVICE_KEY,
        path: "/",
        handler: (r: Request) =>
          servePage(
            notes,
            { project: "resource://w/web", file: "resource://w/web/main.ts" },
            r,
            globalThis.crossOriginIsolated === true,
            live.script,
          ),
      },
    ],
  });
  const second = document.createElement("iframe");
  second.src = pages.url("/");
  document.body.append(second);
  Object.assign(globalThis, {
    rebuild: async () => {
      files.set(
        `${OUTPUT}/index.html`,
        (files.get(`${OUTPUT}/index.html`) ?? "").replace(">one<", ">two<"),
      );
      ask({ do: "reload" });
    },
    restyle: () => {
      files.set(`${OUTPUT}/site.css`, "body { color: rgb(4, 5, 6); }");
      ask({ do: "styles" });
    },
    ask,
    told: heard,
    result: { origin: session.origin, isolated: globalThis.crossOriginIsolated },
  });
}

main().catch((e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }));
