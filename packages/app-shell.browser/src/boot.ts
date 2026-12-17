// An application's boot (statewalker/statewalker-root#623, moved from apps/notes): the kernel with
// its core fragments (system.profile, the user's profile in localStorage; system.commands, gated by
// system.security (peers' and agents' capabilities); system.security; system.agents, agent
// sessions the user may turn off, the app working the same without them (or none: `agents:
// false`); system.workbench, its chrome running commands on system.commands' bus and keeping its
// layouts per device mode in the profile; system.a2ui; system.appearance; system.host with the
// browser's host services as defaults; system.settings, every fragment's settings in one view, the
// values in the profile; system.fragments, the fragment manager; system.tasks where server halves
// run), the client API (commands, dialogs, notifications, host services, settings, agents, points)
// and the A2UI model installed, the vault (system.profile: secrets encrypted in the profile, a
// remembered key in IndexedDB, passkeys through WebAuthn PRF) loaded, and the app's fragments
// fetched, installed, enabled and activated. The application definition (the app's
// application.json) gives system.appearance its brand and the kernel its baseline fragments:
// installed on a fresh profile, restored from the profile afterwards; its default layout is the
// workbench's default layout for every device mode. React-free; the app's main.tsx renders the
// result. What differs between apps is an option of `boot`, not a copy of it.
import { type ClientServersHost, installClient } from "@statewalker/client.core";
import {
  type ActivationContext,
  type ArchiveStore,
  activeFragmentsSlot,
  type BaselineEntry,
  baselineId,
  type ClassMigration,
  createKernel,
  createProfileArchiveStore,
  enabledFragmentsSlot,
  type FragmentFiles,
  FragmentLifecycleError,
  type FragmentRecord,
  fragmentRecordKey,
  type InstalledFragment,
  installedFragmentsSlot,
  isSystemId,
  type Kernel,
  parseJsonc,
  resolvedFragmentsSlot,
} from "@statewalker/kernel-legacy.core";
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
  type AgentModel,
  type Agents,
  createSystemAgents,
  SYSTEM_AGENTS_ID,
  systemAgentsArchive,
} from "@statewalker/system.agents";
import {
  type Appearance,
  type BrandData,
  createSystemAppearance,
  SYSTEM_APPEARANCE_ID,
  systemAppearanceArchive,
} from "@statewalker/system.appearance";
import {
  type CommandBus,
  type CommandEndpoints,
  createCommandEndpoints,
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
  type UpgradeTarget,
} from "@statewalker/system.fragments";
import {
  createSystemHost,
  SYSTEM_HOST_ID,
  type SystemHost,
  systemHostArchive,
} from "@statewalker/system.host";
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
  createSystemTasks,
  type QueueOperation,
  type QueueStore,
  queueErrorFromData,
  remoteQueueStore,
  SYSTEM_TASKS_ID,
  type SystemTasks,
  systemTasksArchive,
} from "@statewalker/system.tasks";
import {
  createSystemL10n,
  type L10n,
  SYSTEM_L10N_ID,
  systemL10nArchive,
} from "@statewalker/system-legacy.l10n";
import {
  createSystemWorkbench,
  deviceModeOf,
  type LayoutContribution,
  SYSTEM_WORKBENCH_ID,
  systemWorkbenchArchive,
  type Workbench,
} from "@statewalker/system-legacy.workbench";
import { type AppPoints, createAppPoints } from "./app-points.js";
import { type ArchiveRoots, archiveRoots, reinstallFromProfile } from "./archive-choice.js";

export {
  type ArchiveRoots,
  archiveRoots,
  type CatalogEntry,
  type CatalogIndex,
  catalogRoots,
} from "./archive-choice.js";

import { FRAGMENT_ARCHIVE_TOPIC, type TabSignals } from "./tab-signals.js";

