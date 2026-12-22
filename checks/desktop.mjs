// Local fixtures only. No third-party accounts, real desktop or remote credentials.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";

const key = randomBytes(24).toString("hex");
const dir = mkdtempSync(join(tmpdir(), "trip-desktop-"));
Object.assign(process.env, {
  PORT: "0",
  HOST: "127.0.0.1",
  HOST_KEY: "",
  DATA_DIR: dir,
  BROWSER_PROFILE_DIR: join(dir, "profiles"),
  BROWSER_WINDOW: "1",
  TRAVEL_BROWSER: "chrome",
  TRAVEL_DESKTOP_URL: "https://desk.example.org/view",
  TRAVEL_DESKTOP_EMBED: "1",
  TRAVEL_DESKTOP_KEY: key,
});
const original = chromium.launchPersistentContext.bind(chromium);
chromium.launchPersistentContext = async (folder, opt) => {
  const ctx = await original(folder, { ...opt, headless: true });
  await ctx.route("**/*", (r) => {
    const host = new URL(r.request().url()).hostname;
    if (host === "passport.ctrip.com")
      return r.fulfill({
        status: 302,
        headers: { location: "https://www.ctrip.com/" },
      });
    return r.fulfill({
      contentType: "text/html; charset=utf-8",
      body:
        host === "hotels.ctrip.com"
          ? `<h1>测试酒店</h1><div>1间, 2成人, 0儿童</div>
          <div class="commonRoomCard__test">双床房
            <div class="saleRoomItemBox__test">2份早餐
              <div>均<span class="saleRoomItemBox-priceBox-displayPrice__test">¥266</span></div>
              <button>预订</button>
            </div>
          </div>`
          : "<p>Fixture</p>",
    });
  });
  return ctx;
};
const { server } = await import("../server.js");
if (!server.listening) await once(server, "listening");
const root = "http://127.0.0.1:" + server.address().port;
let b;
try {
  b = await chromium.launch({ channel: "chrome", headless: true });
  const p = await b.newPage({
    viewport: { width: 390, height: 844 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(10000);
  await p.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.origin === root) return r.continue();
    if (u.href === process.env.TRAVEL_DESKTOP_URL)
      return r.fulfill({
        contentType: "text/html",
        body: "<p>Fixture desktop</p>",
      });
    return r.abort();
  });
  const click = (a) =>
    p
      .locator(
        'dialog[open] [data-a="' +
          a +
          '"]:visible, body:not(:has(dialog[open])) main [data-a="' +
          a +
          '"]:visible',
      )
      .first()
      .click();
  await p.goto(root + "/#platforms");
  await p.waitForSelector("dialog [data-a=testPlatform]");
  for (const [product, label] of [
    ["hotel", "按日期查酒店"],
    ["air", "按航线查机票"],
  ]) {
    const button = p.locator(
      'dialog [data-a="testPlatform"][data-id="' + product + '"]',
    );
    assert.equal((await button.innerText()).trim(), label);
  }
  await p.locator('dialog [data-a="startAccount"][data-id="ctrip"]').click();
  await p.locator(".remote summary").click();
  await p.fill("#deskKey", "wrong");
  await click("connectDesktop");
  await p.waitForSelector('dialog [role=alert]:has-text("部署者口令")');
  assert.equal(await p.locator("iframe").count(), 0);
  await p.fill("#deskKey", key);
  await click("connectDesktop");
  await p.frameLocator("iframe").getByText("Fixture desktop").waitFor();
  assert.equal(await p.inputValue("#deskKey"), "");
  assert.ok(
    !JSON.stringify(await p.evaluate(() => ({ ...localStorage }))).includes(
      key,
    ),
  );
  const expires = Number(await p.getAttribute("#deskTime", "data-end"));
  const call = async (expiry) =>
    p.evaluate(
      async (args) => {
        const { token, code } = JSON.parse(localStorage.trips)[0];
        return (
          await fetch("/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ token, code, ...args }),
          })
        ).json();
      },
      { key, expires: expiry, action: "desktop", id: "ctrip" },
    );
  assert.ok((await call(expires - 1)).error);
  assert.ok((await call(expires)).embed);
  await p.keyboard.press("Escape");
  await p.waitForSelector("iframe", { state: "detached" });
  await p.locator('[data-a="settings"]:visible').first().click();
  await click("accounts");
  await click("cancelAccount");
  await p.waitForSelector("dialog [data-a=startAccount]");
  assert.ok((await call(expires)).error);
  await p.keyboard.press("Escape");
  await p.locator('[data-a="tab"][data-id="1"]:visible').first().click();
  await p.locator('[data-a="studioTab"][data-id="2"]:visible').first().click();
  await click("watches");
  await click("webPrice");
  const listing = "https://hotels.ctrip.com/hotels/100.html";
  await p.fill('dialog [name="link"]', listing);
  let first = true;
  await p.route("**/api", (r) => {
    const body = r.request().postDataJSON();
    if (first && body.action === "readPage") {
      first = false;
      return r.fulfill({
        json: {
          source: "携程",
          platformId: "ctrip",
          kind: "price",
          reason: "平台要求登录或验证",
          loginRequired: true,
        },
      });
    }
    return r.continue();
  });
  await p.click("dialog .submit");
  await click("loginToResume");
  await click("confirmAccount");
  await click("resumeReading");
  await p.waitForSelector('dialog:has-text("266")', { timeout: 20000 });
  await click("saveOffer");
  assert.equal(await p.inputValue('dialog [name="query"]'), "测试酒店");
  assert.equal(await p.inputValue('dialog [name="match"]'), "双床房");
  assert.equal(await p.inputValue('dialog [name="adults"]'), "2");
  assert.equal(await p.inputValue('dialog [name="amount"]'), "");
  assert.equal(await p.inputValue('dialog [name="target"]'), "");
  await click("backToOffers");
  await click("endPage");
  await p.waitForSelector('dialog:has-text("本次浏览已结束")');
  console.log("平台登录后恢复查价通过");
  console.log("桌面入口检查通过 · 授权、窗口匹配、跨源嵌入、关闭与撤销");
} finally {
  await b?.close();
  server.close();
}
