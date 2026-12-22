import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { openRound, publish } from "./rounds.js";
import { readReceipts, sharedOrigin } from "./guide-queue.js";
import {
  evidence,
  venueWarnings,
  support,
  roomBudget,
  audit,
} from "./public/review.js";
import { legKey } from "./public/legs.js";
import { onDay } from "./public/field.js";
import {
  compareSwap,
  lockedStop,
  attachRoads,
  swapKey,
  project,
} from "./public/outing.js";
import {
  assessOrder,
  orderCandidates,
  targeted,
  planningQueue,
} from "./planning.js";
import { around, parseAround } from "./routes.js";
import { pageWatch, attachPrices, pageBatch } from "./prices.js";
import { timingReply } from "./bridge.js";
import {
  guideMaterial,
  inboxGuides,
  noteAccess,
  linksFrom,
  guideQueue,
  spotEvidence,
  guideProgress,
} from "./guide-queue.js";

const date = "2099-01-08";
const now = Date.parse(date + "T11:00:00+08:00");
function team() {
  return {
    code: "test",
    size: 2,
    city: "重庆",
    currency: "CNY",
    start: date,
    end: date,
    key: "test",
    model: "mock",
    members: [{ id: "a" }, { id: "b" }],
    me: "a",
    notes: [],
    bills: [],
    profiles: {},
    sources: [],
    plans: [],
    items: [],
    legs: {},
    traffic: { buffer: 5 },
  };
}
function stops() {
  return ["车站", "美术馆", "动物园", "码头"].map((title, i) => ({
    title,
    id: "s" + i,
    d: 0,
    time: 10 + i + ":00",
    stay: 25,
    category: i === 1 || i === 2 ? "游玩" : "交通",
    loc: [29.48 + i / 100, 106.52],
  }));
}
const road = (minutes) => ({
  data: { walk: { minutes, source: "fixture", steps: [] } },
});
function connect(t, line, minutes) {
  for (let i = 1; i < line.length; i++)
    t.legs[legKey(t, line[i - 1], line[i])] = road(minutes);
}
test("顺序试排只比较有完整路程的两种走法，锁定预约和出发点", () => {
  const t = team(),
    line = stops();
  const [win] = orderCandidates(t, line);
  assert.deepEqual(
    win.changed.map((x) => x.title),
    ["车站", "动物园", "美术馆", "码头"],
  );
  connect(t, line, 20);
  assert.equal(assessOrder(t, line, win), undefined);
  connect(t, win.changed, 10);
  assert.equal(assessOrder(t, line, win).saved, 30);
  t.reservations = [{ date, d: 0, time: "11:00", stopTitle: "美术馆" }];
  assert.equal(orderCandidates(t, line).length, 0);
  assert.equal(line[1].time, "11:00");
});

