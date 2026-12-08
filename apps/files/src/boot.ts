// The files app's boot: the kernel with its core fragments (system.profile, the user's profile in
// localStorage, with its vault; system.commands, its bus gated by system.security; system.security,
// attended; system.fragments, the fragment manager; system.workbench; system.a2ui, where the
// explorer and the file properties are surfaces; system.appearance; system.host; system.l10n;
// system.settings, where the files fragment's page shows), the client API installed (with
// `points`, so the files fragment reads the `editors` and `file-types` its own aspect opens), and
// the app's fragments (application.json's baseline on a fresh profile, the profile's records
// afterwards) installed, enabled and activated. A fragment's server half (the S3 fragment's) runs
// where the launch configuration runs them (`servers`, as apps/notes does: CellB in this origin
// under `browser`), its own secrets from the vault as env bindings; no system.tasks, no agents.
// React-free; main.tsx renders the result. apps/assistant's boot (../../assistant/src/boot.ts) is
// the one this trims.
import { type ClientServersHost, installClient } from "@statewalker/client.core";
import {
  type ActivationContext,
  activeFragmentsSlot,
  createKernel,
  enabledFragmentsSlot,
  type FragmentFiles,
  type FragmentRecord,
  fragmentRecordKey,
  type InstalledFragment,
  installedFragmentsSlot,
  isSystemId,
  type Kernel,
  parseJsonc,
  resolvedFragmentsSlot,
} from "@statewalker/kernel.core";
import { createBrowserHostServices } from "@statewalker/platform.browser";
import { Slots } from "@statewalker/shared-slots";
import {
  type A2ui,
  createSystemA2ui,
  installA2ui,
  SYSTEM_A2UI_ID,
  systemA2uiArchive,
} from "@statewalker/system.a2ui";
import {
  type Appearance,
  type BrandData,
  createSystemAppearance,
  SYSTEM_APPEARANCE_ID,
  systemAppearanceArchive,
} from "@statewalker/system.appearance";
import {
  type CommandBus,
  createSystemCommands,
  SYSTEM_COMMANDS_ID,
  systemCommandsArchive,
} from "@statewalker/system.commands";
import {
  createFragmentManager,
  FRAGMENTS_VIEW,
  type FragmentCatalog,
  type FragmentManager,
  SYSTEM_FRAGMENTS_ID,
  systemFragmentsArchive,
} from "@statewalker/system.fragments";
import {
  createSystemHost,
  SYSTEM_HOST_ID,
  type SystemHost,
  systemHostArchive,
} from "@statewalker/system.host";
import {
  createSystemL10n,
  type L10n,
  SYSTEM_L10N_ID,
  systemL10nArchive,
} from "@statewalker/system.l10n";
import {
  createIndexedDbKeyStore,
  createSystemProfile,
  createWebAuthnPasskeys,
  type FragmentSecrets,
  type ProfileStore,
  SYSTEM_PROFILE_ID,
  systemProfileArchive,
  type Vault,
} from "@statewalker/system.profile";
import {
  createSystemSecurity,
  SYSTEM_SECURITY_ID,
  type SystemSecurity,
  systemSecurityArchive,
} from "@statewalker/system.security";
import {
  createSystemSettings,
  type Settings,
  SYSTEM_SETTINGS_ID,
  systemSettingsArchive,
} from "@statewalker/system.settings";
import {
  createSystemWorkbench,
  deviceModeOf,
  type LayoutContribution,
  SYSTEM_WORKBENCH_ID,
  systemWorkbenchArchive,
  type Workbench,
} from "@statewalker/system.workbench";
import { type AppPoints, createAppPoints } from "../../notes/src/app-points.js";
import application from "../application.json" with { type: "json" };
import platform from "../platform.json" with { type: "json" };

