/**
 * Builds the partner guide PDF from creator-platforms.html.
 *   PLAYWRIGHT=/path/to/node_modules/playwright \
 *   PARTNER="Gushcloud" CODE="…" PASS="…" node docs/partner-guide/build.cjs [out.pdf]
 * Playwright is not a dependency of the app, so its path is passed in.
 * PARTNER, CODE (the partner code) and PASS (their Brand pass) are optional:
 * without them the guide is generic and says the code is in the email. They
 * are filled into the page here, never written into the HTML, which is public.
 */
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
(async () => {
  const out = process.argv[2] || path.join(__dirname, "MTRLZD-Partner-Guide.pdf");
  const fill = { partner: process.env.PARTNER || "", code: process.env.CODE || "", pass: process.env.PASS || "" };
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto("file://" + path.join(__dirname, "creator-platforms.html"));
  await page.evaluate((f) => {
    for (const el of document.querySelectorAll("[data-fill]")) el.textContent = f[el.dataset.fill] || el.dataset.default || "";
    for (const el of document.querySelectorAll("[data-if]")) if (!f[el.dataset.if]) el.remove();
    for (const el of document.querySelectorAll("[data-if-not]")) if (f[el.dataset.ifNot]) el.remove();
  }, fill);
  await page.evaluate(() => document.fonts.ready);
  // A page whose content runs past the sheet is clipped silently, so say so.
  const over = await page.evaluate(() => [...document.querySelectorAll(".page")].map((p, i) => {
    const foot = p.querySelector(".foot").getBoundingClientRect().top;
    const last = Math.max(...[...p.children].filter((e) => !e.classList.contains("foot")).map((e) => e.getBoundingClientRect().bottom));
    return { page: i + 1, spare: Math.round(foot - last) };
  }));
  console.log(JSON.stringify(over));
  if (over.some((o) => o.spare < 8)) { console.error("A page is too full"); process.exitCode = 1; }
  await page.pdf({ path: out, format: "A4", printBackground: true });
  await browser.close();
  console.log("wrote", out);
})();
