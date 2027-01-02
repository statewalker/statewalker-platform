// Which application a page opens (connection/applications.ts): the one its address names by ID, else
// the one this browser opened last, else the default; and the ID it writes into the address.

import { beforeEach, expect, test, vi } from "vitest";

const listed = (id: string, runtime: string, kind = "notes") => ({ id, runtime, kind, name: id });
const HARBOUR = listed("harbour00001", "ada/notes");
const MEADOW = listed("meadow000002", "bob/shared");
let here: ReturnType<typeof listed>[] = [];
let deleted: ReturnType<typeof listed>[] = [];
let asked: string[] = [];

/** The tab's worker: nobody signs in, and its host lists `here`. */
class Host extends EventTarget {
  constructor() {
    super();
    queueMicrotask(() => this.#say({ ready: true }));
  }
  #say(data: object) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  postMessage({ id, path }: { id: number; path: string }) {
    asked.push(path);
    const one = here.find((its) => path === `/applications/${its.id}`);
    const [status, body] = path.startsWith("/auth/")
      ? [200, { token: "t" }]
      : path === "/applications"
        ? [200, { applications: here, deleted, restorableDays: 30 }]
        : one
          ? [200, one]
          : [404, { error: { code: "not-found", message: "none" } }];
    queueMicrotask(() => this.#say({ id, status, body: JSON.stringify(body) }));
  }
}

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal("Worker", Host);
  localStorage.clear();
  sessionStorage.clear();
  here = [HARBOUR, MEADOW];
  asked = [];
  deleted = [];
  return () => void vi.unstubAllGlobals();
});
const page = async (address: string, gone = false, invited = false) => {
  history.replaceState(null, "", address);
  const { platform, applications, open } = {
    platform: await import("../../src/connection/platform.js"),
    applications: await import("../../src/connection/applications.js"),
    open: await import("../../src/connection/open.js"),
  };
  platform.configurePage({
    base: new URL(location.href),
    runtime: "ada/start",
    application: "notes",
  });
  const choose = () => applications.chooseApplication(async () => gone, invited);
  return { platform, ...applications, ...open, choose };
};

test("the ID in the address names the application, whoever owns it", async () => {
  const its = await page(`/?host=browser#app=${MEADOW.id}`);
  expect(await its.choose()).toBe(true);
  expect(its.platform.RUNTIME).toBe("bob/shared");
});

test("an ID that is none of the person's opens nothing, and above all not another one", async () => {
  const its = await page("/?host=browser#app=nobodys00003");
  await expect(its.choose()).rejects.toBeInstanceOf(its.NoAccess);
  // the runtime that the address names as well says itself who may open it
  vi.resetModules();
  const both = await page("/?host=browser&runtime=carl/x#app=nobodys00003");
  expect(await both.choose()).toBe(true);
  expect(both.platform.RUNTIME).toBe("carl/x");
});

test("an address without an ID gets it, and opens the same one the next time", async () => {
  const first = await page("/?host=browser");
  expect(await first.choose()).toBe(false);
  expect(first.platform.RUNTIME).toBe("ada/start");
  first.platform.openOn(HARBOUR.runtime);
  first.showInAddress(HARBOUR);
  expect(location.hash).toBe(`#app=${HARBOUR.id}`);
  expect(first.currentApplication()).toBe(HARBOUR);

  vi.resetModules();
  const second = await page("/?host=browser");
  expect(await second.choose()).toBe(true);
  expect(second.platform.RUNTIME).toBe("ada/notes");

  vi.resetModules();
  here = [];
  const removed = await page("/?host=browser");
  expect(await removed.choose()).toBe(false);
  expect(removed.platform.RUNTIME).toBe("ada/start");
});

test("a runtime named in the address is opened as before, and is not what opens next time", async () => {
  const its = await page("/?host=browser&runtime=bob/shared");
  expect(await its.choose()).toBe(true);
  expect(its.platform.RUNTIME).toBe("bob/shared");
  expect(asked).toEqual([]);
  its.showInAddress(MEADOW);
  expect(location.search + location.hash).toBe(`?host=browser&runtime=bob/shared#app=${MEADOW.id}`);
  vi.resetModules();
  expect(await (await page("/?host=browser")).choose()).toBe(false);
});

test("an invite's application comes before the last one", async () => {
  const its = await page("/?host=browser");
  its.platform.openOn(HARBOUR.runtime);
  its.showInAddress(HARBOUR);
  vi.resetModules();
  const invited = await page("/?host=browser", false, true);
  expect(await invited.choose()).toBe(true);
  expect(invited.platform.RUNTIME).toBe("ada/start");
});

test("what an address holds after its # for something else stays there", async () => {
  const its = await page("/?host=browser#mesh=abc");
  await its.choose();
  its.showInAddress(HARBOUR);
  expect(location.hash).toBe("#mesh=abc");
});

test("one that left for another place is opened to say so", async () => {
  const its = await page("/?host=browser");
  its.platform.openOn(HARBOUR.runtime);
  its.showInAddress(HARBOUR);
  here = [];
  vi.resetModules();
  const left = await page(`/?host=browser#app=${HARBOUR.id}`, true);
  expect(await left.choose()).toBe(true);
  expect(left.platform.RUNTIME).toBe("ada/notes");
  vi.resetModules();
  const deleted = await page(`/?host=browser#app=${HARBOUR.id}`);
  await expect(deleted.choose()).rejects.toBeInstanceOf(deleted.NoAccess);
});

test("a new one is made at the address this tab opened for it, and nowhere else", async () => {
  const its = await page("/?host=browser");
  its.showInAddress(HARBOUR);
  await its.newApplication();
  const id = its.applicationIn(location.hash) as string;
  expect(id).toMatch(/^[a-z0-9]{12}$/);
  vi.resetModules();
  const made = await page(`/?host=browser#app=${id}`);
  expect(await made.choose()).toBe(true);
  expect(made.platform.RUNTIME).toBe(`ada/${id}`);
  made.showInAddress(listed(id, `ada/${id}`));
  vi.resetModules();
  const again = await page(`/?host=browser#app=${id}`);
  await expect(again.choose()).rejects.toBeInstanceOf(again.NoAccess);
});

test("only applications of this page's kind are offered", async () => {
  here = [HARBOUR, listed("files0000004", "ada/files", "files")];
  const its = await page("/?host=browser");
  expect((await its.myApplications()).applications.map(({ id }) => id)).toEqual([HARBOUR.id]);
});

test("the default one that its person deleted gives way to another, or to a new one", async () => {
  const its = await page("/?host=browser");
  expect(await its.openAnother()).toBe(false);
  expect(its.platform.RUNTIME).toBe("ada/start");
  deleted = [listed("start0000005", "ada/start")];
  expect(await its.openAnother()).toBe(true);
  expect(its.platform.RUNTIME).toBe("ada/notes");
  its.platform.openOn("ada/start");
  here = [];
  await its.openAnother();
  expect(its.platform.RUNTIME).toMatch(/^ada\/[a-z0-9]{12}$/);
});
