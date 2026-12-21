import { dailyBrief } from "./public/brief.js";
import { preflight } from "./public/review.js";
import { accessControl } from "./access.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { planningQueue } from "./planning.js";
import { basis, openRound, vote, results, publish, hearts } from "./rounds.js";
import { guideQueue, linksFrom } from "./guide-queue.js";
import { audit, combine, evidence, venueNotes } from "./public/review.js";
import {
  compareQuotes,
  quoteState,
  lodgingInputs,
  movement,
} from "./public/quotes.js";
import { remaining, normalizeOptions } from "./reroute.js";
import { createMonitor } from "./monitor.js";
import { legKey } from "./public/legs.js";

function example() {
  return {
    code: "trip",
    city: "重庆",
    currency: "CNY",
    start: "2099-03-01",
    end: "2099-03-02",
    size: 2,
    budget: 2400,
    members: [{ id: "a" }, { id: "b" }],
    key: "test-only",
    model: "travel",
    profiles: {},
    items: [],
    plans: [],
    notes: [],
    sources: [],
    bills: [],
  };
}
const make = (x) => ({ ...x, id: randomUUID() });
function plans() {
  return ["城市", "山林"].map((name, i) => ({
    name,
    items: [
      make({ title: i ? "登山" : "展馆", time: "11:00", d: 0 }),
      make({ title: i ? "绿道" : "书店", time: "14:00", d: 1 }),
    ],
  }));
}
function database(ctx) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  return db;
}
test("小队简报仅带到场信息，不附私人需求、订单和现场笔记", () => {
  const t = example();
  t.meet = "北广场";
  t.profiles.b = { scope: "队长", wish: "保密偏好" };
  t.criteria = { must: "展馆", avoid: "展馆" };
  t.items = [make({ d: 0, title: t.meet, time: "10:00", note: "保密备注" })];
  t.bills.push({ title: "保密消费", cents: 9200 });
  t.reservations = [
    {
      d: 0,
      date: t.start,
      kind: "门票",
      time: "10:15",
      buffer: 30,
      title: "保密订单",
    },
  ];
  t.weather = {
    date: Date.parse("2099-02-28T04:00Z"),
    city: "重庆",
    forecast: [{ date: t.start, rain: 80 }],
  };
  const text = dailyBrief(t, 0, Date.parse("2099-03-01T01:00Z"));
  assert.match(text, /北广场/);
  assert.match(text, /门票 09:45/);
  assert.doesNotMatch(text, /保密|降水概率/);
  assert.ok(preflight(t).some((x) => x.includes("集合前到场")));
  assert.ok(preflight(t).some((x) => x.includes("必去和避开")));
});

test("账本、进度通知与监控刷新不会让草稿过时，集合和个人需求会", () => {
  const t = example(),
    initial = basis(t);
  t.bills.push({ cents: 900 });
  t.rev = 44;
  t.watches = [{ target: 900 }];
  assert.equal(initial, basis(t));
  t.meet = "重庆北站";
  assert.notEqual(initial, basis(t));
  const v = basis(t);
  t.profiles.b = { scope: "AI", wish: "少爬坡" };
  assert.notEqual(v, basis(t));
});

test("报名、撤回、改票和跨设备过期选票", () => {
  const t = example();
  openRound(t, plans(), "快速");
  const p = { round: t.round.id, pick: 1, days: [0, 1], note: "午餐吃晚一点" };
  vote(t, "b", p);
  assert.equal(results(t, "a").my, undefined);
  assert.equal(results(t, "a").scores[1].total, 1);
  assert.equal(results(t, "a").scores[0].days[0], 1);
  assert.ok(!JSON.stringify(results(t, "a")).includes(t.ballots.b.id));
  assert.throws(() => vote(t, "b", p), /另一台设备/);
  vote(t, "b", { ...p, pick: 0, previous: t.ballots.b.id });
  vote(t, "b", { ...p, remove: true, previous: t.ballots.b.id });
  assert.equal(results(t, "a").count, 0);
  assert.throws(() => vote(t, "b", { ...p, days: [5, -1] }));
  openRound(t, plans(), "认真");
  assert.throws(() => vote(t, "a", p), /本轮已结束/);
  t.favorites = { a: ["展馆"], b: ["展馆", "绿道"] };
  assert.deepEqual(hearts(t, "a"), [
    { title: "展馆", count: 2, mine: true },
    { title: "绿道", count: 1 },
  ]);
});

