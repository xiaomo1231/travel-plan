import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { manageStay, checkStay } from "./stays.js";
import { stayEdges, activeStay, priceStay } from "./public/stay.js";
import { rankLodging } from "./public/rhythm.js";
import { weatherWindows, hourlyGrid } from "./public/weather.js";
import {
  accessTime,
  preparation,
  meetFor,
  delaySummary,
} from "./public/field.js";
import { guideQueue, finishInbox, guideProgress } from "./guide-queue.js";
import { dailyBrief } from "./public/brief.js";
import { createMonitor } from "./monitor.js";
import { audit } from "./public/review.js";
import { openRound, publish } from "./rounds.js";
import { baggage } from "./public/bags.js";
function fixture() {
  const t = {
    code: "local",
    members: [{ id: "a" }, { id: "b" }],
    auth: { demo: "a" },
    currency: "CNY",
    size: 5,
    city: "测试",
    start: "2099-02-10",
    end: "2099-02-12",
    rhythm: { roundTrip: 35 },
    items: [],
    lodging: [
      {
        id: "home",
        rooms: 3,
        night: 100,
        pending: true,
        minutes: 0,
        commute: 0,
        title: "住处",
        note: "私人补充",
      },
    ],
    bills: [],
    plans: [],
  };
  for (let d = 0; d < 3; d++)
    t.items.push(
      {
        id: "m" + d,
        d,
        title: "首站",
        time: "11:00",
        loc: [31, 121],
        stay: 30,
      },
      {
        id: "e" + d,
        d,
        title: "末站",
        time: "19:00",
        loc: [31.1, 121],
        stay: 30,
      },
    );
  manageStay(t, {
    action: "stayPin",
    id: "home",
    name: "酒店入口",
    loc: [31, 121.1],
  });
  manageStay(t, { action: "stayPick", id: "home", on: true });
  return t;
}
function response() {
  return {
    data: {
      taxi: {
        minutes: 10,
        price: 18,
        currency: "CNY",
        steps: ["入口"],
        source: "测试",
      },
      transit: {
        minutes: 40,
        price: 2,
        currency: "CNY",
        steps: ["站台"],
        source: "测试",
      },
    },
    checked: "2099-02-01T12:00:00Z",
  };
}
function check(t, e, opts = {}, lookup = async () => response()) {
  return checkStay(
    t,
    "a",
    {
      id: "home",
      edge: e.id,
      d: e.d,
      key: e.key,
      token: "demo",
      action: "stayRoute",
      ...opts,
    },
    { read: () => t, save: () => {}, lookup },
  );
}
test("入住、离店各一段，中间两段。全队按车辆计价，缺路程不当成零", async () => {
  const t = fixture(),
    row = t.lodging[0];
  assert.equal(rankLodging(t).length, 0);
  assert.equal(priceStay(t, row).report.missing, 3);
  for (let d = 0; d < 3; d++)
    for (const e of stayEdges(t, row, d)) {
      await check(t, e);
      await check(t, e, { action: "stayMode", mode: "taxi" });
    }
  const [x] = rankLodging(t);
  assert.deepEqual(
    x.report.daily.map((z) => z.minutes),
    [20, 40, 20],
  );
  assert.equal(x.over, 5);
  assert.equal(x.total, 744);
  assert.equal(activeStay(t, 1).out.leave, 632);
  assert.equal(activeStay(t, 0).back.arrive, 1190);
  assert.equal(activeStay(t, 2).back, undefined);
  const e = stayEdges(t, row, 1)[0];
  await check(t, e, { action: "stayMode", mode: "transit" });
  assert.equal(rankLodging(t)[0].total, 718);
  await check(t, e, { action: "stayMode", mode: "transit", fare: 12.55 });
  assert.equal(rankLodging(t)[0].total, 720.55);
  t.items[2].time = "12:30";
  assert.equal(rankLodging(t).length, 0);
  assert.equal(activeStay(t, 1).out.minutes, undefined);
  assert.equal(activeStay(t, 1).back.minutes, 20);
});
test("酒店路网返回较晚时不覆盖新地点或失效登录，账本与算路可并行", async () => {
  const t = fixture(),
    row = t.lodging[0],
    e = stayEdges(t, row, 1)[0];
  await assert.rejects(
    check(t, e, {}, async () => {
      t.items[2].loc = null;
      return response();
    }),
    /更新|变动/,
  );
  assert.equal(t.stayRoutes, undefined);
  t.items[2].loc = [31, 121];
  await assert.rejects(
    check(t, e, {}, async () => {
      delete t.auth.demo;
      return response();
    }),
    /重新加入/,
  );
  t.auth.demo = "a";
  await check(t, e, {}, async () => {
    t.bills.push({ cents: 100 });
    return response();
  });
  assert.equal(t.bills.length, 1);
  assert.ok(t.stayRoutes.home["1a"]);
});
test("计划住处与行李、候选复核、主线发布共用坐标，首站与住处同一标点时不重复增加通勤", () => {
  const t = fixture(),
    row = t.lodging[0];
  const v = baggage(t, {
    hotel: "stay-home",
    checkin: "14:00",
    deadline: "22:00",
    early: "已确认能寄存",
    meetMinutes: 15,
    d: 0,
  });
  assert.deepEqual(v.hotel.loc, row.base.loc);
  const p = {
    name: "新线",
    items: t.items.map((s) => ({ ...s, id: s.id + "copy" })),
  };
  const e = stayEdges({ ...t, items: p.items }, row, 1)[0];
  const hotelLinks = { [e.key]: { ...response(), key: e.key, mode: "taxi" } };
  openRound(t, [p], "深度", { hotelLinks });
  assert.equal(activeStay(t, 1).out.minutes, undefined);
  assert.match(audit(t, p.items).daily[1].hotel[0], /打车/);
  publish(
    t,
    { picks: [-1, 0, -1], round: t.round.id, confirmed: true },
    (s) => ({ ...s }),
  );
  assert.equal(activeStay(t, 1).out.minutes, 20);
  t.items.find((s) => s.id === "m1").loc = row.base.loc;
  assert.equal(activeStay(t, 1).out.minutes, 0);
});
test("预约跨日出发，在出发前半小时提醒。聊天摘要不带订单和队友的备注", (ctx) => {
  const t = fixture(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  db.exec(
    "CREATE TABLE links (room TEXT PRIMARY KEY,code TEXT,kind TEXT,label TEXT,id TEXT UNIQUE)",
  );
  const monitor = createMonitor(db, () => t);
  const r = {
    id: "flight",
    kind: "航班",
    time: "01:30",
    buffer: 120,
    approach: 50,
    date: "2099-02-11",
    d: 1,
    title: "私人订单",
    place: "登机口",
    updated: 1,
  };
  t.reservations = [r];
  assert.equal(accessTime(t, r).hint, "前日 22:40 前出发");
  assert.equal(preparation(t, 0).length, 1);
  const when = Date.parse("2099-02-10T22:15:00+08:00");
  monitor.sync(t, when);
  const inbox = monitor.inbox(t, "b", true).rows;
  assert.ok(inbox.some((x) => x.ref === "flight" && x.send.includes("22:40")));
  assert.doesNotMatch(
    JSON.stringify(inbox.map((x) => x.send)),
    /私人订单|登机口/,
  );
  t.rollDays = {
    1: {
      b: {
        d: 1,
        state: "可能迟到",
        eta: "11:40",
        meet: "首站",
        key: meetFor(t, 1).key,
        detail: "私人备注",
        at: when,
      },
    },
  };
  const text = dailyBrief(t, 1, when);
  assert.match(text, /迟到/);
  assert.doesNotMatch(text, /私人/);
  assert.equal(delaySummary(t, 1).extra, 40);
  t.items[2].time = "11:30";
  assert.equal(delaySummary(t, 1).count, 0);
  Object.assign(r, { stop: "m1", stopTitle: "首站" });
  const out = activeStay(t, 1).out;
  assert.equal(out.a.d, 0);
  assert.equal(out.a.time, "22:40");
  r.done = true;
  monitor.sync(t, when + 60000);
  assert.ok(!monitor.inbox(t, "a", true).rows.some((x) => x.ref === "flight"));
});
test("逐时降水按前一小时对齐，缺测和时区不符不制造晴天", () => {
  const t = fixture(),
    now = Date.parse("2099-02-09T04:00Z");
  const hourly = hourlyGrid({
    time: ["12:00", "13:00", "14:00", "20:00"].map((h) => t.start + "T" + h),
    precipitation_probability: [80, null, 10, 85],
  });
  t.weather = { zone: "Asia/Shanghai", date: now, hourly };
  t.items[1].exposure = "室内";
  const { affected } = weatherWindows(t, 0, now);
  assert.equal(affected.length, 1);
  assert.equal(affected[0].peak, 80);
  assert.equal(affected[0].later, "13:00");
  assert.deepEqual(weatherWindows(t, 0, now + 10800000).rows, []);
  t.monitor = { zone: "America/Vancouver" };
  assert.deepEqual(weatherWindows(t, 0, now).rows, []);
});
test("攻略失败后在原位置重读，转写只在勾选后触发，聊天收据按会话隔离", async (ctx) => {
  const t = fixture(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const links = "https://www.bilibili.com/video/BV123abc?p=2";
  t.guideInbox = [{ url: links, source: "B站", receipt: "only" }];
  t.voiceKey = "mock";
  let done = Promise.withResolvers(),
    requests = 0,
    voices = 0;
  const q = guideQueue({
    db,
    read: () => t,
    notify: () => done.resolve(),
    browse: async (_, p) => {
      if (!requests++) return { reason: "需要验证", loginRequired: true };
      assert.ok(p.audio);
      return {
        text: "简介",
        credit: links,
        clips: [{ from: 0, to: 15, data: "不保存原始声音" }],
      };
    },
    listen: async () => {
      voices++;
      return { text: "这里可以拍照" };
    },
  });
  q.begin(t, { links });
  await done.promise;
  assert.equal(voices, 0);
  const id = q.summary(t.code)[0].id;
  done = Promise.withResolvers();
  q.begin(t, { links, audio: true });
  await done.promise;
  assert.equal(q.summary(t.code).length, 1);
  assert.equal(q.get(t.code, id).state, "ready");
  assert.match(q.get(t.code, id).transcript, /0–15/);
  assert.equal(voices, 1);
  assert.doesNotMatch(JSON.stringify(q.get(t.code, id)), /不保存原始声音|mock/);
  assert.match(guideProgress(t, "only", q.summary(t.code)), /等待核对/);
  assert.doesNotMatch(guideProgress(t, "other", q.summary(t.code)), /等待核对/);
  finishInbox(t, () => true, "已收进攻略");
  assert.match(guideProgress(t, "only", []), /已收进攻略/);
});