test("补查只带共享站名，排除模型独有词、住处和订单，保留同名推广提示", () => {
  const t = team();
  t.criteria = { must: "美术馆、甲酒店、付款123456" };
  const items = [
    ...stops(),
    ...["甲酒店", "付款123456"].map((title) => ({
      title,
      category: "游玩",
      d: 0,
    })),
  ];
  assert.deepEqual(
    targeted(t, items, [], 6).map((x) => x.title),
    ["美术馆"],
  );
  const v = support(
    [
      { id: 1, spots: ["甲酒店"] },
      { id: 2, title: "美术馆参观", ad: true, platform: "小红书" },
    ],
    { title: "美术馆", refs: [1, 2] },
  );
  assert.equal(v.rejected, 1);
  assert.equal(v.platforms, 0);
  assert.equal(v.cited[0].id, 2);
});
test("深度复核按同题命中缓存，补充来源不改旧编号，未匹配的引用不随草稿发布", async (ctx) => {
  const t = team(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  t.criteria = { must: "美术馆" };
  t.searchKey = "mock";
  const item = stops()[1],
    q = targeted(t, [item], [], 3)[0].q;
  t.sources = [
    {
      q,
      title: "美术馆开放时间",
      url: "https://example.org/museum",
      date: new Date().toISOString(),
      text: "周一闭馆",
    },
  ];
  const done = Promise.withResolvers(),
    calls = [];
  const queue = planningQueue({
    db,
    read: () => t,
    notify: () => {
      if (queue.status(t).state !== "running") done.resolve();
    },
    search: async (_, q) => [
      {
        q,
        url: "https://example.org/guide",
        title: "城市交通",
        text: "机场",
        date: new Date().toISOString(),
      },
    ],
    ask: async (_, p) => {
      calls.push(p.work);
      return [
        {
          name: "初稿",
          items: [{ ...item, refs: p.work.catalog.map((x) => x.id) }],
        },
      ];
    },
  });
  queue.start(t, { depth: "深度", research: true, followup: 3 });
  await done.promise;
  const j = queue.status(t, true);
  assert.equal(j.state, "ready");
  assert.equal(j.hits, 1);
  assert.equal(j.lookups, 6);
  assert.deepEqual(calls[1].sourceReview[0].sameName, [
    j.catalog.find((x) => x.title === "美术馆开放时间").id,
  ]);
  assert.equal(j.plans[0].items[0].refs.length, 1);
  assert.equal(t.items.length, 0);
});

test("房费按小组人晚及全队均值计入预算，过期或失去来源时不补零价", () => {
  const t = team();
  t.end = "2099-01-10";
  const block = {
    from: date,
    until: t.end,
    people: ["a"],
    extra: 0,
    city: t.city,
  };
  t.lodging = [
    { id: "one", title: "一", night: 180, rooms: 1, block },
    {
      id: "two",
      title: "二",
      watch: "removed",
      night: 90,
      rooms: 1,
      block: { ...block, people: ["b"] },
    },
  ];
  assert.deepEqual(roomBudget(t), { amount: 360, priced: 2, gaps: 2 });
  t.budget = 190;
  const a = audit(t, [
    { ...stops()[1], cost: 50 },
    { ...stops()[3], category: "住宿", cost: 180 },
  ]);
  assert.equal(a.cost, 230);
  assert.ok(a.issues.some((x) => x.includes("预算")));
});

test("高德周边以米排序，不外带电话，空字段不伪装成零价", async (ctx) => {
  const point = {
    name: "茶馆",
    location: "106.54,29.59",
    distance: "300",
    business: {
      rating: "4.6",
      cost: "25",
      opentime_today: "10:00-18:00",
      tel: "unsupported",
    },
  };
  const pois = [
    point,
    {
      ...point,
      distance: "50",
      name: "书店",
      business: { rating: [], cost: [] },
    },
    point,
    { ...point, name: "较远", distance: "1200" },
  ];
  const list = parseAround({ pois }, 500);
  assert.deepEqual(
    list.map((x) => x.title),
    ["书店", "茶馆"],
  );
  assert.equal(list[0].cost, null);
  assert.equal(list[1].rating, 4.6);
  assert.ok(list[1].loc.every(Number.isFinite));
  assert.doesNotMatch(JSON.stringify(list), /unsupported/);
  const calls = [];
  ctx.mock.method(globalThis, "fetch", async (url) => {
    calls.push(new URL(url));
    return Response.json({ status: "1", pois });
  });
  await around({ amapKey: "test" }, [29.58, 106.54], "咖啡", 500);
  assert.equal(calls[0].pathname, "/v5/place/around");
  assert.equal(calls[0].searchParams.get("show_fields"), "business");
  assert.match(calls[0].searchParams.get("location"), /^106\.\d{6},29\.\d{6}$/);
  await assert.rejects(around({ amapKey: "test" }, [106, 29], "咖啡", 500));
  assert.equal(calls.length, 1);
});

test("换站只比较相邻腿，未查到不报节省，审批后新编号能沿用路程", () => {
  const t = team();
  t.items = stops();
  connect(t, t.items, 20);
  const old = t.items[1],
    alt = { ...old, id: "alt", loc: [29.55, 106.52], title: "咖啡店" };
  const pair = [road(10), road(8)];
  assert.equal(compareSwap(t, old, alt, [null, road(8)]).after.minutes, null);
  const v = compareSwap(t, old, alt, pair);
  assert.equal(v.before.minutes, 40);
  assert.equal(v.after.minutes, 18);
  const saved = { ...alt, id: "confirmed" };
  const attached = attachRoads(t, old, saved, pair);
  assert.equal(attached[legKey(t, saved, t.items[2])].data.walk.minutes, 8);
  assert.equal(t.items[1].title, "美术馆");
  const key = swapKey(t, 0);
  t.bills.push({ cents: 1 });
  assert.equal(swapKey(t, 0), key);
  t.reservations = [{ stop: old.id, time: "11:15", buffer: 10, date, d: 0 }];
  assert.notEqual(swapKey(t, 0), key);
  assert.match(lockedStop(t, old), /预约/);
});

test("移动端和聊天都按当地时间滚动试算，群里不泄露票名，改出发方式不写主线", () => {
  const t = team();
  t.items = stops();
  t.items[0].done = true;
  connect(t, t.items, 10);
  const stop = t.items[2];
  t.reservations = [
    {
      date,
      d: 0,
      time: "12:10",
      buffer: 10,
      title: "不应在聊天中出现",
      stop: stop.id,
      stopTitle: stop.title,
    },
  ];
  const state = onDay(t, 0, now);
  const early = project({ ...state, approach: 0 }, 660);
  assert.equal(early[1].late, 0);
  const late = project({ ...state, wait: 30 }, 675);
  assert.ok(late[1].missed.length);
  const reply = timingReply(t, "晚 15 分钟出发，来得及吗？", now);
  assert.match(reply, /赶不上/);
  assert.doesNotMatch(reply, /不应在聊天中出现/);
  assert.equal(t.items[1].time, "11:00");
  t.legs = {};
  assert.ok(project(onDay(t, 0, now), 660).every((r) => r.uncertain));
});

test("网页链接送到队长后，仅限对应旅行临时读取笔记参数，收件箱不存原参数", (ctx) => {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const t = team(),
    q = guideQueue({ db });
  const entries = linksFrom(
    "https://www.xiaohongshu.com/explore/abcdef1234567890?xsec_token=noteSecret&cookie=never",
  );
  const rows = inboxGuides(t, entries, "web:a", "旅行网页");
  assert.doesNotMatch(JSON.stringify(t), /noteSecret|never/);
  assert.doesNotMatch(noteAccess(entries[0]), /cookie/);
  q.remember(t.code, rows, entries);
  assert.match(q.sharedURL(t.code, rows[0]), /noteSecret/);
  assert.equal(q.sharedURL("other", rows[0]), null);
  assert.throws(() => inboxGuides(t, entries, "web:b", "旅行网页"));
  assert.doesNotMatch(guideProgress(t, "web:b", []), /等待队长确认读取/);
  q.forget(t.code, rows[0].id);
  assert.equal(q.sharedURL(t.code, rows[0]), null);
});

test("长视频提取保留头尾，同名证据只取原文有明确标注的时间", () => {
  const body = "开头" + "甲".repeat(24000) + "结尾";
  const text = guideMaterial(body);
  assert.ok(
    text.length <= 16000 && text.startsWith("开头") && text.endsWith("结尾"),
  );
  const points = spotEvidence("30s 美术馆外\n90–105 秒　去老茶馆", [
    "美术馆｜1秒",
    "老茶馆｜喝茶",
    "书店｜3秒",
  ]);
  assert.deepEqual(
    points.map((x) => x.times),
    [["30 秒"], ["90–105 秒"], []],
  );
  assert.equal(points[2].found, false);
});

test("同一次调度同一页不同房型只读取一次，筛选独立，手动查价不复用", async () => {
  const t = team();
  const p = {
    kind: "酒店",
    query: "甲酒店",
    link: "https://hotels.ctrip.com/hotels/123.html",
    dateIn: date,
    dateOut: "2099-01-09",
    adults: 2,
    hours: 3,
    target: 500,
    observe: true,
  };
  t.watches = ["大床房", "双床房"].map((match) =>
    pageWatch(t, { ...p, match }),
  );
  let count = 0;
  const run = attachPrices(
    {},
    () => t,
    () => {},
    async () => {
      count++;
      return {
        title: "甲酒店",
        offers: t.watches.map((w, i) => ({
          name: w.match,
          price: 300 + i * 100,
          label: "每晚均价",
          snippet: "甲酒店 " + w.match,
        })),
      };
    },
  );
  const batch = pageBatch(t.watches);
  for (const w of t.watches) await run(t.code, w.id, false, batch);
  assert.equal(count, 1);
  assert.deepEqual(
    t.watches.map((w) => w.candidates[0].price),
    [300, 400],
  );
  assert.ok(t.watches[1].attempts[0].reused);
  await run(t.code, t.watches[1].id, true);
  assert.equal(count, 2);
  assert.equal(t.watches[0].history.length, 0);
});
test("出处只认实际读取到的地点，分集和时间标记一直保留到发布", () => {
  const t = team();
  const spots = [{ title: "交通茶馆" }, { title: "虚构店" }];
  const origin = sharedOrigin(
    {
      link: "https://www.bilibili.com/video/BV1234?p=2&secret=private",
      at: 100,
      ad: true,
      support: spotEvidence("02:05 交通茶馆\n13:00 - 19:00 交通茶馆", [
        "交通茶馆｜攻略",
        "虚构店｜推断",
      ]),
    },
    spots,
  );
  t.notes = [{ text: "虚构店推荐 https://unknown.invalid", origin, spots }];
  const catalog = evidence(t);
  assert.equal(catalog.length, 1);
  assert.equal(catalog[0].url, "https://www.bilibili.com/video/BV1234?p=2");
  assert.equal(support(catalog, { title: "虚构店", refs: [1] }).rejected, 1);
  const x = {
    id: "s",
    title: "交通茶馆",
    refs: [1],
    category: "用餐",
    time: "12:00",
    d: 0,
  };
  assert.equal(support(catalog, x).platforms, 0);
  openRound(t, [{ name: "一日", items: [x] }], "深度", { catalog });
  publish(t, { round: t.round.id, picks: [0], confirmed: true }, (v) => ({
    ...v,
  }));
  assert.deepEqual(t.items[0].citations[0].times, ["02:05"]);
  assert.equal(t.items[0].citations[0].ad, true);
  assert.doesNotMatch(JSON.stringify(t.items[0].citations), /虚构店|private/);
});
test("规划复核用停留、休息和相邻路程找可行营业时段，未知路段与预约不挪动", () => {
  const t = team();
  t.items = stops();
  connect(t, t.items, 10);
  t.rhythm = { rest: 5 };
  t.notes = [
    {
      text: "攻略",
      spots: [{ title: "美术馆", note: "开放时间 11:10-13:00、15:00-18:00" }],
    },
  ];
  const report = () => audit(t, t.items).daily[0];
  assert.match(report().warnings.join(" "), /超出营业/);
  assert.deepEqual(report().timeIdeas, [
    { title: "美术馆", from: "11:00", to: "11:10", stay: 25, slack: 5 },
  ]);
  t.reservations = [
    {
      title: "门票",
      d: 0,
      date: t.start,
      time: "11:30",
      stop: "s1",
      stopTitle: "美术馆",
      buffer: 10,
    },
  ];
  assert.deepEqual(report().timeIdeas, []);
  t.reservations = [];
  t.notes[0].spots[0].note += " · 11:05 停止入场";
  assert.deepEqual(report().timeIdeas, []);
  t.notes[0].spots[0].note = "开放时间 11:10-13:00";
  t.legs = {};
  assert.deepEqual(report().timeIdeas, []);
});
test("攻略营业提示按当地星期和跨午夜窗口核对，视频时码和例外不误报", () => {
  const t = team();
  t.start = "2027-02-01";
  const check = (note, time = "17:00") =>
    venueWarnings(
      t,
      { d: 0, title: "茶馆", time, stay: 40 },
      { entries: [{ note }] },
    ).join(" ");
  assert.match(check("每周一闭馆"), /周一/);
  assert.equal(check("周二闭馆 · 17:00 茶馆 · 周末营业 10:00-16:30"), "");
  assert.match(check("最晚入场 16:45"), /入场/);
  assert.equal(check("营业时间 17:00–01:00", "00:15"), "");
  assert.match(check("营业时间 17:00–01:00", "00:35"), /超出/);
});
test("群聊试算采用下一站有效排队分钟，隐藏姓名、自由文本和过期报告", () => {
  const t = team();
  t.items = stops();
  t.items[0].done = true;
  connect(t, t.items, 8);
  t.conditions = [
    {
      id: "s1",
      title: "美术馆",
      d: 0,
      by: "小林",
      state: "排队较长",
      detail: "私人补充",
      wait: 35,
      until: now + 1000,
    },
  ];
  assert.match(timingReply(t, "现在出发", now), /额外排队 35/);
  assert.doesNotMatch(timingReply(t, "现在出发", now), /小林|私人补充/);
  assert.doesNotMatch(timingReply(t, "现在出发", now + 2000), /额外排队/);
});
test("单条导入的本机原文凭据不跨会话，手动补写内容不视为原文", () => {
  const store = readReceipts();
  const id = store.remember("本机", {
    credit:
      "https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa?xsec_token=onlyHere",
    source: "小红书",
    title: "山城",
    text: "广告合作\n56s 交通茶馆",
  });
  const places = [{ title: "交通茶馆" }, { title: "别的茶馆" }];
  assert.throws(() => store.origin("其他设备", id, places), /过期/);
  const origin = store.origin("本机", id, places);
  assert.equal(origin.ad, true);
  assert.deepEqual(origin.cues, [{ title: "交通茶馆", times: ["56 秒"] }]);
  assert.doesNotMatch(JSON.stringify(origin), /onlyHere|xsec_token|广告合作/);
});
