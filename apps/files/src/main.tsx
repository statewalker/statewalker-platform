// The files app's entry: boot the platform and render the workbench, as apps/assistant does
// (../../assistant/src/main.tsx), without server halves: every fragment of this app is client-only.
// The workbench fills the window (menu bar, activity bar, the Explorer, editor tabs, status bar),
// as the Theia prototype it imitates does.
import "@statewalker/system.workbench/theme.css";
import "@statewalker/system.workbench/client.css";
import "@statewalker/system.a2ui/client.css";
import "@statewalker/system.appearance/client.css";
import "@statewalker/system.profile/client.css";
import "@statewalker/system.settings/client.css";
import "@statewalker/system.fragments/client.css";
import "./app.css";
import { createSurfaceDock } from "@statewalker/system.a2ui/client";
import { applyAppearance } from "@statewalker/system.appearance/client";
import { WorkbenchView } from "@statewalker/system.workbench/client";
import { createRoot } from "react-dom/client";
import { dropFragmentsServiceWorker, readLaunchConfig } from "../../notes/src/fragment-servers.js";
import { boot } from "./boot.js";

const base = new URL(".", document.baseURI);
const launch = await readLaunchConfig(base);
window.launch = launch;
// No server halves here: a ServiceWorker another app left in this origin would answer in their place.
if (await dropFragmentsServiceWorker(base)) {
  location.reload();
  await new Promise<never>(() => {});
}
// `?lang=fr` asks for a language; else the one chosen last, else the browser's.
const lang = new URLSearchParams(location.search).get("lang") ?? undefined;
const platform = await boot({
  base,
  ...(lang ? { locale: lang } : {}),
  defaultLocale: navigator.language,
  ...(launch.bindings ? { bindings: launch.bindings } : {}),
});
window.platform = platform;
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
