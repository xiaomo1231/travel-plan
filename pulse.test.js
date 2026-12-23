import { readFileSync } from "node:fs";
import { makeBridge } from "./bridge.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  editTrack,
  pulseQueue,
  airResult,
  railResult,
  venueResult,
} from "./pulse.js";
import { trackReply, liveTracks, trackWindow } from "./public/pulse.js";
import { connectionText, arrivalPlan, arrivalAt } from "./public/arrival.js";
import { meetFor } from "./public/field.js";
import { normalizeQuestion } from "./chat-travel.js";
import { transferService, decodeTransit } from "./transfer.js";
import { researchGaps, planningQueue } from "./planning.js";
import { leadFor, filterPage } from "./prices.js";
import { recallChoices } from "./public/companion.js";
import { createMonitor } from "./monitor.js";
const date = "2099-01-08",
  now = Date.parse(date + "T10:00:00+08:00"),
  hour = 3600000;
const spot = {
  id: "a1",
  d: 0,
  time: "12:00",
  stay: 60,
  title: "山城美术馆",
  category: "游玩",
};
const team = () => ({
  code: "fixture",
  city: "重庆",
  size: 2,
  members: [{ id: "a" }, { id: "b" }],
  profiles: {},
  me: "a",
  currency: "CNY",
  start: date,
  end: date,
  items: [{ ...spot }],
  searchKey: "fake",
  key: "fake",
  model: "model",
  bills: [],
  sources: [],
  notes: [],
  legs: {},
  plans: [],
  traffic: {},
  monitor: { zone: "Asia/Shanghai" },
});
const rail = {
  kind: "rail",
  date,
  number: "G1234",
  from: "重庆北",
  to: "成都东",
  seat: "ZE",
};
const flight = { kind: "air", date, number: "MU1537", from: "CKG", to: "PVG" };
const features = { rail: true, spot: true, air: true };
const ref = (title, host = "test.example") => ({
  title,
  text: "",
  url: "https://" + host + "/info?token=secret",
  date,
});
test("自主调查只比同名非推广原句，转载不作第二来源，人均冲突触发分店复查", () => {
  const entry = {
    ...spot,
    city: "重庆",
    priority: 3,
    category: "用餐",
    title: "山城餐厅",
  };
  const row = (i, text) => ({
    text,
    id: i,
    title: "餐厅合集",
    platform: "site" + i,
  });
  const list = [
    row(1, "山城餐厅人均50元。另一家餐厅暂停营业"),
    row(2, "山城餐厅人均50元"),
    { ...row(3, "山城餐厅暂停营业"), ad: true },
  ];
  const [gap] = researchGaps(team(), [entry], list);
  assert.equal(gap.sites, 1);
  assert.doesNotMatch(gap.problems.join(), /停开/);
  const [price] = researchGaps(
    team(),
    [entry],
    [...list, row(4, "山城餐厅人均约88元")],
  );
  assert.match(price.q, /菜单/);
  assert.deepEqual(price.refs, [1, 4]);
});
test("自动追查进入复核请求，按公开站名查两轮，预算封顶，不外发个人愿望", async (ctx) => {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const t = team(),
    signals = [],
    queries = [],
    done = Promise.withResolvers();
  t.profiles.a = { scope: "AI", wish: "秘密茶屋" };
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    search: async (_t, q) => {
      queries.push(q);
      return q.includes(spot.title)
        ? [{ q, ...ref(spot.title + "临时闭馆") }]
        : [];
    },
    ask: async (_t, p) => {
      signals.push(p.work);
      return [
        {
          name: "山城",
          items: [spot, { ...spot, id: "p", title: "秘密茶屋", time: "16:00" }],
        },
      ];
    },
  });
  queue.start(t, { depth: "深度", research: true, followup: 9 });
  await done.promise;
  const j = queue.status(t, true);
  assert.equal(j.state, "ready", j.message);
  assert.equal(j.budget, 9);
  assert.equal(j.lookups, queries.length);
  assert.ok(queries.length <= 15);
  assert.equal(queries.filter((x) => x.includes(spot.title)).length, 2);
  assert.doesNotMatch(queries.join(), /秘密茶屋/);
  assert.match(signals[1].evidenceGaps[0].problems.join(), /停开/);
});
test("航班按机场和日期唯一匹配，时区和延误不混淆，不返回乘客信息", () => {
  const row = {
    flight: { iata: flight.number },
    flight_date: date,
    flight_status: "active",
    departure: { iata: "CKG", gate: "A11" },
    arrival: { iata: "PVG", estimated: "2099-01-09T00:15:00+08:00", delay: 25 },
    passenger: "secret",
  };
  const value = airResult(flight, {
    data: [row, { ...row, flight_date: "2099-01-07" }],
  });
  assert.equal(value.alert, true);
  assert.match(value.detail, /01-09 00:15.*25.*A11/);
  assert.doesNotMatch(JSON.stringify(value), /secret/);
  assert.equal(airResult(flight, { data: [row, row] }), null);
  assert.equal(airResult({ ...flight, to: "SHA" }, { data: [row] }), null);
});
test("列车席别只接受指定车次和上下车站，候补及未知库存不报有票", () => {
  const row = {
    train: "G1234",
    stations: ["重庆北", "成都东"],
    times: ["07:30", "09:08"],
    seats: { ZE: "候补", ZY: "有" },
  };
  assert.equal(railResult(rail, [row]).alert, false);
  assert.equal(railResult({ ...rail, seat: "ZY" }, [row]).alert, true);
  assert.equal(railResult({ ...rail, from: "重庆西" }, [row]), null);
  assert.equal(railResult(rail, [row, row]), null);
  assert.equal(railResult(rail, [{ ...row, seats: { ZE: "--" } }]), null);
  assert.throws(() =>
    editTrack(team(), { ...rail, date: "2099-02-31" }, features, now),
  );
  assert.throws(() => editTrack(team(), rail, { rail: false }, now));
});
test("场馆只对同日同名线索预警，去推广、转载和跟踪参数", () => {
  const text = "2099年1月8日山城美术馆暂停开放";
  const w = { date, title: spot.title };
  const result = venueResult(w, [
    ref(text),
    ref(text, "another.example"),
    ref(text + "团购", "ad.example"),
  ]);
  assert.equal(result.refs.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
  assert.equal(
    venueResult(w, [ref("2098年1月8日山城美术馆暂停开放")]).alert,
    false,
  );
  assert.equal(venueResult(w, [ref(text + "，现已恢复开放")]).alert, false);
  assert.equal(venueResult(w, [ref("美术馆暂停开放")]), null);
});
function harness(ctx, services = {}) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
  const read = () =>
      JSON.parse(db.prepare("SELECT json FROM trips").get().json),
    save = (t) =>
      db
        .prepare("INSERT OR REPLACE INTO trips VALUES(?,?)")
        .run(t.code, JSON.stringify(t));
  let time = now;
  const t = team();
  editTrack(t, { kind: "spot", stop: spot.id }, features, time);
  save(t);
  const config = {
    db,
    read,
    save,
    clock: () => time,
    browser: true,
    ...services,
  };
  return {
    read,
    save,
    db,
    queue: pulseQueue(config),
    restart: () => pulseQueue(config),
    advance: (ms) => (time += ms),
  };
}
test("后台跨重启保留查询间隔，记录去重，失效不再提醒，打卡停止", async (ctx) => {
  let calls = 0;
  const h = harness(ctx, {
    search: async () => {
      calls++;
      return [ref(date + " 山城美术馆临时关闭")];
    },
  });
  h.db.exec("CREATE TABLE links(id TEXT,code TEXT)");
  const monitor = createMonitor(h.db, h.read);
  await Promise.all([h.queue.tick(), h.queue.tick()]);
  await h.restart().tick();
  assert.equal(calls, 1);
  const t = h.read();
  monitor.sync(t, now);
  monitor.sync(t, now);
  assert.equal(
    h.db
      .prepare(
        "select count(*) as n from notices where tag like 'pulse:%' and live=1",
      )
      .get().n,
    1,
  );
  assert.match(trackReply(t, now), /停开/);
  assert.doesNotMatch(trackReply(t, now + 7 * hour), /停开/);
  h.advance(6 * hour);
  await h.queue.tick();
  assert.equal(calls, 2);
  const u = h.read();
  assert.equal(u.tracks[0].history.length, 1);
  u.items[0].done = true;
  h.save(u);
  assert.equal(liveTracks(u, now + 6 * hour).length, 0);
  assert.match(trackWindow(u, u.tracks[0], now), /打卡/);
  h.advance(6 * hour);
  await h.queue.tick();
  assert.equal(calls, 2);
});
test("后台执行中暂停再恢复，未完成任务不可覆盖新数据", async (ctx) => {
  const hold = Promise.withResolvers();
  const h = harness(ctx, { search: () => hold.promise });
  const task = h.queue.tick(),
    t = h.read();
  const p = { id: t.tracks[0].id, op: "toggle" };
  editTrack(t, p, features, now);
  editTrack(t, p, features, now);
  t.title = "刚修改";
  h.save(t);
  hold.resolve([ref(date + " 山城美术馆临时关闭")]);
  await task;
  assert.equal(h.read().title, "刚修改");
  assert.equal(h.read().tracks[0].result, undefined);
});
test("公告搜索遵守平台要求的延后间隔，重启及同队其他景点不重复请求", async (ctx) => {
  let calls = 0;
  const h = harness(ctx, {
    search: async () => {
      if (++calls === 1)
        throw Object.assign(Error("limit"), {
          status: 429,
          retryAfter: "14400",
        });
      return [];
    },
  });
  const t = h.read();
  t.items.push({ ...spot, id: "second", title: "江边公园" });
  editTrack(t, { kind: "spot", stop: "second" }, features, now);
  h.save(t);
  await h.queue.tick();
  assert.equal(calls, 1);
  assert.ok(
    h
      .read()
      .tracks.every((w) => w.active && w.next === now + 4 * hour && w.deferred),
  );
  h.advance(3 * hour);
  await h.restart().tick();
  assert.equal(calls, 1);
  h.advance(hour);
  await h.restart().tick();
  assert.equal(calls, 3);
});
test("遇到验证暂停车次，不占用普通查价会话，不泄露敏感错误", async (ctx) => {
  let n = 0;
  const h = harness(ctx, {
    readRail: async () => {
      n++;
      throw Error("rail-block");
    },
  });
  const t = h.read();
  t.tracks = [];
  editTrack(t, rail, features, now);
  h.save(t);
  await h.queue.tick();
  h.advance(hour * 4);
  await h.restart().tick();
  assert.equal(n, 1);
  assert.match(h.read().tracks[0].error, /本人验证/);
  assert.equal(h.read().tracks[0].active, false);
});