/** What the shell runs: also `window.platform`, for tests and the console. */
export interface Platform {
  readonly kernel: Kernel;
  readonly commands: CommandBus;
  readonly workbench: Workbench;
  readonly a2ui: A2ui;
  /** The user's profile on this device (system.profile): kernel records, layouts per mode. */
  readonly profile: ProfileStore;
  /**
   * The secrets vault (system.profile): its state is public, its secrets need an unlock. On
   * `window.platform` like the rest, for tests and the console: page code has the origin's
   * authority anyway (statewalker-root ADR 2026-11-19-code-kinds-and-trust).
   */
  readonly vault: Vault;
  /**
   * The fragments' secrets (system.profile, statewalker-root#265): declared on the `secrets` point,
   * entered in the settings view, given to each server half as its env bindings.
   */
  readonly secrets: FragmentSecrets;
  readonly appearance: Appearance;
  /** system.settings: every enabled fragment's settings page, the values in the profile. */
  readonly settings: Settings;
  /** The interface language and every fragment's texts in it (system.l10n). */
  readonly l10n: L10n;
  /** system.fragments: the app's fragments installed with the user's consent, and their lifecycle. */
  readonly fragments: FragmentManager;
  /**
   * system.agents, the one core fragment the user may turn off (in the Fragments view): the app
   * works the same without it (statewalker-root#271). None when the app boots without agents.
   */
  readonly agents?: Agents;
  /** system.tasks, where server halves run: `rehome()` once a fragment's route changes. */
  readonly tasks?: SystemTasks;
  /** The application definition this shell runs (application.json). */
  readonly application: ApplicationDefinition;
  /** Whether this run started from a fresh profile (and installed the baseline). */
  readonly firstRun: boolean;
  /**
   * system.security: the capabilities of principals other than the user (peers, agents), the
   * user's Allow/Ask/Block policy and the approvals waiting; the gate of the bus. Its key lives in
   * this page only, for now.
   */
  readonly security: SystemSecurity;
  /**
   * The HTTP and MCP endpoints of the bus (statewalker-root#260): the index, `http`-exposed
   * commands and MCP, as the host relays them to this page (endpoints.ts).
   */
  readonly endpoints: CommandEndpoints;
  /** The kernel's lifecycle slots, for tests and the console. */
  readonly slots: {
    readonly installed: typeof installedFragmentsSlot;
    readonly enabled: typeof enabledFragmentsSlot;
    /** The fragments whose client aspect is active. */
    readonly active: ReturnType<typeof activeFragmentsSlot>;
  };
  /** system.host: the host services in effect (`services`), and who provides each. */
  readonly host: Pick<SystemHost, "services" | "provider">;
}

/**
 * An application: its brand (as system.appearance's `branding` point takes it), its baseline
 * fragments (installed on first run; disableable, not removable) and its default layout: the views
 * it opens in the centre (`open`), or the views of each zone (a workbench layout contribution).
 * A baseline entry is a fragment id (the catalog's own archive of it, whatever its version) or
 * `{ id, range }` (the highest version of the catalog inside the semver range,
 * statewalker/statewalker-root#628).
 */
export interface ApplicationDefinition {
  readonly id: string;
  readonly brand: BrandData;
  readonly baseline: readonly BaselineEntry[];
  readonly layout: { readonly open: readonly string[] } | LayoutContribution;
}

/** The platform an app's shell implements (its platform.json): fragments' `engines.platform`. */
export interface PlatformDefinition {
  readonly version: string;
}

/**
 * What the host gives a fragment's client module through its `bindHost` export (the host's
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

/** Where the profile remembers the interface language the user chose last (`rememberLocale`). */
export const LOCALE_KEY = "l10n/locale";

/** system.agents as an app boots it. */
export interface AgentsOptions {
  /**
   * The model of the sessions, given the fragments' secrets (apps/assistant: the model proxy once
   * the provider's key is in the vault, else the fake one). None: system.agents' default.
   */
  readonly model?: (system: { readonly secrets: FragmentSecrets }) => AgentModel;
  /** Whether ask-user's questions are placed as system.a2ui surfaces (the agent's). */
  readonly surfaces?: boolean;
}

/** What the profile records of the application: its first run happened. */
export interface ApplicationRecord {
  readonly baseline: readonly BaselineEntry[];
}

/** The profile key of the application's record: `applications/<id>`. */
export const applicationRecordKey = (id: string) => `applications/${id}`;

declare global {
  interface Window {
    platform: Platform;
  }
}

