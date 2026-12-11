// The browser client against an HTTP runtime: Chromium opens <base>/client, reads the markdown
// view of a configuration that went through a sleep, writes it back, reads it again.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT ?? "/opt/node-tools/node_modules/playwright/index.js");
export async function runBrowserClient(base, configId) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${base}/client`);
    await page.fill("#config", configId);
    const out = { read: (await page.evaluate(() => readView())).result.headings.map((h) => h.text) };
    await page.fill("#md", "# Edited in the browser\n\nfrom the client page");
    await page.evaluate(() => writeBack());
    out.readAfterWrite = (await page.evaluate(() => readView())).result.headings.map((h) => h.text);
    out.html = await page.innerHTML("#html");
    return out;
  } finally {
    await browser.close();
  }
}
