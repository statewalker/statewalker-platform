import { tryReadText } from "@statewalker/webrun-files";
import type { Project, Workspace } from "@statewalker/workspace.core";
import type { ResolvedFragment, RuntimeConfiguration } from "./runtime-configuration.js";

/** Where a setting's value is stored. */
export type SettingScope = "profile" | "app-runtime" | "project";

/** A project's settings file, under the project. */
export const PROJECT_SETTINGS_FILE = ".project/settings.json";

/** The extension point a fragment declares its settings on (a schema page). */
const SETTINGS_POINT = "settings";

/** A setting as its fragment declares it: its scope (`app-runtime` by default) and default. */
export interface SettingDeclaration {
  readonly scope: SettingScope;
  readonly default?: unknown;
}

/**
 * The declaration of `key` among a fragment's `settings` extensions: a property of a page's
 * `schema`, its `scope` beside its `default`. An undeclared key has scope `app-runtime`.
 */
export function settingDeclarationOf(fragment: ResolvedFragment, key: string): SettingDeclaration {
  for (const extension of fragment.snapshot.extensions) {
    const e = extension as { point?: unknown; data?: { schema?: { properties?: unknown } } };
    if (e?.point !== SETTINGS_POINT) continue;
    const properties = e.data?.schema?.properties;
    if (!properties || typeof properties !== "object" || !(key in properties)) continue;
    const property = (properties as Record<string, { scope?: unknown; default?: unknown }>)[key];
    const scope: SettingScope =
      property?.scope === "profile" || property?.scope === "project"
        ? property.scope
        : "app-runtime";
    return { scope, ...(property && "default" in property ? { default: property.default } : {}) };
  }
  return { scope: "app-runtime" };
}

export interface ReadSettingInput {
  readonly config: RuntimeConfiguration;
  readonly workspace: Workspace;
  readonly fragment: ResolvedFragment;
  /** The key, without the fragment's id. */
  readonly key: string;
  readonly project?: string | Project;
  readonly profile?: { getSetting(key: string): unknown | Promise<unknown> };
}

/**
 * A setting's value, strongest first: the project's `.project/settings.json` → the overlay → the
 * profile → the application → its features → the fragment's default. A `profile`-scoped setting
 * skips the project and the overlay. Values are keyed `<fragment-id>/<key>` at every level.
 */
export async function readSetting(input: ReadSettingInput): Promise<unknown> {
  const { config, fragment, key } = input;
  const full = `${fragment.id}/${key}`;
  const declaration = settingDeclarationOf(fragment, key);
  if (declaration.scope !== "profile") {
    if (input.project !== undefined) {
      const values = await projectSettings(input.workspace, input.project);
      if (Object.hasOwn(values, full)) return values[full];
    }
    const overlay = config.overlay.settings ?? {};
    if (Object.hasOwn(overlay, full)) return overlay[full];
  }
  const fromProfile = await input.profile?.getSetting(full);
  if (fromProfile !== undefined) return fromProfile;
  // The application's defaults and its features', the application's winning (the resolver).
  if (Object.hasOwn(config.resolved.settings, full)) return config.resolved.settings[full];
  return declaration.default;
}

async function projectSettings(
  workspace: Workspace,
  project: string | Project,
): Promise<Record<string, unknown>> {
  const handle = typeof project === "string" ? await workspace.getProject(project) : project;
  if (!handle) return {};
  const path = handle.resolveProjectPath(PROJECT_SETTINGS_FILE);
  const text = await tryReadText(workspace.files, path);
  if (text === undefined) return {};
  const values = JSON.parse(text) as unknown;
  return values && typeof values === "object" && !Array.isArray(values)
    ? (values as Record<string, unknown>)
    : {};
}
