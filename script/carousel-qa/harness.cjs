// Run via script/carousel-qa/setup.sh (see its header). Local database only.
// Carousel card QA: renders the embed for each video shape x screen size x
// settings variant and checks that nothing is broken, clipped or unreadable.
const { chromium } = require(process.env.PW);
const { execSync } = require("child_process");
const fs = require("fs");
const DB = "postgresql://localhost:5432/mtrlzd_local";
const OUT = process.env.OUT;
const ONLY = process.env.ONLY ? process.env.ONLY.split(",") : null;
const videos = fs.readFileSync(`${OUT}/videos.txt`, "utf8").trim().split("\n").map((l) => l.split(" "));
const sizes = [[320, 568], [375, 667], [390, 844], [400, 711], [560, 315], [768, 1024], [1280, 800], [1920, 1080]];
const variants = {
  bottom: "position='bottom'",
  top: "position='top'",
  right: "position='right'",
  bottomleft: "position='bottom-left'",
  nopanel: "position='bottom', background_opacity=0",
  nophoto: "position='bottom', show_thumbnail=false",
};
const psql = (q) => execSync(`psql ${DB} -qtAc ${JSON.stringify(q)}`).toString();

const MIN = { name: 8, price: 8, brand: 6.5, button: 7, tag: 6.5, text: 6.5 };

async function check(p) {
  return p.evaluate((MIN) => {
    const issues = [];
    const R = (e) => e.getBoundingClientRect();
    const vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).display !== "none" && R(e).width > 0;
    const player = document.getElementById("player"), car = document.getElementById("carousel");
    if (!vis(car)) return { issues: ["carousel not visible"], stats: {} };
    const pr = R(player), cr = R(car);
    if (cr.left < pr.left - 1 || cr.right > pr.right + 1 || cr.top < pr.top - 1 || cr.bottom > pr.bottom + 1) issues.push(`dock outside video (${Math.round(cr.left - pr.left)},${Math.round(pr.right - cr.right)},${Math.round(cr.top - pr.top)},${Math.round(pr.bottom - cr.bottom)})`);
    const cards = [...car.querySelectorAll(".product-card")].filter(vis);
    const fs = (e) => parseFloat(getComputedStyle(e).fontSize);
    const tops = [], btnBottoms = [];
    for (const c of cards) {
      const cRect = R(c);
      // Only cards scrolled into view are judged for fit; the dock scrolls.
      const inView = cRect.right <= cr.right + 1 && cRect.left >= cr.left - 1;
      const name = c.querySelector(".product-name")?.textContent?.slice(0, 14);
      const kids = [...c.children].filter(vis);
      for (const k of kids) {
        const r = R(k);
        if (r.left < cRect.left - 1 || r.right > cRect.right + 1) issues.push(`${name}: ${k.className} sticks out of card`);
      }
      // stacking: no two children overlap vertically
      for (let i = 1; i < kids.length; i++) {
        if (R(kids[i]).top < R(kids[i - 1]).bottom - 1) issues.push(`${name}: ${kids[i].className} overlaps ${kids[i - 1].className}`);
      }
      const chk = (sel, min, label) => { const e = c.querySelector(sel); if (vis(e) && fs(e) < min - 0.01) issues.push(`${name}: ${label} ${fs(e)}px < ${min}`); };
      chk(".product-name", MIN.name, "name"); chk(".product-price", MIN.price, "price"); chk(".product-brand", MIN.brand, "brand");
      chk(".buy-btn", MIN.button, "button"); chk(".aff-text", MIN.text, "aff-text");
      const b = c.querySelector(".buy-btn");
      if (vis(b)) {
        const rg = document.createRange(); rg.selectNodeContents(b);
        if (rg.getBoundingClientRect().width > R(b).width - 2) issues.push(`${name}: button text overflows (${Math.round(rg.getBoundingClientRect().width)}/${Math.round(R(b).width)})`);
        btnBottoms.push(R(b).bottom);
      }
      const t = c.querySelector(".aff-tag");
      if (vis(t)) {
        const th = R(t.closest(".thumb")), tr = R(t);
        if (tr.left < th.left || tr.right > th.right || tr.top < th.top || tr.bottom > th.bottom) issues.push(`${name}: label outside photo`);
        const shown = [...t.children].find((x) => getComputedStyle(x).display !== "none");
        if (shown && fs(t) < MIN.tag - 0.01) issues.push(`${name}: label ${fs(t)}px`);
      }
      // A card that is only a link shows exactly one arrow chip, at a size a
      // finger can read, inside the card.
      if (c.classList.contains("go-card")) {
        const chips = [...c.querySelectorAll(".go-chip")].filter(vis);
        if (chips.length !== 1) issues.push(`${name}: ${chips.length} arrow chips visible`);
        for (const g of chips) {
          const gr = R(g);
          if (gr.width < 14 || Math.abs(gr.width - gr.height) > 1) issues.push(`${name}: arrow chip ${Math.round(gr.width)}x${Math.round(gr.height)}`);
          if (gr.left < cRect.left - 1 || gr.right > cRect.right + 1 || gr.top < cRect.top - 1 || gr.bottom > cRect.bottom + 1) issues.push(`${name}: arrow chip outside card`);
        }
      } else if ([...c.querySelectorAll(".go-chip")].some(vis)) issues.push(`${name}: arrow chip on a card with a button`);
      const isHotel = !!c.querySelector(".aff-tag, .aff-text");
      if (isHotel && !vis(t) && !vis(c.querySelector(".aff-text"))) issues.push(`${name}: no paid-link disclosure visible`);
      const th = c.querySelector(".thumb");
      if (vis(th)) tops.push(R(th).top);
      // name: no single word broken across lines without a hyphen is hard to
      // detect; report any word whose glyphs span two lines.
      const n = c.querySelector(".product-name");
      if (vis(n) && n.firstChild) {
        const txt = n.firstChild.textContent; let i = 0;
        for (const w of txt.split(/[ -]/)) {
          if (w.length > 3) {
            const rg = document.createRange(); rg.setStart(n.firstChild, i); rg.setEnd(n.firstChild, i + w.length);
            const lines = new Set([...rg.getClientRects()].map((x) => Math.round(x.top)));
            const cs = getComputedStyle(n);
            if (lines.size > 1 && fs(n) > 8.01) issues.push(`${name}: word "${w}" split across lines`);
          }
          i += w.length + 1;
        }
      }
      void inView;
    }
    const stacked = getComputedStyle(car).flexDirection === "column";
    if (!stacked && tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 1.5) issues.push(`photos not aligned (${Math.round(Math.max(...tops) - Math.min(...tops))}px)`);
    if (!stacked && btnBottoms.length > 1 && Math.max(...btnBottoms) - Math.min(...btnBottoms) > 1.5) issues.push(`buttons not aligned (${Math.round(Math.max(...btnBottoms) - Math.min(...btnBottoms))}px)`);
    const cover = (cr.width * cr.height) / (pr.width * pr.height);
    return { issues, stats: { cover: Math.round(cover * 100), cardW: Math.round(R(cards[0]).width), cards: cards.length } };
  }, MIN);
}

