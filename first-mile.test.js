import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { saveRainVariant, tripAction } from "./trip-actions.js";
import { makeBridge } from "./bridge.js";
import { createMonitor } from "./monitor.js";
import {
  rainKey,
  rainTrial,
  scheduleTrial,
  personalFit,
} from "./public/review.js";
import { personalDeparture } from "./public/arrival.js";
import { legKey } from "./public/legs.js";
import { teamPace, planningQueue } from "./planning.js";
import {
  guideProgress,
  inboxGuides,
  linksFrom,
  guideQueue,
  browserTasks,
} from "./guide-queue.js";
import { narrationWindows } from "./browser.js";
import {
  confirmPrice,
  filterPage,
  pageWatch,
  queuePages,
  attachPrices,
  liveSession,
  afterLiveRead,
} from "./prices.js";

function team() {
  const t = {
    city: "重庆",
    code: "test",
    currency: "CNY",
    size: 2,
    start: "2099-07-01",
    end: "2099-07-01",
    model: "fixture",
    key: "fixture",
    members: [{ id: "aa" }, { id: "bb" }],
    traffic: { buffer: 5 },
    rhythm: { rest: 5 },
    plans: [],
    sources: [],
    notes: [],
    bills: [],
    legs: {},
    profiles: {
      aa: { scope: "队长", wish: "不发给模型", rhythm: { single: 10 } },
      bb: {
        scope: "AI",
        wish: "不传原文",
        rhythm: { daily: 50, beginAt: "10:00", changes: 0, rest: 8 },
      },
    },
    items: ["09:00", "09:35", "10:20", "12:30"].map((time, i) => ({
      id: "x" + i,
      title: ["广场", "街心花园", "艺术中心", "南岸公园"][i],
      time,
      d: 0,
      stay: 30,
      category: "游玩",
      loc: [29.52 + i * 0.01, 106.54],
    })),
  };
  for (let i = 0; i < 3; i++)
    t.legs[legKey(t, t.items[i], t.items[i + 1])] = {
      data: {
        transit: {
          minutes: 20,
          meters: 2000,
          price: 3,
          currency: "CNY",
          transfers: 1,
        },
      },
    };
  return t;
}
test("联动调整中间两站并固定首末、预约、分组和停留，不拿未知路线猜时间", () => {
  const t = team();
  const row = scheduleTrial(t, t.items, 0);
  assert.deepEqual(
    row.shifts.map((x) => x.to),
    ["10:00", "11:00"],
  );
  assert.equal(t.items[1].time, "09:35");
  assert.equal(
    scheduleTrial({ ...t, groups: [{ d: 0 }] }, t.items, 0),
    undefined,
  );
  assert.equal(scheduleTrial({ ...t, legs: {} }, t.items, 0), undefined);
  const ticket = {
    id: "r",
    d: 0,
    date: t.start,
    stop: "x2",
    stopTitle: "艺术中心",
    time: "10:30",
    buffer: 10,
  };
  assert.equal(
    scheduleTrial({ ...t, reservations: [ticket] }, t.items, 0),
    undefined,
  );
  t.items[1].category = "交通";
  assert.equal(scheduleTrial(t, t.items, 0), undefined);
});
test("个人方案只比较本人，模型只接收同意用于 AI 的冲突统计", () => {
  const t = team();
  const r = personalFit(t, t.items, 0, "aa", t.profiles.aa.rhythm);
  assert.match(r.summary, /最长一段超 10/);
  assert.equal(r.minutes, 60);
  const group = teamPace(t, t.items, [{ d: 0 }]);
  assert.equal(group[0].affected, 1);
  assert.equal(group[0].issues["全天通勤超"], 1);
  assert.equal(group[0].issues["换乘次数超限"], 1);
  assert.doesNotMatch(JSON.stringify(group), /aa|bb|最长一段|不传|不发给/);
  assert.equal(
    personalFit({ ...t, legs: {} }, t.items, 0, "bb", t.profiles.bb.rhythm)
      .uncertain,
    true,
  );
});
test(
  "深度复核从已有交通得出调整组合，无额外模型调用、无自动发布",
  { timeout: 5000 },
  async (ctx) => {
    const t = team(),
      db = new DatabaseSync(":memory:"),
      done = Promise.withResolvers(),
      calls = [];
    ctx.after(() => db.close());
    const queue = planningQueue({
      db,
      read: () => t,
      notify: () => {
        if (queue.status(t).state !== "running") done.resolve();
      },
      ask: async (_, p) => {
        calls.push(p.work);
        return [{ name: "山城", items: structuredClone(t.items) }];
      },
    });
    queue.start(t, { depth: "深度" });
    await done.promise;
    const draft = queue.status(t, true);
    assert.equal(draft.state, "ready", draft.message);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].scheduleIdeas, undefined);
    assert.equal(calls[1].scheduleIdeas[0].shifts.length, 2);
    assert.equal(calls[1].partyPace[0].affected, 1);
    assert.deepEqual(draft.scheduleIdeas, calls[1].scheduleIdeas);
    assert.equal(t.plans.length, 0);
  },
);
test("按个人出发城市时区倒推出发，避开夏令时歧义和已出发者", () => {
  const t = team();
  t.profiles.aa = {
    zone: "America/Toronto",
    meetTime: "2027-11-07T01:30",
    travel: 50,
    buffer: 120,
  };
  assert.match(personalDeparture(t, "aa").issue, /时区/);
  t.profiles.aa.meetTime = "2027-01-01T02:00";
  const v = personalDeparture(t, "aa");
  assert.equal(new Date(v.at).toISOString(), "2027-01-01T04:10:00.000Z");
  t.roll = {
    aa: { d: 0, meet: t.items[0].title, state: "已出发", at: v.at - 1000 },
  };
  assert.equal(personalDeparture(t, "aa", v.at).sent, true);
});
test("携程详情和单程链接补齐查询条件，已有条件冲突不覆盖", () => {
  const t = team();
  const hotel = {
    kind: "酒店",
    query: "江边酒店",
    match: "双床",
    dateIn: t.start,
    dateOut: "2099-07-03",
    hours: 6,
    target: 500,
    adults: 2,
    links: "https://hotels.ctrip.com/hotels/12345.html?tracking=private",
  };
  queuePages(t, hotel);
  const u = new URL(t.pageSources[t.watches[0].id]);
  assert.deepEqual(Object.fromEntries(u.searchParams), {
    checkin: t.start,
    checkout: hotel.dateOut,
    adult: "2",
    rooms: "1",
  });
  assert.throws(() => queuePages(t, { ...hotel, links: "12345" }), /已经/);
  assert.throws(
    () => queuePages(t, { ...hotel, links: hotel.links + "&adult=1" }),
    /不一致/,
  );
  queuePages(t, {
    ...hotel,
    kind: "机票",
    from: "SHA",
    to: "CKG",
    match: "MU1234",
    links: "https://flights.ctrip.com/online/list/oneway-sha-ckg",
  });
  assert.match(t.pageSources[t.watches[0].id], /depdate=2099-07-01&adult=2/);
});
test(
  "连续听按可播放时长分段，保留真实成功区间，声音不进 SQLite",
  { timeout: 5000 },
  async (ctx) => {
    for (const duration of [15, 61, 95, 178, 180, 310]) {
      const slots = narrationWindows(duration);
      assert.ok(slots.length <= 3);
      let end = 0;
      for (const s of slots) {
        assert.equal(s.start, end);
        assert.ok(s.seconds <= 60);
        end += s.seconds;
      }
      assert.equal(end, Math.min(180, duration));
    }
    const t = team(),
      db = new DatabaseSync(":memory:"),
      done = Promise.withResolvers();
    ctx.after(() => db.close());
    const queue = guideQueue({
      db,
      read: () => t,
      notify: () => done.resolve(),
      browse: async (_, p) => {
        assert.equal(p.continuous, true);
        return {
          duration: 265,
          expected: 3,
          text: "重庆介绍",
          clips: narrationWindows(265).map((s) => ({
            from: s.start,
            to: s.start + s.seconds,
            data: "原始音轨",
          })),
        };
      },
      listen: async (_, clip) => ({ text: clip.from === 60 ? "" : "茶馆" }),
    });
    queue.begin(t, {
      links: "https://www.bilibili.com/video/BV1234567890",
      audio: true,
      continuous: true,
    });
    await done.promise;
    const row = queue.get(t.code, queue.summary(t.code)[0].id);
    assert.equal(row.state, "ready", row.reason);
    assert.deepEqual(row.intervals, [
      { from: 0, to: 60 },
      { from: 120, to: 180 },
    ]);
    assert.match(row.warning, /180 秒/);
    assert.match(row.warning, /缺口/);
    assert.doesNotMatch(JSON.stringify(row), /原始音轨/);
  },
);
test("直播短时复查最多四次，遇到验证停止，重启错过窗口不追补", async (ctx) => {
  const t = team(),
    w = pageWatch(t, {
      kind: "优惠",
      query: "江边酒店",
      match: "双床",
      link: "https://live.douyin.com/12345",
      target: 200,
      adults: 2,
      dateIn: t.start,
      hours: 6,
      amount: 220,
      detail: "双床",
      auto: true,
    });
  t.watches = [w];
  const at = Date.now(),
    normal = w.next;
  liveSession(t, w, true, at);
  assert.throws(() => liveSession(t, w, true, at), /已有/);
  for (let i = 0; i < 4; i++) {
    const tick = at + i * 900000;
    assert.equal(w.next, tick);
    w.next = tick + 21600000;
    afterLiveRead(w, false, tick);
  }
  assert.equal(w.liveWindow, undefined);
  assert.equal(w.next, at + 3 * 900000 + 21600000);
  w.next = normal;
  liveSession(t, w, true, at - 3700000);
  liveSession(t, w, true, at);
  liveSession(t, w, false, at);
  assert.equal(w.next, normal);
  assert.throws(
    () => liveSession(t, { ...w, match: "江边 酒店" }, true, at),
    /不同/,
  );
  liveSession(t, w, true, at - 3700000);
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  let hits = 0;
  const run = attachPrices(
    db,
    () => t,
    () => {},
    async () => {
      hits++;
      return { loginRequired: true, reason: "平台要求验证" };
    },
  );
  await run(t.code, w.id);
  assert.equal(hits, 0);
  assert.equal(w.next, normal);
  liveSession(t, w, true);
  await run(t.code, w.id);
  assert.equal(hits, 1);
  assert.equal(w.loginRequired, true);
  assert.equal(w.liveWindow, undefined);
  assert.throws(() => liveSession(t, w, true), /验证/);
});

