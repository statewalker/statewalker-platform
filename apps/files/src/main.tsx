// The files app's entry: boot the platform and render the workbench, as apps/assistant does
// (../../assistant/src/main.tsx). The workbench fills the window (menu bar, activity bar, the
// Explorer, editor tabs, status bar), as the Theia prototype it imitates does. The fragments'
// server halves (the S3 fragment's) run as the launch configuration says (launch.json), as in
// apps/notes (../../notes/src/main.tsx): in this origin on CellB (`browser`), by the server the
// page came from (`server`, its secrets sent from this tab's vault), or none.
import "@statewalker/system.workbench/theme.css";
import "@statewalker/system.workbench/client.css";
import "@statewalker/system.a2ui/client.css";
import "@statewalker/system.appearance/client.css";
import "@statewalker/system.profile/client.css";
import "@statewalker/system.settings/client.css";
import "@statewalker/system.fragments/client.css";
import "./app.css";
import { installedFragmentsSlot, type Kernel } from "@statewalker/kernel.core";
import { createSurfaceDock } from "@statewalker/system.a2ui/client";
import { applyAppearance } from "@statewalker/system.appearance/client";
import type { FragmentSecrets, ProfileStore } from "@statewalker/system.profile";
import { WorkbenchView } from "@statewalker/system.workbench/client";
import { createRoot } from "react-dom/client";
import {
  dropFragmentsServiceWorker,
  readLaunchConfig,
  recordedArchiveOf,
} from "../../notes/src/fragment-servers.js";
import { sendServerSecrets } from "../../notes/src/server-secrets.js";
import { boot } from "./boot.js";

const base = new URL(".", document.baseURI);
const launch = await readLaunchConfig(base);
window.launch = launch;
// A `browser` launch's ServiceWorker left in this origin would answer `/fragments/…` in its place.
if (launch.fragments !== "browser" && (await dropFragmentsServiceWorker(base))) {
  location.reload();
  await new Promise<never>(() => {});
}

/** The kernel, once boot has installed the app's fragments: the server halves start then. */
interface KernelKnown {
  readonly kernel: Kernel;
  readonly secrets: FragmentSecrets;
  readonly profile: ProfileStore;
}
let kernelKnown!: (known: KernelKnown) => void;
const kernel = new Promise<KernelKnown>((resolve) => {
  kernelKnown = resolve;
});
/** The kernel, from `started` on (before the client halves activate and ask `available`). */
let bootKernel: Kernel | undefined;
/** The current attempt to start the server halves in this origin; none after a failed one. */
let attempt: Promise<void> | undefined;

/** Settles once requests can reach the server halves (in this origin: once they started). */
function ready(): Promise<void> {
  if (launch.fragments !== "browser") return Promise.resolve();
  attempt ??= kernel
    .then(async (known) => {
      const { startFragmentServers } = await import("../../notes/src/fragment-servers.js");
      // Each server half with its own secrets as env bindings (statewalker-root#265).
      window.fragmentServers = await startFragmentServers(
        known.kernel,
        base,
        launch,
        known.secrets,
        undefined,
        recordedArchiveOf(known.profile),
      );
    })
    .catch((error: unknown) => {
      attempt = undefined;
      console.error("[fragments] the server halves did not start:", error);
      throw new Error(
        `the server halves did not start: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error },
      );
    });
  return attempt;
}

/** How long a fragment's activation waits for its server half: then it fails, retryable. */
const SERVER_HALF_TIMEOUT = 30_000;

function within<T>(ms: number, promise: Promise<T>, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

// `?lang=fr` asks for a language; else the one chosen last, else the browser's.
const lang = new URLSearchParams(location.search).get("lang") ?? undefined;
const platform = await boot({
  base,
  ...(lang ? { locale: lang } : {}),
  defaultLocale: navigator.language,
  ...(launch.bindings ? { bindings: launch.bindings } : {}),
  ...(launch.fragments === "none"
    ? {}
    : {
        servers: {
          base: base.href,
          // A fragment with a server aspect, while the kernel has it installed.
          available: (id: string) =>
            bootKernel?.slots.getSnapshot(installedFragmentsSlot).get(id)?.manifest.aspects
              .server !== undefined,
          ready,
          fetch: (request: Request) => fetch(request),
          ...(launch.fragments === "browser"
            ? {
                connect: (url: string, protocols?: string | string[]) => {
                  const pool = window.fragmentServers;
                  if (!pool) throw new Error("the server halves have not started");
                  return pool.socket(url, protocols);
                },
              }
            : {}),
        },
        ...(launch.fragments === "browser"
          ? {
              started: (
                k: Kernel,
                system: { readonly secrets: FragmentSecrets; readonly profile: ProfileStore },
              ) => {
                bootKernel = k;
                kernelKnown({ kernel: k, secrets: system.secrets, profile: system.profile });
                ready().catch(() => {});
              },
              serverHalf: (id: string) =>
                within(
                  SERVER_HALF_TIMEOUT,
                  ready().then(() => window.fragmentServers?.ensure(id)),
                  `${id}: its server half did not start within ${SERVER_HALF_TIMEOUT / 1000} s`,
                ),
            }
          : {
              // Each fragment's secrets, sent from this tab's vault to the server (#103, #111).
              started: (k: Kernel, system: { readonly secrets: FragmentSecrets }) => {
                bootKernel = k;
                if (launch.secrets) sendServerSecrets(system.secrets, { base, local: () => true });
              },
            }),
      }),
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