/** What the shell runs: also `window.platform`, for tests and the console. */
export interface Platform {
  readonly kernel: Kernel;
  readonly commands: CommandBus;
  readonly workbench: Workbench;
  readonly a2ui: A2ui;
  readonly profile: ProfileStore;
  /** The secrets vault (system.profile): fragments' secrets, given to their server halves. */
  readonly vault: Vault;
  readonly appearance: Appearance;
  readonly l10n: L10n;
  readonly security: SystemSecurity;
  /** system.settings: the files fragment's page (hidden files, folders first, ...). */
  readonly settings: Settings;
  /** system.fragments: the app's fragments, installed with the user's consent. */
  readonly fragments: FragmentManager;
  readonly application: ApplicationDefinition;
  readonly firstRun: boolean;
  readonly slots: {
    readonly installed: typeof installedFragmentsSlot;
    readonly enabled: typeof enabledFragmentsSlot;
    readonly active: ReturnType<typeof activeFragmentsSlot>;
  };
  readonly host: Pick<SystemHost, "services" | "provider">;
}

/** An application: its brand, its baseline fragments and its default layout (views per zone). */
export interface ApplicationDefinition {
  readonly id: string;
  readonly brand: BrandData;
  readonly baseline: readonly string[];
  readonly layout: LayoutContribution;
}

declare global {
  interface Window {
    platform: Platform;
  }
}

export interface BootOptions {
  /** Where the app's fragment archives are served: `<base>archives/<id>/...`. */
  readonly base: URL;
  /** The interface language asked for (`?lang=`): over the one the user chose last. */
  readonly locale?: string;
  /** The language when none is asked for or remembered: the browser's. */
  readonly defaultLocale?: string;
  readonly bindings?: readonly string[];
  /**
   * The fragments' server halves, as the launch configuration runs them (statewalker-root#436):
   * the client API's `servers`. None: no server halves.
   */
  readonly servers?: ClientServersHost;
  /**
   * Settles once fragment `id`'s server half runs, rejecting with why it cannot. A fragment with
   * a server half is activated without waiting for it (unlike apps/notes, whose client halves
   * call theirs while activating): this app's (the S3 fragment's) reports a storage unavailable
   * until its server half answers, and a page whose ServiceWorkers are blocked still boots. A
   * failure is logged. None: nothing is started for it.
   */
  readonly serverHalf?: (id: string) => Promise<void>;
  /**
   * Called once the kernel has installed the app's fragments, before their client aspects are
   * activated: what runs the server halves starts here. Their client halves do not wait for it.
   */
  readonly started?: (
    kernel: Kernel,
    system: { readonly secrets: FragmentSecrets; readonly profile: ProfileStore },
  ) => void;
}

/**
 * What the host gives a fragment's client module through its `bindHost` export (the demo host's
 * wiring, as the core fragments get their modules bound to the system): the fragment's own
 * secrets scope, write-only. It sets, clears and lists the names of that fragment's secrets (its
 * declared names and secret families) and tells the vault's state; it never reads a value, which
 * only the host does, for the fragment's server half (statewalker-root#265).
 */
export interface FragmentHostBinding {
  readonly secrets: {
    put(name: string, value: string): Promise<void>;
    delete(name: string): Promise<void>;
    names(): Promise<string[]>;
    state(): { readonly status: string };
    observe(listener: () => void): () => void;
  };
}

/** Fragment `id`'s own write-only secrets scope, from system.profile's secrets. */
export function ownSecretScope(
  secrets: FragmentSecrets,
  id: string,
): FragmentHostBinding["secrets"] {
  const scope = secrets.of(id);
  return {
    put: (name, value) => scope.put(name, value),
    delete: (name) => scope.delete(name),
    names: () => scope.names(),
    state: () => ({ status: secrets.state().status }),
    observe: (listener) => secrets.observe(() => listener()),
  };
}

/** Where the profile remembers the interface language the user chose last. */
export const LOCALE_KEY = "l10n/locale";

