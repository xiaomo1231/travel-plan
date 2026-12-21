// Linux bundle smoke test. A synthetic site exercises mouse input, never a platform login.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { chromium } from "playwright-core";
const owner = randomBytes(32).toString("hex");
const dir = mkdtempSync("/tmp/escape-test-");
Object.assign(process.env, {
  PORT: "0",
  HOST: "127.0.0.1",
  HOST_KEY: "",
  DATA_DIR: dir,
  BROWSER_PROFILE_DIR: dir + "/profiles",
  TRAVEL_VIRTUAL_BROWSER: "1",
  TRAVEL_BROWSER: "chromium",
  TRAVEL_WINDOW_KEY: owner,
});
const executablePath = process.env.TRAVEL_CHROMIUM_PATH || "/usr/bin/chromium";
const launch = chromium.launchPersistentContext.bind(chromium);
let official;
chromium.launchPersistentContext = async (folder, options) => {
  const ctx = await launch(folder, options);
  official = ctx.pages()[0];
  await ctx.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html",
      body: '<body style="background:rgb(28,155,127)" onclick="document.title=123">LOCAL DISPLAY FIXTURE</body>',
    }),
  );
  return ctx;
};
const launchBrowser = chromium.launch.bind(chromium);
chromium.launch = async (opts) => {
  const instance = await launchBrowser(opts);
  if (opts.headless === false) {
    const context = instance.newContext.bind(instance);
    instance.newContext = async (params) => {
      const ctx = await context(params);
      await ctx.route("**/*", (r) =>
        r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: "酒店 双床房 含税总价 ¥288",
        }),
      );
      return ctx;
    };
  }
  return instance;
};
const { server } = await import("../server.js");
const { closeReader } = await import("../browser.js");
if (!server.listening) await once(server, "listening");
const root = "http://127.0.0.1:" + server.address().port;
let b, code;
try {
  b = await chromium.launch({ executablePath, chromiumSandbox: true });
  const p = await b.newPage({
    viewport: { width: 1360, height: 950 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(12500);
  p.on("pageerror", (e) => console.error(e.message));
  p.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 160));
  });
  await p.route("**/*", (r) =>
    new URL(r.request().url()).origin === root ? r.continue() : r.abort(),
  );
  await p.goto(root);
  await p.waitForSelector(".legRow");
  code = await p.evaluate(() => JSON.parse(localStorage.trips)[0].code);
  const click = (a) =>
    p
      .locator('[data-a="' + a + '"]:visible')
      .first()
      .click();
  await click("settings");
  await click("accounts");
  await click("startAccount");
  await p.fill("#deskKey", "invalid");
  await click("connectDesktop");
  await p.waitForSelector('dialog [role=alert]:has-text("口令")');
  assert.equal(await p.locator("#desktopView canvas").count(), 0);
  await p.fill("#deskKey", owner);
  await click("connectDesktop");
  await p.waitForSelector('#desktopView [role=status]:has-text("已连接")');
  const canvas = p.locator("#desktopView canvas").first();
  await p.waitForFunction(() => {
    const c = document.querySelector("#desktopView canvas");
    return (
      c &&
      c.width === 1240 &&
      c.getContext("2d").getImageData(440, 365, 1, 1).data[1] > 120
    );
  });
  await click("zoomWindow");
  await click("zoomWindow");
  await canvas.click();
  await official.waitForFunction(() => document.title === "123");
  await p.keyboard.press("Escape");
  await p.waitForSelector("#desktopView canvas", { state: "detached" });
  assert.ok(
    !JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes(
      owner,
    ),
  );
  await p.locator('[data-a="settings"]:visible').first().click();
  await click("accounts");
  await click("cancelAccount");
  await p.waitForSelector("dialog [data-a=startAccount]");
  await p.keyboard.press("Escape");
  await p.locator('[data-a="tab"]:visible').nth(1).click();
  await click("watches");
  await click("webPrice");
  await p.fill("[name=link]", "https://hotels.ctrip.com/hotels/123.html");
  await p.check("[name=interactive]");
  await p.click("dialog .submit");
  await p.waitForSelector(".remote summary", { timeout: 25000 });
  await p.click(".remote summary");
  await p.fill("#deskKey", owner);
  await click("connectDesktop");
  await p.waitForSelector('#desktopView [role=status]:has-text("已连接")');
  await click("retryPage");
  await p.waitForSelector('.option:has-text("288")');
  await click("endPage");
  console.log(
    "Private window OK: actual Chromium, virtual display, noVNC, mouse input and dismissal",
  );
} finally {
  if (code) await closeReader(code);
  await b?.close();
  server.close();
}
