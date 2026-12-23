// Optional Chrome integration check. Only local fixture pages, no real account.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
process.env.BROWSER_WINDOW = "1";
process.env.TRAVEL_BROWSER = process.env.TRAVEL_BROWSER || "chrome";
process.env.BROWSER_PROFILE_DIR = mkdtempSync(join(tmpdir(), "travel-check-"));
const launch = chromium.launchPersistentContext.bind(chromium);
let starts = 0;
let expired = false,
  limitPage = "";
let fixtureContext;
chromium.launchPersistentContext = async (dir, options) => {
  const context = await launch(dir, { ...options, headless: true });
  fixtureContext = context;
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (
      url.hostname !== "passport.meituan.com" &&
      url.hostname !== "www.meituan.com"
    )
      return route.abort();
    let body;
    if (url.hostname === "passport.meituan.com") {
      starts++;
      body = '<script>location.replace("https://www.meituan.com/")</script>';
    } else if (url.pathname === "/") {
      body =
        '<script>localStorage.setItem("fixture","local-only")</script>测试首页';
    } else if (limitPage) {
      body = limitPage;
    } else if (expired) {
      body = "验证后继续";
    } else {
      body =
        '<script>document.write(localStorage.getItem("fixture")==="local-only"?"双床房 ¥260":"验证后继续")</script>';
    }
    return route.fulfill({
      contentType: "text/html; charset=utf-8",
      body: "<!doctype html><body>" + body + "</body>",
    });
  });
  return context;
};
const { readDocument, guideFrom, activePlayer } = await import("../reader.js");
const gallery = await chromium.launch({
  channel: process.env.TRAVEL_BROWSER,
  headless: true,
});
try {
  const { railTable } = await import("../browser.js");
  const { railResult } = await import("../pulse.js");
  const station = await gallery.newPage();
  await station.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
  <input id="fromStationText"><input id="toStationText">
  <div id="panel_cities"><button>重庆北</button><button>成都东</button></div>
  <input id="train_date" value="2099-01-08">
  <button id="query_ticket" onclick="document.getElementById('result').hidden=false">查询</button>
  <table><tbody id="queryLeftTable"><tr hidden id="result"><td class="number">G1234</td><td class="cdz"><strong>重庆北</strong><strong>成都东</strong></td><td class="cds"><strong>07:30</strong><strong>09:08</strong></td><td id="ZE_123">有</td><td id="YZ_124" hidden>1</td></tr></tbody></table>`,
    }),
  );
  await station.goto("https://kyfw.12306.cn/otn/leftTicket/init");
  const w = {
    from: "重庆北",
    to: "成都东",
    date: "2099-01-09",
    number: "G1234",
    seat: "ZE",
  };
  const rows = await railTable(station, w);
  assert.ok(railResult(w, rows).alert);
  assert.equal(rows[0].seats.YZ, undefined);
  await station.setContent("<p>请完成安全验证</p>");
  await assert.rejects(railTable(station, w), /rail-block/);
  await station.close();
  const note = await gallery.newPage();
  await note.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: '<h1>重庆散步</h1><div id="noteContainer"><div class="swiper-slide"><img><img></div><div class="comment"><div class="swiper-slide"><img></div></div></div><div id="detail-desc">黄桷坪 · 从涂鸦街到交通茶馆</div>',
    }),
  );
  await note.goto(
    "https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa",
  );
  await note.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 500;
    canvas.height = 600;
    const urls = ["green", "green", "red"];
    for (const img of document.images) {
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = urls.shift();
      ctx.fillRect(0, 0, 500, 600);
      img.src = canvas.toDataURL();
      await img.decode();
    }
  });
  const doc = await note.evaluate(readDocument, "guide");
  assert.equal(doc.frames.length, 1);
  assert.equal(doc.frames[0].picture, 1);
  assert.match(guideFrom(doc).scope, /笔记配图/);
  assert.match(guideFrom(doc).text, /交通茶馆/);
  console.log("模拟笔记通过 · 正文、配图去重、忽略评论区");
  const media = await gallery.newPage();
  await media.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
    <h1>重庆</h1>
    <div class="chapter-list">
    <div class="chapter-item"><div>02:15</div><div>交通茶馆</div></div>
    <div class="chapter-item"><span>涂鸦街</span><span>03:05</span></div>
    </div>
    <div class="comment"><div class="chapter-item">07:00 假地点</div><h1>错误标题</h1></div>
    <div class="subtitle-item"><span>04:25</span><span>鹅岭公园</span></div>
    <div class="recommend"><span data-e2e="video-subtitle">忽略推荐</span></div>
    <div aria-hidden="true"><span class="subtitle-item">隐藏内容</span></div>
  `,
    }),
  );
  await media.goto("https://www.bilibili.com/video/BV1234/?p=2");
  const segment = await media.evaluate(readDocument, "guide");
  assert.equal(segment.chapters, "02:15 交通茶馆\n03:05 涂鸦街");
  assert.equal(segment.captions, "04:25 鹅岭公园");
  console.log("模拟章节通过 · 时间和标题分离、屏蔽评论推荐和隐藏字幕");
  const { offersFrom } = await import("../reader.js");
  await media.setContent(
    '<video style="position:absolute;top:3000px;width:800px"></video><video id="active" width=320 height=200></video><div data-e2e="video-poi">交通茶馆</div><div class="comment"><div data-e2e="poi-name">虚假推荐</div></div>',
  );
  await media.evaluate(() => {
    const track = document.createElement("track");
    track.kind = "subtitles";
    track.src = URL.createObjectURL(
      new Blob(["WEBVTT\n\n00:00:02.000 --> 00:00:05.000\n交通茶馆看老街\n"], {
        type: "text/vtt",
      }),
    );
    document.getElementById("active").append(track);
  });
  const player = await media.evaluateHandle(activePlayer);
  assert.equal(await player.evaluate((x) => x.video.id), "active");
  const transcript = await media.evaluate(readDocument, { player });
  assert.match(transcript.captions, /2s 交通茶馆看老街/);
  assert.equal(
    await player.evaluate((x) => x.video.textTracks[0].mode),
    "disabled",
  );
  assert.match(guideFrom(transcript).text, /📍交通茶馆/);
  assert.doesNotMatch(guideFrom(transcript).text, /虚假推荐/);
  await player.dispose();
  const { visibleLinks, candidates, listTarget } =
    await import("../discovery.js");
  const { sourceLink } = await import("../browser.js");
  const listed = await gallery.newPage();
  const listFixture = async (meta, html) => {
    await listed.setContent(html);
    const snapshot = await listed.evaluate(visibleLinks, meta);
    return candidates(snapshot.rows, meta.mode, meta.source, sourceLink);
  };
  const series = listTarget(
    "攻略",
    "https://www.bilibili.com/video/BV1ThXHY2EpQ/?p=2&token=private",
    "重庆",
  );
  const parts = await listFixture(
    series,
    `
    <a href="https://www.bilibili.com/video/BV1ThXHY2EpQ/?p=2&token=private">旅行 第二集</a>
    <a href="https://www.bilibili.com/video/BV1ThXHY2EpQ/?p=3">旅行 第三集</a>
    <a href="https://www.bilibili.com/video/BV1tM4y1h7Zg/?p=5">其他作品</a>
    <a style="visibility:hidden" href="https://www.bilibili.com/video/BV1ThXHY2EpQ/?p=4">不可见</a>`,
  );
  assert.equal(parts.length, 2);
  assert.ok(parts[0].link.endsWith("?p=2"));
  const cards = await listFixture(
    { source: "携程", mode: "酒店" },
    `<div data-hotel-id="12678"><h2>山城宾馆</h2></div>
    <article data-hotel-id="123"><h3>甲</h3><h3>乙</h3></article><aside><div data-hotel-id="444"><h2>推荐区</h2></div></aside>`,
  );
  assert.deepEqual(
    cards.map((x) => x.hotel),
    ["12678"],
  );
  const mt = await listFixture(
    { source: "美团", mode: "酒店" },
    '<div data-poi-id="356"><h3>重庆宾馆</h3></div>',
  );
  assert.equal(mt[0].link, "https://hotel.meituan.com/356/");
  const dp = await listFixture(
    { source: "大众点评", mode: "攻略" },
    '<div data-shopid="1224"><h3>老火锅</h3></div>',
  );
  assert.equal(dp[0].link, "https://www.dianping.com/shop/1224");
  const dy = await listFixture(
    { source: "抖音", mode: "攻略" },
    '<div data-aweme-id="1234567890123456"><div data-e2e="video-desc">重庆散步</div></div>',
  );
  assert.equal(dy[0].link, "https://www.douyin.com/video/1234567890123456");
  const xhs = await listFixture(
    { source: "小红书", mode: "攻略" },
    `
    <section data-note-id="abcdef0123456789abcdef01"><span class="note-title">山城机位</span></section>
    <section data-note-id="abc"><h3>无效作品</h3></section>
    <section data-note-id="abcdef0123456789abcdef02" data-noteid="abcdef0123456789abcdef03"><h3>两条作品</h3></section>
    <aside><section data-note-id="abcdef0123456789abcdef04"><h3>推荐</h3></section></aside>`,
  );
  assert.deepEqual(
    xhs.map((x) => x.link),
    ["https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01"],
  );
  const { visibleBarrier } = await import("../browser.js");
  await listed.setContent("<div>请求过于频繁，请完成安全验证</div>");
  assert.equal((await listed.evaluate(visibleBarrier)).login, true);
  await listed.setContent(
    "<article>" +
      "茶馆".repeat(300) +
      "</article><div hidden role=alert>请求频繁</div>",
  );
  assert.equal(await listed.evaluate(visibleBarrier), null);
  await listed.close();
  console.log(
    "列表接入通过 · 同作品分集、携程和美团酒店卡、点评商户、抖音作品",
  );
  const ota = await gallery.newPage();
  await ota.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
    <h1>山城酒店</h1>
    <input type="date" value="2031-05-03"><input type="date" value="2031-05-05"><p>1间房，2成人</p>
    <div class="room-card"><div class="room-name">山景双床房</div>
    <div data-testid="rate-plan">无早餐<div>含税总价 <b class="price">¥668</b></div><button>预订</button></div>
    <div data-testid="rate-plan">双早<div><s>¥899</s><b class="price">¥752</b></div><button>立即预订</button></div>
    <div data-testid="rate-plan">钟点房<b class="price">¥68</b><button>预订</button></div>
    <div data-testid="rate-plan">含早<b class="price">¥220</b><button disabled>预订</button></div>
    <div data-testid="rate-plan" style="visibility:hidden">含早<b class="price">¥99</b><button>预订</button></div>
    </div>`,
    }),
  );
  await ota.goto("https://hotel.meituan.com/hotel/1234");
  const otaDoc = await ota.evaluate(readDocument, "price");
  const offers = offersFrom("", "price", otaDoc.cards);
  assert.deepEqual(
    offers.map((x) => x.price),
    [668, 752],
  );
  assert.equal(offers[0].label, "含税总价");
  assert.equal(offers[1].name, "山景双床房");
  await ota.goto("https://www.dianping.com/shop/12345");
  const shop = await ota.evaluate(readDocument, { merchant: "山城酒店" });
  assert.deepEqual(offersFrom("", "price", shop.cards), offers);
  assert.equal(shop.multiRate, true);
  const { filterPage } = await import("../prices.js");
  assert.equal(
    filterPage(
      {
        platform: "大众点评",
        currency: "CNY",
        page: "price",
        match: "双床",
        query: "山城酒店",
        hotel: true,
        adults: 2,
        date: "2031-05-03",
        end: "2031-05-05",
        terms: ["含早"],
      },
      { title: shop.title, offers },
    )[0].price,
    752,
  );
  await ota.setContent(
    '<div data-testid="goods-card">酒店团购 到手价 ¥288 <button>抢购</button></div><div data-testid="goods-card">酒店团购 到手价 ¥10 <button disabled>抢购</button></div>',
  );
  assert.equal((await ota.evaluate(readDocument, "deal")).cards.length, 1);
  await ota.close();
  console.log(
    "平台接入样例通过 · 活动播放器、字幕轨恢复、作品地点、多档房价与可用商品卡",
  );
  const audioPage = await gallery.newPage();
  const { readClip } = await import("../reader.js");
  // A local PCM fixture exercises real captureStream/MediaRecorder, including
  // restoration of the media element. No external audio file or microphone.
  const clipPlayer = await audioPage.evaluateHandle(async () => {
    const video = document.createElement("video");
    video.muted = true;
    document.body.append(video);
    const hz = 16000,
      n = hz * 4,
      bytes = new ArrayBuffer(44 + n * 2),
      view = new DataView(bytes);
    const text = (i, s) =>
      [...s].forEach((c, j) => view.setUint8(i + j, c.charCodeAt(0)));
    text(0, "RIFF");
    view.setUint32(4, 36 + 2 * n, true);
    text(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, hz, true);
    view.setUint32(28, 2 * hz, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, "data");
    view.setUint32(40, 2 * n, true);
    for (let i = 0; i < n; i++)
      view.setInt16(
        44 + i * 2,
        12000 * Math.sin((2 * Math.PI * 440 * i) / hz),
        true,
      );
    video.src = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
    await new Promise((resolve, reject) => {
      video.oncanplay = resolve;
      video.onerror = reject;
    });
    video.loop = true;
    video.playbackRate = 1.5;
    return { video, src: video.currentSrc };
  });
  const recorded = await audioPage.evaluate(readClip, {
    player: clipPlayer,
    start: 1,
    seconds: 2,
  });
  assert.ok(
    recorded?.data?.startsWith("data:audio/webm;base64,"),
    "本地测试音轨应可以分段录制",
  );
  assert.equal(recorded.from, 1);
  assert.equal(recorded.to, 3);
  assert.deepEqual(
    await clipPlayer.evaluate(({ video: v }) => [
      v.paused,
      v.loop,
      v.playbackRate,
    ]),
    [true, true, 1.5],
  );
  await audioPage.close();
  console.log("本地媒体实录通过 · WebM 分段、循环与倍速恢复");
  const hotel = await gallery.newPage();
  await hotel.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
  <h1>样例酒店</h1><input value="1月11日(周一)"><input value="1月13日(周三)">
  <div>1间, 2成人, 0儿童</div>
  <div class="commonRoomCard__A">大床房
    <div class="saleRoomItemBox__B">无早餐<div>前一晚可免费取消</div><s>¥799</s>
      <div>均<span class="saleRoomItemBox-priceBox-displayPrice__a">¥485</span></div><button>预订</button>
    </div>
    <div class="saleRoomItemBox__C">已售罄<div class="saleRoomItemBox-priceBox-displayPrice__b">¥350</div><button>预订</button></div>
    <div hidden class="saleRoomItemBox__D"><span class="saleRoomItemBox-priceBox-displayPrice__c">¥1</span><button>预订</button></div>
  </div>
  <aside>附近酒店 ¥220</aside>`,
    }),
  );
  await hotel.goto("https://hotels.ctrip.com/hotels/123.html");
  const roomDoc = await hotel.evaluate(readDocument, "price");
  const rates = offersFrom(roomDoc.body, "price", roomDoc.cards);
  assert.equal(rates.length, 1);
  assert.equal(rates[0].price, 485);
  assert.equal(rates[0].label, "每晚均价");
  assert.match(
    rates[0].snippet,
    /大床房.*1月11日 至 1月13日.*1间房 2成人.*无早餐.*免费取消/,
  );
  console.log("携程样例通过 · 房型、日期、人数、早餐、均价及售罄过滤");
  await hotel.setContent(`<h1>新城酒店</h1>
    <div data-testid="room-card"><p>城景双床房</p><span data-test="price">¥460</span><button>立即预订</button></div>
    <aside><div data-testid="room-card"><p>附近的大床房</p><span data-test="price">¥90</span><button>立即预订</button></div></aside>
    <div data-testid="room-card"><p>湖景房</p><span data-test="price">¥211</span><span data-test="price">¥212</span><button>立即预订</button></div>`);
  const changed = await hotel.evaluate(readDocument, "price");
  assert.deepEqual(
    changed.cards.map((c) => c.amount),
    ["¥460"],
  );
  const air = await gallery.newPage();
  await air.route("**/*", (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: `
    <div class="flight-search-summary">单程 PVG → CKG 2031年3月2日 2位成人</div><p>机票满减券 ¥5</p><div class="price">¥250</div>
    <div class="flight-box">示例航空<div>9C6107 空客320</div><div>23:00 浦东机场T2</div><div>02:05 +1天 江北机场T3</div>
    <div class="flight-operate"><s class="price">¥460</s><span class="price">¥300</span>起 经济舱 订票</div></div>
    <div class="flight-box">示例航空 9C6123 10:30 13:30 售罄 <div class="flight-operate"><span class="price">¥210</span>起 订票</div></div>
  `,
    }),
  );
  await air.goto("https://flights.ctrip.com/online/list/oneway-sha-ckg");
  const airDoc = await air.evaluate(readDocument, "price");
  const flights = offersFrom(airDoc.body, "price", airDoc.cards);
  assert.deepEqual(
    flights.map((o) => o.price),
    [300],
  );
  assert.equal(flights[0].flightNumber, "9C6107");
  assert.match(flights[0].snippet, /单程 PVG → CKG 2031年3月2日 2位成人/);
  await air.evaluate(() =>
    document.body.insertAdjacentHTML(
      "afterbegin",
      '<div class="search-condition">单程 PVG → CKG 2031年3月3日 2位成人</div>',
    ),
  );
  assert.doesNotMatch(
    (await air.evaluate(readDocument, "price")).cards[0].detail,
    /2031年/,
  );
  await air.setContent(`<div data-e2e="flight-item"><p>MF1234 10:20 11:50</p><span class="flightFare">¥280</span></div>
    <div data-e2e="flight-item"><p>MF1235 共享 MF1245 10:20 11:50</p><span class="flightFare">¥200</span></div>`);
  const altAir = await air.evaluate(readDocument, "price");
  assert.deepEqual(
    altAir.cards.map((c) => c.name),
    ["MF1234"],
  );
  assert.match(flights[0].snippet, /23:00.*02:05.*\+1天/);
  await air.setContent(`<div data-testid="flight-query">单程 上海浦东（PVG）→ 重庆江北（CKG）<input type="date" value="2031-03-02">2名成人</div>
    <div class="flight-box">MU1234 10:20 13:50<div class="flight-operate">含税总价 <span class="price">¥780</span> 选舱</div></div>
    <div class="flight-box">MU1235 10:20 13:50<div class="flight-operate"><span class="price">¥980</span><span class="price">¥510</span> 订票</div></div>
    <aside class="recommend"><div class="flight-box">MU1236 10:20 13:50<div class="flight-operate"><span class="price">¥90</span> 订票</div></div></aside>`);
  const one = (await air.evaluate(readDocument, "price")).cards;
  assert.equal(one.length, 1);
  assert.match(one[0].detail, /单程 PVG → CKG 2031-03-02 2名成人/);
  assert.equal(one[0].taxTotal, true);
  console.log("航班样例通过 · 机票券、日历、售罄航班及划线价不计入报价");
} finally {
  await gallery.close();
}
const { loginAction, browse, logins, closeReader } =
  await import("../browser.js");
