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
    accent: "#0f766e",
    logo: { light: "assets/logo.svg", dark: "assets/logo-dark.svg" },
    favicon: "assets/favicon.svg",
    tokens: {
      light: {
        primary: "oklch(0.511 0.096 186.391)",
        "primary-foreground": "oklch(0.984 0.014 180.72)",
        ring: "oklch(0.704 0.14 182.503)",
        sidebar: "oklch(0.984 0.014 180.72)",
        "sidebar-accent": "oklch(0.953 0.051 180.801)",
        "sidebar-accent-foreground": "oklch(0.386 0.063 188.416)",
        radius: "0.5rem",
      },
      dark: {
        primary: "oklch(0.855 0.138 181.071)",
        "primary-foreground": "oklch(0.277 0.046 192.524)",
        ring: "oklch(0.6 0.118 184.704)",
        sidebar: "oklch(0.2 0.03 190)",
        "sidebar-accent": "oklch(0.277 0.046 192.524)",
        "sidebar-accent-foreground": "oklch(0.91 0.096 180.426)",
      },
    },
    fonts: { sans: 'ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif' },
  },
  settings: {},
  // its initial layout: the views its page opens, in order
  layout: [{ command: ShowHello.id }, { command: ShowJobs.id, zone: "aside" }],
};
