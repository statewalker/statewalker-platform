// The template application: an application definition as plain data (which fragments, its brand,
// setting defaults). An app runtime is created from it. Copy this folder to start an application:
// change the id, the title, the brand and the fragments.

import type { Application } from "@statewalker/core.sdk";
import { ID as HELLO, ShowHello } from "@statewalker/fragment.hello/api";
import { ID as HELP } from "@statewalker/system.help/api";
import { ID as JOBS, ShowJobs } from "@statewalker/system.jobs/api";
import { ID as L10N } from "@statewalker/system.l10n/api";
import { ID as MEMBERS } from "@statewalker/system.members/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";

export const templateApp: Application = {
  id: "org.statewalker.app.template",
  version: "1.0.0",
  title: "Template",
  // system.jobs: the jobs a greeting later runs, listed, followed and cancelled per member
  // system.members: who may use the workspace (View > Team)
  fragments: [L10N, WORKBENCH, HELP, JOBS, MEMBERS, HELLO],
  // its brand: the page applies it; the files are in web/assets/
  branding: {
    title: "Template",
    // every part of a customer's brand: a named style under it, their own accent, dark bars (the
    // other colours of a bar are made from these two), corners and fonts
    style: "mono",
    accent: "#0f766e",
    logo: { light: "assets/logo.svg", dark: "assets/logo-dark.svg" },
    favicon: "assets/favicon.svg",
    tokens: {
      light: { sidebar: "#12332f", "sidebar-foreground": "#e8f5f2" },
      dark: { sidebar: "#0d2522", "sidebar-foreground": "#d6ebe6" },
    },
    shape: { control: "6px", tab: "6px 6px 0 0" },
    // what a chat of this application starts with
    greeting: { en: "What are we greeting today?", fr: "Qui saluons-nous aujourd’hui ?" },
    fonts: { sans: 'ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif' },
  },
  settings: {},
  // its initial layout: the views its page opens, in order
  layout: [{ command: ShowHello.id }, { command: ShowJobs.id, zone: "below" }],
};
