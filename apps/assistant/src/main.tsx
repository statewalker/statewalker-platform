// The assistant's entry: start the platform (@statewalker/app-shell.browser) with agents on the
// assistant's model, and render the workbench, the fragments' server halves (system.tasks, the
// model proxy) where the launch configuration runs them.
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
import { createProxyModel } from "@statewalker/system.agents";
import { applyAppearance, BrandMark } from "@statewalker/system.appearance/client";
import { WorkbenchView } from "@statewalker/system-legacy.workbench/client";
import { createRoot } from "react-dom/client";
import application from "../application.json" with { type: "json" };
import platformDefinition from "../platform.json" with { type: "json" };
import { assistantModel, MODEL_PROXY_ID } from "./model.js";
import { QuestionsView } from "./questions.js";

const { platform } = await startApp({
  application: application as ApplicationDefinition,
  platform: platformDefinition as PlatformDefinition,
  locale: navigator.language,
  withServers: (halves) => ({
    // Agent sessions, their questions placed as system.a2ui surfaces (src/questions.tsx). A
    // session's model: the provider through the model proxy once its key is in the vault, else the
    // fake one. The proxy runs in this origin (`browser`): each step first brings its server half
    // up to date with the secrets (a key just entered).
    agents: {
      surfaces: true,
      model: ({ secrets }) =>
        assistantModel(
          secrets,
          halves.launch.fragments === "browser"
            ? createProxyModel({
                url: new URL(`fragments/${MODEL_PROXY_ID}/next`, new URL(".", document.baseURI))
                  .href,
                fetch: async (request: Request) => {
                  await halves.ensure(MODEL_PROXY_ID);
                  return fetch(request);
                },
              })
            : undefined,
        ),
    },
  }),
  // No HTTP or MCP endpoints relayed to this page.
  endpoints: false,
});
applyAppearance(platform.appearance);
platform.workbench.setSurfaceSource(createSurfaceDock(platform.a2ui));
const app = document.getElementById("app");
if (!app) throw new Error("no #app element");
createRoot(app).render(
  <div className="app-frame">
    <div className="app-top">
      <BrandMark appearance={platform.appearance} />
    </div>
    <div className="app-workbench">
      <WorkbenchView workbench={platform.workbench} />
    </div>
    {platform.agents && <QuestionsView agents={platform.agents} />}
  </div>,
);
