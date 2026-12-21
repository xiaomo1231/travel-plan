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
let expired = false;
chromium.launchPersistentContext = async (dir, options) => {
  const context = await launch(dir, { ...options, headless: true });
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
const { readDocument, guideFrom } = await import("../reader.js");
const gallery = await chromium.launch({
  channel: process.env.TRAVEL_BROWSER,
  headless: true,
});
try {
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
  expired = true;
  assert.ok((await browse(trip, link, true)).loginRequired);
  assert.ok(logins(trip).find((x) => x.id === "meituan").blocked);
  console.log("模拟页面检查通过 · 登录一次、后台重开、识别验证");
} finally {
  await closeReader(trip);
  await change("forget");
  assert.ok(logins(trip).every((x) => !x.exists));
}