/** `load` run once, its promise shared. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () => {
    loaded ??= load();
    return loaded;
  };
}

function aspectUrl(base: URL, fragment: InstalledFragment): URL {
  const dir = fragment.manifest.aspects.client?.dir ?? "client";
  return new URL(`archives/${fragment.id}/${dir}/`, base);
}

async function text(url: URL): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.text();
}

/** A fragment's root files, as the kernel installs them: `fragment.jsonc` and its aspect files. */
async function fetchArchive(base: URL, id: string): Promise<FragmentFiles> {
  const root = new URL(`archives/${id}/`, base);
  const manifest = await text(new URL("fragment.jsonc", root));
  const aspects = Object.keys(
    (parseJsonc(manifest).value as { aspects?: Record<string, unknown> })?.aspects ?? {},
  );
  const files: Record<string, string> = { "fragment.jsonc": manifest };
  for (const aspect of aspects) {
    const name = aspect === "server" ? "wrangler.jsonc" : `fragment.${aspect}.jsonc`;
    files[name] = await text(new URL(name, root));
  }
  return files;
}

/**
 * An app fragment's client half: its prebuilt stylesheet, linked while the aspect is active, and
 * the points it opens, for its code (the client API's `points`: the files fragment's `editors`).
 */
async function activateClient(
  base: URL,
  fragment: InstalledFragment,
  context: ActivationContext,
  appPoints: AppPoints,
  serverHalf?: (id: string) => Promise<void>,
): Promise<() => void> {
  // Its server half is started, not waited for (BootOptions.serverHalf).
  if (fragment.manifest.aspects.server && serverHalf)
    serverHalf(fragment.id).catch((error: unknown) => {
      console.warn(`[fragments] ${fragment.id}: its server half did not start:`, error);
    });
  const release = appPoints.attach(fragment.id, context.extensions);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("index.css", aspectUrl(base, fragment)).href;
  link.dataset.fragment = fragment.id;
  await new Promise<void>((done) => {
    link.onload = () => done();
    link.onerror = () => {
      link.remove();
      done();
    };
    document.head.append(link);
  });
  return () => {
    link.remove();
    release();
  };
}

/** Activate the client aspect of every fragment that resolves after boot (installed, enabled). */
function activateWhenResolved(kernel: Kernel): () => void {
  let known = new Set(kernel.slots.getSnapshot(resolvedFragmentsSlot).keys());
  return kernel.slots.observe(resolvedFragmentsSlot, (resolved) => {
    const fresh = [...resolved.values()].filter((f) => !known.has(f.id));
    known = new Set(resolved.keys());
    for (const fragment of fresh) {
      if (!fragment.manifest.aspects.client) continue;
      kernel.activate("client", fragment.id).catch((error: unknown) => {
        console.warn(`[shell] ${fragment.id} not activated:`, error);
      });
    }
  });
}

/** The app's installable archives: `archives/index.json`, each fetched as the boot fetches it. */
function archiveCatalog(base: URL): FragmentCatalog {
  return {
    async list() {
      const response = await fetch(new URL("archives/index.json", base));
      if (!response.ok) return [];
      return ((await response.json()) as { fragments?: string[] }).fragments ?? [];
    },
    async load(id) {
      try {
        return {
          files: await fetchArchive(base, id),
          source: new URL(`archives/${id}/`, base).href,
        };
      } catch {
        return undefined;
      }
    },
  };
}

/**
 * Install the application's fragments: the baseline on a fresh profile, else what the profile
 * records (enabled as recorded) and any baseline fragment it lacks. A baseline fragment whose
 * archive is missing is left out with a warning (an editor missing leaves the explorer working).
 * Returns whether this was the first run.
 */
async function installFragments(
  kernel: Kernel,
  profile: ProfileStore,
  base: URL,
  definition: ApplicationDefinition,
): Promise<boolean> {
  const key = `applications/${definition.id}`;
  const firstRun = (await profile.get(key)) === undefined;
  const recorded = firstRun
    ? []
    : profile
        .keys()
        .filter((k) => k.startsWith(fragmentRecordKey("")))
        .map((k) => k.slice(fragmentRecordKey("").length))
        .filter((id) => !isSystemId(id));
  const ids = [...new Set([...recorded, ...definition.baseline])];
  const records = new Map<string, FragmentRecord | undefined>();
  for (const id of ids) {
    records.set(id, (await profile.get(fragmentRecordKey(id))) as FragmentRecord | undefined);
  }
  const fetched = await Promise.allSettled(ids.map((id) => fetchArchive(base, id)));
  const archives: FragmentFiles[] = [];
  for (const [i, result] of fetched.entries()) {
    const id = ids[i] as string;
    if (result.status === "fulfilled") archives.push(result.value);
    else if (definition.baseline.includes(id))
      console.warn(`[shell] the baseline fragment ${id} is not served:`, result.reason);
    else await profile.delete(fragmentRecordKey(id));
  }
  for (const fragment of await kernel.install(archives)) {
    if (records.get(fragment.id)?.enabled !== false) await kernel.enable(fragment.id);
  }
  if (firstRun) await profile.set(key, { baseline: definition.baseline });
  return firstRun;
}

