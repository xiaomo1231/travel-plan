import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { scheduleTrial, personalFit } from "./public/review.js";
import { personalDeparture } from "./public/arrival.js";
import { legKey } from "./public/legs.js";
import { teamPace, planningQueue } from "./planning.js";
import { guideQueue } from "./guide-queue.js";
import { narrationWindows } from "./browser.js";
import {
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