(async () => {
  const b = await chromium.launch();
  const results = [];
  for (const [vname, sql] of Object.entries(variants)) {
    if (ONLY && !ONLY.includes(vname)) continue;
    psql(`delete from video_carousel_overrides where video_id in (select id from videos where title like 'QA carousel%')`);
    psql(`insert into video_carousel_overrides (video_id) select id from videos where title like 'QA carousel%'`);
    psql(`update video_carousel_overrides set ${sql} where video_id in (select id from videos where title like 'QA carousel%')`);
    const jobs = [];
    for (const [shape, id] of videos) for (const [w, h] of sizes) jobs.push({ shape, id, w, h });
    const ctx = await b.newContext({ deviceScaleFactor: 2 });
    const run = async (j) => {
      const p = await ctx.newPage();
      await p.setViewportSize({ width: j.w, height: j.h });
      await p.goto(`http://localhost:5111/embed/${j.id}`, { waitUntil: "domcontentloaded" });
      await p.evaluate(() => { const v = document.getElementById("vid"); v.muted = true; v.play().catch(() => {}); });
      await p.waitForFunction(() => document.getElementById("vid").videoWidth > 0, null, { timeout: 15000 }).catch(() => {});
      await p.waitForTimeout(1500);
      const r = await check(p);
      fs.mkdirSync(`${OUT}/shots/${vname}`, { recursive: true });
      await (await p.$("#player")).screenshot({ path: `${OUT}/shots/${vname}/${j.shape}-${j.w}x${j.h}.png` }).catch(() => {});
      results.push({ variant: vname, ...j, ...r });
      await p.close();
    };
    for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(run));
    await ctx.close();
  }
  await b.close();
  psql(`delete from video_carousel_overrides where video_id in (select id from videos where title like 'QA carousel%')`);
  fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
  const bad = results.filter((r) => r.issues.length);
  console.log(`${results.length} renders, ${bad.length} with issues`);
  const tally = {};
  for (const r of bad) for (const i of r.issues) { const k = i.replace(/^[^:]+: /, "").replace(/[\d.]+px|\(.*\)|"[^"]*"/g, "#"); tally[k] = (tally[k] || 0) + 1; }
  console.log(Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v}x ${k}`).join("\n"));
})();
