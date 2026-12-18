// A setting renamed keeps the values stored under its old keys (#291): its spec names them
// (`was`), the runtime reads `<id>/<was>` in a scope where `<id>/<key>` has no value, and the
// first write there moves the value to the new key.

import { type Application, defineFragment, newCatalog, setting } from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const renamed = defineFragment({
  id: "org.example.renamed",
  version: "1.0.0",
  settings: { "show-hidden": false },
  contributes: () => [
    setting({
      key: "show-hidden",
      was: ["showHidden"],
      group: "g",
      title: "Hidden",
      type: "boolean",
    }),
  ],
});
const app: Application = {
  id: "org.example.app.renamed",
  version: "1.0.0",
  fragments: [renamed.id],
};
const RT = "alice/rt";
const KEY = "org.example.renamed/show-hidden";
const OLD = "org.example.renamed/showHidden";

const setup = async () => {
  const h = localHost(newCatalog([app], [renamed]));
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  return { h, api: (m: string, ...a: unknown[]) => h.api("runtime", RT, m, ...a) };
};

test("a value stored under a setting's old key is read under its new key, workspace and mount", async () => {
  const { api } = await setup();
  await api("setSetting", `workspace://${RT}`, OLD, true);
  expect(await api("setting", `workspace://${RT}`, KEY)).toEqual({
    value: true,
    from: "workspace",
  });
  await api("setSetting", "mount://notes", OLD, false);
  expect(await api("setting", "mount://notes", KEY)).toEqual({ value: false, from: "mount" });
  // the first write moves it: the old key holds nothing after
  await api("setSetting", `workspace://${RT}`, KEY, false);
  expect(await api("setting", `workspace://${RT}`, OLD)).toMatchObject({ from: "fragment" });
  expect(await api("setting", `workspace://${RT}`, KEY)).toEqual({
    value: false,
    from: "workspace",
  });
  // a new key's own value wins over an old one
  await api("setSetting", "mount://notes", KEY, true);
  expect(await api("setting", "mount://notes", KEY)).toEqual({ value: true, from: "mount" });
});

test("a value the user's profile keeps under the old key is read under the new one", async () => {
  const { h, api } = await setup();
  await h.api("profile", "alice", "setSetting", OLD, true);
  expect(await api("setting", `workspace://${RT}`, KEY)).toEqual({ value: true, from: "profile" });
});
