import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { planningQueue, planOutput } from "./planning.js";
import { stableRates } from "./browser.js";
import { attachPrices } from "./prices.js";
import { serviceError, retryDelay, gate } from "./availability.js";
import { makeBridge } from "./bridge.js";
import { createMonitor } from "./monitor.js";
import { audit } from "./public/review.js";
import { legKey } from "./public/legs.js";
import { onDay } from "./public/field.js";
import { project, timeLimit, recoverTime } from "./public/outing.js";

function trip() {
  return {
    code: "abc",
    city: "重庆",
    start: "2099-01-01",
    end: "2099-01-04",
    size: 2,
    currency: "CNY",
    budget: 2000,
    traffic: { buffer: 5 },
    members: [{ id: "a" }, { id: "b" }],
    me: "a",
    profiles: {},
    key: "fixture",
    items: [],
    plans: [],
    sources: [],
    bills: [],
    notes: [],
    legs: {},
  };
}
function database(ctx) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  return db;
}
function stop(d, id, time = "10:00", title = id) {
  return { id, d, time, title, stay: 60, category: "游玩", cost: 20 };
}
const rate = (price, name = "双床房") => ({
  amount: "￥" + price,
  hotel: "江边酒店",
  name,
  detail: "含早",
});
test("报价两次稳定才返回，不把旧卡的价格或条款拼进新房型", async () => {
  const a = { title: "江边酒店", cards: [rate(200)] };
  const b = { title: a.title, cards: [rate(210)] };
  let count = 0;
  const result = await stableRates(a, async () => {
    count++;
    return b;
  });
  assert.deepEqual(result, b);
  assert.equal(count, 2);
  const mismatch = await stableRates(a, async () => ({
    ...a,
    cards: [rate(300 + count++)],
  }));
  assert.match(mismatch.reason, /变化/);
  assert.match((await stableRates(a, async () => null)).reason, /跳转/);
  assert.equal(
    (await stableRates(a, async () => ({ reason: "验证" }))).reason,
    "验证",
  );
  const common = await stableRates(
    { ...a, cards: [rate(200), rate(188, "单人")] },
    async () => ({ ...a, cards: [rate(200), rate(300 + count++, "单人")] }),
  );
  assert.deepEqual(common.cards, [rate(200)]);
});
function watch(id, platform = "携程") {
  return {
    id,
    version: id,
    platform,
    hotel: true,
    page: "price",
    date: "2099-01-01",
    end: "2099-01-02",
    adults: 2,
    match: "双床房",
    query: "江边酒店",
    hours: 3,
    target: 250,
    history: [],
    next: 0,
    active: true,
  };
}
const response = {
  offers: [
    {
      price: 220,
      label: "每晚均价",
      hotel: "江边酒店",
      name: "双床房",
      snippet: "江边酒店 双床房 每晚",
    },
  ],
};
function scheduler(ctx, reader) {
  const t = trip();
  t.watches = [watch("one"), watch("two"), watch("three", "美团")];
  t.pageSources = { one: "1", two: "2", three: "3" };
  const db = database(ctx);
  db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
  const save = (t) =>
    db
      .prepare("INSERT OR REPLACE INTO trips VALUES(?,?)")
      .run(t.code, JSON.stringify(t));
  const read = () =>
    JSON.parse(db.prepare("SELECT json FROM trips").get().json);
  save(t);
  const make = () => attachPrices(db, read, save, reader);
  return { run: make(), make, read, save, db };
}
test("网络请求尚未结束时另一个调度器不能重复查询，完成时清理占位", async (ctx) => {
  const first = Promise.withResolvers();
  let calls = 0;
  const { run, make, db } = scheduler(ctx, async () => {
    calls++;
    await first.promise;
    return response;
  });
  const one = run(trip().code, "one");
  const next = make();
  assert.equal(next.status(trip().code).recovering, 1);
  await next(trip().code, "one");
  assert.equal(calls, 1);
  await assert.rejects(next(trip().code, "one", true), /保留复查间隔/);
  first.resolve();
  await one;
  assert.equal(db.prepare("SELECT COUNT(*) n FROM price_claims").get().n, 0);
  assert.equal(next.status(trip().code).recovering, 0);
});
test("调度遇限流按平台让路，重启保留，下次只恢复到期任务", async (ctx) => {
  assert.equal(retryDelay("3"), 3000);
  assert.equal(retryDelay("Thu, 01 Jan 1970 00:00:10 GMT", 1000), 9000);
  assert.equal(retryDelay("invalid"), 0);
  const seen = [];
  const { run, make, read, save, db } = scheduler(ctx, async (_, p) => {
    seen.push(p.link);
    return seen.length === 1 ? serviceError(429, "7200") : response;
  });
  const start = Date.now();
  await run.tick();
  assert.deepEqual(seen, ["1", "3"]);
  const second = make();
  await second.tick();
  assert.deepEqual(seen, ["1", "3"]);
  const status = second.status("abc");
  assert.equal(status.cooling, 2);
  assert.equal(status.due, 0);
  assert.ok(status.next >= start + 7200000);
  await assert.rejects(second("abc", "one", true), /限流/);
  const t = read();
  assert.equal(t.watches[1].checked, undefined);
  const monitor = createMonitor(db, read);
  makeBridge(db, read, save, monitor);
  monitor.sync(t);
  assert.equal(
    monitor.inbox(t, "a", true).rows.filter((x) => x.title.includes("受限"))
      .length,
    1,
  );
  assert.equal(
    monitor.inbox(t, "b", true).rows.filter((x) => x.title.includes("受限"))
      .length,
    0,
  );
  t.priceHealth["携程"].until = Date.now() - 1;
  save(t);
  await second.tick();
  assert.deepEqual(seen, ["1", "3", "2"]);
  assert.equal(read().priceHealth["携程"], undefined);
});
test("平台验证只暂停同站，暂停中的过期任务也会自动结束", async (ctx) => {
  const seen = [];
  const { run, read, save } = scheduler(ctx, async (_, p) => {
    seen.push(p.link);
    return p.link === "1"
      ? { loginRequired: true, reason: "平台要求验证" }
      : response;
  });
  await run.tick();
  assert.deepEqual(seen, ["1", "3"]);
  assert.equal(run.status("abc").blocked, 2);
  const t = read();
  t.watches[0].date = "2001-01-01";
  save(t);
  await run.tick();
  assert.equal(read().watches[0].active, false);
  assert.deepEqual(seen, ["1", "3", "2"]);
});
test("连接异常连续两次后退避，记录里没有原始异常与链接", async (ctx) => {
  const { run, read } = scheduler(ctx, async (_, p) => {
    if (p.link === "3") return response;
    throw TypeError("https://fake.invalid/?token=private");
  });
  await run.tick();
  const t = read();
  assert.ok(gate(t, t.watches[0]));
  assert.doesNotMatch(JSON.stringify(t), /private|fake\.invalid/);
  assert.equal(t.watches[2].candidates.length, 1);
});

