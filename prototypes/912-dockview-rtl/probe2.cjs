const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch(); const out = {};
  for (const mode of ["ltr", "rtl", "fallback", "dockltr"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage(); await page.goto(`file://${__dirname}/index.html?mode=${mode}`); await page.waitForFunction(() => window.ready);
    const order = () => page.evaluate(() => api.getPanel("main1").group.panels.map((p) => p.id));
    const vis = () => page.evaluate(() => [...api.getPanel("main1").group.element.querySelectorAll(".dv-tab")].map((t) => [t.textContent.trim().split(" ").pop(), Math.round(t.getBoundingClientRect().x)]).sort((a, b) => a[1] - b[1]).map((x) => x[0]));
    const r = { before: await order(), visualLeftToRight: await vis() };
    // drag main3 onto the start-side 25% of main1's tab (right part in rtl, left part in ltr)
    const t3 = await page.locator(".dv-tab", { hasText: "main3" }).boundingBox();
    const t1 = await page.locator(".dv-tab", { hasText: "main1" }).boundingBox();
    const startX = mode === "ltr" ? t1.x + t1.width * 0.25 : t1.x + t1.width * 0.75;
    await page.mouse.move(t3.x + t3.width / 2, t3.y + t3.height / 2); await page.mouse.down();
    await page.mouse.move(startX + 30, t1.y + t1.height / 2, { steps: 8 }); await page.mouse.move(startX, t1.y + t1.height / 2, { steps: 8 });
    await page.waitForTimeout(150);
    r.indicator = await page.evaluate(() => { const o = document.querySelector(".dv-drop-target-selection"); if (!o) return null; const b = o.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width) }; });
    r.tab1 = { x: Math.round(t1.x), w: Math.round(t1.width) };
    await page.screenshot({ path: `${mode}-6-tab-reorder.png` });
    await page.mouse.up(); await page.waitForTimeout(150);
    r.after = await order(); r.afterVisualLeftToRight = await vis();
    // overflow: many tabs
    await page.evaluate(() => { for (let i = 4; i < 14; i++) api.addPanel({ id: "m" + i, title: "تبويب " + i, component: "c", params: { title: "m" + i }, position: { referencePanel: "main1" } }); });
    await page.waitForTimeout(200);
    r.overflow = await page.evaluate(() => { const g = api.getPanel("main1").group.element; const c = g.querySelector(".dv-tabs-container"); const b = g.getBoundingClientRect(); const ov = g.querySelector(".dv-tabs-overflow-handle, .dv-tabs-overflow-dropdown-root"); return { scrollW: c.scrollWidth, clientW: c.clientWidth, scrollLeft: c.scrollLeft, activeVisible: (() => { const a = g.querySelector(".dv-tab.dv-active-tab").getBoundingClientRect(); return a.x >= b.x && a.right <= b.right; })(), overflowHandle: !!ov }; });
    await page.screenshot({ path: `${mode}-7-overflow.png` });
    out[mode] = r; await ctx.close();
  }
  console.log(JSON.stringify(out, null, 1)); await browser.close();
})();