export interface BootOptions {
  /** The application definition this shell runs (the app's application.json). */
  readonly application: ApplicationDefinition;
  /** The platform version this shell implements (the app's platform.json). */
  readonly platform: PlatformDefinition;
  /**
   * Where the app's fragment archives are served: `<base>archives/<id>/...`. (`<base>fragments/<id>/`
   * is the fragments' server halves, statewalker/statewalker-root#259.)
   */
  readonly base: URL;
  /**
   * The interface language at start (`navigator.language`, or a `?lang=` asked for): over the one
   * remembered (`rememberLocale`); system.l10n's default otherwise.
   */
  readonly locale?: string;
  /** The language when none is asked for or remembered (the browser's). */
  readonly defaultLocale?: string;
  /**
   * Whether the language the user switches to is remembered in the profile (`l10n/locale`) for the
   * next start. Default false.
   */
  readonly rememberLocale?: boolean;
  /**
   * Whether the user is here to answer system.security's approvals: an Ask then waits for the
   * answer instead of being refused. Default true.
   */
  readonly attended?: boolean;
  /** system.agents' sessions, or `false` for none (the core fragment is then not installed). */
  readonly agents?: AgentsOptions | false;
  /**
   * Whether system.tasks runs where the server halves run (its queue in its fragment DO). Default
   * true; it never runs without server halves.
   */
  readonly tasks?: boolean;
  /**
   * Whether a fragment with a server half is activated only once that half runs (`serverHalf`).
   * Default true. False: the server half is started, not waited for, and a failure logged (a
   * fragment that reports its server half unavailable itself, and a page whose ServiceWorkers are
   * blocked still boots).
   */
  readonly awaitServerHalf?: boolean;
  /**
   * Whether a baseline fragment that cannot be fetched stops the boot. Default true. False: it is
   * left out with a warning (one editor missing leaves the rest working).
   */
  readonly requireBaseline?: boolean;
  /** The user's profile; localStorage under `<application id>:` by default. */
  readonly profile?: ProfileStore;
  /**
   * Runs once the profile and the vault are loaded, before anything reads them (the kernel's
   * records, settings, layouts, secrets): the app's own migrations of stored data, such as
   * renamed fragment ids (statewalker-root#625). A rejection stops the boot.
   */
  readonly migrate?: (stores: {
    readonly profile: ProfileStore;
    readonly vault: Vault;
  }) => Promise<void> | void;
  /**
   * The fragments' server halves, as the launch configuration runs them (statewalker-root#436):
   * the client API's `servers`. None: no server halves, the client halves keep their own state.
   */
  readonly servers?: ClientServersHost;
  /**
   * "Remove with data" for a fragment's server half: its DO storage deleted where the launch
   * configuration runs it. None: server halves keep their data (a server host's own concern).
   */
  readonly removeServerData?: (id: string) => Promise<void>;
  /**
   * Settles once fragment `id`'s server half runs, rejecting with why it cannot: a fragment with
   * a server half is activated only then. None: its client half does not wait.
   */
  readonly serverHalf?: (id: string) => Promise<void>;
  /**
   * Called once the kernel has installed the app's fragments, before their client aspects are
   * activated: what runs the server halves starts here (their activations wait for it).
   */
  readonly started?: (
    kernel: Kernel,
    system: { readonly secrets: FragmentSecrets; readonly profile: ProfileStore },
  ) => void;
  /**
   * The base URL of a fragment's home when the route table places it on another host
   * (statewalker-root#410): system.tasks publishes its tasks, and serves its commands, in the queue
   * there. Undefined: this host. Asked at each publish; `platform.tasks.rehome()` after a change.
   */
  readonly taskHome?: (fragment: string) => string | undefined;
  /**
   * The bindings the host offers its fragments (launch.json's `bindings`: a Node host's
   * `host-jobs`, statewalker-root#411). A fragment requiring another is refused, naming it.
   */
  readonly bindings?: readonly string[];
  /**
   * Why this host cannot upgrade or roll back `fragment` (statewalker/statewalker-root#262): one
   * that cannot run another version of its server half. Undefined: it can.
   */
  readonly upgradeRefusal?: (
    fragment: InstalledFragment,
    target?: UpgradeTarget,
  ) => string | undefined;
  /**
   * One migration of an upgrade of a fragment with a server half (statewalker-root#262), its new
   * archive swapped in: the server half made to run that archive where the launch configuration runs
   * it, which applies the tag's Durable Object class changes there, once, recording it with the
   * data. Rejects when the tag did not apply: the kernel then records the migration as failed.
   * None: such an upgrade is refused (the kernel runs no migration without a host to run it).
   */
  readonly migrateServerHalf?: (
    fragment: InstalledFragment,
    migration: ClassMigration,
  ) => Promise<void>;
  /**
   * The signals between the app's open tabs (statewalker/statewalker-platform#131): this tab
   * announces each upgrade or rollback it makes, once settled, and follows those of the others
   * (`kernel.follow`), so every tab runs the archive the profile records without a reload. None:
   * other tabs keep their version until reloaded.
   */
  readonly tabs?: TabSignals;
}

/** How long a tab keeps trying to follow while its kernel is busy in an activator. */
const FOLLOW_RETRY_MS = 30_000;

/**
 * Follow another tab's upgrade or rollback of `id`: the kernel brought to the archive the profile
 * records. The kernel refuses operations while one of its activators runs (one waiting for a server
 * half, say): the follow is tried again until it is idle. A fragment whose new archive does not
 * activate is left failed with the reason, as after an upgrade in this tab.
 */
async function followRecord(kernel: Kernel, id: string): Promise<void> {
  const until = Date.now() + FOLLOW_RETRY_MS;
  for (;;) {
    try {
      await kernel.follow(id);
      return;
    } catch (error) {
      const busy =
        error instanceof FragmentLifecycleError && /while an activator/.test(error.message);
      if (!busy || Date.now() > until) throw error;
      await new Promise((done) => setTimeout(done, 100));
    }
  }
}

/** `load` run once, its promise shared. */
function once<T>(load: () => Promise<T>): () => Promise<T> {
  let loaded: Promise<T> | undefined;
  return () => {
    loaded ??= load();
    return loaded;
  };
}

/** The folder of a fragment's aspect, relative to the page: its version's archive's. */
async function aspectUrl(
  roots: ArchiveRoots,
  fragment: InstalledFragment,
  aspect: "client",
): Promise<URL> {
  const dir = fragment.manifest.aspects[aspect]?.dir ?? aspect;
  return new URL(`${dir}/`, await roots.rootOf(fragment.id, fragment.manifest.version));
}

