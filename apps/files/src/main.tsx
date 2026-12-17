// The files app's entry: start the platform (@statewalker/app-shell.browser) and render the
// workbench. The workbench fills the window (menu bar, activity bar, the Explorer, editor tabs,
// status bar), as the Theia prototype it imitates does. The fragments' server halves (the S3
// fragment's) run as the launch configuration says (launch.json): in this origin on CellB
// (`browser`), by the server the page came from (`server`, its secrets sent from this tab's vault),
// or none.
import "@statewalker/system-legacy.workbench/theme.css";
import "@statewalker/system-legacy.workbench/client.css";
import "@statewalker/system.a2ui/client.css";
import "@statewalker/system.appearance/client.css";
import "@statewalker/system.profile/client.css";
import "@statewalker/system.settings/client.css";
import "@statewalker/system.fragments/client.css";
import "./app.css";
import type {
  ApplicationDefinition,
  PlatformDefinition,
} from "@statewalker/app-shell.browser/boot";
import { startApp } from "@statewalker/app-shell.browser/start";
import { createSurfaceDock } from "@statewalker/system.a2ui/client";
import { applyAppearance } from "@statewalker/system.appearance/client";
import { WorkbenchView } from "@statewalker/system-legacy.workbench/client";
import { createRoot } from "react-dom/client";
import application from "../application.json" with { type: "json" };
import platformDefinition from "../platform.json" with { type: "json" };
import { migrateFragmentIds } from "./fragment-ids.js";

// `?lang=fr` asks for a language; else the one chosen last, else the browser's.
const lang = new URLSearchParams(location.search).get("lang") ?? undefined;
const { platform } = await startApp({
  application: application as ApplicationDefinition,
  platform: platformDefinition as PlatformDefinition,
  ...(lang ? { locale: lang } : {}),
  defaultLocale: navigator.language,
  rememberLocale: true,
  // Data stored under the fragments' ids before their rename to `org.statewalker.fragment-*`.
  migrate: (stores) => migrateFragmentIds(stores),
  // Agent sessions on system.agents' default model (the fake one: no provider is configured), for
  // the files commands exposed to agents (statewalker/statewalker-root#630); no tasks.
  agents: {},
  tasks: false,
  // A fragment with a server half is activated without waiting for it: the S3 fragment reports a
  // storage unavailable until its server half answers, and a page whose ServiceWorkers are
  // blocked still boots.
  awaitServerHalf: false,
  requireBaseline: false,
  // No HTTP or MCP endpoints relayed to this page.
  endpoints: false,
});
applyAppearance(platform.appearance);
platform.workbench.setSurfaceSource(createSurfaceDock(platform.a2ui));
const app = document.getElementById("app");
if (!app) throw new Error("no #app element");
createRoot(app).render(
  <div className="app-frame">
    <div className="app-workbench">
      <WorkbenchView workbench={platform.workbench} />
    </div>
  </div>,
);