test("按天拼接保留打卡、重绑同名预约与已查交通，关闭投票", () => {
  const t = example(),
    v = plans();
  const old = make({ title: "书店", d: 1, time: "14:30" });
  const done = make({ title: "集合", time: "09:00", d: 0, done: true });
  t.items.push(done, old);
  t.reservations = [
    {
      date: t.end,
      d: 1,
      time: "15:00",
      buffer: 15,
      title: "见面",
      stopTitle: old.title,
      stop: old.id,
    },
  ];
  const a = v[1].items[0],
    b = make({ title: "下山", d: 0, time: "14:00" });
  v[1].items.push(b);
  t.legs = { [legKey(t, a, b)]: { checked: "saved" } };
  openRound(t, v, "快速");
  assert.throws(
    () => publish(t, { round: t.round.id, picks: [1, 0] }, make),
    /冲突/,
  );
  publish(t, { round: t.round.id, picks: [1, 0], confirmed: true }, make);
  assert.deepEqual(
    t.items.map((x) => x.title),
    ["集合", "登山", "下山", "书店"],
  );
  assert.equal(t.items[0].id, done.id);
  assert.equal(t.reservations[0].stop, t.items[3].id);
  assert.equal(t.legs[legKey(t, t.items[1], t.items[2])].checked, "saved");
  assert.ok(t.round.closed);
  assert.throws(() => vote(t, "b", { round: t.round.id, pick: 0 }));
  t.items[3].done = true;
  assert.throws(() => combine(t, v, [1, -1]), /后续安排/);
});

test("模型生成按五天分段，深度复查失败仍保留原稿，草稿不直接上线", async (ctx) => {
  const db = database(ctx),
    t = example();
  t.end = "2099-03-06";
  t.searchKey = "mock-key";
  const done = Promise.withResolvers(),
    calls = [],
    seen = [];
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    search: async (_, q) => {
      seen.push(q);
      return [
        {
          q,
          title: "公开展馆",
          url: "https://example.org/" + seen.length,
          text: "周一闭馆",
          date: new Date().toISOString(),
        },
      ];
    },
    ask: async (_, p) => {
      t.bills.push({ cents: 1 });
      const [from, to] = p.work.range;
      calls.push([from, to]);
      if (p.work.draft && from === 5) throw Error("upstream");
      return [
        {
          name: "初稿",
          items: Array.from(
            { length: to - from + 1 - (p.work.draft ? 1 : 0) },
            (_, i) =>
              make({
                d: from + i,
                time: "12:00",
                title: p.work.draft ? "午餐" : "小吃",
              }),
          ),
        },
      ];
    },
  });
  queue.start(t, { action: "startPlan", depth: "深度", research: true });
  assert.throws(() => queue.start(t, { action: "startPlan", depth: "快速" }));
  await done.promise;
  assert.deepEqual(calls, [
    [0, 4],
    [5, 5],
    [0, 4],
    [5, 5],
  ]);
  assert.equal(seen.length, 6);
  assert.equal(t.plans.length, 0);
  assert.equal(t.sources.length, 0);
  const j = queue.status(t, true);
  assert.equal(j.state, "ready");
  assert.equal(j.plans[0].items.at(-1).title, "小吃");
  assert.equal(queue.status(t).plans, undefined);
  assert.ok(j.notes.some((x) => x.includes("失败")));
  assert.ok(j.notes.some((x) => x.includes("缺少第 5 天")));
  for (const proposal of j.plans) {
    assert.deepEqual(
      proposal.items.map((x) => x.d),
      [0, 1, 2, 3, 4, 5],
    );
    assert.equal(proposal.items[4].title, "小吃");
  }
  assert.throws(() => queue.share(t, j.id, []));
  queue.share(t, j.id, [0]);
  assert.equal(t.sources.length, 6);
  assert.equal(t.plans.length, 1);
  assert.equal(t.items.length, 0);
  assert.ok(!JSON.stringify(t.round).includes("mock-key"));
});