export async function boot({
  base,
  locale,
  defaultLocale,
  bindings,
  servers,
  serverHalf,
  started,
}: BootOptions): Promise<Platform> {
  const definition: ApplicationDefinition = application as ApplicationDefinition;
  const system = createSystemProfile({
    storage: localStorage,
    prefix: `${definition.id}:`,
    vault: {
      keys: createIndexedDbKeyStore(`${definition.id}:vault`),
      authenticator: createWebAuthnPasskeys({ rpName: definition.brand.name }),
      passkeyName: `${definition.brand.name} vault`,
    },
  });
  await system.vault.load();
  const profile = system.store;
  const appearance = createSystemAppearance({ brand: definition.brand });
  const slots = new Slots();
  const security = createSystemSecurity({ slots, attended: true });
  const commands = createSystemCommands({ gate: security.gate });
  const remembered = profile.get(LOCALE_KEY);
  const interfaceLocale =
    locale ?? (typeof remembered === "string" ? remembered : undefined) ?? defaultLocale;
  const l10n = createSystemL10n({ ...(interfaceLocale ? { locale: interfaceLocale } : {}) });
  // A language switched in the chrome (the status bar, View > Display Language…, the settings'
  // Language category) is remembered for the next start.
  let lastLocale = l10n.l10n.locale();
  l10n.l10n.observe((state) => {
    if (state.locale === lastLocale) return;
    lastLocale = state.locale;
    profile.set(LOCALE_KEY, state.locale);
  });
  const workbench = createSystemWorkbench({
    commands: commands.bus,
    l10n: l10n.l10n,
    mode: deviceModeOf(window.innerWidth),
    profile,
    layouts: [definition.layout],
  });
  // The user's surfaces (the explorer, the file properties) run their events with no policy.
  const a2ui = createSystemA2ui({ commands: commands.bus });
  const host = createSystemHost({ defaults: createBrowserHostServices() });
  const settings = createSystemSettings({
    profile,
    l10n: l10n.l10n,
    secrets: system.secrets,
    workbench: workbench.workbench,
  });
  let fragments: FragmentManager | undefined;
  const coreModules: Record<string, () => Promise<Record<string, unknown>>> = {
    [SYSTEM_WORKBENCH_ID]: once(async () => ({
      ...workbench.module,
      ...(await import("@statewalker/system.workbench/client")).workbenchSettingsModule(
        workbench.workbench,
      ),
    })),
    [SYSTEM_APPEARANCE_ID]: once(async () =>
      (await import("@statewalker/system.appearance/client")).appearanceSettingsModule(
        appearance.appearance,
      ),
    ),
    [SYSTEM_L10N_ID]: once(async () =>
      (await import("@statewalker/system.l10n/client")).l10nSettingsModule(l10n.l10n),
    ),
    [SYSTEM_FRAGMENTS_ID]: once(async () => {
      const client = await import("@statewalker/system.fragments/client");
      return client.fragmentsModule(fragments as FragmentManager, {
        open: () => workbench.workbench.open(FRAGMENTS_VIEW),
      });
    }),
    [SYSTEM_PROFILE_ID]: once(async () => {
      const client = await import("@statewalker/system.profile/client");
      return client.vaultModule(system.vault);
    }),
    [SYSTEM_SETTINGS_ID]: once(async () => {
      const client = await import("@statewalker/system.settings/client");
      return client.settingsModule(settings.settings);
    }),
  };
  const appPoints = createAppPoints();
  /** The fragment modules whose `bindHost` the host called. */
  const boundModules = new Set<string>();
  const kernel = createKernel({
    platform: { version: platform.version, bindings: [...(bindings ?? [])] },
    slots,
    core: [
      systemProfileArchive,
      systemCommandsArchive,
      systemSecurityArchive,
      systemFragmentsArchive,
      systemWorkbenchArchive,
      systemA2uiArchive,
      systemAppearanceArchive,
      systemHostArchive,
      systemL10nArchive,
      systemSettingsArchive,
    ],
    profile,
    baseline: definition.baseline,
    onError: (id, aspect, error) => console.error(`[kernel] ${id} (${aspect}):`, error),
    removeData: async (fragment) => {
      settings.removeData(fragment.id);
      await system.secrets.removeData(fragment.id);
    },
    resolvers: {
      module: async (ref, { contributor }) => {
        const core = coreModules[contributor.id];
        if (core) return (await core())[ref.export ?? "default"];
        const folder = aspectUrl(base, contributor).href;
        const url = new URL(ref.module, folder).href;
        if (!url.startsWith(folder) || !url.startsWith(new URL("archives/", base).href))
          throw new Error(
            `${contributor.id}: "${ref.module}" is not a module of its client folder`,
          );
        const module = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
        // A module asking for its host binding (`bindHost`) gets its own fragment's, once.
        const bind = module.bindHost;
        if (typeof bind === "function" && !boundModules.has(url)) {
          boundModules.add(url);
          const binding: FragmentHostBinding = {
            secrets: ownSecretScope(system.secrets, contributor.id),
          };
          await bind(binding);
        }
        return module[ref.export ?? "default"];
      },
      command: (ref) => (input: unknown) => commands.bus.call(ref.command, input),
    },
    activators: {
      client: (fragment, context) => {
        if (fragment.id === SYSTEM_PROFILE_ID) return system.activate(context);
        if (fragment.id === SYSTEM_COMMANDS_ID) return commands.activate(context);
        if (fragment.id === SYSTEM_SECURITY_ID) return security.activate(context);
        if (fragment.id === SYSTEM_WORKBENCH_ID) return workbench.activate(context);
        if (fragment.id === SYSTEM_A2UI_ID) return a2ui.activate(context);
        if (fragment.id === SYSTEM_APPEARANCE_ID) return appearance.activate(context);
        if (fragment.id === SYSTEM_HOST_ID) return host.activate(context);
        if (fragment.id === SYSTEM_L10N_ID) return l10n.activate(context);
        if (fragment.id === SYSTEM_SETTINGS_ID) return settings.activate(context);
        return activateClient(base, fragment, context, appPoints, serverHalf);
      },
    },
  });
  installClient({
    commands: commands.bus,
    dialogs: workbench.workbench.dialogs,
    notifications: workbench.workbench.notifications,
    host: host.services,
    l10n: l10n.l10n,
    settings: settings.settings,
    points: appPoints.points,
    ...(servers ? { servers } : {}),
  });
  fragments = createFragmentManager({
    kernel,
    platform: { version: platform.version, bindings: [...(bindings ?? [])] },
    catalog: archiveCatalog(base),
  });
  installA2ui(a2ui.a2ui);
  await kernel.start();

  const firstRun = await installFragments(kernel, profile, base, definition);
  started?.(kernel, { secrets: system.secrets, profile });
  await kernel.activate("client");
  activateWhenResolved(kernel);
  return {
    kernel,
    commands: commands.bus,
    workbench: workbench.workbench,
    a2ui: a2ui.a2ui,
    profile,
    vault: system.vault,
    appearance: appearance.appearance,
    l10n: l10n.l10n,
    security,
    settings: settings.settings,
    fragments,
    application: definition,
    firstRun,
    slots: {
      installed: installedFragmentsSlot,
      enabled: enabledFragmentsSlot,
      active: activeFragmentsSlot("client"),
    },
    host: { services: host.services, provider: host.provider },
  };
}
