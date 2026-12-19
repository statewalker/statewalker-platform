const { chromium } = require("playwright");
const url = (m) => `file://${__dirname}/index.html?mode=${m}`;
(async () => {
  const browser = await chromium.launch();
  const results = {};
  for (const mode of ["ltr", "rtl", "fallback", "dockltr"]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url(mode));
    await page.waitForFunction(() => window.ready);
    await page.waitForTimeout(300);
    const rects = () => page.evaluate(() => {
      const r = (id) => { const b = api.getPanel(id).group.element.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width), y: Math.round(b.y), h: Math.round(b.height) }; };
      return { side: r("side"), main: r("main1"), aside: r("aside"), below: r("below") };
    });
    const r = { mode, errors };
    r.initial = await rects();
    r.order = r.initial.side.x < r.initial.aside.x ? "side LEFT, aside RIGHT" : "side RIGHT, aside LEFT";
    // tabs: visual order of main group's tabs vs model order
    r.tabs = await page.evaluate(() => [...api.getPanel("main1").group.element.querySelectorAll(".dv-tab")].map((t) => [t.textContent.trim(), Math.round(t.getBoundingClientRect().x)]));
    // sashes: each visible vertical sash must sit on a gap between two groups
    r.sashes = await page.evaluate(() => {
      const groups = api.groups.map((g) => g.element.getBoundingClientRect());
      const edges = new Set(); for (const g of groups) { edges.add(Math.round(g.left)); edges.add(Math.round(g.right)); }
      return [...document.querySelectorAll(".dv-split-view-container.dv-horizontal > .dv-sash-container > .dv-sash")]
        .filter((s) => s.offsetParent && getComputedStyle(s).display !== "none")
        .map((s) => { const b = s.getBoundingClientRect(); const c = Math.round(b.x + b.width / 2); return { center: c, styleLeft: s.style.left, onEdge: [...edges].some((e) => Math.abs(e - c) <= 4) }; });
    });
    await page.screenshot({ path: `${mode}-1-initial.png` });
    // drag the sash nearest the side group's inner edge by +80 px
    const sideInner = r.order.startsWith("side LEFT") ? r.initial.side.x + r.initial.side.w : r.initial.side.x;
    const sash = r.sashes.map((s) => s.center).sort((a, b) => Math.abs(a - sideInner) - Math.abs(b - sideInner))[0];
    const y = r.initial.side.y + 200;
    await page.mouse.move(sash, y); await page.mouse.down(); await page.mouse.move(sash + 40, y, { steps: 5 }); await page.mouse.move(sash + 80, y, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(200);
    const after = await rects();
    const newEdge = r.order.startsWith("side LEFT") ? after.side.x + after.side.w : after.side.x;
    r.sashDrag = { from: sash, pointerTo: sash + 80, sideWidth: [r.initial.side.w, after.side.w], edgeNowAt: newEdge, followsPointer: Math.abs(newEdge - (sash + 80)) <= 6 };
    await page.screenshot({ path: `${mode}-2-sash-dragged.png` });
    // tab dnd: drag main2's tab onto the outer edge (screen-right 10%) of aside's content
    const tab = page.locator(".dv-tab", { hasText: "main2" });
    const a = await rects();
    const target = { x: a.aside.x + a.aside.w - 15, y: a.aside.y + a.aside.h / 2 };
    const tb = await tab.boundingBox();
    await page.mouse.move(tb.x + tb.width / 2, tb.y + tb.height / 2); await page.mouse.down();
    await page.mouse.move(target.x - 50, target.y, { steps: 10 }); await page.mouse.move(target.x, target.y, { steps: 10 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${mode}-3-drop-overlay.png` });
    const overlay = await page.evaluate(() => { const o = document.querySelector(".dv-drop-target-selection"); if (!o) return null; const b = o.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width) }; });
    await page.mouse.up(); await page.waitForTimeout(200);
    const moved = await page.evaluate(() => { const b = api.getPanel("main2").group.element.getBoundingClientRect(); return { x: Math.round(b.x), w: Math.round(b.width) }; });
    r.tabDrop = { droppedAtX: Math.round(target.x), overlay, overlayUnderPointer: overlay ? overlay.x <= target.x && target.x <= overlay.x + overlay.w : null, newGroup: moved, newGroupUnderPointer: moved.x <= target.x && target.x <= moved.x + moved.w };
    await page.screenshot({ path: `${mode}-4-tab-dropped.png` });
    // floating group at left:100
    await page.evaluate(() => api.addFloatingGroup(api.getPanel("main3"), { position: { left: 100, top: 120, width: 320, height: 220 } }));
    await page.waitForTimeout(200);
    const fl = () => page.evaluate(() => { const b = document.querySelector(".dv-resize-container").getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) }; });
    const f1 = await fl();
    // drag its tab-strip void (header) by +120 x
    const hdr = await page.evaluate(() => { const b = (document.querySelector(".dv-floating-titlebar") || document.querySelector(".dv-resize-container .dv-void-container")).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    await page.mouse.move(hdr.x, hdr.y); await page.mouse.down(); await page.mouse.move(hdr.x + 60, hdr.y, { steps: 5 }); await page.mouse.move(hdr.x + 120, hdr.y, { steps: 5 }); await page.mouse.up();
    await page.waitForTimeout(200);
    const f2 = await fl();
    // resize floating group from its right edge by +60
    const edge = { x: f2.x + f2.w - 1, y: f2.y + 100 };
    await page.mouse.move(edge.x, edge.y); await page.mouse.down(); await page.mouse.move(edge.x + 60, edge.y, { steps: 6 }); await page.mouse.up();
    await page.waitForTimeout(200);
    const f3 = await fl();
    r.floating = { placedAt: f1, askedLeft: 100, placedRight: Math.abs(f1.x - 100) <= 4, afterHeaderDrag: f2, movedBy: f2.x - f1.x, afterRightEdgeResize: f3, widthChange: f3.w - f2.w };
    await page.screenshot({ path: `${mode}-5-floating.png` });
    // json round trip
    r.roundTrip = await page.evaluate(() => { const j = api.toJSON(); api.fromJSON(j); return api.groups.length; });
    results[mode] = r;
    await ctx.close();
  }
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})();