test("接驳汇总处理跨日与夏令时歧义，只含主动分享者，改地点自动失效", () => {
  const t = team();
  t.meet = "车站";
  t.meetings = [{ date, place: "车站", time: "11:30" }];
  const p = {
    shareArrival: true,
    arrivalKey: meetFor(t, 0).key,
    arrivalZone: "Asia/Shanghai",
    arrival: date + "T11:20",
    transfer: 35,
    from: "secret",
  };
  t.profiles = {
    a: p,
    b: { ...p, arrival: date + "T17:00", shareArrival: false },
  };
  assert.equal(arrivalPlan(t).late, 25);
  assert.doesNotMatch(JSON.stringify(arrivalPlan(t)), /secret|17:35/);
  assert.equal(
    arrivalAt(t, { ...p, arrival: date + "T23:45" }).date,
    "2099-01-09",
  );
  t.meet = "另一个车站";
  assert.equal(arrivalPlan(t), null);
  t.monitor.zone = "America/Vancouver";
  assert.equal(arrivalAt(t, { ...p, arrival: "2024-11-03T01:30" }), null);
  assert.equal(normalizeQuestion("今天几点能到齐？"), "集合");
  assert.equal(normalizeQuestion("明天有什么变化？"), "动态 明天");
});
test("海外接驳只向指定服务发地址，发车减预留与到港换乘分别使用抵达、出发时刻", async (ctx) => {
  const seen = [],
    fake = ctx.mock.method(globalThis, "fetch", async (url, opts) => {
      assert.equal(new URL(url).hostname, "routes.googleapis.com");
      seen.push(JSON.parse(opts.body));
      return Response.json({
        routes: [
          {
            duration: "121s",
            travelAdvisory: {
              transitFare: {
                currencyCode: "CAD",
                units: "3",
                nanos: 500000000,
              },
            },
            legs: [
              {
                steps: [
                  {
                    navigationInstruction: { instructions: "上车" },
                    transitDetails: {
                      transitLine: {
                        agencies: [{ name: "Sky", uri: "javascript:unsafe" }],
                      },
                    },
                  },
                ],
              },
            ],
          },
        ],
      });
    });
  const transfer = transferService({ google: "test" }),
    t = team(),
    p = {
      op: "google",
      zone: "America/Vancouver",
      wall: "2025-01-08T11:00",
      from: "YVR",
      to: "Vancouver",
      outbound: true,
      buffer: 120,
    };
  const x = await transfer(t, "a", p);
  await transfer(t, "a", { ...p, outbound: false });
  assert.equal(seen[0].arrivalTime, "2025-01-08T17:00:00.000Z");
  assert.equal(seen[0].departureTime, undefined);
  assert.equal(seen[1].departureTime, "2025-01-08T19:00:00.000Z");
  assert.equal(x.options[0].price, 3.5);
  assert.equal(x.options[0].minutes, 3);
  assert.doesNotMatch(JSON.stringify(x), /unsafe/);
  assert.doesNotMatch(JSON.stringify(t), /YVR/);
  assert.throws(() => decodeTransit({ routes: [{ duration: "-9s" }] }));
  assert.equal(fake.mock.calls.length, 2);
});
test("直播间换店不触发金额提醒，命中双关键词才私下提示，不计入实价", () => {
  const w = {
    query: "江景酒店",
    match: "双床",
    page: "deal",
    currency: "CNY",
    checked: now,
    target: 300,
  };
  const candidate = (snippet, price) => ({
    price,
    snippet,
    label: "直播优惠线索",
  });
  w.candidates = filterPage(w, { offers: [candidate("邻居酒店双床", 99)] });
  leadFor(w);
  assert.equal(w.lead, undefined);
  w.candidates = filterPage(w, {
    offers: [candidate("江景酒店双床 周末补差 需预约", 268)],
  });
  leadFor(w);
  assert.equal(w.lead.price, 268);
  assert.match(w.lead.label, /预约.*补差/);
  assert.equal(w.candidates[0].eligible, false);
  assert.throws(() =>
    filterPage(
      { page: "price", hotel: true, match: "双床", query: "江景", adults: 2 },
      { offers: [candidate("江景双床2成人 1成人", 128)] },
    ),
  );
});
test("下次偏好候选只取自己的收藏和手记", () => {
  const t = team();
  t.hearts = [{ title: spot.title, mine: true }, { title: "他人" }];
  t.items[0].done = true;
  t.memories = [
    { by: "a", favorite: "胶片" },
    { by: "b", favorite: "其他" },
  ];
  assert.deepEqual(
    recallChoices(t).map((x) => x.title),
    [spot.title, "胶片"],
  );
});
test("临近到港加查需主动选择，重启与持续延误不重置六次上限", async (ctx) => {
  const h = harness(ctx, { airKey: "local-test-key" });
  const t = h.read();
  t.tracks = [];
  let calls = 0;
  ctx.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json({
      data: [
        {
          flight: { iata: flight.number },
          flight_date: date,
          flight_status: "active",
          departure: { iata: "CKG" },
          arrival: {
            iata: "PVG",
            estimated: new Date(now + (calls * hour) / 4).toISOString(),
          },
        },
      ],
    });
  });
  editTrack(t, flight, features, now);
  h.save(t);
  await h.queue.tick();
  const latest = h.read(),
    w = latest.tracks[0];
  assert.equal(w.next, now + hour);
  const enable = (enabled) =>
    editTrack(latest, { id: w.id, op: "nearArrival", enabled }, features, now);
  enable(true);
  assert.equal(w.next, now + hour / 4);
  enable(false);
  assert.equal(w.next, now + hour);
  enable(true);
  h.save(latest);
  for (let i = 1; i <= 6; i++) {
    h.advance(hour / 4);
    await h.restart().tick();
    assert.equal(h.read().tracks[0].extraUsed, i);
  }
  const current = h.read().tracks[0];
  assert.equal(current.next, current.checked + hour);
  assert.throws(
    () =>
      editTrack(
        h.read(),
        { id: current.id, op: "nearArrival", enabled: true },
        features,
        current.checked,
      ),
    /已用完/,
  );
  h.advance(hour / 4);
  await h.queue.tick();
  assert.equal(calls, 7);
});
test("到港临时加查错过窗口不补跑，没有到港预估时继续按小时更新", async (ctx) => {
  const h = harness(ctx, { airKey: "test" });
  const t = h.read();
  t.tracks = [];
  let calls = 0;
  ctx.mock.method(globalThis, "fetch", async () =>
    Response.json({
      data: [
        {
          flight: { iata: flight.number },
          flight_date: date,
          flight_status: "active",
          departure: { iata: "CKG" },
          arrival: {
            iata: "PVG",
            estimated: ++calls === 1 ? new Date(now).toISOString() : null,
          },
        },
      ],
    }),
  );
  editTrack(t, { ...flight, nearArrival: "yes" }, features, now);
  h.save(t);
  await h.queue.tick();
  assert.equal(h.read().tracks[0].next, now + hour / 4);
  h.advance(40 * 60000);
  await h.restart().tick();
  assert.equal(calls, 1);
  h.advance(20 * 60000);
  await h.queue.tick();
  assert.equal(calls, 2);
  assert.equal(h.read().tracks[0].next, now + hour * 2);
});
test("起飞机场时区决定查询窗口，模拟航班暂无结果时不在起飞前停查，服务密钥不入库", async (ctx) => {
  let n = 0;
  ctx.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.hostname, "api.aviationstack.com");
    assert.equal(url.searchParams.get("flight_iata"), flight.number);
    assert.equal(url.searchParams.get("access_key"), "local-test-key");
    n++;
    return Response.json({
      data:
        n < 5
          ? []
          : [
              {
                flight: { iata: flight.number },
                flight_date: date,
                flight_status: "diverted",
                departure: { iata: "CKG" },
                arrival: { iata: "PVG" },
              },
            ],
    });
  });
  const h = harness(ctx, { airKey: "local-test-key" }),
    t = h.read();
  t.tracks = [];
  assert.throws(() =>
    editTrack(t, { ...flight, zone: "Nowhere/Nowhere" }, features, now),
  );
  editTrack(t, { ...flight, zone: "America/New_York" }, features, now);
  assert.equal(trackWindow(t, t.tracks[0], now - 24 * hour), "等待开始");
  h.save(t);
  for (let i = 0; i < 5; i++) {
    await h.queue.tick();
    h.advance(hour);
  }
  assert.equal(n, 5);
  assert.match(h.read().tracks[0].result.detail, /备降/);
  assert.doesNotMatch(JSON.stringify(h.read()), /local-test-key/);
});
test("微信私聊与 QQ 群只显示一条有效动态及汇总，不带个人地址和原文链接", (ctx) => {
  const oldKey = process.env.TRIP_GATEWAY_KEY;
  const key = "fixture-key".repeat(3);
  process.env.TRIP_GATEWAY_KEY = key;
  const db = new DatabaseSync(":memory:");
  ctx.after(() => {
    db.close();
    if (oldKey === undefined) delete process.env.TRIP_GATEWAY_KEY;
    else process.env.TRIP_GATEWAY_KEY = oldKey;
  });
  const t = team(),
    time = Date.now();
  t.start = t.end = new Date(time + 8 * hour).toISOString().slice(0, 10);
  t.profiles.a = {
    from: "secret",
    shareArrival: true,
    arrivalKey: meetFor(t, 0).key,
    arrivalZone: "Asia/Shanghai",
    arrival: t.start + "T10:00",
    transfer: 25,
  };
  editTrack(t, { kind: "spot", stop: spot.id }, features, time);
  Object.assign(t.tracks[0], {
    result: {
      alert: true,
      detail: "有停开线索",
      refs: [{ url: "https://secret.example" }],
    },
    checked: time,
    validUntil: time + hour,
  });
  const bridge = makeBridge(
    db,
    () => t,
    () => {},
  );
  for (const [i, kind] of ["微信私聊", "QQ私聊", "QQ群"].entries()) {
    const ask = (q) =>
      bridge.message("Bearer " + key, { kind, room: String(i).repeat(64), q });
    const pin = ask("绑定").match(/[0-9A-F]{12}/)[0];
    bridge.bind(t, { pin });
    assert.match(ask("今天有什么变动？"), /停开/);
    assert.doesNotMatch(ask("明天有什么变化？"), /停开/);
    assert.match(ask("几点能到齐？"), /10:25/);
    assert.doesNotMatch(ask("集合") + ask("动态"), /secret/);
  }
});
test("镜像复制清单与构建上下文覆盖主服务的直接、间接模块，不带入本地数据", () => {
  const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
  const allowed = new Set(read(".dockerignore").trim().split(/\r?\n/));
  assert.equal([...allowed][0], "*");
  assert.ok(allowed.has("!public/**"));
  const copied = new Set(
    read("Dockerfile")
      .split(/\r?\n/)
      .filter((line) => /^COPY /.test(line))
      .flatMap((line) => line.trim().split(/\s+/).slice(1, -1)),
  );
  for (const file of copied)
    if (file.endsWith(".js") || file.endsWith(".mjs"))
      assert.ok(allowed.has("!" + file), file + " 未进入构建上下文");
  const queue = new Set(["server.js"]);
  for (const file of queue) {
    assert.ok(copied.has(file), "镜像缺少 " + file);
    for (const [, module] of read(file).matchAll(
      /(?:from\s+|import\s*\(\s*|import\s+)["']\.\/([^/"']+\.js)["']/g,
    ))
      queue.add(module);
  }
  assert.ok(queue.has("pulse.js") && queue.has("transfer.js"));
  assert.equal(allowed.has("!.env"), false);
  assert.equal(allowed.has("!data/**"), false);
});
test("深度规划收到搜索限流会停止发请求，继续用已有依据复核", async (ctx) => {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const t = team(),
    done = Promise.withResolvers();
  let attempts = 0;
  const queue = planningQueue({
    db,
    read: () => t,
    notify() {
      if (queue.status(t).state !== "running") done.resolve();
    },
    async search() {
      attempts++;
      throw Object.assign(new Error("token=secret"), { status: 429 });
    },
    async ask(_, p) {
      assert.equal(p.work.searchUnavailable, true);
      return [{ name: "山城", items: [spot] }];
    },
  });
  queue.start(t, { depth: "深度", research: true, followup: 9 });
  await done.promise;
  const j = queue.status(t, true);
  assert.equal(j.state, "ready", j.message);
  assert.equal(attempts, 1);
  assert.match(j.notes.join(), /限流/);
  assert.doesNotMatch(JSON.stringify(j), /token=secret/);
});
test("航班动态估计接驳，带时差到港、取消、断线、未授权和过期各自处理", () => {
  const t = team();
  t.meet = "码头";
  t.meetings = [{ date, place: "码头", time: "11:30" }];
  const p = (t.profiles.a = {
    arrival: date + "T10:00",
    transfer: 45,
    arrivalTrack: "flight1",
    arrivalKey: meetFor(t, 0).key,
    arrivalZone: "Asia/Shanghai",
    shareArrival: false,
  });
  const row = {
    flight_date: date,
    flight: { iata: flight.number },
    departure: { iata: "CKG" },
    arrival: {
      iata: "PVG",
      estimated: date + "T03:20:00Z",
      delay: 80,
      terminal: "2",
      gate: "D12",
      baggage: "09",
    },
    flight_status: "active",
  };
  const w = {
    ...flight,
    id: p.arrivalTrack,
    active: true,
    validUntil: now + hour,
  };
  t.tracks = [w];
  const change = () => (w.result = airResult(w, { data: [row] }));
  change();
  assert.equal(arrivalPlan(t, now), null);
  assert.match(connectionText(t, p, now), /预计到港.*12:05.*晚 35 分钟/);
  assert.match(
    connectionText(t, p, now),
    /到达航站楼 2.*到达口 D12.*行李转盘 09/,
  );
  p.shareArrival = true;
  assert.equal(arrivalPlan(t, now).late, 35);
  assert.doesNotMatch(
    JSON.stringify(arrivalPlan(t, now)),
    /MU1537|flight1|PVG|转盘|D12/,
  );
  assert.equal(arrivalPlan(t, now).until, w.validUntil);
  assert.match(arrivalPlan(t, now + hour).summary, /手填/);
  assert.equal(arrivalPlan(t, now + hour).time, "10:45");
  row.flight_status = "cancelled";
  change();
  assert.doesNotMatch(w.result.detail, /行李转盘|到达口|航站楼/);
  assert.equal(arrivalPlan(t, now).blocked, 1);
  assert.equal(arrivalPlan(t, now).time, undefined);
  row.flight_status = "landed";
  row.arrival.actual = date + "T10:53:00+08:00";
  row.arrival.baggage = "unknown";
  row.arrival.gate = ["D12"];
  change();
  assert.match(connectionText(t, p, now), /实际到港.*11:38/);
  assert.doesNotMatch(connectionText(t, p, now), /行李转盘|到达口/);
  row.arrival.actual = date + "T09:00:00";
  change();
  assert.match(connectionText(t, p, now), /手填/);
  w.error = "timeout";
  assert.match(connectionText(t, p, now), /暂不可用/);
  t.meet = "新码头";
  assert.equal(arrivalPlan(t, now), null);
  assert.match(connectionText(t, p, now), /重新核对/);
});
