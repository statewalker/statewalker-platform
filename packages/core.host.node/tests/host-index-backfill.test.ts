// host.json lists the runtimes a caller may reach from their profile's index (#315). A runtime
// created before that index existed is not in it: it lists itself once it wakes (#316).

import { type Application, defineFragment, newCatalog } from "@statewalker/core.kernel";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const f = defineFragment({ id: "org.example.f", version: "1.0.0" });
const app: Application = { id: "org.example.app.f", version: "1.0.0", fragments: [f.id] };
const RT = "alice/old";

test("a runtime missing from its users' index (made before #315) lists itself when it wakes", async () => {
  const disks = new Map<string, ReturnType<typeof newFakeDoStorage>>();
  const storage = (key: string) => {
    let disk = disks.get(key);
    if (!disk) {
      disk = newFakeDoStorage();
      disks.set(key, disk);
    }
    return disk;
  };
  const h = localHost(newCatalog([app], [f]), { storage });
  await h.api("runtime", RT, "create", { id: RT, owner: "alice", application: app.id });
  await h.api("runtime", RT, "share", "bob", "viewer");
  // as it was before #315: no profile lists it, and the runtime never indexed itself
  await h.api("profile", "alice", "unlistRuntime", RT);
  await h.api("profile", "bob", "unlistRuntime", RT);
  disks.get(`runtime:${RT}`)?.sql.exec("DELETE FROM kv WHERE k = 'indexed'");
  h.sleep();
  const reachable = async (user: string) => {
    const token = await h.login(user);
    const res = await h.fetch(
      new Request("http://local/.well-known/host.json", {
        headers: { authorization: `Bearer ${token}` },
      }),
    );
    const body = (await res.json()) as { runtimes: { reachable?: { id: string }[] } };
    return (body.runtimes.reachable ?? []).map((c) => c.id);
  };
  // any request wakes it
  await h.api("runtime", RT, "describe");
  expect(await reachable("alice")).toEqual([RT]);
  expect(await reachable("bob")).toEqual([RT]);
});