async function text(url: URL): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
  return response.text();
}

/** A fragment's root files, as the kernel installs them: `fragment.jsonc` and its aspect files. */
async function fetchArchive(root: URL): Promise<FragmentFiles> {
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
 * The client half of an app fragment: its prebuilt stylesheet (`<client dir>/index.css`) is
 * linked while the aspect is active, and the points it opens reach its code (the client API's
 * `points`). Its code loads lazily, through its extensions' references. A fragment with a server
 * half is active once that half runs (`serverHalf`): one that cannot load fails the activation,
 * with its reason, and a retry tries again.
 */
async function activateClient(
  roots: ArchiveRoots,
  fragment: InstalledFragment,
  context: ActivationContext,
  appPoints: AppPoints,
  serverHalf?: (id: string) => Promise<void>,
  awaitServerHalf = true,
): Promise<() => void> {
  if (fragment.manifest.aspects.server && serverHalf) {
    if (awaitServerHalf) await serverHalf(fragment.id);
    // Started, not waited for (BootOptions.awaitServerHalf).
    else
      serverHalf(fragment.id).catch((error: unknown) => {
        console.warn(`[fragments] ${fragment.id}: its server half did not start:`, error);
      });
  }
  const release = appPoints.attach(fragment.id, context.extensions);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = new URL("index.css", await aspectUrl(roots, fragment, "client")).href;
  link.dataset.fragment = fragment.id;
  await new Promise<void>((done) => {
    link.onload = () => done();
    link.onerror = () => {
      link.remove(); // a fragment without CSS
      done();
    };
    document.head.append(link);
  });
  return () => {
    link.remove();
    release();
  };
}

/**
 * Activate the client aspect of every fragment that resolves after boot: one enabled again after
 * a disable, or installed and enabled later. Its extensions come back on resolve; activation links
 * its stylesheet. Returns the disposer.
 */
function activateWhenResolved(
  kernel: Kernel,
  aspects: readonly ("client" | "agent")[],
): () => void {
  let known = new Set(kernel.slots.getSnapshot(resolvedFragmentsSlot).keys());
  return kernel.slots.observe(resolvedFragmentsSlot, (resolved) => {
    const fresh = [...resolved.values()].filter((f) => !known.has(f.id));
    known = new Set(resolved.keys());
    for (const fragment of fresh) {
      for (const aspect of aspects) {
        if (!fragment.manifest.aspects[aspect]) continue;
        // Queued after the operation that resolved it; a fragment gone by then is refused, harmlessly.
        kernel.activate(aspect, fragment.id).catch((error: unknown) => {
          console.warn(`[shell] ${fragment.id} (${aspect}) not activated:`, error);
        });
      }
    }
  });
}

/**
 * Install the application's fragments. A fresh profile (no application record) gets the
 * baseline, enabled. Otherwise the fragments the profile records are installed again, enabled
 * as recorded, with any baseline fragment it lacks (one an update of the application added);
 * a recorded fragment no longer served is skipped and its record dropped. One recorded at another
 * version than the catalog serves (upgraded or rolled back, statewalker/statewalker-root#262) is
 * installed again from the archive the profile keeps (`archives`). Each fragment's archive is
 * the one the catalog and its baseline entry pick (`installRootOf`): the highest version of the
 * catalog inside an entry's range, the catalog's own for a plain id or a fragment outside the
 * baseline (statewalker/statewalker-root#628).
 * Returns whether this was the first run.
 */
async function installFragments(
  kernel: Kernel,
  profile: ProfileStore,
  roots: ArchiveRoots,
  archives: ArchiveStore,
  definition: ApplicationDefinition,
  requireBaseline = true,
): Promise<boolean> {
  const key = applicationRecordKey(definition.id);
  const firstRun = (await profile.get(key)) === undefined;
  const recorded = firstRun
    ? []
    : profile
        .keys()
        .filter((k) => k.startsWith(fragmentRecordKey("")))
        .map((k) => k.slice(fragmentRecordKey("").length))
        // The core fragments ship with the shell; `start` installed them.
        .filter((id) => !isSystemId(id));
  /** The baseline's entries by id: what each installs (`pickArchive`); a recorded id alone otherwise. */
  const baseline = new Map(definition.baseline.map((entry) => [baselineId(entry), entry]));
  const ids = [...new Set([...recorded, ...baseline.keys()])];
  // The records before the installs rewrite them (installed, not enabled).
  const records = new Map<string, FragmentRecord | undefined>();
  for (const id of ids) {
    records.set(id, (await profile.get(fragmentRecordKey(id))) as FragmentRecord | undefined);
  }
  // A recorded fragment the application no longer serves is skipped and forgotten, so it cannot
  // stop every later boot; only a baseline fragment that cannot be fetched stops this one.
  const fetched = await Promise.allSettled(
    ids.map(async (id) => {
      // The archive the catalog and the baseline pick (statewalker/statewalker-root#628).
      const served = await fetchArchive(await roots.installRootOf(baseline.get(id) ?? id));
      const record = records.get(id);
      const version = (parseJsonc(served["fragment.jsonc"] ?? "").value as { version?: unknown })
        ?.version;
      if (!reinstallFromProfile(record, version, (await roots.index()).upgrades?.[id] ?? []))
        return served;
      return (await archives.get((record as FragmentRecord).archive)) ?? served;
    }),
  );
  const toInstall: FragmentFiles[] = [];
  for (const [i, result] of fetched.entries()) {
    const id = ids[i] as string;
    if (result.status === "fulfilled") {
      // Another tab upgraded or rolled it back while the archives were fetched
      // (statewalker/statewalker-platform#131): the archive its record now names, so this install
      // does not write the older one back over it.
      const now = (await profile.get(fragmentRecordKey(id))) as FragmentRecord | undefined;
      const before = records.get(id);
      const changed =
        now !== undefined && before !== undefined && now.archive !== before.archive
          ? await archives.get(now.archive)
          : undefined;
      if (changed) records.set(id, now);
      toInstall.push(changed ?? result.value);
    } else if (baseline.has(id)) {
      if (requireBaseline) throw result.reason;
      console.warn(`[shell] the baseline fragment ${id} is not served:`, result.reason);
    } else {
      console.warn(`[shell] ${id} is no longer served; its record is dropped:`, result.reason);
      await profile.delete(fragmentRecordKey(id));
    }
  }
  for (const fragment of await kernel.install(toInstall)) {
    if (records.get(fragment.id)?.enabled !== false) await kernel.enable(fragment.id);
  }
  if (firstRun) {
    await profile.set(key, { baseline: definition.baseline } satisfies ApplicationRecord);
  }
  return firstRun;
}

/**
 * The application's default layout as the workbench's (the host's `layouts`, before the `layouts`
 * point's), in every device mode: the views it opens, in the centre, or its views per zone.
 */
export function applicationLayouts(definition: ApplicationDefinition): LayoutContribution[] {
  const { layout } = definition;
  return "open" in layout ? [{ zones: { center: [...layout.open] } }] : [layout];
}

/**
 * system.tasks' queue in its fragment DO, through its server half (`POST fragments/system.tasks/queue`
 * with one operation, `{ value }` or `{ error }` back).
 */
function tasksStore(servers: ClientServersHost, home?: string) {
  const url = new URL(`fragments/${SYSTEM_TASKS_ID}/queue`, home ?? servers.base).href;
  return remoteQueueStore(async (operation: QueueOperation) => {
    await servers.ready();
    let response: Response;
    try {
      response = await servers.fetch(
        new Request(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(operation),
        }),
      );
    } catch (error) {
      // No answer at all: the host is unreachable, and nothing was queued there.
      throw queueErrorFromData({
        error: `system.tasks at ${home ?? "this host"} is unreachable: ${(error as Error)?.message ?? error}`,
        code: "EHOSTUNREACH",
      });
    }
    const body = (await response.json().catch(() => ({}))) as {
      value?: unknown;
      error?: string;
      code?: string;
    };
    if (!response.ok)
      throw queueErrorFromData({
        error: body.error ?? `system.tasks' server half answered ${response.status}`,
        ...(body.code ? { code: body.code } : {}),
      });
    return body.value;
  });
}

