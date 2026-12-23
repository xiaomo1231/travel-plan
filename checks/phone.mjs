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
  TRIP_BACKUP_DIR: "",
  TRAVEL_BROWSER: process.env.PHONE_BROWSER || "chrome",
  TRAVEL_VIRTUAL_BROWSER: "",
  BROWSER_WINDOW: "",
  TRIP_PUBLIC_URL: "",
  WEB_PUSH_CONTACT: "",
  TRIP_GATEWAY_KEY: "fixture-qq-phone-only-12345678901234",
  SERPAPI_KEY: "",
  AI_BASE: "https://model.invalid/v1",
  GOOGLE_ROUTES_KEY: "fixture",
  AVIATIONSTACK_KEY: "fixture",
  AMAP_KEY: "fixture",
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
      if (u.hostname === "www.dianping.com" && u.pathname === "/hotel/56788")
        return serve(`<h1>山城旅馆</h1><input placeholder="入住时间" value="${u.searchParams.get("checkin")}"><input placeholder="离店时间" value="${u.searchParams.get("checkout")}"><p>1间房，2成人</p>
        <article class="room-card"><h3 class="room-name">江景双床房</h3>
        <div data-testid="rate-item">双早<div>含税总价 <span class="price">¥498</span></div><button>预订</button></div></article>`);
      if (u.hostname === "www.dianping.com" && u.pathname === "/hotel/56789")
        return serve(`<h1>山城旅馆</h1><input placeholder="入住时间" value="2031-09-03"><input placeholder="离店时间" value="2031-09-05"><p>1间房，2成人</p>
        <article class="room-card"><h3 class="room-name">江景双床房</h3>
        <div data-testid="rate-item">无早<div>含税总价 <span class="price">¥450</span></div><button>立即预订</button></div>
        <div data-testid="rate-item">双早<div>含税总价 <span class="price">¥498</span></div><button>预订</button></div>
        <div data-testid="rate-item">售罄<div>含税总价 <span class="price">¥50</span></div><button>预订</button></div></article>`);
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
      if (u.hostname === "www.bilibili.com")
        return serve(
          '<h1>山城半日</h1><div class="video-desc-container">走过小路去美术馆喝下午茶</div><div class="chapter-item"><span>02:40</span><span>交通茶馆</span></div><div class="chapter-item"><span>03:10</span><span>南岸新艺馆</span></div>',
        );
      if (u.hostname === "live.douyin.com")
        return serve(
          '<h1>山城酒店直播</h1><div class="product-card">山城酒店双人住宿 原价 ¥298 到手价 ¥168 立即抢购</div><div class="product-card">山城酒店双人住宿 预付款 ¥1 立即抢购</div><div class="product-card">山城酒店住宿 直播价 ¥158 到手价 ¥99 立即抢购</div><div class="chatroom"><div class="product-card">酒店双人住宿 到手价 ¥2 立即抢购</div></div>',
        );
      if (u.hostname === "search.bilibili.com")
        return r.fulfill({
          contentType: "text/html; charset=utf-8",
          body: '<a href="https://www.bilibili.com/video/BV12345/?p=2&tracking=remove">山城摄影</a><a href="https://www.bilibili.com/account/">不应出现</a>',
        });
      if (u.hostname === "hotels.ctrip.com" && u.pathname === "/hotels/list") {
        if (
          u.searchParams.has("tracking") ||
          u.searchParams.get("city") !== "4"
        )
          return r.abort();
        return serve(
          '<section data-hotel-id="12345"><h3>江边酒店</h3></section><aside data-hotel-id="12346"><h3>广告酒店</h3></aside>',
        );
      }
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
  if (u.hostname === "restapi.amap.com") {
    if (u.pathname.endsWith("/place/text")) {
      const name = u.searchParams.get("keywords");
      return Response.json({
        status: "1",
        pois: [
          { name, location: "106.568,29.581", address: "样例门店 A" },
          {
            name: name + "二店",
            location: "106.596,29.575",
            address: "样例门店 B",
          },
        ],
      });
    }
    return Response.json({
      status: "1",
      route: {
        paths: [
          {
            distance: 1000,
            duration: 720,
            steps: [{ instruction: "前往站点" }],
          },
        ],
        transits: [{ distance: 1180, duration: 900, cost: 4 }],
        taxi_cost: 21,
      },
    });
  }
  if (u.hostname === "routes.googleapis.com")
    return Response.json({
      routes: [
        {
          duration: "2200s",
          distanceMeters: 15800,
          legs: [
            {
              steps: [
                { navigationInstruction: { instructions: "沿站内指引乘车" } },
              ],
            },
          ],
        },
      ],
    });
  if (u.href !== "https://model.invalid/v1/chat/completions")
    throw Error("检查禁止外部请求");
  const context = JSON.parse(
    JSON.parse(opts.body).messages[1].content.split("\n")[0],
  );
  if (Array.isArray(context)) {
    assert.deepEqual(Object.keys(context[0]).sort(), ["day", "title"]);
    return Response.json({
      choices: [{ message: { content: "我们在山城走了两站。" } }],
    });
  }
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
  const session = await page.evaluate(() => JSON.parse(localStorage.trips)[0]);
  const app = async (action, p = {}) => {
    const resp = await fetch(url + "/api", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...session, action, ...p }),
    });
    const data = await resp.json();
    assert.ok(!data.error, data.error);
    return data;
  };
  await page.context().grantPermissions(["geolocation"], { origin: url });
  await page
    .context()
    .setGeolocation({ latitude: 29.53896, longitude: 106.51922, accuracy: 15 });
  await click("map");
  await click("driverCard");
  await page.locator(".driverCard").waitFor();
  await fits();
  await page.locator("dialog [data-a=map]").click();
  await click("googleHere");
  await page
    .locator("#hereResult .routeResult summary")
    .filter({ hasText: "37 分钟" })
    .waitFor();
  assert.ok(!JSON.stringify(await app("get")).includes("29.53896"));
  await fits();
  await close();
  await click("stopParty");
  await fits();
  await click("tellParty", 2);
  await page.locator(".partyStrip.waiting").waitFor();
  let warned = "";
  page.once("dialog", async (dialog) => {
    warned = dialog.message();
    await dialog.dismiss();
  });
  await click("teamDone");
  assert.match(warned, /等一等/);
  assert.equal(!!(await app("get")).items[0].done, false);
  await click("stopParty");
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({
      animations: "disabled",
      path: join(dir, "party.png"),
    });
  await click("tellParty", 3);
  await page.locator(".partyStrip.waiting").waitFor({ state: "detached" });
  await click("tab", 2);
  await click("profile");
  const teamBefore = await app("get");
  await page.fill("dialog [name=arrival]", teamBefore.start + "T10:20");
  await page.fill("dialog [name=transfer]", "50");
  await page.check("dialog [name=shareArrival]");
  await page.locator("#myRoute summary").click();
  await page.fill("dialog [data-end=from]", "临时查询不保存");
  await page.fill("dialog [data-end=to]", "重庆北站");
  await click("googleTransfer");
  await page
    .locator("#routeOutput")
    .getByText(/37 分钟/)
    .waitFor();
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "arrival.png") });
  await click("resolveTransfer");
  await page.selectOption("#toPick", "1");
  await click("amapTransfer");
  await page
    .locator("#routeOutput")
    .getByText(/公交 · 15 分钟/)
    .waitFor();
  await fits();
  await click("applyTransfer", 15);
  assert.equal(await page.inputValue("dialog [name=transfer]"), "15");
  await page.fill("dialog [name=transfer]", "50");
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  const arrived = await app("get");
  assert.equal(arrived.arrivalPlan.time, "11:10");
  assert.doesNotMatch(JSON.stringify(arrived), /临时查询不保存/);
  await click("tab", 0);
  const initial = await app("batchRead", {
    links: "https://www.bilibili.com/video/BV12345/?p=2&token=drop",
  });
  const gid = initial.guideBatch[0].id;
  let guide;
  for (let i = 0; i < 100; i++) {
    guide = await app("guideDraft", { id: gid });
    if (["ready", "failed"].includes(guide.state)) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(guide.state, "ready", guide.reason);
  assert.ok(guide.spots.some((s) => s.includes("交通茶馆")));
  const shared = await app("shareGuide", {
    id: gid,
    rev: initial.rev,
    text: "山城半日",
    spots:
      "交通茶馆｜营业时间 13:00-19:00\n南岸新艺馆｜可避雨\n无依据地点｜手动补充",
  });
  assert.equal(shared.notes[0].origin.cues.length, 2);
  assert.deepEqual(shared.notes[0].origin.cues[0].times, ["02:40"]);
  assert.doesNotMatch(JSON.stringify(shared.notes[0]), /token=drop/);
  await page.reload();
  await page.locator("#roadPanel").waitFor();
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
  await page.fill('dialog [name="depart"]', "12:05");
  await click("repairTry", 0);
  await page.locator(".trimmed").first().waitFor();
  await page.locator(".travelFix").scrollIntoViewIfNeeded();
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "timing.png") });
  await click("delayTry", 0);
  assert.equal(await page.inputValue("[name=limitStop]"), "");
  await close();
  const reportStop = await page.locator(".roadStop").getAttribute("data-id");
  await click("changePlan", reportStop);
  await click("condition", reportStop);
  await page.fill("dialog [name=wait]", "35");
  await submit();
  await page
    .locator("#roadPanel .fieldAlert")
    .filter({ hasText: "35 分钟" })
    .first()
    .click();
  assert.equal(await page.inputValue("dialog [name=waitHere]"), "35");
  await click("clearQueue");
  assert.equal(await page.inputValue("dialog [name=waitHere]"), "0");
  await click("useQueue");
  assert.equal(await page.inputValue("dialog [name=waitHere]"), "35");
  await fits();
  await close();
  const altStop = await page
    .locator(".upcoming")
    .first()
    .getAttribute("data-id");
  await click("stop", altStop);
  await click("stopThread", altStop);
  await page.fill("dialog [name=text]", "小队这站集合");
  await submit();
  await page.locator("dialog [data-a=replyPost]").waitFor();
  await click("replyPost");
  await fits();
  await page.fill("dialog [name=text]", "同意这个安排");
  await submit();
  await page
    .locator("dialog .entry")
    .filter({ hasText: "同意这个安排" })
    .waitFor();
  await close();
  await click("stop", altStop);
  await click("idea", altStop);
  await page.click(".guideSwap summary");
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "saved.png") });
  await page
    .locator(".guideSwap button")
    .filter({ hasText: "南岸新艺馆" })
    .click();
  assert.equal(await page.inputValue("dialog [name=title]"), "南岸新艺馆");
  await click("resolveSwap");
  await page.locator("#swapRoute").getByText("样例门店 B").waitFor();
  await click("trialBranch");
  await page.locator("#swapRoute .trialDetails").waitFor();
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({ path: join(dir, "branch.png") });
  await page.fill("dialog [name=why]", "下雨找室内");
  await submit();
  await click("roadIdeas");
  await page.locator(".swapRow").filter({ hasText: "南岸新艺馆" }).waitFor();
  assert.match(await page.locator(".swapRow").textContent(), /03:10/);
  const idea = (await app("get")).ideas[0];
  assert.equal(idea.around.summary.after.segments.length, 2);
  assert.ok(idea.around.summary.after.minutes > 0);
  assert.match(idea.alt.guide, /样例门店 A/);
  await fits();
  if (process.env.PHONE_CAPTURE) {
    await page
      .locator("dialog")
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await page.screenshot({ path: join(dir, "proposal.png") });
  }
  await page.click("dialog [data-a=no]");
  await page.locator("dialog").waitFor({ state: "hidden" });
  await click("day", 0);
  await click("inbox");
  await click("chat");
  const qq = async (q, op) => {
    const response = await fetch(url + "/bridge", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        authorization: "Bearer " + process.env.TRIP_GATEWAY_KEY,
      },
      body: JSON.stringify({
        room: "e".repeat(64),
        channel: "qqbot",
        kind: "QQ群",
        q,
        op,
        canSubscribe: true,
        push: true,
      }),
    });
    assert.equal(response.status, 200);
    return (await response.json()).text;
  };
  const pin = (await qq("绑定")).match(/[A-F0-9]{12}/)[0];
  await page.fill("dialog [name=pin]", pin);
  await page.fill("dialog [name=label]", "山城同行 · 本地模拟群");
  await submit();
  await click("linkPrefs");
  await page.locator("dialog [name=journey]").waitFor({ state: "attached" });
  assert.equal(
    await page
      .locator(
        "dialog [name=depart],dialog [name=arrival],dialog [name=private]",
      )
      .count(),
    0,
  );
  await page.locator("dialog [name=journey]").check();
  await fits();
  await submit();
  await page.locator("dialog [data-a=linkPrefs]").waitFor();
  assert.match(await qq("订阅"), /^已订阅/);
  await qq("", "claim");
  await close();
  await click("inbox");
  await click("chat");
  await page.getByText("最近轮询", { exact: false }).waitFor();
  await fits();
  await qq("退订");
  const inboxLink = "https://www.douyin.com/video/1234567890123456";
  assert.match(await qq("攻略 " + inboxLink + "?token=hiddenDouyin"), /队长/);
  await close();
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
  const beforePlan = await app("get");
  const selected = await app("webWatch", {
    rev: beforePlan.rev,
    kind: "酒店",
    dateIn: beforePlan.start,
    dateOut: beforePlan.end,
    adults: 2,
    query: "山城旅馆",
    match: "江景双床房",
    breakfast: true,
    observe: true,
    link:
      "https://www.dianping.com/hotel/56788?checkin=" +
      beforePlan.start +
      "&checkout=" +
      beforePlan.end,
    target: 500,
    hours: 6,
  });
  const priceId = selected.watches[0].id;
  await page.reload();
  await page.locator("#roadPanel").waitFor();
  await click("tab", 1);
  await click("config");
  await page.fill('dialog [name="key"]', "fixture-only");
  await submit();
  await page.locator(".routeSheet summary").first().click();
  await click("generate", 0);
  await page.check('dialog input[value="深度"]');
  await page.click('dialog [data-fold="directResearch"] summary');
  await page.click("dialog [data-fold=guidePicks] summary");
  await page.check("dialog [name^=guidePick_]");
  await fits();
  await page.fill("dialog [name=platformTopic]", "重庆 交通茶馆");
  await page.check("dialog [name=siteRed]");
  await page.check("dialog [name=useNoteParam]");
  const summary = page.locator('dialog [data-fold="directResearch"] > summary');
  await page.check("dialog [name=planAudio]");
  assert.match(await summary.textContent(), /收件箱 1 篇.*另搜 1 站.*可能计费/);
  await page.uncheck("dialog [name=planAudio]");
  assert.doesNotMatch(await summary.textContent(), /可能计费/);
  await page.fill(
    "dialog [name=researchStore]",
    "https://www.dianping.com/shop/abcde",
  );
  await fits();
  await page.click('dialog [data-fold="directResearch"] summary');
  await page.click("dialog [data-fold=requiredPrices] summary");
  await page.check("dialog [name=pricePick_" + priceId + "]");
  await fits();
  const selectedPrices = page.locator(
    "dialog [data-fold=requiredPrices] > summary",
  );
  assert.match(await selectedPrices.textContent(), /已选 1 \/ 4 项/);
  await selectedPrices.click();
  if (process.env.PHONE_CAPTURE) {
    await summary.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: join(dir, "selection.png") });
  }
  await page.check('dialog [name="checkRoutes"]');
  await page.check('dialog [name="mealCheck"]');
  await fits();
  await page.uncheck('dialog [name="mealCheck"]');
  await page.uncheck('dialog [name="checkRoutes"]');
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
  await page
    .locator(".draftStatus [data-a=reviewPage]")
    .waitFor({ timeout: 50000 });
  assert.equal(modelRequests.length, 0);
  assert.equal(
    await page.locator(".draftStatus [data-a=resumePlan]").count(),
    0,
  );
  await fits();
  if (process.env.PHONE_CAPTURE) {
    await page
      .locator(".draftStatus [data-a=reviewPage]")
      .evaluate((el) => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: join(dir, "pending-price.png") });
    await page.setViewportSize({ width: 1340, height: 900 });
    await fits();
    await page.screenshot({ path: join(dir, "pending-desktop.png") });
    await page.setViewportSize({ width: 320, height: 740 });
  }
  await click("reviewPage", priceId);
  await click("saveOffer", 0);
  await page.fill("dialog [name=amount]", "498");
  await page.fill("dialog [name=detail]", "江景双床房 含双早和税费");
  await page.check("dialog [name=checkedPrice]");
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page
    .locator(".draftStatus")
    .filter({ hasText: "1 / 1 项可用" })
    .waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await click("resumePlan");
  await page
    .locator('[data-a="previewDraft"]:visible')
    .first()
    .waitFor({ timeout: 90000 });
  await click("previewDraft");
  await page
    .locator("dialog[open] h2")
    .filter({ hasText: "审阅规划草稿" })
    .waitFor();
  assert.deepEqual(
    modelRequests.map((x) => x.range),
    [
      [1, 1],
      [1, 1],
    ],
  );
  assert.match(JSON.stringify(modelRequests[1].routeChecks), /超出营业时段/);
  assert.match(JSON.stringify(modelRequests[1].catalog), /02:40/);
  assert.match(JSON.stringify(modelRequests[0].catalog), /沿小巷步行/);
  assert.match(JSON.stringify(modelRequests[0].catalog), /茶馆小吃/);
  assert.match(JSON.stringify(modelRequests[0].catalog), /鹅岭二厂/);
  assert.equal(modelRequests[0].focusPrices[0].price, 498);
  assert.equal(modelRequests[1].focusPrices[0].price, 498);
  assert.doesNotMatch(
    JSON.stringify(modelRequests),
    /hiddenDouyin|guidePick_|pricePick_/,
  );
  console.log(
    "手机深度规划通过 · QQ 收件箱、重点报价暂停核价与恢复、指定资料进入两轮模型",
  );
  assert.doesNotMatch(
    JSON.stringify(modelRequests),
    /xsec_token|onlyForFixture/,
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
  await page.check("dialog [name=audio]");
  await page.check("dialog [name=continuous]");
  await fits();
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
  await page.uncheck("dialog [name=ai]");
  await submit();
  await page.fill("dialog [name=spots]", "交通茶馆｜喝茶\n另添地点｜手动增加");
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  const solo = (await app("get")).notes[0];
  assert.deepEqual(solo.origin.cues, [{ title: "交通茶馆", times: [] }]);
  assert.doesNotMatch(JSON.stringify(solo), /onlyForFixture/);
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
  const multiRate = await localRequest(
    "price",
    "https://www.dianping.com/hotel/56789",
  );
  assert.deepEqual(
    multiRate.offers.map((o) => o.price),
    [450, 498],
  );
  assert.match(multiRate.offers[1].snippet, /2031-09-03.*2031-09-05.*双早/);
  assert.equal(multiRate.offers[0].label, "含税总价");
  const deals = await localRequest("deal", "https://live.douyin.com/123456");
  assert.deepEqual(
    deals.offers.map((o) => o.price),
    [168],
  );
  await click("studioTab", 2);
  await click("pulse");
  await click("pulseAdd", "air");
  await page.fill('dialog input[name="number"]', "MU1234");
  await page.fill('dialog input[name="from"]', "CKG");
  await page.fill('dialog input[name="to"]', "PVG");
  await fits();
  await submit();
  await page.locator('dialog [data-a="pulseToggle"]').waitFor();
  assert.match(await page.locator("dialog").textContent(), /MU1234/);
  await fits();
  if (process.env.PHONE_CAPTURE) {
    await page
      .locator("dialog")
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await page.screenshot({ path: join(dir, "pulse.png") });
  }
  await click("pulseToggle");
  await page.locator("dialog").getByText("恢复", { exact: true }).waitFor();
  await close();
  await click("sendListings");
  await page.selectOption("dialog [name=type]", "机票");
  await page.fill(
    "dialog [name=links]",
    "https://flights.ctrip.com/online/list/oneway-sha-ckg?depdate=2029-05-20&adult=2&token=remove",
  );
  await submit();
  await click("listingInbox");
  await fits();
  assert.doesNotMatch(await page.locator("dialog").innerHTML(), /token=remove/);
  await page.check("dialog [name=listing]");
  await click("batchListings");
  for (const [k, v] of Object.entries({
    from: "SHA",
    to: "CKG",
    dateIn: "2029-05-20",
    adults: "2",
  }))
    assert.equal(await page.inputValue("dialog [name=" + k + "]"), v);
  assert.equal(await page.isChecked("dialog [name=ctrip]"), false);
  await fits();
  await close();
  await click("listingInbox");
  await click("openListing");
  assert.equal(await page.inputValue("dialog [name=product]"), "机票");
  await submit();
  await page.locator("dialog .option").first().waitFor();
  assert.match(
    await page.locator("dialog .option").first().textContent(),
    /598/,
  );
  await close();
  await click("watches");
  await click("monitorBatch", "酒店");
  await page.fill("dialog [name=query]", "江边酒店");
  await page.fill("dialog [name=target]", "270");
  await page.getByText("只盯符合条件的房价", { exact: true }).click();
  await page.check("dialog [name=breakfast]");
  await page.check("dialog [name=freeCancel]");
  await click("findForMonitor");
  await click("backToMonitor");
  await page.locator("dialog [name=target]").waitFor();
  assert.equal(await page.inputValue("dialog [name=target]"), "270");
  assert.equal(await page.inputValue("dialog [name=query]"), "江边酒店");
  assert.ok(await page.isChecked("dialog [name=breakfast]"));
  await click("findForMonitor");
  await page.locator("dialog summary").filter({ hasText: "酒店列表" }).click();
  await page.fill(
    "dialog [name=publicList]",
    "https://hotels.ctrip.com/hotels/list?city=4&tracking=x",
  );
  await click("readList");
  await page.locator("dialog .foundPages input").first().waitFor();
  assert.equal(await page.locator("dialog .foundPages input").count(), 1);
  await fits();
  await page.check("dialog .foundPages input");
  await click("useFound");
  await page.locator("dialog [name=target]").waitFor();
  assert.equal(await page.inputValue("dialog [name=links]"), "12345");
  assert.equal(await page.inputValue("dialog [name=target]"), "270");
  assert.ok(await page.isChecked("dialog [name=breakfast]"));
  assert.ok(await page.isChecked("dialog [name=freeCancel]"));
  assert.ok(!(await page.isChecked("dialog [name=payAtHotel]")));
  console.log("酒店列表回填通过 · 过滤跟踪、保留房价条款与目标价");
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
  await page.check("dialog [name=shareReports]");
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
    await friend.route(
      "**/api",
      (r) => r.fulfill({ status: 503, body: "unavailable" }),
      { times: 1 },
    );
    await friend.evaluate(() => window.dispatchEvent(new Event("online")));
    await friend.locator("[data-reload]").waitFor();
    assert.ok(await friend.locator(".shareStop").count());
    await friend.click("[data-reload]");
    await friend.locator("[data-reload]").waitFor({ state: "detached" });
    await friend.fill("#groupQuestion input", "要排队吗");
    await friend.click("#groupQuestion button");
    await friend
      .locator(".shareAnswer strong")
      .filter({ hasText: "没有现场报告" })
      .waitFor();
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
  await close();
  if (await page.locator('[data-a="day"][data-id="0"]:visible').count())
    await click("day", 0);
  await page.evaluate(() => {
    window.fixtureLocks = 0;
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: async () => {
          window.fixtureLocks++;
          const target = new EventTarget();
          target.release = async () => {
            window.fixtureLocks--;
            target.dispatchEvent(new Event("release"));
          };
          return target;
        },
      },
    });
  });
  await click("teamDone");
  await click("followSteps");
  await click("keepScreen");
  await page.locator("[data-a=keepScreen][aria-pressed=true]").waitFor();
  await page.locator(".walkSheet .direction").evaluate((node) => {
    const event = (type, x) => {
      const e = new Event(type, { bubbles: true });
      e.touches = e.changedTouches = [{ clientX: x, clientY: 100 }];
      node.dispatchEvent(e);
    };
    event("touchstart", 240);
    event("touchend", 60);
  });
  await page.locator(".walkSheet .line").getByText(/第 2 /).waitFor();
  await fits();
  assert.equal(await page.evaluate(() => window.fixtureLocks), 1);
  await close();
  await page.waitForFunction(() => window.fixtureLocks === 0);
  await click("followSteps");
  await page.locator(".walkSheet .line").getByText(/第 2 /).waitFor();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({
      animations: "disabled",
      path: join(dir, "walk.png"),
    });
  await close();
  await click("teamDone");
  await click("pending");
  await page.context().setOffline(false);
  await click("retrySync");
  await click("reviewProgress");
  await fits();
  await click("syncBatch");
  await page.locator("dialog").waitFor({ state: "hidden" });
  const synced = await app("get");
  assert.ok(synced.items.filter((x) => x.done).length >= 2);
  assert.equal(await page.locator('[data-a="pending"]').count(), 0);
  await click("settings");
  await click("inspectSetup");
  await page
    .locator("dialog .keepsake")
    .filter({ hasText: "自动备份" })
    .waitFor();
  await fits();
  await close();
  await click("settings");
  await click("tab", 5);
  await click("albumMenu");
  await click("writeRecap");
  await page.locator("dialog .recapChoices input").first().check();
  await submit();
  await page.locator("dialog [name=edition]").waitFor({ state: "attached" });
  assert.equal(
    await page.inputValue("dialog textarea"),
    "我们在山城走了两站。",
  );
  assert.ok(!(await app("get")).recap);
  await submit();
  await page.locator(".recapCover").waitFor();
  await click("photo");
  await page.selectOption("dialog [name=photoStop]", { index: 1 });
  await page.setInputFiles('dialog input[type="file"]', {
    name: "photo.png",
    mimeType: "image/png",
    buffer: png,
  });
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await fits();
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({
      animations: "disabled",
      path: join(dir, "album.png"),
    });
  assert.ok((await app("get")).photos[0].stopTitle);
  await click("tripReview");
  await fits();
  assert.match(await page.locator("dialog").innerText(), /我分摊了/);
  if (process.env.PHONE_CAPTURE)
    await page.screenshot({
      animations: "disabled",
      path: join(dir, "review.png"),
    });
  await page.click("dialog [data-a=tripFavorites]");
  await page.locator("dialog [name=returnTo]").first().check();
  await submit();
  await page.locator("dialog").filter({ hasText: "1 人推荐" }).waitFor();
  await fits();
  await page.click("dialog [data-a=notebookMenu]");
  await page
    .locator("dialog")
    .filter({ hasText: "我在旅行小结里推荐过" })
    .waitFor();
  await page.fill("dialog textarea[name=wish]", "只留在记忆本的咖啡馆");
  await fits();
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await app("notebook")).wish, "只留在记忆本的咖啡馆");
  assert.doesNotMatch(JSON.stringify(await app("get")), /只留在记忆本/);
  await click("settings");
  await page.click("dialog [data-a=profile]");
  await click("priorBooks");
  const dismissBook = (d) => d.dismiss();
  page.once("dialog", dismissBook);
  await click("useBook");
  page.off("dialog", dismissBook);
  assert.match(await page.inputValue("dialog [name=wish]"), /只留在记忆本/);
  await close();
  await click("tripReview");
  await page.click("dialog [data-a=ledgerReview]");
  await page
    .locator("dialog .keepsake")
    .filter({ hasText: "已核对" })
    .waitFor();
  await fits();
  await close();
  await click("clipMenu");
  await fits();
  await submit();
  await page.locator("[data-a=saveClip]").waitFor({ timeout: 18000 });
  assert.ok(
    await page.locator("dialog form").evaluate((form) => form.clip.size > 0),
  );
  const movie = await page.locator("dialog form").evaluate(async (form) => {
    const video = document.createElement("video");
    const src = URL.createObjectURL(form.clip);
    try {
      const ready = new Promise((res, rej) => {
        video.onloadeddata = res;
        video.onerror = () => rej(Error("导出的影片不能解码"));
      });
      video.muted = true;
      video.src = src;
      await ready;
      return [video.videoWidth, video.videoHeight, video.duration];
    } finally {
      URL.revokeObjectURL(src);
    }
  });
  assert.deepEqual(movie, [720, 960, 2]);
  await close();
  await click("enlargePhoto");
  await page.locator(".photoFull").evaluate((img) => img.decode());
  await close();
  await click("albumMenu");
  await click("albumFiles");
  await click("zipPhotos", "all");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByText("保存 ZIP", { exact: true }).click(),
  ]);
  assert.match(file.suggestedFilename(), /全部照片\.zip$/);
  await close();
  await click("tab", 1);
  await click("studioTab", 2);
  await click("watches");
  await click("monitorBatch", "机票");
  await page.fill("dialog [name=from]", "PVG");
  await page.fill("dialog [name=to]", "CKG");
  await page.fill("dialog [name=match]", "MU1234");
  await page.fill("dialog [name=target]", "580");
  await page.click("dialog [data-fold=otherMatches] summary");
  await page.fill("dialog [name=otherMatches]", "MU1235｜610");
  await fits();
  page.once("dialog", (dialog) => dialog.accept());
  await submit();
  await click("pulseWatch");
  assert.equal(await page.inputValue("dialog [name=number]"), "MU1234");
  assert.equal(await page.inputValue("dialog [name=from]"), "PVG");
  assert.equal(await page.inputValue("dialog [name=to]"), "CKG");
  assert.equal(await page.inputValue("dialog [name=nearArrival]"), "no");
  await page.selectOption("dialog [name=nearArrival]", "yes");
  await fits();
  await submit();
  await page.locator("dialog [data-a=pulseRemove]").first().waitFor();
  await close();
  const tracked = (await app("get")).tracks.find(
    (x) =>
      x.number === "MU1234" && x.from === "PVG" && x.to === "CKG" && x.active,
  );
  assert.equal(tracked.nearArrival, true);
  await click("pulse");
  await click("pulseNear", tracked.id);
  await page
    .locator('dialog [data-a="pulseNear"][data-id="' + tracked.id + '"]')
    .filter({ hasText: "临近到港多查几次" })
    .first()
    .waitFor();
  await fits();
  await close();
  assert.equal(
    (await app("get")).tracks.find((x) => x.id === tracked.id).nearArrival,
    false,
  );
  await click("tab", 2);
  await click("profile");
  await page.selectOption("dialog [name=arrivalTrack]", tracked.id);
  await page.locator("#arrivalPreview").filter({ hasText: /手填/ }).waitFor();
  await fits();
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await app("get")).profile.arrivalTrack, tracked.id);
  console.log("手机接驳流程通过 · 多航班盯价、带入起降跟踪、个人到场估算");
  const live = await app("webWatch", {
    rev: (await app("get")).rev,
    kind: "优惠",
    query: "山城酒店",
    match: "双人住宿",
    link: "https://live.douyin.com/123456",
    currency: "CNY",
    amount: 168,
    adults: 1,
    target: 180,
    dateIn: "2099-06-30",
    hours: 3,
    auto: true,
    detail: "核对柜台和使用期限",
  });
  const id = live.watches[0].id;
  const started = await app("startLive", { id, rev: live.rev });
  assert.equal(started.watches[0].liveWindow.left, 4);
  const stopped = await app("stopLive", { id, rev: started.rev });
  assert.equal(stopped.watches[0].liveWindow, undefined);
  assert.deepEqual(errors, []);
  // The simulated live-window requests above ran outside the active tab.
  await page.reload();
  await click("tab", 3);
  const holds = page
    .locator("details")
    .filter({ has: page.locator("[data-a=advance]") })
    .last();
  if (!(await holds.evaluate((e) => e.open)))
    await holds.locator("summary").first().click();
  await click("advance");
  await page.fill("dialog [name=title]", "模拟押金");
  await page.fill("dialog [name=amount]", "200");
  await fits();
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  if (!(await holds.evaluate((e) => e.open)))
    await holds.locator("summary").first().click();
  await click("advanceDone");
  await page.fill("dialog [name=refunded]", "156.01");
  page.once("dialog", (d) => d.accept());
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  const deposit = (await app("get")).bills[0];
  assert.equal(deposit.cents, 4399);
  await click("refund", deposit.id);
  await page.fill("dialog [name=refunded]", "3.99");
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await app("get")).bills[0].cents, 4000);
  await click("ledgerReview");
  await click("ledgerSign");
  await page
    .locator("dialog [data-a=ledgerSign]")
    .filter({ hasText: "撤回" })
    .waitFor();
  await close();
  assert.deepEqual(errors, []);
  const self = (await app("get")).me;
  const customBill = (
    await app("bill", {
      title: "模拟订票",
      payer: self,
      amount: "9.75",
      who: [self],
      paid: { [self]: "9.75" },
      owed: { [self]: "9.75" },
    })
  ).bills[0];
  await page.reload();
  await click("tab", 3);
  await click("refund", customBill.id);
  await page.fill("dialog [name=refunded]", "9.75");
  await page.fill("dialog [name^=reduce_]", "9.75");
  await fits();
  await submit();
  await page.locator("dialog").waitFor({ state: "hidden" });
  assert.equal((await app("get")).bills[0].owed[self], 0);
  page.once("dialog", (d) => d.accept());
  await click("undoLastRefund", customBill.id);
  await page
    .locator('[data-a="refund"][data-id="' + customBill.id + '"]')
    .waitFor();
  assert.equal((await app("get")).bills[0].paid[self], 975);
  const backupKey = await app("issueRecovery");
  assert.doesNotMatch(JSON.stringify(await app("get")), /trip-[a-f0-9]{64}/);
  const restored = await app("recoverIdentity", { recovery: backupKey.key });
  assert.equal(
    (await app("get", restored)).me,
    (await page.evaluate(() => JSON.parse(localStorage.trips)[0])).me,
  );
  assert.equal((await app("notebook", restored)).wish, "只留在记忆本的咖啡馆");
  await assert.rejects(app("get"), /重新加入/);
  await assert.rejects(
    app("recoverIdentity", { recovery: backupKey.key }),
    /已使用/,
  );
  console.log(
    "手机流程、离线缓存、旅行记忆、可解码相册短片、身份恢复和模拟平台检查完成",
  );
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
