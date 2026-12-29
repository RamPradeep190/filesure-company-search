import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.E2E_URL ?? "http://localhost:5173/";
const OUT_DIR =
  process.env.E2E_SCREENSHOT_DIR ??
  path.join(os.tmpdir(), "filesure-e2e-screenshots");

mkdirSync(OUT_DIR, { recursive: true });

async function checkOverflow(page, label) {
  return page.evaluate((lbl) => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    return { lbl, sw, iw, overflow: sw > iw };
  }, label);
}

async function run() {
  const checks = [];
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const dialogs = [];

  const record = (name, ok, detail = "") => {
    checks.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} | ${name}${detail ? " — " + detail : ""}`);
  };

  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();

  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  page.on("response", (r) => {
    if (r.status() >= 400) failedRequests.push(`${r.status()} ${r.url()}`);
  });
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    await d.dismiss();
  });

  const input = page.getByLabel("Search companies");
  const stateSelect = page.getByLabel("state", { exact: true });
  const statusSelect = page.getByLabel("status", { exact: true });

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.waitForSelector(".examples button", { timeout: 10000 });
  await page.waitForTimeout(700);

  // 1. Hero homepage + Scout + Navigation
  const homeOv = await checkOverflow(page, "desktop-home-1440");
  record("Desktop 1440 home loads without overflow", !homeOv.overflow, `${homeOv.sw}/${homeOv.iw}`);
  record("Hero headline present", (await page.locator("h1").innerText()).includes("Find the right company"));
  record("Scout component rendered", (await page.locator(".scout").count()) === 1);
  record("Explore nav rendered", (await page.locator("header nav button").count()) === 4);
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-home.png"), fullPage: false });

  // 2. Scroll tour sections (Name History, About Us flipping card, Compare)
  await page.locator("#history").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-history.png"), fullPage: false });

  await page.locator("#about").scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  const firstCard = page.locator(".roleCard").first();
  await firstCard.click();
  await page.waitForTimeout(650);
  record("About Us feature card flips on click", (await firstCard.getAttribute("aria-expanded")) === "true");
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-about.png"), fullPage: false });

  await page.locator("#compare").scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-compare-section.png"), fullPage: false });

  // 3. Search help modal
  await page.getByRole("button", { name: "Search help" }).click();
  await page.waitForTimeout(250);
  record("Search help dialog opens with 6 examples", (await page.locator("dialog.guide > div > button").count()) === 6);
  await page.locator("dialog.guide").getByRole("button", { name: "Close" }).click();
  await page.waitForTimeout(150);

  // 4. Current name search & pagination & copy CIN
  await input.fill("Manthan Logistics");
  await page.waitForTimeout(350);
  const manthanStatus = await page.locator(".count").innerText();
  record("Manthan Logistics returns 7 companies", manthanStatus.includes("7 companies"), manthanStatus);
  await page.locator("article").first().locator("button.cin").click();
  await page.waitForTimeout(200);
  record("Copy CIN shows Copied status", (await page.locator("article").first().locator("button.cin small").innerText()) === "Copied");
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-results.png"), fullPage: false });

  // 5. Side-by-side comparison modal on exact duplicate pair
  await input.fill("Devgiri Chemicals Private Limited");
  await stateSelect.selectOption("Tamil Nadu");
  await statusSelect.selectOption("Active");
  await page.waitForTimeout(250);
  const devgiriCards = page.locator("article");
  record("Devgiri TN Active shows 2 records", (await devgiriCards.count()) === 2);
  await devgiriCards.nth(0).getByLabel("Compare").check();
  await devgiriCards.nth(1).getByLabel("Compare").check();
  await page.waitForTimeout(150);
  await page.locator("aside").getByRole("button", { name: /Compare \(2\/2\)/i }).click();
  await page.waitForTimeout(250);
  record("Compare dialog opens with diff highlights", (await page.locator("dialog.compare .diff").count()) > 0);
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-compare-modal.png"), fullPage: false });
  await page.locator("dialog.compare").getByRole("button", { name: "Close" }).click();
  await page.locator("aside").getByRole("button", { name: "Clear comparison" }).click();

  // 6. Previous name search
  await page.getByRole("button", { name: "Clear filters" }).click();
  await input.fill("Everline Foods Pvt Ltd");
  await page.waitForTimeout(250);
  const oldCard = await page.locator("article").first().innerText();
  record("Previous name lookup finds Quillon Agro", oldCard.includes("Quillon Agro India Private Limited") && oldCard.includes("Matched previous name"));
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-old-name.png"), fullPage: false });

  // 7. Typo tolerance + false-positive guard
  await input.fill("Zpehyrus Logsitics");
  await page.waitForTimeout(200);
  record("Typo Zpehyrus Logsitics recovers Zephyrus Logistics", (await page.locator("article").first().innerText()).includes("Zephyrus Logistics"));

  await input.fill("Aarohn Foods");
  await page.waitForTimeout(200);
  const aarohnText = await page.locator("main").innerText();
  record("Typo Aarohn Foods excludes Manthan Foods", aarohnText.includes("Aarohan Foods") && !aarohnText.includes("Manthan Foods"));

  // 8. Controlled CIN typo + approximate warning + middle segment
  await input.fill("U61825MH1991PTC101234");
  await page.waitForTimeout(250);
  const cinWarn = await page.locator("article .warning").innerText();
  record("1-digit CIN typo shows verification warning", cinWarn.includes("Approximate CIN match"));
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-approx-cin.png"), fullPage: false });

  await input.fill("MH1991PTC");
  await page.waitForTimeout(200);
  record("Middle CIN fragment MH1991PTC returns matches", (await page.locator("article").count()) >= 1);

  // 9. Filter conflict -> Clear filters keeps query
  await input.fill("Bluepeak Chemicals");
  await stateSelect.selectOption("Karnataka");
  await page.waitForTimeout(250);
  const conflictText = await page.locator("article.empty").innerText();
  record("Filter conflict explains matches exist outside filters", conflictText.includes("2 matching companies exist"));
  await page.locator("article.empty").getByRole("button", { name: "Clear filters" }).click();
  await page.waitForTimeout(200);
  record("Clear filters restores 2 results keeping query", (await page.locator("article").count()) === 2);

  // 10. Zero results, long input, XSS, symbols, whitespace
  await input.fill("Nilgirica Software");
  await page.waitForTimeout(200);
  record("Zero results communicates next steps", (await page.locator("article.empty").innerText()).includes("No matching companies found"));
  await page.screenshot({ path: path.join(OUT_DIR, "new-desktop-no-results.png"), fullPage: false });

  await input.fill("A".repeat(5000));
  await page.waitForTimeout(200);
  record("5000-char input triggers Trim search", (await page.locator("article.empty").innerText()).includes("Trim search"));
  await page.locator("article.empty").getByRole("button", { name: "Trim search" }).click();
  await page.waitForTimeout(150);
  record("Trim search reduces input to 120 chars", (await input.inputValue()).length === 120);

  await input.fill("<script>alert(1)</script>");
  await page.waitForTimeout(150);
  record("XSS payload does not execute", dialogs.length === 0 && (await page.locator("article.empty").count()) === 1);

  await input.fill("!!!@@@###");
  await page.waitForTimeout(150);
  record("Symbols-only shows invalid input guidance", (await page.locator("article.empty").innerText()).includes("No searchable characters found"));

  await input.fill("   ");
  await page.waitForTimeout(150);
  record("Whitespace-only stays in home state", (await page.locator("main.home").count()) === 1);

  // 11. Keyboard shortcuts
  await input.blur();
  await page.keyboard.press("/");
  record("Keyboard '/' focuses search", (await page.evaluate(() => document.activeElement === document.querySelector(".bar input"))));
  await page.keyboard.type("Girnar");
  await page.keyboard.press("Escape");
  record("Keyboard 'Escape' clears search", (await input.inputValue()) === "");

  // 12. Responsive widths: 1024, 768, 390, 320
  for (const [w, h, shot] of [
    [1024, 768, null],
    [768, 1024, "new-tablet-768.png"],
    [390, 844, "new-mobile-home-390.png"],
    [320, 720, "new-mobile-home-320.png"],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.locator(".logo").click();
    await page.waitForTimeout(250);
    const ov = await checkOverflow(page, `home-${w}`);
    record(`Viewport ${w}px home no overflow`, !ov.overflow, `${ov.sw}/${ov.iw}`);
    if (shot) await page.screenshot({ path: path.join(OUT_DIR, shot), fullPage: false });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await input.fill("Manthan Logistics");
  await page.waitForTimeout(250);
  const mResOv = await checkOverflow(page, "results-390");
  record("Mobile 390px results no overflow", !mResOv.overflow, `${mResOv.sw}/${mResOv.iw}`);
  await page.screenshot({ path: path.join(OUT_DIR, "new-mobile-results-390.png"), fullPage: false });

  record("Zero console errors", consoleErrors.length === 0, consoleErrors.join(" | "));
  record("Zero page errors", pageErrors.length === 0, pageErrors.join(" | "));
  record("Zero failed HTTP requests", failedRequests.length === 0, failedRequests.join(" | "));

  const failed = checks.filter((c) => !c.ok).length;
  console.log(`\nSUMMARY: ${checks.length - failed}/${checks.length} passed, ${failed} failed`);
  await browser.close();
  process.exitCode = failed > 0 ? 1 : 0;
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