function wetTeam(now = Date.now()) {
  const t = team();
  t.monitor = { zone: "Asia/Shanghai" };
  t.weather = {
    date: now,
    place: "重庆",
    city: "重庆",
    zone: "Asia/Shanghai",
    hourly: {
      [t.start]: Array.from({ length: 24 }, (_, i) => (i === 10 ? 85 : 15)),
    },
    forecast: [{ date: t.start, rain: 85, high: 24 }],
  };
  t.items.forEach((s, i) => {
    const next = t.items[i + 1];
    const old = next && t.legs[legKey(t, s, next)];
    s.exposure = i === 1 ? "户外" : "室内";
    s.time = ["09:00", "10:00", "11:45", "14:40"][i];
    if (old) t.legs[legKey(t, s, next)] = old;
  });
  return t;
}
test("避雨联动改时，跳过缺报、跨区、过期、小雨照常和有现场问题的路段", () => {
  const t = wetTeam();
  const start = JSON.stringify(t.items);
  const row = rainTrial(t, t.items, 0);
  assert.deepEqual(
    row.shifts.map((x) => x.to),
    ["11:00", "12:00"],
  );
  assert.deepEqual(row.improvements, [{ title: "街心花园", from: 85, to: 15 }]);
  saveRainVariant(t, 0, "bb", rainKey(row));
  assert.equal(t.variants[0].items[1].time, "11:00");
  assert.equal(JSON.stringify(t.items), start);
  assert.throws(() => saveRainVariant(t, 0, "aa", rainKey(row)), /已有/);
  for (const change of [
    (t) => (t.weather.hourly[t.start][11] = null),
    (t) => (t.weather.zone = "America/Toronto"),
    (t) => (t.weather.city = "成都"),
    (t) => (t.weather.date -= 10800000),
    (t) => (t.items[1].exposure = "小雨照常"),
    (t) => (t.conditions = [{ d: 0, until: Date.now() + 3600000 }]),
    (t) => (t.items[0].done = true),
    (t) => (t.legs = {}),
  ]) {
    const v = structuredClone(t);
    change(v);
    assert.equal(rainTrial(v, v.items, 0), undefined, String(change));
  }
  t.weather.hourly[t.start][11] = 90;
  assert.throws(
    () =>
      tripAction(
        t,
        "aa",
        "useVariant",
        { id: t.variants[0].id },
        { cap: true, check: assert.ok },
      ),
    /依据已变化/,
  );
  assert.equal(JSON.stringify(t.items), start);
});
test("避雨只由队长切换，保留原时间备份和队友刚改的备注", () => {
  const t = wetTeam();
  const id = t.items[1].id;
  saveRainVariant(t, 0, "bb", rainKey(rainTrial(t, t.items, 0)));
  t.items[1].note = "从南门进去";
  t.weather.date -= 1000;
  const p = { id: t.variants[0].id };
  const deps = { check: assert.ok, uid: () => "old", backup: () => {} };
  assert.throws(
    () => tripAction(t, "bb", "useVariant", p, { ...deps, cap: false }),
    /仅队长/,
  );
  tripAction(t, "aa", "useVariant", p, { ...deps, cap: true });
  const updated = t.items.find((s) => s.id === id);
  assert.equal(updated.time, "11:00");
  assert.equal(updated.note, "从南门进去");
  assert.equal(t.variants[0].items.find((s) => s.id === id).time, "10:00");
});
test("微信和 QQ 可私聊确认避雨备选，群聊可查，天气变化让旧确认失效", (ctx) => {
  const old = process.env.TRIP_GATEWAY_KEY,
    key = "fixture-key".repeat(3);
  process.env.TRIP_GATEWAY_KEY = key;
  const db = new DatabaseSync(":memory:"),
    t = wetTeam();
  ctx.after(() => db.close());
  const api = makeBridge(
    db,
    () => t,
    () => {},
  );
  if (old == null) delete process.env.TRIP_GATEWAY_KEY;
  else process.env.TRIP_GATEWAY_KEY = old;
  for (const [i, kind] of ["QQ群", "微信私聊", "QQ私聊"].entries()) {
    const chat = (q) =>
      api.message("Bearer " + key, { q, kind, room: String(i).repeat(64) });
    api.bind(t, { pin: chat("绑定").match(/[A-F0-9]{12}/)[0] });
    assert.match(chat("雨天方案 1"), /避雨试排/);
    if (!i) {
      assert.match(chat("提交避雨 1"), /私聊/);
      continue;
    }
    api.personal(t, "bb", {
      action: "chatConnect",
      pin: chat("认领").match(/[A-F0-9]{12}/)[0],
    });
    const pin = chat("提交避雨 1").match(/确认避雨 [0-9A-F]{6}/)[0];
    if (i === 1) {
      t.weather.hourly[t.start][11] = 75;
      assert.match(chat(pin), /变化/);
      assert.equal(t.variants, undefined);
      t.weather.hourly[t.start][11] = 15;
    } else {
      assert.match(chat(pin), /已提交避雨/);
      assert.match(chat(pin), /已使用/);
      assert.equal(t.variants.length, 1);
    }
    assert.equal(t.items[1].time, "10:00");
  }
});
test("天气提醒按停留峰值触发，后台保留一份提醒并跟随预报过期", (ctx) => {
  const now = Date.parse("2099-07-01T08:00:00+08:00");
  ctx.mock.timers.enable({ apis: ["Date"], now });
  const t = wetTeam(now),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  t.weather.forecast[0].rain = 20;
  const m = createMonitor(db, () => t);
  makeBridge(
    db,
    () => t,
    () => {},
    m,
  );
  const wet = () =>
    m.inbox(t, "bb", true).rows.filter((x) => x.topic === "weather");
  m.sync(t);
  m.sync(t);
  assert.equal(wet().length, 1);
  assert.match(wet()[0].detail, /避雨试排/);
  assert.equal(wet()[0].expires, now + 10800000);
  ctx.mock.timers.tick(10800001);
  assert.equal(wet().length, 0);
});
test(
  "深度规划直接读指定平台，再发送避雨备选，过滤访问参数和推广",
  { timeout: 5000 },
  async (ctx) => {
    const t = wetTeam(),
      db = new DatabaseSync(":memory:");
    ctx.after(() => db.close());
    t.notes = Array.from({ length: 30 }, (_, i) => ({
      text: "旧资料 https://example.org/" + i,
      spots: [],
    }));
    const log = [],
      requests = [],
      done = Promise.withResolvers();
    const guide = guideQueue({
      db,
      read: () => t,
      notify: () => {},
      browse: async (code, p, scheduled) => {
        log.push(p);
        assert.equal(scheduled, true);
        if (p.kind === "discover")
          return {
            source: p.site,
            items: [
              {
                source: p.site,
                title: "重庆 拍照",
                promo: true,
                link: "https://www.bilibili.com/video/BV22345/",
              },
              {
                source: p.site,
                title: "重庆 拍照",
                link: "https://www.bilibili.com/video/BV12345/?p=2",
              },
            ],
          };
        return {
          credit: p.link,
          source: "B站",
          scope: "正文与简介、字幕",
          title: "重庆拍照",
          text: "重庆拍照，街心花园沿路有展览和几家茶馆。\n微信号 secret\nhttps://example.org/?token=secret",
        };
      },
    });
    const q = planningQueue({
      db,
      read: () => t,
      readForPlan: guide.readForPlan,
      ask: async (_t, p) => {
        requests.push(p.work);
        return [{ name: "山城", items: structuredClone(t.items) }];
      },
      notify: () => {
        if (q.status(t)?.state !== "running") done.resolve();
      },
    });
    q.start(t, { depth: "深度", siteBili: "on", platformTopic: "重庆 拍照" });
    await done.promise;
    assert.equal(q.status(t).state, "ready", q.status(t).message);
    assert.deepEqual(
      log.map((x) => x.kind),
      ["discover", "guide"],
    );
    assert.match(requests[0].catalog[0].text, /街心花园/);
    assert.match(requests[0].catalog[0].url, /BV12345\/\?p=2/);
    assert.doesNotMatch(JSON.stringify(requests), /secret|BV22345/);
    assert.equal(requests[1].rainIdeas[0].shifts.length, 2);
    assert.equal(t.sources.length, 0);
  },
);
test("平台正文兼容相同笔记的移动版地址，拒收换笔记或换分集", async (ctx) => {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const id = "1234567890abcdef12345678";
  let url = "https://www.xiaohongshu.com/explore/" + id;
  let landing =
    "https://www.xiaohongshu.com/discovery/item/" + id + "?xsec_token=private";
  const g = guideQueue({
    db,
    read: team,
    browse: async (_code, p) =>
      p.kind === "discover"
        ? {
            source: p.site,
            items: [{ source: p.site, title: "重庆茶馆", link: url }],
          }
        : {
            source: url.includes("bilibili") ? "B站" : "小红书",
            credit: landing,
            title: "重庆茶馆",
            scope: "正文",
            text: "沿着老街向前走，街角有一家小茶馆。",
          },
  });
  const run = (source = "小红书") =>
    g.readForPlan("fixture", { source, query: "重庆" }, () => {});
  assert.equal((await run()).entry.url, landing.split("?")[0]);
  landing = landing.replace(id, "a" + id.slice(1));
  assert.match((await run()).skip, /跳转/);
  url = "https://www.bilibili.com/video/BV12345678?p=2";
  landing = "https://www.bilibili.com/video/BV12345678/?p=3";
  assert.match((await run("B站")).skip, /跳转/);
  landing = landing.replace("?p=3", "?p=2");
  assert.equal((await run("B站")).entry.url, landing);
});
test("平台检索服从限流，登录要求与口播广告不会成为规划依据", async (ctx) => {
  const t = team(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const page = "https://www.dianping.com/shop/abcde";
  const config = { depth: "深度", researchStore: page + "?token=abc" };
  const [task] = browserTasks(config);
  assert.equal(task.link, page);
  assert.equal(browserTasks({ ...config, depth: "快速" }).length, 0);
  assert.throws(() =>
    browserTasks({
      depth: "深度",
      siteRed: true,
      platformTopic: "电话13812345678",
    }),
  );
  let hits = 0,
    result;
  const g = guideQueue({
    db,
    read: () => t,
    browse: async () => {
      hits++;
      return result;
    },
  });
  const run = () => g.readForPlan(t.code, task, () => {});
  result = {
    source: "大众点评",
    credit: page,
    title: "广告合作",
    scope: "门店资料",
    text: "这是一条赞助播出的门店资料内容。",
  };
  assert.match((await run()).skip, /推广/);
  result = { loginRequired: true };
  assert.match((await run()).skip, /验证/);
  result = { issue: "limit" };
  assert.ok((await run()).skip);
  assert.ok((await run()).skip);
  assert.equal(hits, 3);
});
test("大众点评搜索页只读名称最匹配的一家，同名门店不猜分店，短链按实际商户归档", async (ctx) => {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const t = team();
  const requested = {
    depth: "深度",
    researchStore:
      "https://www.dianping.com/search/keyword/9/0_茶馆?session=secret&keyword=茶馆",
    platformTopic: "茶馆 黄桷坪",
  };
  const [task] = browserTasks(requested, t);
  assert.doesNotMatch(task.list, /session|secret/);
  assert.throws(
    () => browserTasks({ ...requested, platformTopic: "" }, t),
    /公开搜索词/,
  );
  const base = "https://www.dianping.com/shop/";
  const cards = ["茶馆", "茶馆 黄桷坪", "茶馆 黄桷坪二店"].map((title, i) => ({
    title,
    source: "大众点评",
    link: base + "store" + i,
  }));
  const calls = [];
  const g = guideQueue({
    db,
    read: () => t,
    browse: async (_c, p) => {
      calls.push(p.link);
      if (p.kind === "discover") return { source: "大众点评", items: cards };
      return {
        source: "大众点评",
        credit: base + "store1",
        title: "茶馆 黄桷坪",
        scope: "门店资料",
        text: "门店在黄桷坪，步行从西边进店。",
      };
    },
  });
  const run = (x) => g.readForPlan(t.code, x, () => {});
  assert.match((await run(task)).skip, /多家/);
  assert.deepEqual(calls, [task.list]);
  assert.match(
    (await run({ ...task, query: "茶馆完全不相关" })).skip,
    /没有名称匹配/,
  );
  cards[2].promo = true;
  assert.equal((await run(task)).entry.url, base + "store1");
  assert.equal(calls.at(-1), base + "store1");
  const [short] = browserTasks({
    depth: "深度",
    platformLinks: "https://dpurl.cn/abc123?share=private",
  });
  assert.equal((await run(short)).entry.url, base + "store1");
  assert.equal(calls.at(-1), "https://dpurl.cn/abc123");
});
function testedJob(ctx, t, services = {}) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  let done, queue;
  const requests = [];
  function restart() {
    queue = planningQueue({
      db,
      read: () => t,
      ask: async (_t, p) => {
        requests.push(p.work);
        return [{ name: "测算", items: structuredClone(t.items) }];
      },
      ...services,
      notify: () => {
        if (queue.status(t)?.state !== "running") done?.resolve();
      },
    });
  }
  restart();
  return {
    db,
    requests,
    restart,
    get q() {
      return queue;
    },
    async start(p) {
      done = Promise.withResolvers();
      queue.start(t, p);
      await done.promise;
      return queue.status(t, true);
    },
  };
}
test(
  "深度规划先核价再读队友分享，核价重启后继续，摘录和回执随发布生效",
  { timeout: 5000 },
  async (ctx) => {
    const t = team();
    const entries = linksFrom(
      "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01?xsec_token=ephemeral&extra=secret",
    );
    const [sent] = inboxGuides(t, entries, "private-qq", "QQ私聊");
    const db = new DatabaseSync(":memory:");
    ctx.after(() => db.close());
    const w = pageWatch(t, {
      kind: "机票",
      from: "CKG",
      to: "PVG",
      match: "MU1234",
      dateIn: t.start,
      adults: 2,
      hours: 3,
      target: 800,
      observe: true,
      link: "https://flights.ctrip.com/online/list/oneway-ckg-pvg",
    });
    t.watches = [w];
    let reads = 0,
      transcriptions = 0,
      lookups = 0;
    const read = () => t;
    const runPrice = attachPrices(
      db,
      read,
      () => {},
      async () => {
        lookups++;
        return {
          offers: [
            {
              flightNumber: "MU1234",
              currency: "CNY",
              price: 599,
              label: "含税总价",
              snippet: t.start + " CKG → PVG MU1234 2 成人 含税总价 ¥599",
            },
          ],
        };
      },
    );
    const g = guideQueue({
      db,
      read,
      browse: async (code, p, background) => {
        assert.equal(background, true);
        assert.equal(p.link, entries[0].link + "?xsec_token=ephemeral");
        assert.equal(p.audio, true);
        reads++;
        return {
          credit: p.link,
          source: "小红书",
          title: "山城小巷",
          scope: "画面",
          text: "",
          clip: { from: 0, to: 28, data: "private-audio" },
        };
      },
      listen: async (t, clip) => {
        transcriptions++;
        assert.equal(clip.data, "private-audio");
        return {
          text: "街心花园里的茶馆适合躲雨，从南门进去。\n微信号 private-id",
        };
      },
    });
    g.remember(t.code, [sent], entries);
    const j = testedJob(ctx, t, { runPrice, readForPlan: g.readForPlan });
    const first = await j.start({
      depth: "深度",
      planAudio: "on",
      useNoteParam: "on",
      ["guidePick_" + sent.id]: "on",
      ["pricePick_" + w.id]: "on",
    });
    assert.equal(first.state, "paused");
    assert.equal(first.waitingPrices, true);
    assert.equal(first.priceChecks[0].review, true);
    assert.deepEqual([lookups, reads, j.requests.length], [1, 0, 0]);
    // Generated UUIDs and millisecond timestamps may contain the digits 599.
    // Check numeric amounts and standalone display strings, not random substrings.
    assert.equal(first.priceChecks[0].value, "");
    assert.doesNotMatch(
      JSON.stringify(first),
      /:599(?:[,}]|\.0+[,}])|(?:["¥￥ ]599")|private-qq/,
    );
    j.restart();
    const resume = { id: first.id, action: "resumePlan" };
    assert.equal((await j.start(resume)).waitingPrices, true);
    assert.equal(lookups, 1);
    confirmPrice(t, w, { checkedPrice: true, amount: 701, detail: "两人含税" });
    const ready = await j.start(resume);
    assert.equal(ready.state, "ready", ready.message);
    assert.deepEqual(
      [lookups, reads, transcriptions, j.requests.length],
      [1, 1, 1, 2],
    );
    for (const work of j.requests) {
      assert.equal(work.focusPrices[0].price, 701);
      assert.match(work.catalog[0].text, /口播 0–28 秒.*南门/);
    }
    const saved = j.db.prepare("SELECT json FROM planning").get().json;
    assert.doesNotMatch(
      JSON.stringify([saved, j.requests]),
      /private-id|private-audio|private-qq|xsec_token|ephemeral|extra=secret/,
    );
    assert.doesNotMatch(guideProgress(t, "private-qq", []), /候选资料/);
    j.q.share(t, ready.id, [0]);
    assert.match(guideProgress(t, "private-qq", []), /候选资料/);
    assert.doesNotMatch(guideProgress(t, "another", []), /候选资料/);
    assert.equal(t.guideInbox.length, 1);
  },
);
test("核价暂停只在本任务内临时保留授权的笔记参数，服务重启清除", async (ctx) => {
  for (const restart of [false, true]) {
    const t = team();
    t.watches = [
      {
        id: "w",
        active: true,
        page: "price",
        hotel: true,
        date: t.start,
        history: [],
        hours: 3,
      },
    ];
    const link = "https://www.xiaohongshu.com/explore/abcdef0123456789abcdef01";
    const seen = [];
    const j = testedJob(ctx, t, {
      readForPlan: async (_c, task, _check, url) => {
        seen.push([task.link, url]);
        return { skip: "无正文" };
      },
    });
    const paused = await j.start({
      depth: "深度",
      pricePick_w: true,
      platformLinks: link + "?xsec_token=ephemeral&other=private",
      useNoteParam: "on",
    });
    assert.equal(paused.waitingPrices, true);
    assert.doesNotMatch(
      j.db.prepare("SELECT json FROM planning").get().json,
      /xsec_token|ephemeral|other=private/,
    );
    if (restart) j.restart();
    const result = await j.start({
      id: paused.id,
      stamp: paused.stamp,
      action: "resumePlan",
      skipPrices: true,
      skipIds: ["w"],
    });
    assert.equal(result.state, "ready");
    assert.deepEqual(seen, [
      [link, restart ? undefined : link + "?xsec_token=ephemeral"],
    ]);
  }
});
test("跳过一笔缺价不会取消其他重点报价的复核，其他项过期仍暂停", async (ctx) => {
  const t = team();
  const w = {
    id: "active",
    active: true,
    hotel: true,
    date: t.start,
    hours: 2,
    history: [{ name: "甲", price: 208, at: Date.now() }],
  };
  const missing = { ...w, id: "missing", history: [] };
  t.watches = [w, missing];
  let calls = 0;
  const j = testedJob(ctx, t, {
    ask: async (trip, p) => {
      calls++;
      assert.equal(trip.watches.length, 1);
      assert.equal(p.work.focusPrices.length, 1);
      w.history[0].at -= 3 * 3600000;
      return [{ name: "路线", items: structuredClone(t.items) }];
    },
  });
  const first = await j.start({
    depth: "深度",
    pricePick_active: "on",
    pricePick_missing: "on",
  });
  assert.equal(first.waitingPrices, true);
  const review = await j.start({
    id: first.id,
    stamp: first.stamp,
    action: "resumePlan",
    skipPrices: true,
    skipIds: ["missing"],
  });
  assert.equal(calls, 1);
  assert.equal(review.waitingPrices, true);
  assert.deepEqual(
    review.priceChecks.map((x) => [x.id, x.reason]),
    [["active", "报价已过期"]],
  );
});
test(
  "重点报价在二次复核前失效，队长才可显式跳过，旧价格不送第二次请求",
  { timeout: 5000 },
  async (ctx) => {
    const t = team();
    const w = {
      id: "w",
      active: true,
      platform: "美团",
      page: "price",
      hotel: true,
      query: "山城",
      match: "双床",
      currency: "CNY",
      hours: 3,
      date: t.start,
      end: "2099-07-02",
      adults: 2,
      history: [{ name: "山城", price: 505, at: Date.now() }],
    };
    t.watches = [w];
    const seen = [];
    const j = testedJob(ctx, t, {
      ask: async (_t, p) => {
        seen.push(p.work.focusPrices);
        w.candidates = [{ price: 399 }];
        return [{ name: "山城", items: structuredClone(t.items) }];
      },
    });
    const initial = await j.start({ depth: "深度", pricePick_w: true });
    assert.equal(initial.waitingPrices, true);
    assert.equal(seen.length, 1);
    assert.equal(seen[0][0].price, 505);
    const next = {
      id: initial.id,
      action: "resumePlan",
      skipPrices: true,
      skipIds: ["w"],
    };
    assert.throws(
      () => j.q.start(t, { ...next, stamp: initial.stamp, skipIds: ["other"] }),
      /已变化/,
    );
    assert.throws(() => j.q.start(t, next), /刷新/);
    const final = await j.start({ ...next, stamp: initial.stamp });
    assert.equal(final.state, "ready");
    assert.deepEqual(seen[1], []);
    assert.match(final.priceWarning, /失效/);
  },
);
test("音轨只转写勾选的指定作品，未勾选不发送，遇到推广、设置变化或撤回均停止", async (ctx) => {
  const t = team(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const link = "https://v.douyin.com/abc1234/";
  const credit = "https://www.douyin.com/video/1234567890123456";
  const p = { depth: "深度", platformLinks: link };
  let audio,
    voice = 0,
    body = "原文提到在小巷看展览，周日留半天拍照。";
  const g = guideQueue({
    db,
    read: () => t,
    browse: async (code, params) => {
      audio = params.audio;
      return {
        source: "抖音",
        credit,
        scope: "正文与简介",
        text: body,
        clip: { from: 0, to: 21, data: "x" },
      };
    },
    listen: async () => {
      voice++;
      return { text: "广告合作，欢迎使用专属优惠码" };
    },
  });
  const run = (task) => g.readForPlan(t.code, task, () => {});
  assert.equal((await run(browserTasks(p, t)[0])).entry.url, credit);
  assert.equal(audio, undefined);
  assert.equal(voice, 0);
  const task = browserTasks({ ...p, planAudio: true }, t)[0];
  assert.match((await run(task)).skip, /推广/);
  assert.equal(voice, 1);
  t.guideRevision = "v2";
  assert.match((await run(task)).notice, /设置/);
  assert.equal(audio, undefined);
  assert.equal(voice, 1);
  assert.match((await run({ ...task, inboxId: "gone" })).skip, /移除/);
  assert.throws(
    () => browserTasks({ ...p, guidePick_missing: true }, t),
    /移除/,
  );
  assert.throws(
    () =>
      browserTasks(
        { depth: "深度", siteDy: true, platformTopic: "山城", planAudio: true },
        t,
      ),
    /指定/,
  );
  assert.equal(browserTasks({ ...p, depth: "快速" }, t).length, 0);
});
test("同一批页面分开盯多个房型和航班，错航线不报低价，重复或非法条件整批不录", async (ctx) => {
  const t = team(),
    p = {
      kind: "机票",
      from: "PVG",
      to: "CKG",
      match: "MU1234",
      otherMatches: "MU1235｜600\nMU1236",
      dateIn: t.start,
      adults: 2,
      target: 500,
      ctrip: true,
      hours: 3,
    };
  for (const otherMatches of [
    "MU 1234",
    "MU1236|0",
    "MU1237|无",
    "MU1234|1000",
    "xxx",
  ]) {
    assert.throws(() => queuePages(t, { ...p, otherMatches }));
    assert.equal(t.pageSources, undefined);
  }
  queuePages(t, p);
  assert.deepEqual(
    t.watches.map((x) => x.target),
    [500, 600, 500],
  );
  assert.equal(new Set(t.watches.map((x) => x.next)).size, 1);
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
  db.prepare("INSERT INTO trips VALUES (?,?)").run(t.code, JSON.stringify(t));
  let hits = 0;
  const offers = t.watches.map((w) => ({
    price: 580,
    flightNumber: w.match,
    label: "含税总价",
    snippet: "单程 PVG → CKG 2099-07-01 2位成人 " + w.match + " 含税总价 ¥580",
  }));
  const run = attachPrices(
    db,
    () => t,
    () => {},
    async () => {
      hits++;
      return { offers };
    },
  );
  await run.tick();
  assert.equal(hits, 1);
  assert.deepEqual(
    t.watches.map((x) => x.candidates[0].flightNumber),
    ["MU1234", "MU1235", "MU1236"],
  );
  assert.throws(
    () =>
      filterPage(t.watches[0], {
        offers: [
          { ...offers[0], snippet: offers[0].snippet.replace("PVG", "SHA") },
        ],
      }),
    /未见/,
  );
  queuePages(t, {
    ...p,
    kind: "酒店",
    query: "测试酒店",
    match: "双床房",
    otherMatches: "家庭房|430",
    links: "12345\nhttps://hotel.meituan.com/hotel/123",
    dateOut: "2099-07-02",
  });
  assert.deepEqual(
    t.watches.slice(0, 4).map((x) => x.match),
    ["双床房", "家庭房", "双床房", "家庭房"],
  );
});
