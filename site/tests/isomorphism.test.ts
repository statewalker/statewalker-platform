// Isomorphism: the exchanges recorded on workerd (lib/demos/hello-workerd.json, written by
// scripts/record-workerd.ts) give the same answers on CellB, the host the pages run in the tab.
// When this fails after a change to the platform, record again and look at what moved.
import { expect, test } from "vitest";
import { EXCHANGES, runExchanges } from "../lib/demos/hello-exchanges.ts";
import recording from "../lib/demos/hello-workerd.json" with { type: "json" };
import { startTabHost } from "../lib/tab-host.ts";

test("the recording is of these exchanges, on workerd", () => {
  expect(recording.host).toBe("workerd");
  expect(recording.exchanges.map((e) => e.label)).toEqual(EXCHANGES.map((e) => e.label));
});

test("CellB in the tab answers every exchange as workerd did", async () => {
  const host = await startTabHost();
  const answers = await runExchanges(async (e) =>
    host.request(e.path, e.method === "POST" ? e.body : undefined, "alice", e.headers),
  );
  expect(answers).toEqual(recording.exchanges.map((e) => e.answer));
  await host.close();
});