const trip = "isolated-test";
const link = { kind: "price", link: "https://www.meituan.com/hotel/100" };
const change = (op) =>
  loginAction(trip, { id: "meituan", op, background: true });
try {
  await change("start");
  await new Promise((resolve) => setTimeout(resolve, 1000));
  assert.ok((await browse(trip, link, true)).busy);
  await change("confirm");
  const price = await browse(trip, link, true);
  assert.equal(price.personal, true);
  assert.equal(price.offers[0].price, 260);
  assert.equal(starts, 1);
  limitPage =
    '<p>双床房 ¥260</p><div role="alert">访问过于频繁，请在 45 分钟后再试。</div>';
  const limited = await browse(trip, link, true);
  assert.equal(limited.issue, "limit");
  assert.equal(limited.retryAfterMs, 45 * 60000);
  assert.equal(limited.offers, undefined);
  assert.ok(!logins(trip).find((x) => x.id === "meituan").blocked);
  limitPage = "";
  expired = true;
  assert.ok((await browse(trip, link, true)).loginRequired);
  assert.ok(logins(trip).find((x) => x.id === "meituan").blocked);
  const challenge = await browse(trip, link);
  assert.equal(challenge.loginRequired, true);
  assert.ok(challenge.retry);
  expired = false;
  await fixtureContext.pages()[0].reload();
  const restored = await browse(trip, {
    kind: "price",
    retry: challenge.retry,
  });
  assert.equal(restored.offers[0].price, 260);
  assert.equal(logins(trip).find((x) => x.id === "meituan").blocked, 0);
  assert.equal(starts, 1);
  console.log(
    "模拟页面检查通过 · 登录一次、后台重开、识别验证、原窗口重新读取",
  );
} finally {
  await closeReader(trip);
  await change("forget");
  assert.ok(logins(trip).every((x) => !x.exists));
}