test("规划中改要求阻止旧稿分享，重启不自动重发", async (ctx) => {
  const db = database(ctx),
    t = example(),
    done = Promise.withResolvers();
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    ask: async () => {
      t.meet = "机场";
      return plans();
    },
  });
  queue.start(t, { depth: "快速" });
  await done.promise;
  const j = queue.status(t);
  assert.equal(j.changed, true);
  assert.throws(() => queue.share(t, j.id, [0]));
  db.exec("UPDATE planning SET json=json_set(json,'$.state','running')");
  const restored = planningQueue({ db, read: () => t });
  assert.equal(restored.status(t).state, "paused");
  assert.match(restored.status(t).message, /重启/);
});

test("攻略按平台串行，要求验证后跳过同站其他链接，不留登录参数或画面", async (ctx) => {
  const db = database(ctx),
    t = example(),
    done = Promise.withResolvers();
  const links =
    "https://www.douyin.com/video/1234567890 https://www.douyin.com/video/4567890123 https://www.bilibili.com/video/BV123abc?p=2&token=test-private";
  assert.equal(linksFrom(links).length, 3);
  assert.throws(() => linksFrom("https://example.org/page"));
  let calls = 0;
  const queue = guideQueue({
    db,
    read: () => t,
    notify: () => done.resolve(),
    browse: async (code, p, scheduled) => {
      calls++;
      if (!scheduled) throw Error("requires consent");
      if (p.link.includes("douyin"))
        return { loginRequired: true, reason: "需要登录或验证" };
      return {
        text: "1. 交通茶馆",
        frames: [{ url: "not-for-storage" }],
        credit: p.link,
      };
    },
  });
  queue.begin(t, { links });
  await done.promise;
  assert.equal(calls, 2);
  const rows = queue.summary(t.code);
  assert.equal(rows.filter((x) => x.state === "failed").length, 2);
  assert.equal(rows.find((x) => x.state === "ready").count, 1);
  assert.ok(
    !JSON.stringify(db.prepare("SELECT * FROM guide_queue").all()).match(
      /test-private|not-for-storage/,
    ),
  );
});

test("平台资料去除跟踪参数，同名价格冲突保留区间", () => {
  const t = example();
  t.notes = [78, 98].map((cost) => ({
    text: "推广\nhttps://www.dianping.com/shop/abc?token=" + cost,
    spots: [{ title: "小店", note: "人均 ¥" + cost }],
  }));
  const refs = evidence(t);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].ad, true);
  assert.equal(refs[0].platform, "大众点评");
  assert.equal(venueNotes(t)[0].disagree, true);
  assert.match(venueNotes(t)[0].range, /78–98/);
  t.criteria = { must: "展馆", avoid: "公园" };
  assert.equal(
    audit(t, [{ title: "公园", time: "12:00", d: 0 }]).issues.length,
    2,
  );
});