function journey() {
  const t = trip();
  const a = stop(0, "a", "09:00", "出发地"),
    b = stop(0, "b", "10:00", "山城巷"),
    c = stop(0, "c", "11:30", "重庆北站");
  a.done = true;
  c.category = "交通";
  t.items = [a, b, c];
  t.legs[legKey(t, a, b)] = {
    mode: "transit",
    data: {
      transit: { minutes: 30, price: 4 },
      taxi: { minutes: 6, price: 25 },
    },
  };
  t.legs[legKey(t, b, c)] = {
    mode: "transit",
    data: { transit: { minutes: 25, price: 5 } },
  };
  t.reservations = [
    {
      d: 0,
      date: t.start,
      stop: c.id,
      stopTitle: c.title,
      time: "12:10",
      buffer: 30,
      kind: "车票",
      title: "返程车次",
    },
  ];
  return t;
}
test("倒推末班车时间，优先试算换车，保留检票、候车和休息时间", () => {
  const t = journey();
  const x = onDay(t, 0);
  const rows = project(x, 580);
  assert.equal(rows.at(-1).at, 705);
  assert.equal(timeLimit(rows).tight.latest, 575);
  const [taxi, cut] = recoverTime(x, 580);
  assert.equal(taxi.change.mode, "taxi");
  assert.equal(taxi.change.minutes, 16);
  assert.equal(taxi.shortened, 0);
  assert.equal(cut.shortened, 5);
  assert.equal(cut.rows.at(-1).at, 700);
  assert.equal(x.next.stay, 60);
  assert.equal(t.items[1].done, undefined);
  const queue = { ...x, wait: 30 };
  assert.equal(recoverTime(queue, 580).length, 1);
  assert.equal(recoverTime(queue, 580)[0].shortened, 21);
});
test("不削减餐食和已约站点，未知路段不承诺能赶上，首段手填 0 可试算", () => {
  const t = journey();
  const x = onDay(t, 0);
  const y = { ...x, approach: 0 };
  assert.equal(recoverTime(y, 620)[0].shortened, 10);
  x.next.category = "用餐";
  assert.deepEqual(recoverTime(y, 620), []);
  x.next.category = "游玩";
  x.open.push({
    stop: x.next.id,
    stopTitle: x.next.title,
    time: "10:29",
    buffer: 0,
    title: "预约讲解",
  });
  assert.deepEqual(recoverTime(y, 620), []);
  t.legs = {};
  const unknown = onDay(t, 0);
  assert.equal(timeLimit(project(unknown, 750)).incomplete, true);
  assert.deepEqual(recoverTime(unknown, 750), []);
});
test("规划审核按唯一同名关联新站，向模型给出可行的缩短停留时间", () => {
  const t = journey();
  t.items.shift();
  t.items[0].stay = 80;
  t.items[1].id = "fresh";
  t.legs[legKey(t, ...t.items)] = {
    data: { transit: { minutes: 25, price: 5 } },
  };
  const z = audit(t, t.items).daily[0];
  assert.ok(z.warnings.some((x) => x.includes("停留 70 分钟")));
  t.items[0].stay = 60;
  t.legs[legKey(t, ...t.items)] = {
    data: { transit: { minutes: 25, price: 5 } },
  };
  assert.match(audit(t, t.items).daily[0].deadline, /10:10/);
});
test("仅改中间两天的深度规划会锁定其余站点、路程和引用，复核稿不能偷换日期", async (ctx) => {
  const t = trip(),
    db = database(ctx);
  const a = stop(0, "a", "09:00", "旧展馆"),
    b = stop(0, "b", "11:00");
  a.refs = [7];
  t.plans = [
    {
      name: "原方案",
      items: [a, b, stop(1, "old"), stop(2, "old2"), stop(3, "last")],
    },
  ];
  const orig = structuredClone(t.plans);
  t.legs[legKey(t, a, b)] = {
    data: { walk: { minutes: 12 } },
    checked: "之前查的",
  };
  t.round = {
    id: "round",
    report: {
      catalog: [
        {
          id: 7,
          title: "旧展馆",
          url: "https://example.org/1",
          platform: "示例",
          text: "旧展馆开放",
          spots: [],
        },
      ],
    },
    ballots: {},
  };
  const calls = [];
  const done = Promise.withResolvers();
  const queue = planningQueue({
    db,
    read: () => t,
    ask: async (_, p) => {
      calls.push(p.work);
      return [
        {
          name: "细排",
          items: [
            stop(0, "bad"),
            stop(1, p.work.draft ? "revision" : "draft"),
            stop(2, "other"),
            stop(3, "bad"),
          ],
        },
      ];
    },
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
  });
  const p = {
    depth: "深度",
    partial: true,
    firstDay: "1",
    lastDay: "2",
    seed: "0",
  };
  assert.throws(() => queue.start(t, { ...p, lastDay: "0" }), /日期/);
  assert.throws(() => queue.start(t, { ...p, depth: "快速" }), /认真/);
  queue.start(t, p);
  await done.promise;
  const j = queue.status(t, true);
  assert.equal(j.state, "ready", j.message);
  assert.deepEqual(
    calls.map((x) => x.range),
    [
      [1, 2],
      [1, 2],
    ],
  );
  assert.deepEqual(
    calls[1].routeChecks.map((z) => z.d),
    [1, 2],
  );
  assert.equal(calls[0].dates[0].date, "2099-01-02");
  for (const v of j.plans) {
    assert.deepEqual(
      v.items.map((x) => x.d),
      [0, 0, 1, 2, 3],
    );
    assert.equal(v.items.at(-1).id, "last");
    assert.equal(v.items[0].id, "a");
    assert.equal(j.catalog[v.items[0].refs[0] - 1].title, "旧展馆");
    assert.equal(j.legs[legKey(t, a, b)].checked, "之前查的");
  }
  assert.deepEqual(t.plans, orig);
});
test("原稿局部缺天暂停，断点续排仅重试遗漏区间", async (ctx) => {
  const t = trip(),
    db = database(ctx);
  t.end = "2099-01-10";
  t.plans = [{ name: "原线", items: [stop(0, "keep")] }];
  let once = true,
    done = Promise.withResolvers();
  const calls = [];
  const queue = planningQueue({
    db,
    read: () => t,
    ask: async (_, p) => {
      const [a, b] = p.work.range;
      calls.push([a, b]);
      const omit = a === 6 && once;
      if (omit) once = false;
      return [
        {
          name: "局部",
          items: Array.from({ length: b - a + 1 - Number(omit) }, (_, i) =>
            stop(a + i, "id" + i),
          ),
        },
      ];
    },
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
  });
  queue.start(t, {
    depth: "认真",
    seed: 0,
    partial: true,
    firstDay: 1,
    lastDay: 8,
  });
  await done.promise;
  const paused = queue.status(t);
  assert.equal(paused.state, "paused");
  assert.match(paused.message, /第 9 天/);
  done = Promise.withResolvers();
  queue.start(t, { action: "resumePlan", id: paused.id });
  await done.promise;
  assert.equal(queue.status(t).state, "ready");
  assert.deepEqual(calls, [
    [1, 5],
    [6, 8],
    [6, 8],
  ]);
});
test("模型文本分块、代码围栏及输出截断与拒答的处理", () => {
  const plans = [{ name: "日程", items: [] }];
  const json = JSON.stringify({ plans });
  for (const content of [
    "<think>不采用 {}</think>" + json,
    "前言\n```json\n" + json + "\n```",
    [
      { type: "text", text: json.slice(0, 4) },
      { type: "text", text: json.slice(4) },
    ],
  ])
    assert.deepEqual(planOutput({ message: { content } }), plans);
  assert.throws(
    () => planOutput({ message: { content: json }, finish_reason: "length" }),
    /length/,
  );
  assert.throws(() => planOutput({ message: { refusal: "拒绝" } }), /refusal/);
  assert.throws(() => planOutput({ message: { content: "{}" } }), /format/);
});
test("由队长确认缩短失败的分段，保留已完成部分，复核遇到限流停发剩余请求", async (ctx) => {
  const t = trip(),
    db = database(ctx);
  t.end = "2099-01-09";
  let done = Promise.withResolvers();
  const calls = [];
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    ask: async (_, p) => {
      const [a, b] = p.work.range;
      calls.push([a, b]);
      if (p.work.draft) throw Error("model-limit");
      if (a === 5 && b === 8) throw Error("model-length");
      return [
        {
          name: "路线",
          items: Array.from({ length: b - a + 1 }, (_, i) =>
            stop(a + i, "day" + (a + i)),
          ),
        },
      ];
    },
  });
  queue.start(t, { depth: "深度" });
  await done.promise;
  const j = queue.status(t);
  assert.match(j.message, /长度/);
  assert.deepEqual(j.shorter, [5, 8]);
  const p = { action: "resumePlan", id: j.id, shorten: true };
  assert.throws(() => queue.start(t, p), /变化/);
  done = Promise.withResolvers();
  queue.start(t, { ...p, stamp: j.stamp });
  await done.promise;
  const v = queue.status(t, true);
  assert.deepEqual(calls, [
    [0, 4],
    [5, 8],
    [5, 6],
    [7, 8],
    [0, 4],
  ]);
  assert.equal(v.state, "ready", v.message);
  assert.equal(v.plans[0].items.length, 9);
  assert.ok(v.notes.some((s) => s.includes("停止余下")));
});
test("查路额度优先给后几天的预约前一段，未选联网时不调用地图", async (ctx) => {
  const t = trip(),
    db = database(ctx);
  t.amapKey = "fixture";
  const items = Array.from({ length: 24 }, (_, i) =>
    stop(
      Math.floor(i / 6),
      "站点" + i,
      String(10 + (i % 6)).padStart(2, "0") + ":00",
    ),
  );
  t.reservations = [
    {
      stopTitle: "站点23",
      stop: "old",
      d: 3,
      date: t.end,
      title: "私人票名",
      time: "18:00",
      kind: "航班",
      buffer: 120,
    },
  ];
  const calls = [],
    pins = [];
  let done = Promise.withResolvers();
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    ask: async (_, p) => {
      assert.doesNotMatch(JSON.stringify(p.work), /私人票名/);
      return [{ name: "多天", items: structuredClone(items) }];
    },
    places: async (_, name) => {
      pins.push(name);
      return { places: [{ name, loc: [23 + pins.length / 100, 110] }] };
    },
    lookup: async (_, a, b) => {
      calls.push([a.title, b.title]);
      return { data: { walk: { minutes: 20 } } };
    },
  });
  queue.start(t, { depth: "认真" });
  await done.promise;
  assert.equal(calls.length, 0);
  assert.equal(pins.length, 0);
  queue.clear(t.code);
  done = Promise.withResolvers();
  queue.start(t, { depth: "认真", checkRoutes: true });
  await done.promise;
  const v = queue.status(t, true);
  assert.equal(v.state, "ready", v.message);
  assert.deepEqual(calls[0], ["站点22", "站点23"]);
  assert.equal(pins.length, 16);
  assert.ok(calls.length <= 12);
});
test("模拟 72 小时无人值守，轮询占用、跨日过期、停机补查与复查记录上限", async (ctx) => {
  const base = Date.parse("2098-12-29T00:00:00+08:00");
  ctx.mock.timers.enable({ apis: ["Date"], now: base });
  let busy = true;
  const calls = [];
  const { run, read, save, make } = scheduler(ctx, async (_, p) => {
    if (busy) return { busy: true };
    calls.push([p.link, Date.now()]);
    return response;
  });
  const t = read();
  t.watches[0].date = "2098-12-29";
  t.watches[0].end = "2098-12-30";
  save(t);
  await run.tick();
  assert.equal(run.status("abc").waiting, 3);
  assert.equal(read().watches[0].checked, undefined);
  busy = false;
  const hour = 3600000;
  let current = run;
  for (let i = 0; i <= 72; i++) {
    // From hour 10 to 18 the service is down. It must not replay each missed
    // interval, or poll while the former browser is still busy.
    if (i >= 10 && i < 18) continue;
    ctx.mock.timers.setTime(base + i * hour);
    if (i === 18) current = make();
    await Promise.all([current.tick(), current.tick()]);
    await current.tick();
  }
  const saved = read().watches;
  assert.equal(saved[0].active, false);
  assert.equal(saved[1].active, true);
  assert.equal(saved[1].attempts.length, 20);
  assert.equal(saved[1].history.length, 0);
  const times = calls
    .filter(([k]) => k === "2")
    .map(([, at]) => (at - base) / hour);
  assert.deepEqual(times.slice(0, 6), [1, 4, 7, 18, 21, 24]);
  assert.equal(times.at(-1), 72);
  assert.equal(new Set(times).size, times.length);
  assert.ok(
    calls.filter(([k]) => k === "1").every(([, at]) => at < base + 24 * hour),
  );
});