/**
 * The app's installable archives: `archives/index.json`, each fetched as the boot fetches it, and
 * the later versions it offers as upgrades.
 */
function archiveCatalog(roots: ArchiveRoots): FragmentCatalog {
  return {
    async list() {
      return (await roots.index()).fragments ?? [];
    },
    async versions(id) {
      return (await roots.index()).upgrades?.[id] ?? [];
    },
    async load(id, version) {
      try {
        if (version !== undefined && !(await roots.index()).upgrades?.[id]?.includes(version)) {
          // The catalog's own archive, when it is that version.
          const files = await fetchArchive(await roots.rootOf(id));
          const own = (parseJsonc(files["fragment.jsonc"] ?? "").value as { version?: unknown })
            ?.version;
          return own === version ? { files, source: (await roots.rootOf(id)).href } : undefined;
        }
        const root = await roots.rootOf(id, version);
        return { files: await fetchArchive(root), source: root.href };
      } catch {
        return undefined;
      }
    },
  };
}

export async function boot({
  application,
  platform,
  base,
  locale,
  defaultLocale,
  rememberLocale = false,
  attended = true,
  agents: agentsOptions = {},
  tasks: withTasks = true,
  awaitServerHalf = true,
  requireBaseline = true,
  profile,
  migrate,
  servers,
  removeServerData,
  serverHalf,
  started,
  taskHome,
  bindings,
  upgradeRefusal,
  migrateServerHalf,
  tabs,
}: BootOptions): Promise<Platform> {
  const definition = application;
  const system = createSystemProfile({
    ...(profile ? {} : { storage: localStorage, prefix: `${definition.id}:` }),
    vault: {
      // A key remembered on this device: non-extractable, in IndexedDB, per application.
      keys: createIndexedDbKeyStore(`${definition.id}:vault`),
      authenticator: createWebAuthnPasskeys({ rpName: definition.brand.name }),
      passkeyName: `${definition.brand.name} vault`,
    },
  });
  // Locked, unlocked by a key remembered on this device, absent, or unreadable (and left alone).
  await system.vault.load();
  const userProfile = profile ?? system.store;
  await migrate?.({ profile: userProfile, vault: system.vault });
  const appearance = createSystemAppearance({ brand: definition.brand });
  // One slot bus for the kernel and system.security, whose approvals system.agents follows.
  const slots = new Slots();
  // Peers and agents call through the gate: their capabilities, the user's policy. Unattended (no
  // one answers approvals), a call the policy asks about is refused; attended, it waits.
  const security = createSystemSecurity({ slots, attended });
  const commands = createSystemCommands({ gate: security.gate });
  // The interface language: the one asked for, else the one chosen last (`rememberLocale`), else
  // the default; switched live by the user.
  const remembered = rememberLocale ? userProfile.get(LOCALE_KEY) : undefined;
  const interfaceLocale =
    locale ?? (typeof remembered === "string" ? remembered : undefined) ?? defaultLocale;
  const l10n = createSystemL10n({ ...(interfaceLocale ? { locale: interfaceLocale } : {}) });
  if (rememberLocale) {
    // A language switched in the chrome (the status bar, View > Display Language…, the settings'
    // Language category) is remembered for the next start.
    let lastLocale = l10n.l10n.locale();
    l10n.l10n.observe((state) => {
      if (state.locale === lastLocale) return;
      lastLocale = state.locale;
      userProfile.set(LOCALE_KEY, state.locale);
    });
  }
  const workbench = createSystemWorkbench({
    commands: commands.bus,
    // Every label of the chrome is read through system.l10n, in the interface language.
    l10n: l10n.l10n,
    // The device mode of the window's width from the start: before React renders, the URL state
    // (bindLayoutToUrl) already edits, and so saves, the current mode's layout.
    mode: deviceModeOf(window.innerWidth),
    profile: userProfile,
    layouts: applicationLayouts(definition),
    // What views tell agents about themselves (system.agents' agent-context), read only when an
    // agent calls system.workbench/get-context.
    ...(agentsOptions
      ? { describe: (view) => agents?.describeView(view) ?? Promise.resolve(undefined) }
      : {}),
  });
  // Agents' surfaces ask before an event runs a command; until system.security answers, nothing
  // is approved (fail-closed).
  const a2ui = createSystemA2ui({ commands: commands.bus });
  // Agent sessions (the fake model by default, or the app's), approvals raised over any view as
  // the workbench's dialog and notification; ask-user's questions as A2UI surfaces when the app
  // shows them. The user may turn it off.
  const agents = agentsOptions
    ? createSystemAgents({
        ...(agentsOptions.model ? { model: agentsOptions.model({ secrets: system.secrets }) } : {}),
        commands: commands.bus,
        security,
        slots,
        dialogs: workbench.workbench.dialogs,
        notifications: workbench.workbench.notifications,
        ...(agentsOptions.surfaces ? { surfaces: a2ui.a2ui } : {}),
        ...(interfaceLocale ? { locale: interfaceLocale } : {}),
      })
    : undefined;
  // The browser's clipboard, file picker and URL hash, until a fragment contributes its own.
  const host = createSystemHost({ defaults: createBrowserHostServices() });
  // Every fragment's settings page, its values in the profile (`settings/<fragment-id>`).
  // Their labels in the interface language, through system.l10n.
  // Each fragment's declared secrets show there too, entered into the vault (statewalker-root#265).
  const settings = createSystemSettings({
    profile: userProfile,
    l10n: l10n.l10n,
    secrets: system.secrets,
    // The settings command opens the view in the workbench (else a dialog).
    workbench: workbench.workbench,
  });
  /** Core fragments' client modules: what their own references (`./index.js`) resolve to. */
  const coreModules: Record<string, () => Promise<Record<string, unknown>>> = {
    // The chrome, and the Keyboard Shortcuts category of the settings (React, loaded with it).
    [SYSTEM_WORKBENCH_ID]: once(async () => {
      const client = await import("@statewalker/system-legacy.workbench/client");
      return { ...workbench.module, ...client.workbenchSettingsModule(workbench.workbench) };
    }),
    // The Appearance and Language categories of the settings.
    [SYSTEM_APPEARANCE_ID]: once(async () => {
      const client = await import("@statewalker/system.appearance/client");
      return client.appearanceSettingsModule(appearance.appearance);
    }),
    [SYSTEM_L10N_ID]: once(async () => {
      const client = await import("@statewalker/system-legacy.l10n/client");
      return client.l10nSettingsModule(l10n.l10n);
    }),
    // The vault view is React: its module loads with the view, bound to the vault.
    [SYSTEM_PROFILE_ID]: once(async () => {
      const client = await import("@statewalker/system.profile/client");
      return client.vaultModule(system.vault);
    }),
    // The settings view is React: its module loads with the view, bound to the model.
    [SYSTEM_SETTINGS_ID]: once(async () => {
      const client = await import("@statewalker/system.settings/client");
      return client.settingsModule(settings.settings);
    }),
    // The manager view is React: its module loads with the view (or an agent's proposal), bound
    // to the manager.
    [SYSTEM_FRAGMENTS_ID]: once(async () => {
      const client = await import("@statewalker/system.fragments/client");
      return client.fragmentsModule(fragments, {
        open: () => workbench.workbench.open(FRAGMENTS_VIEW),
      });
    }),
    // system.agents' commands (ask-user) run in this process.
    ...(agents
      ? { [SYSTEM_AGENTS_ID]: async () => agents.module as unknown as Record<string, unknown> }
      : {}),
  };
  // system.tasks, with its queue in its fragment DO: only where server halves run (with none,
  // tasks would have nowhere to wait, so the platform has no queue).
  let tasks: SystemTasks | undefined;
  /** The points app fragments open, for their client code (the client API's `points`). */
  const appPoints = createAppPoints();
  /** Where each archive is served, by version (statewalker-root#262). */
  const roots = archiveRoots(base);
  // Every archive installed, upgraded to or rolled back to, kept in the profile: the next start
  // installs again the version the profile records, and can still roll it back.
  const archives = createProfileArchiveStore(userProfile);
  /** The fragment modules whose `bindHost` the host called. */
  const boundModules = new Set<string>();
  const kernel = createKernel({
    platform: { version: platform.version, bindings: [...(bindings ?? [])] },
    slots,
    core: [
      systemProfileArchive,
      systemCommandsArchive,
      systemSecurityArchive,
      ...(agents ? [systemAgentsArchive] : []),
      systemWorkbenchArchive,
      systemA2uiArchive,
      systemAppearanceArchive,
      systemHostArchive,
      systemSettingsArchive,
      systemL10nArchive,
      systemFragmentsArchive,
      ...(servers && withTasks ? [systemTasksArchive] : []),
    ],
    // The installed set belongs to an app runtime's runtime configuration (statewalker-root#733);
    // until this shell attaches to one instead of booting the fragments (statewalker-root#739),
    // the page keeps the kernel's records beside the profile, in the same localStorage.
    records: userProfile,
    archives,
    baseline: definition.baseline,
    // A migration of an upgrade (statewalker-root#262), with the new archive swapped in: its server
    // half is made to run that archive where it runs, which applies the tag's Durable Object class
    // changes once, recording it with the data (CellB, from 0.21.0). The kernel records the tag in
    // the profile once that has settled. A fragment without a server half has nothing to migrate.
    ...(migrateServerHalf
      ? {
          migrate: async (fragment: InstalledFragment, migration: ClassMigration) => {
            if (fragment.manifest.aspects.server) await migrateServerHalf(fragment, migration);
          },
        }
      : {}),
    onError: (id, aspect, error) => console.error(`[kernel] ${id} (${aspect}):`, error),
    // An upgrade or a rollback settled here: the other tabs follow the record it wrote (#131).
    ...(tabs
      ? { onArchiveChange: (id: string) => tabs.announce(FRAGMENT_ARCHIVE_TOPIC, { id }) }
      : {}),
    // "Remove with data": the fragment's settings values leave the profile. A plain removal
    // keeps them, so a reinstall finds them.
    removeData: async (fragment) => {
      settings.removeData(fragment.id);
      // Its secrets leave the vault too (an unlocked one; a locked vault keeps them).
      await system.secrets.removeData(fragment.id);
      if (fragment.manifest.aspects.server) await removeServerData?.(fragment.id);
    },
    resolvers: {
      // A client module export, from the fragment's client folder.
      module: async (ref, { contributor }) => {
        if (contributor.id === SYSTEM_TASKS_ID && tasks)
          return tasks.module[ref.export ?? "default"];
        const core = coreModules[contributor.id];
        if (core) return (await core())[ref.export ?? "default"];
        const folder = (await aspectUrl(roots, contributor, "client")).href;
        const url = new URL(ref.module, folder).href;
        // The kernel refuses references that are not paths inside the aspect folder; the shell
        // loads nothing from anywhere else whatever reaches it (an archive is not this origin's).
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
        if (fragment.id === SYSTEM_AGENTS_ID && agents) return agents.activate(context);
        if (fragment.id === SYSTEM_WORKBENCH_ID) return workbench.activate(context);
        if (fragment.id === SYSTEM_A2UI_ID) return a2ui.activate(context);
        if (fragment.id === SYSTEM_APPEARANCE_ID) return appearance.activate(context);
        if (fragment.id === SYSTEM_HOST_ID) return host.activate(context);
        if (fragment.id === SYSTEM_SETTINGS_ID) return settings.activate(context);
        if (fragment.id === SYSTEM_L10N_ID) return l10n.activate(context);
        // Its view is all it brings; the stylesheet is the shell's (main.tsx).
        if (fragment.id === SYSTEM_FRAGMENTS_ID) return () => {};
        if (fragment.id === SYSTEM_TASKS_ID && tasks) return tasks.activate(context);
        return activateClient(roots, fragment, context, appPoints, serverHalf, awaitServerHalf);
      },
      // The agent aspect: system.agents follows the agent-plugins point; a fragment's own agent
      // aspect is data (its plugins), with no code to run.
      agent: (fragment, context) =>
        fragment.id === SYSTEM_AGENTS_ID && agents ? agents.activateAgent(context) : undefined,
    },
  });
  // Another tab's upgrade or rollback, its record written: this tab's kernel follows it. Heard from
  // the start, but followed only once the app's fragments are installed: then every fragment
  // installed at another archive than its record names is followed too, which covers a signal
  // heard, or missed, while this tab booted.
  let appInstalled!: () => void;
  const installed = new Promise<void>((resolve) => {
    appInstalled = resolve;
  });
  const follow = (id: string) =>
    followRecord(kernel, id).catch((error: unknown) => {
      console.error(`[shell] ${id} did not follow another tab's upgrade or rollback:`, error);
    });
  tabs?.listen(FRAGMENT_ARCHIVE_TOPIC, ({ id }) => {
    if (id) void installed.then(() => follow(id));
  });
  installClient({
    commands: commands.bus,
    dialogs: workbench.workbench.dialogs,
    notifications: workbench.workbench.notifications,
    host: host.services,
    settings: settings.settings,
    l10n: l10n.l10n,
    ...(agents ? { agents: agents.agents } : {}),
    ...(servers ? { servers } : {}),
    points: appPoints.points,
  });
  if (servers && withTasks)
    tasks = createSystemTasks({
      commands: commands.bus,
      callAs: commands.callAs,
      slots: kernel.slots,
      store: tasksStore(servers),
      ...(taskHome
        ? {
            // The queue on each fragment's home, one store per host.
            storeOf: (() => {
              const homes = new Map<string, QueueStore>();
              return (fragment: string) => {
                const home = taskHome(fragment);
                if (home === undefined) return undefined;
                let store = homes.get(home);
                if (!store) {
                  store = tasksStore(servers, home);
                  homes.set(home, store);
                }
                return store;
              };
            })(),
          }
        : {}),
      // The runners are this page's: a lease outlives a closed or reloaded page by at most 10 s,
      // then the task runs again (at least once; handlers deduplicate by the task's id).
      leaseMs: 10_000,
      onError: (error) => console.warn("[system.tasks]", error),
    });
  const fragments = createFragmentManager({
    kernel,
    platform: { version: platform.version, bindings: [...(bindings ?? [])] },
    catalog: archiveCatalog(roots),
    ...(upgradeRefusal ? { upgradeRefusal } : {}),
  });
  installA2ui(a2ui.a2ui);
  await kernel.start();

  const firstRun = await installFragments(
    kernel,
    userProfile,
    roots,
    archives,
    definition,
    requireBaseline,
  );
  appInstalled();
  if (tabs)
    for (const fragment of kernel.slots.getSnapshot(installedFragmentsSlot).values()) {
      const record = (await userProfile.get(fragmentRecordKey(fragment.id))) as
        | FragmentRecord
        | undefined;
      if (record && record.archive !== fragment.archive) await follow(fragment.id);
    }
  started?.(kernel, { secrets: system.secrets, profile: userProfile });
  await kernel.activate("client");
  if (agents) await kernel.activate("agent");
  activateWhenResolved(kernel, agents ? ["client", "agent"] : ["client"]);
  const endpoints = createCommandEndpoints({
    bus: commands.bus,
    mayCall: security.mayCall,
    // The index lists the enabled fragments (filtered to those the caller may call).
    fragments: () =>
      [...kernel.slots.getSnapshot(enabledFragmentsSlot).values()].map(({ manifest }) => ({
        id: manifest.id,
        version: manifest.version,
        ...(manifest.name !== undefined ? { name: manifest.name } : {}),
        ...(manifest.description !== undefined ? { description: manifest.description } : {}),
      })),
    server: { name: definition.id, version: platform.version },
  });
  return {
    kernel,
    commands: commands.bus,
    workbench: workbench.workbench,
    a2ui: a2ui.a2ui,
    profile: userProfile,
    vault: system.vault,
    secrets: system.secrets,
    host: { services: host.services, provider: host.provider },
    appearance: appearance.appearance,
    settings: settings.settings,
    l10n: l10n.l10n,
    fragments,
    ...(agents ? { agents: agents.agents } : {}),
    ...(tasks ? { tasks } : {}),
    security,
    endpoints,
    application: definition,
    firstRun,
    slots: {
      installed: installedFragmentsSlot,
      enabled: enabledFragmentsSlot,
      active: activeFragmentsSlot("client"),
    },
  };
}
