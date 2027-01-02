// The Worker of a release (statewalker/statewalker-root#1177): what the fragment that deploys projects
// takes of one, puts in use where the release is, writes for an export, and erases with it.
//
// A release has no builder. Its bundle stands in `.project/`, so it is none of the pages.

import { Projects, Vault, type Workspace } from "@statewalker/core.sdk";
import { parseWrangler } from "@statewalker/fragment.build-bundle/wrangler";
import { MAX_BODY, type WorkerReleasesApi, Workers } from "./api.js";
import { BUNDLE_FILE, SECRETS_FILE, siteOf, unsetOf } from "./site.js";
import { secretKey } from "./variables.js";

/** The settings that hold for the machine or the project they are written in. */
const OWN = ["main", "assets", "env", "build", "dev", "base_dir", "rules", "no_bundle", "$schema"];

export const releases = (workspace: Workspace): WorkerReleasesApi => {
  const site = async (uri: string, fresh = false) => {
    const project = await workspace.requireFor(Projects, undefined).of(uri);
    return project?.uri === uri ? siteOf(workspace, project, fresh) : undefined;
  };
  const workers = () => workspace.requireFor(Workers, undefined);
  return {
    has: async (uri) => !!(await site(uri)),
    async take(uri) {
      const its = await site(uri, true);
      if (!its) return undefined;
      const { version, bundle, secrets = {} } = its;
      if (!version || !bundle) return null;
      const set = await (await workers().of(uri)).variables();
      const names = [...Object.keys(secrets), ...set.map(({ name }) => name)];
      return {
        leave: [bundle, `${bundle}.map`],
        files: {
          [BUNDLE_FILE]: version.code,
          [`${BUNDLE_FILE}.map`]: version.map,
          // their names alone
          [SECRETS_FILE]: JSON.stringify([...new Set(names)]),
        },
      };
    },
    async put(uri) {
      const its = await site(uri, true);
      const worker = await workers().of(uri);
      if (await usable(workspace)) await worker.use(uri, its?.version?.version ?? "");
    },
    async answer(uri, request) {
      const its = await site(uri);
      if (!its?.config) return undefined;
      if (!its.version) return { status: 503, headers: [] };
      if ((request.body?.length ?? 0) > MAX_BODY) return { status: 413, headers: [] };
      const worker = await workers().of(uri);
      const answered = await worker.visit(uri, its.version.version, request);
      return (answered.body?.length ?? 0) > MAX_BODY ? { status: 502, headers: [] } : answered;
    },
    async unset(uri) {
      const its = await site(uri);
      return its ? unsetOf(its, await (await workers().of(uri)).variables()) : [];
    },
    async kept(uri) {
      const worker = await workers().of(uri);
      const [objects, variables] = await Promise.all([worker.objects(), worker.variables()]);
      return { objects: objects.length, variables: variables.length };
    },
    async standalone(uri) {
      const its = await site(uri);
      if (!its?.version || !its.config) return undefined;
      const { code, map } = its.version;
      const { classes, assets, compatibilityDate } = its.config;
      const all = await (await workers().of(uri)).variables();
      const secret = all.flatMap((v) => (v.secret ? [v.name] : []));
      const settings = Object.fromEntries(
        Object.entries(parseWrangler(its.text)).filter(([name]) => !OWN.includes(name)),
      );
      const vars = { ...(settings.vars as object | undefined) } as Record<string, unknown>;
      for (const { name, value } of all)
        if (value === undefined) delete vars[name];
        else vars[name] = value;
      const { directory: _, ...serving } = (parseWrangler(its.text).assets ?? {}) as {
        directory?: string;
      };
      return {
        code,
        map,
        config: {
          compatibility_date: compatibilityDate,
          ...settings,
          vars,
          ...(classes.length &&
            !settings.migrations && { migrations: [{ tag: "v1", new_sqlite_classes: classes }] }),
          ...(Object.keys(serving).length && { assets: serving }),
        },
        ...(assets && { assets: assets.directory }),
        secrets: [...new Set([...secret, ...(its.unset ?? [])])].filter((n) => !(n in vars)),
      };
    },
    async erase(uri, options = {}) {
      const worker = await workers().of(uri);
      for (const { name, secret } of await worker.variables())
        if (secret)
          await workspace.require(Vault).remove(await secretKey(workspace, uri, name), options);
      await worker.erase();
      await workers().forget(uri);
    },
  };
};

const usable = async (workspace: Workspace) =>
  (await workspace.requireFor(Workers, undefined).host()) === "on";
