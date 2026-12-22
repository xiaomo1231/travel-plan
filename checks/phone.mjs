// Isolated local app and synthetic platform pages. No session from the host.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync } from "node:fs";
import { once } from "node:events";
const dir = mkdtempSync(join(tmpdir(), "trip-mobile-"));
Object.assign(process.env, {
  DATA_DIR: dir,
  BROWSER_PROFILE_DIR: join(dir, "profiles"),
  PORT: "0",
  HOST: "127.0.0.1",
  HOST_KEY: "",
  TRAVEL_BROWSER: process.env.PHONE_BROWSER || "chrome",
  TRAVEL_VIRTUAL_BROWSER: "",
  BROWSER_WINDOW: "",
  TRIP_PUBLIC_URL: "",
  WEB_PUSH_CONTACT: "",
  TRIP_GATEWAY_KEY: "",
  SERPAPI_KEY: "",
  AI_BASE: "https://model.invalid/v1",
  AMAP_KEY: "",
  OSRM_URL: "",
});
const browser = await chromium.launch({
  channel: process.env.TRAVEL_BROWSER,
  headless: true,
  chromiumSandbox: true,
});
const launch = chromium.launch.bind(chromium);
chromium.launch = async (opts) => {
  const instance = await launch({ ...opts, headless: true });
  const create = instance.newContext.bind(instance);
  instance.newContext = async (params) => {
    const ctx = await create(params);
    await ctx.route("**/*", (r) => {
      const u = new URL(r.request().url());
      const serve = (body) =>
        r.fulfill({ contentType: "text/html; charset=utf-8", body });
      if (
        u.hostname === "www.xiaohongshu.com" &&
        u.pathname === "/search_result"
      )
        return serve(
          '<a href="/explore/abcdef0123456789abcdef01?xsec_token=onlyForFixture&amp;debug=drop">交通茶馆</a>',
        );
      if (u.hostname === "www.xiaohongshu.com")
        return serve(
          u.searchParams.get("xsec_token") === "onlyForFixture" &&
            !u.searchParams.has("debug")
            ? '<h1>黄桷坪</h1><div id="detail-desc">先到交通茶馆喝茶，沿小巷步行去美术馆看展览。</div>'
            : "请完成安全验证",
        );
      if (u.hostname === "www.douyin.com")
        return serve(
          '<h1>山城半日</h1><div data-e2e="video-desc">下午从李子坝步行去鹅岭二厂，留足拍照时间。</div>',
        );
      if (u.hostname === "www.dianping.com")
        return serve(
          '<h1>茶馆小吃</h1><div class="score">4.6</div><div>人均 ¥31</div><p class="address">重庆市九龙坡区黄桷坪街道</p>',
        );
      if (u.hostname === "hotel.meituan.com")
        return serve(
          '<h1>南岸酒店</h1><div class="room-item"><p>精致双床房</p><p class="price">¥228</p><p>无早餐</p><p>立即预订</p></div>',
        );
      if (u.hostname === "flights.ctrip.com")
        return serve(
          '<div class="flight-box"><div>MU1234</div><p>上海 10:20 重庆 13:50</p><div class="flight-operate"><span class="price">¥598</span></div><button>订票</button></div>',
        );
      if (u.hostname === "search.bilibili.com")
        return r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<a href="https://www.bilibili.com/video/BV12345/?p=2&tracking=remove">山城摄影</a><a href="https://www.bilibili.com/account/">不应出现</a>',
        });
      if (u.hostname === "hotels.ctrip.com")
        return r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<h1>江边酒店</h1><input type="date" value="2029-05-20"><input type="date" value="2029-05-23"><p>1间，2成人，0儿童</p><div class="commonRoomCard__local">双床房<div class="saleRoomItemBox__local"><p>含税总价 <span class="saleRoomItemBox-priceBox-displayPrice__test">￥930</span></p><p>预订</p></div></div>',
        });
      return r.abort();
    });
    return ctx;
  };
  return instance;
};
const upstream = globalThis.fetch;
const modelRequests = [];
globalThis.fetch = async (url, opts) => {
  const u = new URL(url);
  if (u.hostname === "127.0.0.1" || u.hostname === "localhost")
    return upstream(url, opts);
  if (u.href !== "https://model.invalid/v1/chat/completions")
    throw Error("检查禁止外部请求");
  const context = JSON.parse(
    JSON.parse(opts.body).messages[1].content.split("\n")[0],
  );
  modelRequests.push(context.work);
  const plans = [
    {
      name: "山城午后",
      items: [
        { title: "不应该出现的行程", d: 0, time: "08:00" },
        { title: "交通茶馆", category: "用餐", d: 1, time: "12:00", stay: 60 },
        {
          title: "黄桷坪涂鸦街",
          category: "游玩",
          d: 1,
          time: "13:30",
          stay: 60,
        },
      ],
    },
  ];
  return Response.json({
    choices: [{ message: { content: JSON.stringify({ plans }) } }],
  });
};
const { server } = await import("../server.js");
if (!server.listening) await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
const errors = [];
const page = await browser.newPage({
  viewport: { width: 375, height: 812 },
  hasTouch: true,
  isMobile: true,
  locale: "zh-CN",
});
page.setDefaultTimeout(15000);
page.on("pageerror", (e) => {
  errors.push(e.message);
  console.error(e.message);
});
const click = async (name, id = null) => {
  const locator = page
    .locator(
      '[data-a="' +
        name +
        '"]' +
        (id !== null ? '[data-id="' + id + '"]' : "") +
        ":visible",
    )
    .first();
  await locator.click();
};
const title = () => page.locator("dialog[open] h2").textContent();
const close = () => click("close");
const submit = () => page.locator("dialog[open] button.submit").click();
async function fits() {
  const dimensions = await page.evaluate(() => {
    const node =
      document.querySelector("dialog[open]") || document.documentElement;
    return [node.clientWidth, node.scrollWidth];
  });
  assert.ok(
    dimensions[1] <= dimensions[0] + 2,
    "horizontal overflow " + dimensions.join("/"),
  );
}
try {
  await page.route("**/*", (r) =>
    new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
  );
  await page.goto(url);
  await page.locator("#roadPanel .roadStop").waitFor();
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  for (const width of [320, 375, 430]) {
    await page.setViewportSize({ width, height: 812 });
    await fits();
    if (process.env.PHONE_CAPTURE)
      await page.screenshot({ path: join(dir, width + ".png") });
  }
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "journey.png") });
  await page.setViewportSize({ width: 320, height: 740 });
  await click("toggleMap");
  await page.locator(".showing aside").waitFor();
  await click("toggleMap");
  await page.locator("#roadPanel").waitFor();
  await click("day", 1);
  await fits();
  await click("scheduleTry");
  await page.fill('dialog [name="depart"]', "11:40");
  await page.fill('dialog [name="approach"]', "0");
  await page.click(".trialDeadline summary");
  await page.selectOption('dialog [name="limitStop"]', { index: 2 });
  await page.fill('dialog [name="limitTime"]', "13:05");
  await page.locator("#simulation").waitFor();
  await page.fill('dialog [name="depart"]',"12:05");
  await click("repairTry",0);
  await page.locator(".trimmed").first().waitFor();
  await page.locator(".travelFix").scrollIntoViewIfNeeded();
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "timing.png") });
  await click("delayTry", 0);
  assert.equal(await page.inputValue("[name=limitStop]"), "");
  await close();
  await click("day", 0);
  await click("inbox");
  await click("phoneSettings");
  await page.getByText("请让部署者设置", { exact: false }).waitFor();
  await fits();
  await close();
  await click("pocket");
  await click("tripCalendar");
  await submit();
  assert.match(await title(), /核对日历/);
  await fits();
  await close();
  await click("pocket");
  await click("slipBook");
  await page.locator("dialog [data-a=keepSlip]").waitFor();
  await click("keepSlip");
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: 120, height: 140 },
  });
  await page.setInputFiles('dialog input[type="file"]', {
    name: "sample.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page.fill('dialog [name="label"]', "早餐");
  await submit();
  await click("seeSlip");
  await click("fillSlip");
  assert.equal(await page.inputValue('dialog input[name="title"]'), "早餐");
  await page.fill('dialog input[name="amount"]', "12.50");
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await click("pocket");
  await click("slipBook");
  await page.locator("dialog [data-a=keepSlip]").waitFor();
  assert.match(await title(), /本机票夹/);
  assert.equal(await page.locator(".pocketSlip").count(), 0);
  await close();
  await click("tab", 1);
  await click("config");
  await page.fill('dialog [name="key"]', "fixture-only");
  await submit();
  await page.locator(".routeSheet summary").first().click();
  await click("generate", 0);
  await page.check('dialog input[value="深度"]');
  await page.check('dialog [name="partial"]');
  await page.selectOption('dialog [name="firstDay"]', "1");
  assert.equal(await page.inputValue('dialog [name="lastDay"]'), "1");
  assert.match(
    await page.locator(".refineCount").textContent(),
    /重排 1 天.*2 次/,
  );
  await fits();
  if (process.env.PHONE_CAPTURE) {
    await page.screenshot({ path: join(dir, "scope.png") });
    await page.setViewportSize({ width: 1340, height: 900 });
    await fits();
    await page.screenshot({ path: join(dir, "desktop.png") });
    await page.setViewportSize({ width: 320, height: 740 });
  }
  await submit();
  await click("previewDraft");
  await page.locator("dialog[open] h2").filter({hasText:"审阅规划草稿"}).waitFor();
  assert.deepEqual(
    modelRequests.map((x) => x.range),
    [
      [1, 1],
      [1, 1],
    ],
  );
  const draft = await page.locator("dialog").textContent();
  assert.match(draft, /交通茶馆/);
  assert.match(draft, /重庆北站北广场/);
  assert.doesNotMatch(draft, /不应该出现/);
  await close();
  await click("studioTab", 1);
  await click("findGuidePages");
  await fits();
  await click("openSearch", 2);
  await page.locator(".foundPages label").first().waitFor();
  assert.equal(await page.locator(".foundPages label").count(), 1);
  await page.locator(".foundPages input").check();
  await click("useFound");
  assert.equal(
    await page.inputValue("dialog [name=links]"),
    "https://www.bilibili.com/video/BV12345/?p=2",
  );
  await close();
  await click("findGuidePages");
  await page.check("dialog [name=keepNote]");
  await click("openSearch", 0);
  await page
    .locator(".foundPages label")
    .filter({ hasText: "交通茶馆" })
    .waitFor();
  assert.doesNotMatch(
    await page.locator("dialog").innerHTML(),
    /onlyForFixture/,
  );
  await page
    .locator(".foundPages>div")
    .filter({ hasText: "交通茶馆" })
    .locator("button")
    .click();
  await submit();
  await page.locator("dialog [name=text]").waitFor();
  assert.match(await page.inputValue("dialog [name=text]"), /美术馆/);
  assert.doesNotMatch(
    await page.locator("dialog").innerHTML(),
    /onlyForFixture/,
  );
  await close();
  const localRequest = async (kind, link) => {
    const session = await page.evaluate(
      () => JSON.parse(localStorage.trips)[0],
    );
    const response = await fetch(url + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...session, action: "readPage", kind, link }),
    });
    const r = await response.json();
    assert.ok(!r.error && !r.reason, r.error || r.reason);
    return r;
  };
  assert.match(
    (
      await localRequest(
        "guide",
        "https://www.douyin.com/video/1234567890123456",
      )
    ).text,
    /鹅岭二厂/,
  );
  assert.equal(
    (await localRequest("guide", "https://www.dianping.com/shop/abcde")).spot
      .perPerson,
    31,
  );
  assert.equal(
    (await localRequest("price", "https://hotel.meituan.com/hotel/678"))
      .offers[0].price,
    228,
  );
  assert.equal(
    (
      await localRequest(
        "price",
        "https://flights.ctrip.com/online/list/oneway-sha-ckg?depdate=2029-05-20&adult=1",
      )
    ).offers[0].flightNumber,
    "MU1234",
  );
  await click("studioTab", 2);
  await click("watches");
  await click("monitorBatch", "酒店");
  await page.fill("dialog [name=query]", "江边酒店");
  await page.fill("dialog [name=target]", "270");
  await click("findForMonitor");
  await click("backToMonitor");
  await page.locator("dialog [name=target]").waitFor();
  assert.equal(await page.inputValue("dialog [name=target]"), "270");
  assert.equal(await page.inputValue("dialog [name=query]"), "江边酒店");
  await close();
  await click("webPrice");
  await click("testPlatform", "hotel");
  await page.fill("dialog [name=hotel]", "12345");
  await page.fill("dialog [name=dateIn]", "2029-05-20");
  await page.fill("dialog [name=dateOut]", "2029-05-23");
  await submit();
  await page.locator("dialog .option").first().waitFor();
  assert.match(
    await page.locator("dialog .option").first().textContent(),
    /930.*含税总价/,
  );
  await close();
  await click("tab", 0);
  await click("shareDay");
  page.once("dialog", (dialog) => dialog.accept());
  await click("makeBrief");
  const share = await page.inputValue("dialog [name=link]");
  const friend = await browser.newPage({
    viewport: { width: 320, height: 720 },
    isMobile: true,
    hasTouch: true,
  });
  friend.setDefaultTimeout(6000);
  await friend.route("**/*", (r) =>
    new URL(r.request().url()).origin === url ? r.continue() : r.abort(),
  );
  try {
    await friend.goto(share);
    await friend.fill("#groupQuestion input", "晚15分钟出发来得及吗");
    await friend.click("#groupQuestion button");
    await friend
      .locator('[aria-pressed="true"]')
      .filter({ hasText: "晚 15 分钟" })
      .waitFor({ timeout: 2000 });
  } finally {
    await friend.close();
  }
  await close();
  // 模拟系统把单张截图分享给已安装的网页，检查跨页面交接和保存前确认。
  await page.evaluate(() => {
    const form = document.createElement("form");
    form.action = "/receive";
    form.method = "post";
    form.enctype = "multipart/form-data";
    form.id = "fixtureShare";
    const input = document.createElement("input");
    input.type = "file";
    input.name = "receipt";
    form.append(input);
    document.body.append(form);
  });
  await page.setInputFiles("#fixtureShare input", {
    name: "sample.png",
    mimeType: "image/png",
    buffer: png,
  });
  await page.evaluate(() => document.querySelector("#fixtureShare").submit());
  await page
    .locator("dialog[open] h2")
    .filter({ hasText: "收到一张图片" })
    .waitFor();
  await page.locator("dialog .slipPreview").evaluate((img) => img.decode());
  await close();
  await page.route("**/api", (route) =>
    route.fulfill({ status: 503, body: "unavailable" }),
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .getByText("离线 · 可暂存", { exact: true })
    .waitFor({ state: "attached" });
  await page.unroute("**/api");
  await page.context().setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator("#roadPanel").waitFor();
  await click("pocket");
  await click("offlineSettings");
  await page.getByText("离线页面文件齐全").waitFor();
  await fits();
  await close();
  await click("pocket");
  await click("slipBook");
  await page.locator("dialog [data-a=keepSlip]").waitFor();
  assert.match(await title(), /本机票夹/);
  assert.deepEqual(errors, []);
  console.log("手机流程、离线缓存和模拟平台检查完成");
  if (process.env.PHONE_CAPTURE) console.log(join(dir, "journey.png"));
} catch (e) {
  console.log(
    "页面状态",
    await page
      .locator("dialog[open]")
      .innerText({ timeout: 500 })
      .catch(() => "无对话框"),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