test("报价超过窗口、日期变动、待确认页面、不同币种都不能当作同一笔可用房费", () => {
  const t = example(),
    now = Date.now();
  const w = {
    id: "1",
    hotel: true,
    query: "甲酒店",
    adults: 2,
    date: t.start,
    end: t.end,
    hours: 3,
    history: [
      { name: "甲酒店", price: 400, at: now },
      { name: "甲酒店", price: 500, at: now - 300000 },
    ],
  };
  t.watches = [
    w,
    { ...w, currency: "USD" },
    { ...w, candidates: [{ price: 30 }] },
  ];
  t.lodging = [{ watch: "1", product: "甲酒店" }];
  assert.equal(compareQuotes(t, now).length, 2);
  assert.equal(quoteState(w, now + 10800000), "报价已过期");
  assert.equal(movement(w).percent, -20);
  assert.equal(lodgingInputs(t, now)[0].night, 400);
  w.end = "2099-03-03";
  assert.ok(lodgingInputs(t, now)[0].stale);
});

test("只重排剩余时段时固定预约，不采用模型自报坐标", () => {
  const t = example();
  t.items = [
    make({ title: "早餐", time: "09:00", done: true, d: 0 }),
    make({ title: "江边", time: "13:00", d: 0 }),
    make({ title: "车站", time: "17:00", d: 0 }),
  ];
  t.reservations = [
    {
      d: 0,
      date: t.start,
      title: "返程",
      time: "18:00",
      buffer: 45,
      stop: t.items[2].id,
      stopTitle: "车站",
    },
  ];
  const part = remaining(t, { d: 0 });
  const [v] = normalizeOptions(
    t,
    part,
    [
      {
        name: "避雨",
        items: [
          { title: "过去", time: "08:00" },
          { title: "展馆", time: "13:00", loc: [1, 2] },
          { title: "冲突", time: "17:00" },
        ],
      },
    ],
    make,
  );
  assert.deepEqual(
    v.stops.map((s) => s.title),
    ["展馆", "车站"],
  );
  assert.equal(v.stops[0].loc, null);
  assert.deepEqual(v.removed, ["江边"]);
});

test("草稿只提醒队长，发布候选后才产生小队提醒", (ctx) => {
  const db = database(ctx),
    t = example();
  db.exec("CREATE TABLE links(id TEXT,code TEXT)");
  let draft = { id: "x", state: "ready" };
  const monitor = createMonitor(
    db,
    () => t,
    () => draft,
  );
  monitor.sync(t);
  assert.equal(monitor.inbox(t, "a").count, 1);
  assert.equal(monitor.inbox(t, "b").count, 0);
  draft = null;
  openRound(t, plans(), "快速");
  monitor.sync(t);
  assert.equal(monitor.inbox(t, "b", true).rows[0].topic, "team");
});
test("一次性邀请不占位，关闭普通链接后可单次使用，断开设备限本人", (ctx) => {
  const db = database(ctx),
    t = example();
  t.size = 3;
  t.code = "a".repeat(32);
  t.auth = { mobile: "a", desktop: "a", other: "b" };
  const pairing = new Map([["unused", { code: t.code, me: "a" }]]);
  const access = accessControl({
    db,
    read: (code) => (code === t.code ? t : null),
    save: () => {},
    join: (trip) => {
      trip.members.push({ id: "c" });
      return "ok";
    },
    marker: (v) => JSON.stringify(v),
    pairing,
    uid: () => "b".repeat(32),
  });
  const captain = (action, data = {}) =>
    access.manage(t, "a", { token: "desktop", action, ...data });
  captain("restrictInvite", { value: true });
  assert.throws(() => access.accept(t.code, "甲"), /已关闭/);
  assert.throws(
    () => access.manage(t, "b", { token: "other", action: "newInvite" }),
    /队长/,
  );
  const link = captain("newInvite");
  assert.equal(t.members.length, 2);
  assert.equal(
    access.accept("https://example.org/#join=" + link.id, "丙").token,
    "ok",
  );
  assert.throws(() => access.accept(link.id, "丁"), /已使用/);
  const list = captain("devices");
  assert.equal(list.length, 2);
  assert.throws(() => captain("revokeDevice", { id: list[0].id }));
  captain("revokeDevice", { id: list[1].id });
  assert.deepEqual(t.auth, { desktop: "a", other: "b" });
  assert.equal(pairing.size, 0);
});
