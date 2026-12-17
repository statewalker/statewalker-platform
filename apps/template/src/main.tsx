// The template's entry: start the app (@statewalker/app-shell.browser: launch.json read, the
// platform booted with the application definition, the fragments' server halves where the launch
// configuration runs them) and render the brand's bar and the workbench.
import "@statewalker/system-legacy.workbench/theme.css";
import "@statewalker/system-legacy.workbench/client.css";
import "@statewalker/system.a2ui/client.css";
import "@statewalker/system.appearance/client.css";
import "@statewalker/system.profile/client.css";
import "@statewalker/system.settings/client.css";
import "@statewalker/system.fragments/client.css";
import "@statewalker/system-legacy.l10n/client.css";
import "./app.css";
import { startApp } from "@statewalker/app-shell.browser/start";
import { createSurfaceDock } from "@statewalker/system.a2ui/client";
import { applyAppearance, BrandMark } from "@statewalker/system.appearance/client";
import { WorkbenchView } from "@statewalker/system-legacy.workbench/client";
import { createRoot } from "react-dom/client";
import application from "../application.json" with { type: "json" };
import platformDefinition from "../platform.json" with { type: "json" };

const { platform } = await startApp({
  application,
  platform: platformDefinition,
  locale: navigator.language,
});
// The brand's tokens, light or dark, its name and its logo, set on the page and kept set.
applyAppearance(platform.appearance);
// Surfaces popped out show in the dock.
platform.workbench.setSurfaceSource(createSurfaceDock(platform.a2ui));
const app = document.getElementById("app");
if (!app) throw new Error("no #app element");
createRoot(app).render(
  <div className="app-frame">
    <BrandMark appearance={platform.appearance} />
    <div className="app-workbench">
      <WorkbenchView workbench={platform.workbench} />
    </div>
  </div>,
);
