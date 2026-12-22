import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { guideQueue } from "./guide-queue.js";
import { filterPage, attachPrices } from "./prices.js";
import { quoteState } from "./public/quotes.js";
const dou = "https://www.douyin.com/video/1234567890",
  bili = "https://www.bilibili.com/video/BV123abc?p=2";
function example(ctx) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  let now = Date.now(),
    finish;
  const t = { code: "trip", model: "one", key: "model-key" };
  const calls = [];
  const fixture = {
    db,
    clock: () => now,
    read: () => t,
    notify: () => finish?.(),
    browse: async (_, p) => {
      calls.push(p.link);
      return fixture.reply(p.link);
    },
    reply: () => ({ text: "景点示例" }),
  };
  return {
    fixture,
    calls,
    t,
    advance: (ms) => (now += ms),
    wait: () => new Promise((r) => (finish = r)),
  };
}
test("同一平台限流只读一次，跨平台继续，重启后到期自动补读", async (ctx) => {
  const { fixture, calls, t, advance, wait } = example(ctx);
  fixture.reply = (url) =>
    url === bili
      ? { text: "景点示例" }
      : { issue: "limit", retryAfterMs: 3600000, retry: "window-id" };
  let q = guideQueue(fixture);
  const end = wait();
  q.begin(t, { recover: true, links: [dou, dou + "2", bili].join(" ") });
  await end;
  assert.deepEqual(calls, [dou, bili]);
  assert.deepEqual(
    q.summary(t.code).map((r) => r.state),
    ["ready", "deferred", "deferred"],
  );
  q = guideQueue(fixture);
  advance(3599999);
  q.tick();
  assert.equal(calls.length, 2);
  fixture.reply = () => ({ text: "成功" });
  advance(2);
  const done = wait();
  q.tick();
  q.tick();
  await done;
  assert.equal(calls.length, 4);
  assert.ok(q.summary(t.code).every((r) => r.state === "ready"));
});
test("验证只由对应平台恢复，暂停及服务配置改变后不再调用模型", async (ctx) => {
  const { fixture, calls, t, wait } = example(ctx);
  fixture.reply = () => ({ loginRequired: true });
  const q = guideQueue(fixture);
  const first = wait();
  q.begin(t, { recover: true, useAI: true, links: dou + " " + dou + "1" });
  await first;
  q.release(t.code, "ctrip");
  const rows = q.summary(t.code);
  assert.ok(rows.every((x) => x.state === "verification"));
  q.pause(t.code, rows[0].id);
  q.release(t.code, "douyin");
  t.guideRevision = "changed";
  const end = wait();
  q.tick();
  await end;
  assert.equal(calls.length, 1);
  assert.ok(q.summary(t.code).every((x) => x.state === "failed"));
});
test("重启不重复计费，不从磁盘重建带临时参数的分享链接", async (ctx) => {
  const { fixture, t, wait } = example(ctx);
  const q = guideQueue(fixture);
  fixture.reply = () => ({ issue: "network" });
  const end = wait();
  q.begin(t, {
    recover: true,
    links:
      "https://www.xiaohongshu.com/explore/654321098765432109876543?xsec_token=private-param " +
      bili,
  });
  await end;
  assert.doesNotMatch(JSON.stringify(q.summary(t.code)), /private-param/);
  fixture.db.exec(
    "UPDATE guide_queue SET data=json_set(data,'$.metered',1,'$.state','reading') WHERE json_extract(data,'$.source')='B站'",
  );
  const after = guideQueue(fixture);
  after.tick();
  assert.ok(after.summary(t.code).every((x) => x.state === "failed"));
});
test("复查忽略大小写后仍检查重复日期和出发点，待核价不能回退成旧总价", () => {
  const w = {
    adults: 2,
    from: "PVG",
    to: "CKG",
    platform: "携程",
    date: "2031-03-02",
    hours: 1,
    history: [{ price: 100, at: Date.now() }],
  };
  for (const key of [
    "depdate=2031-03-02&DepDate=2031-03-03",
    "From=HKG",
    "ADULT=1",
  ])
    assert.throws(
      () =>
        filterPage(w, {
          productLink: "https://flights.ctrip.com/?" + key,
          offers: [],
        }),
      /重新查价/,
    );
  assert.equal(
    quoteState({ ...w, pendingReview: true, error: "待核价" }),
    "待人工核实",
  );
});
import { makeBridge } from "./bridge.js";
import {
  deliveryEvent,
  deliveryStatus,
  command,
} from "./plugins/escape-trip/relay.js";
import { progressChecks } from "./public/field.js";
import { albumZip, recapInput, localRecap } from "./public/album.js";
import { snapshot, restore, verify } from "./maintenance.mjs";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";

test("网关超时重试和渠道重投共用回执，跨会话隔离，重启仍去重", async (ctx) => {
  const { fixture, t } = example(ctx);
  Object.assign(t, {
    members: [{ id: "a" }],
    items: [
      {
        d: 0,
        id: "s",
        title: "小面",
        category: "用餐",
        time: "12:00",
        note: "私密备注",
      },
    ],
    start: "2099-03-04",
    end: "2099-03-06",
    currency: "CNY",
  });
  const old = process.env.TRIP_GATEWAY_KEY,
    key = "mock-gateway-123456789123456789";
  process.env.TRIP_GATEWAY_KEY = key;
  ctx.after(() => {
    if (old === undefined) delete process.env.TRIP_GATEWAY_KEY;
    else process.env.TRIP_GATEWAY_KEY = old;
  });
  let count = 0;
  const create = () => makeBridge(fixture.db, fixture.read, () => count++);
  let gateway = create();
  const auth = "Bearer " + key;
  const chat = { room: "a".repeat(64), kind: "QQ群" };
  const listen = (data) => gateway.message(auth, data);
  const bind = (c) =>
    gateway.bind(t, {
      pin: listen({ ...c, q: "绑定" }).match(/[A-F0-9]{12}/)[0],
      label: "示例",
    });
  bind(chat);
  const chat2 = { room: "b".repeat(64), kind: "微信私聊" };
  bind(chat2);
  const message = { args: "记账 10 午饭", messageId: "channel-42" };
  const response = await command(chat, message, async (data) => {
    const text = listen(data);
    if (count === 1 && text.includes("送交"))
      throw new DOMException("", "TimeoutError");
    return text;
  });
  assert.match(response, /未重复提交/);
  gateway = create();
  assert.match(await command(chat, message, listen), /未重复提交/);
  assert.equal(t.drafts.length, 1);
  assert.throws(() =>
    gateway.message("bad", {
      ...chat,
      q: "记账",
      event: deliveryEvent(chat, message, message.args),
    }),
  );
  t.drafts = [];
  await command(chat2, message, listen);
  assert.equal(t.drafts.length, 1);
  assert.equal(count, 2);
  const answer = listen({ ...chat, q: "午餐吃什么？" });
  assert.match(answer, /12:00.*小面/);
  assert.doesNotMatch(answer, /私密备注/);
  assert.match(listen({ ...chat2, q: "还剩几站" }), /还剩 1 站/);
  assert.match(listen({ ...chat2, q: "第2天下雨了怎么办" }), /保留原行程/);
  assert.doesNotMatch(
    JSON.stringify(fixture.db.prepare("select * from chat_receipts").all()),
    /午饭|channel-42/,
  );
});
test("无稳定消息号时不重发，空的发送结果不算成功", async () => {
  let tries = 0;
  await assert.rejects(
    command({ room: "test" }, { args: "记账 10 早餐" }, () => {
      tries++;
      throw new DOMException("", "TimeoutError");
    }),
  );
  assert.equal(tries, 1);
  assert.equal(deliveryStatus({}), null);
  assert.equal(
    deliveryStatus({ ok: true, payload: { success: false } }),
    false,
  );
  assert.equal(
    deliveryStatus({ payload: { result: { messageId: "abc" } } }),
    true,
  );
});
test("批量同步仅追加勾选，逐条检查快照，金额、冲突和取消均被挡住", () => {
  const t = {
    tasks: [{ id: "1", title: "钱包", checked: ["a"] }],
    items: [{ id: "2", title: "公园", time: "12:00", d: 1 }],
  };
  const pack = {
    action: "pack",
    p: { id: "1", value: true, wasTitle: "钱包" },
  };
  const done = {
    action: "done",
    p: { id: "2", value: true, wasTitle: "公园", wasDay: 1, wasTime: "12:00" },
  };
  assert.deepEqual(
    progressChecks(t, "a", [pack, done]).map((x) => x.already),
    [true, false],
  );
  assert.throws(() => progressChecks(t, "b", [pack, pack]));
  assert.throws(() => progressChecks(t, "b", [pack, { action: "bill" }]));
  assert.throws(() =>
    progressChecks(t, "b", [{ ...pack, p: { ...pack.p, value: false } }]),
  );
  t.items[0].time = "13:00";
  assert.throws(() => progressChecks(t, "b", [pack, done]));
  assert.deepEqual(t.tasks[0].checked, ["a"]);
});
test("后记仅取所选打卡地，照片 ZIP 目录、偏移与校验码正确", async () => {
  const t = {
    photos: [{}, {}],
    items: [
      { id: "1", d: 0, title: "码头", done: true, note: "隐私" },
      { id: "2", d: 1, title: "客房", category: "住宿", done: true },
      { id: "3", d: 1, title: "未去" },
    ],
  };
  const chosen = { id: "1", day: 1, title: "码头" };
  assert.deepEqual(recapInput(t, [chosen]), [{ day: 1, title: "码头" }]);
  assert.throws(() => recapInput(t, [{ ...chosen, title: "新位置" }]));
  assert.throws(() => recapInput(t, [{ id: "2", title: "客房", day: 2 }]));
  assert.throws(() => recapInput(t, [{ id: "3", title: "未去", day: 2 }]));
  assert.match(localRecap(t), /码头/);
  const zip = Buffer.from(
    await (
      await albumZip(
        [{ d: 0 }, { d: null }],
        () => new Blob(["123456789"], { type: "image/jpeg" }),
      )
    ).arrayBuffer(),
  );
  assert.equal(zip.readUInt32LE(0), 0x04034b50);
  assert.equal(zip.readUInt32LE(14), 0xcbf43926);
  assert.equal(zip.readUInt16LE(zip.length - 12), 2);
  const first = zip.readUInt32LE(zip.length - 6);
  const second = first + 46 + zip.readUInt16LE(first + 28);
  assert.equal(zip.readUInt32LE(second), 0x02014b50);
  assert.equal(zip.readUInt32LE(zip.readUInt32LE(second + 42)), 0x04034b50);
  assert.match(zip.toString(), /第1天\/001.jpg/);
});
test("运行中快照包含配图和相册，忽略孤立文件，拒绝篡改和覆盖", async (ctx) => {
  const root = mkdtempSync(join(tmpdir(), "snap-check-"));
  const src = new DatabaseSync(join(root, "trips.sqlite"));
  ctx.after(() => src.close());
  src.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)",
  );
  const ids = ["a".repeat(32), "b".repeat(32), "c".repeat(32)];
  for (const id of ids) writeFileSync(join(root, id + ".jpg"), "test");
  src.prepare("INSERT INTO trips VALUES(?,?)").run(
    "c",
    JSON.stringify({
      code: "c",
      members: [{}],
      items: [],
      photos: [{ id: ids[0] }],
      art: { spot: { id: ids[1] } },
    }),
  );
  const dest = join(root, "snapshot"),
    copy = join(root, "restore");
  assert.equal((await snapshot(root, dest)).media, 2);
  assert.equal((await restore(dest, copy)).trips, 1);
  await assert.rejects(restore(dest, copy));
  await assert.rejects(snapshot(root, dest));
  writeFileSync(join(dest, ids[0] + ".jpg"), "invalid");
  await assert.rejects(verify(dest));
  await assert.rejects(restore(dest, join(root, "bad")));
});
test("小程序仅允许本机配置的分享域名，过期即清空，不受旧响应覆盖", () => {
  let page, req;
  const origin = "https://example.test",
    share = "a".repeat(32);
  runInNewContext(readFileSync("miniprogram/pages/day/index.js", "utf8"), {
    Page: (p) => (page = p),
    wx: {
      stopPullDownRefresh() {},
      request(r) {
        req = r;
        return { abort() {} };
      },
    },
    getApp: () => ({ globalData: { origin } }),
    clearTimeout,
    setTimeout,
    clearInterval,
  });
  page.setData = (p) => Object.assign(page.data, p);
  page.onLoad();
  page.data.entry = "https://other.test/#day=" + share;
  page.open();
  assert.equal(req, undefined);
  page.data.entry = origin + "/#day=" + share;
  page.open();
  assert.equal(req.url, origin + "/api");
  assert.equal(
    JSON.stringify(req.data),
    JSON.stringify({ action: "brief", share }),
  );
  const good = {
    statusCode: 200,
    data: {
      items: [{ title: "面馆", meal: true }],
      expires: Date.now() + 60000,
    },
  };
  try {
    req.success(good);
    assert.equal(page.data.trip.meal, "面馆");
    const old = req;
    page.reload();
    req.success({ statusCode: 400 });
    old.success(good);
    assert.equal(page.data.trip, null);
    assert.equal(page.token, "");
  } finally {
    page.onUnload();
  }
});
test("抖音攻略触发限流时，同队直播监控也遵守冷却", async (ctx) => {
  const { fixture, t, wait } = example(ctx);
  const q = guideQueue(fixture);
  fixture.reply = () => ({ issue: "limit" });
  const end = wait();
  q.begin(t, { recover: true, links: dou });
  await end;
  const w = {
    id: "live",
    date: "2099-01-01",
    page: "deal",
    active: true,
    platform: "抖音直播",
  };
  Object.assign(t, { watches: [w], start: "2099-01-01", end: "2099-01-02" });
  let count = 0;
  const run = attachPrices(
    fixture.db,
    fixture.read,
    () => {},
    () => {
      count++;
    },
    q.cooldown,
  );
  assert.equal(run.status(t.code).cooling, 1);
  await run(t.code, w.id);
  await assert.rejects(run(t.code, w.id, true), /限流/);
  assert.equal(count, 0);
});
