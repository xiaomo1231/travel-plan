import { tripAction } from "./trip-actions.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readdirSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { archives, stopMessage } from "./archives.js";
import { autoSnapshots, verify } from "./maintenance.mjs";
import { accessControl } from "./access.js";
import {
  reviewTrip,
  possibleRepeat,
  inspirations,
  recurring,
  tracks,
  mergeNotes,
  reportText,
} from "./public/retrospect.js";
import { pickFrames } from "./public/postcard.js";
import { handoffLines, transfersForDay } from "./public/nights.js";
import { meetFor } from "./public/field.js";
import { journeyThread } from "./bridge.js";
import { targeted } from "./planning.js";
import { mealReview } from "./public/review.js";
import { filterPage } from "./prices.js";

const trip = () => ({
  code: "team",
  me: "a",
  members: [
    { id: "a", name: "晨" },
    { id: "b", name: "鹿" },
  ],
  size: 2,
  budget: 136,
  currency: "CNY",
  city: "成都",
  start: "2030-01-01",
  end: "2030-01-03",
  items: [
    { id: "spot", d: 0, time: "11:02", done: true, title: "小馆" },
    { id: "more", d: 1, time: "11:30", title: "咖啡馆" },
  ],
  photos: [],
  bills: [
    {
      title: "午餐",
      who: ["a", "b"],
      payer: "b",
      cents: 1051,
      spentOn: "2030-01-02",
    },
  ],
  rev: 5,
});
function open(ctx) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  return db;
}
test("记忆本按成员和旅行隔离，清空后过期编辑不能写回", (ctx) => {
  const t = trip(),
    save = archives(open(ctx));
  const p = {
    action: "saveNotebook",
    version: "",
    wish: "慢走",
    rhythm: { priority: "少走路", daily: 40, from: "地址" },
    scope: "AI",
  };
  const next = save(t, "a", p);
  const get = { action: "notebook" };
  const a = save(t, "a", get);
  assert.equal(a.wish, "慢走");
  assert.deepEqual(a.rhythm, { priority: "少走路", daily: 40 });
  assert.doesNotMatch(JSON.stringify(t), /慢走/);
  assert.equal(save(t, "b", get).wish, undefined);
  assert.equal(save({ ...t, code: "other" }, "a", get).wish, undefined);
  assert.throws(() => save(t, "a", p), /更新/);
  save(t, "a", { action: "eraseNotebook", ...next });
  assert.throws(() => save(t, "a", { ...p, ...next }), /更新/);
  assert.equal(save(t, "a", get).wish, undefined);
});
test("成员只能确认当前版账本，未结转账不能确认，餐费修改使旧确认失效", (ctx) => {
  const t = trip(),
    handle = archives(open(ctx)),
    p = { action: "reviewLedger" };
  const { edition } = handle(t, "a", p);
  handle(t, "a", { ...p, edition, confirmed: true, member: "b" });
  assert.deepEqual(
    handle(t, "b", p).confirmed.map((x) => x.member),
    ["a"],
  );
  t.payments = [{ from: "a", to: "b", amount: 2, status: "待收款人确认" }];
  assert.throws(
    () =>
      handle(t, "b", {
        ...p,
        edition: handle(t, "b", p).edition,
        confirmed: true,
      }),
    /转账/,
  );
  t.bills[0].cents++;
  assert.throws(
    () => handle(t, "a", { ...p, edition, confirmed: true }),
    /变化/,
  );
  assert.equal(handle(t, "a", p).confirmed.length, 0);
});
test("个人总结、分摊尾数、账单查重和未注明日期的消费", () => {
  const t = trip();
  t.memories = [
    { by: "b", text: "他人的故事", d: 0 },
    { by: "a", text: "我的故事", d: 0 },
  ];
  t.bills.push({ title: "车票", who: ["a"], payer: "a", cents: 1800 });
  const r = reviewTrip(t);
  assert.equal(r.groups.at(-1).cost, 1800);
  assert.equal(r.rows.a.owed + r.rows.b.owed, r.total);
  assert.equal(r.rows.a.owed, 2326);
  const text = reportText(t, r, String);
  assert.match(text, /我的故事/);
  assert.doesNotMatch(text, /他人的故事/);
  const data = {
    title: "午 餐",
    amount: "10.51",
    who: ["a", "b"],
    payer: "b",
    spentOn: "2030-01-02",
  };
  assert.ok(possibleRepeat(t, data));
  assert.ok(!possibleRepeat(t, { ...data, spentOn: "2030-01-01" }));
});
test("本人成员的收藏、到场记录和跨旅程重复偏好不混入他人数据", () => {
  const t = trip();
  t.rollDays = {};
  for (const d of [0, 1])
    t.rollDays[d] = {
      a: {
        d,
        key: meetFor(t, d).key,
        meet: t.items[d].title,
        state: "已到达",
        at: Date.parse("2030-01-0" + (d + 1) + "T11:10+08:00"),
      },
    };
  t.hearts = [
    { mine: true, title: "摄影馆" },
    { mine: true, title: "胶片店" },
    { title: "另一个人" },
  ];
  const result = inspirations(t);
  assert.equal(result[0].title, "尽量午餐前后集合");
  assert.equal(result[1].title, "摄影");
  assert.doesNotMatch(JSON.stringify(result), /另一个人/);
  assert.equal(mergeNotes("慢走、晚起", ["晚起", "摄影"]), "慢走、晚起、摄影");
  assert.deepEqual(
    recurring([
      { at: 1, wish: "慢走、慢走" },
      { at: 2, wish: "慢走、摄影" },
    ]),
    [["慢走", 2]],
  );
});
test("照片精选覆盖多天，跨日期和缺失坐标处不连线，支持跨日界线", () => {
  const pts = tracks(trip(), [
    { d: 0, loc: [10, 179] },
    { d: 0, loc: [10, -179] },
    { d: 0 },
    { d: 0, loc: [10, -178] },
    { d: 1, loc: [12, -176] },
  ]);
  assert.deepEqual(
    pts.map((p) => p.link),
    [false, true, false, false],
  );
  assert.ok(pts[1].x > pts[0].x);
  assert.deepEqual(
    [
      ...pickFrames(
        [{ photos: [{ id: 2 }, { id: 1 }] }, { photos: [{ id: 3 }] }],
        2,
      ),
    ],
    [1, 3],
  );
});
test("分组换房只匹配已分配的住客，匿名床位需核对，不把名单送给模型", () => {
  const t = trip();
  const stay = (title, from, until, people, city) => ({
    title,
    block: { from, until, people, city, extra: 1, bags: "不可寄存" },
  });
  t.lodging = [
    stay("旧店", t.start, "2030-01-02", ["memberSecret"], "成都"),
    stay("新店", "2030-01-02", t.end, ["memberSecret"], "重庆"),
  ];
  const flow = transfersForDay(t, 1);
  assert.equal(flow.moves[0].count, 1);
  assert.equal(flow.unpairedIn, 1);
  assert.doesNotMatch(JSON.stringify(flow), /memberSecret/);
  assert.match(handoffLines(flow).join(""), /换城.*新住处不寄存.*未对应/);
  assert.equal(transfersForDay(t, 0), null);
});
test("深度规划按偏好补查周边团，识别午餐空档、早餐和重复菜品", () => {
  const t = trip();
  t.criteria = { brunch: true, noRepeat: true, sideTrip: true };
  const items = [
    { d: 0, time: "08:30", title: "小面", category: "用餐" },
    { d: 0, time: "15:00", title: "公园" },
    { d: 1, time: "12:00", title: "牛肉面", category: "用餐" },
  ];
  const findings = mealReview(t, items);
  assert.match(JSON.stringify(findings), /自选早餐.*午餐时段.*可能重复/);
  assert.match(targeted(t, items, [], 1)[0].q, /周边一日游/);
  t.criteria.sideTrip = false;
  assert.equal(targeted(t, items, [], 1).length, 0);
});
test("个人继续问路有十分钟时限、站点变动保护与群聊隔离", () => {
  const t = trip(),
    p = { kind: "QQ私聊", id: "qq" },
    thread = journeyThread();
  const now = Date.parse("2030-01-01T10:00+08:00");
  assert.match(thread(t, p, "下一站", now), /咖啡馆/);
  assert.match(thread(t, { ...p, id: "other" }, "再下一站呢", now), /请先/);
  assert.match(thread(t, p, "再下一站呢", now + 600000), /请先/);
  thread(t, p, "下一站", now);
  t.items[1].time = "12:00";
  assert.match(thread(t, p, "那坐地铁呢", now), /变化/);
  assert.match(thread(t, { ...p, kind: "QQ群" }, "那坐地铁呢", now), /天数/);
});
test("站点留言可回复、拒绝重复和串站，只有本人能撤回", () => {
  const t = trip(),
    p = { ...t.items[0], text: "一起坐车" };
  stopMessage(t, "b", p);
  assert.throws(() => stopMessage(t, "b", p), /发过/);
  const reply = t.discussion[0].id;
  assert.throws(
    () => stopMessage(t, "a", { ...t.items[1], reply, text: "OK" }),
    /撤回/,
  );
  stopMessage(t, "a", { ...p, reply, text: "好" });
  assert.throws(() => stopMessage(t, "a", { ...p, remove: reply }), /自己/);
  stopMessage(t, "b", { ...p, remove: reply });
  assert.equal(t.discussion.length, 1);
});
test("恢复码作废所有旧设备、推送和未使用设备码，不影响其他成员", (ctx) => {
  const db = open(ctx),
    t = trip();
  t.auth = { x: "a", y: "a", z: "b" };
  const revoked = [],
    pairing = new Map([["p", { code: t.code, me: "a" }]]);
  const api = accessControl({
    db,
    read: () => t,
    uid: () => "fresh",
    save: () => {},
    pairing,
    revokeNotifications: (key) => revoked.push(key),
  });
  const issue = () =>
    api.manage(t, "a", { action: "issueRecovery", token: "x" });
  const old = issue(),
    latest = issue();
  assert.throws(() => api.recover(old.key), /恢复码/);
  assert.equal(api.recover(latest.key).token, "fresh");
  assert.deepEqual(t.auth, { z: "b", fresh: "a" });
  assert.equal(pairing.size, 0);
  assert.deepEqual(revoked, ["x", "y"]);
  assert.throws(() => api.recover(latest.key), /恢复码/);
});
test("自动快照校验并在重启后沿用间隔，达到目录上限时暂停且不删除旧备份", async () => {
  const source = mkdtempSync(join(tmpdir(), "trip-backup-")),
    dest = join(source, "snapshots");
  const db = new DatabaseSync(join(source, "trips.sqlite"));
  db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
  db.prepare("INSERT INTO trips VALUES(?,?)").run(
    "team",
    JSON.stringify(trip()),
  );
  db.close();
  let now = Date.now();
  const clock = () => now;
  const a = autoSnapshots(source, dest, { clock });
  await Promise.all([a.tick(), a.tick()]);
  assert.equal(a.status().success, now);
  assert.equal(readdirSync(dest).length, 1);
  const copy = join(dest, "trip-" + now);
  assert.equal((await verify(copy)).trips, 1);
  const b = autoSnapshots(source, dest, { clock });
  await b.tick();
  assert.equal(readdirSync(dest).length, 1);
  for (let i = 1; i <= 13; i++) mkdirSync(join(dest, "trip-" + (now + i)));
  now += 86400001;
  await b.tick();
  assert.match(b.status().issue, /14/);
  assert.equal((await verify(copy)).trips, 1);
});
test("已售罄和附加税费、客户端优惠不触发低价", () => {
  const w = {
    hotel: true,
    query: "山城酒店",
    match: "双床",
    page: "price",
    adults: 2,
    date: "2030-01-01",
    end: "2030-01-03",
    currency: "CNY",
  };
  const offer = (tail) => ({
    name: "双床",
    hotel: w.query,
    currency: "CNY",
    label: "含税总价",
    price: 280,
    snippet:
      "山城酒店 双床 2030-01-01 至 2030-01-03 1间房 2成人 含税总价 ¥280 " +
      tail,
  });
  const filtered = filterPage(w, {
    offers: ["已售罄", "另付清洁费", "APP专享"].map(offer),
  });
  assert.equal(filtered.length, 2);
  assert.ok(filtered.every((x) => !x.eligible && !x.projection));
});
test("押金未处理不计入 AA，部分退回只按净额转入一次，退款可撤销", (ctx) => {
  const t = trip(),
    run = (me, a, p) =>
      tripAction(t, me, a, p, {
        uid: () => String(Math.random()),
        check: (ok, msg) => {
          if (!ok) throw Error(msg);
        },
      });
  const handle = archives(open(ctx)),
    state = () => handle(t, "a", { action: "reviewLedger" });
  run("a", "addAdvance", {
    title: "押金",
    amount: "200",
    who: ["a", "b"],
    payer: "b",
  });
  const id = t.advances[0].id;
  assert.equal(t.advances[0].payer, "a");
  assert.equal(t.bills.length, 1);
  assert.throws(
    () =>
      handle(t, "a", {
        action: "reviewLedger",
        confirmed: true,
        edition: state().edition,
      }),
    /押金/,
  );
  const post = { id, refunded: "150.01", convert: true };
  assert.throws(() => run("b", "closeAdvance", post), /本人/);
  assert.throws(
    () => run("a", "closeAdvance", { ...post, convert: false }),
    /确认/,
  );
  run("a", "closeAdvance", post);
  assert.throws(() => run("a", "closeAdvance", post), /本人/);
  const b = t.bills[0];
  assert.equal(b.cents, 4999);
  assert.throws(
    () => run("b", "refundBill", { id: b.id, refunded: "10" }),
    /付款人/,
  );
  assert.throws(
    () => run("a", "refundBill", { id: b.id, refunded: "60" }),
    /未退/,
  );
  run("a", "refundBill", { id: b.id, refunded: "1.99" });
  assert.equal(b.cents, 4800);
  assert.equal(reviewTrip(t).rows.a.paid, 4800);
  run("a", "undoRefund", { id: b.id, at: b.refunds[0].at });
  assert.equal(b.cents, 4999);
});
test("多人垫付各自退回，按实际受益者减免并完整撤回，押金重复请求只处理一次", () => {
  const t = trip();
  const run = (me, a, p) =>
    tripAction(t, me, a, p, {
      uid: () => String(Math.random()),
      check: (ok, msg) => {
        if (!ok) throw Error(msg);
      },
    });
  const data = {
    title: "家庭房",
    amount: "100.01",
    who: ["a", "b"],
    payer: "a",
    entry: "c".repeat(32),
  };
  run("a", "addAdvance", data);
  run("a", "addAdvance", data);
  assert.equal(t.advances.length, 1);
  run("a", "bill", {
    ...data,
    paid: { a: "40", b: "60.01" },
    owed: { a: "15.01", b: "85" },
  });
  const b = t.bills[0],
    refund = {
      id: b.id,
      refunded: "60.01",
      reductions: { a: "15.01", b: "45" },
    };
  assert.throws(() => run("a", "refundBill", refund), /本人/);
  assert.throws(
    () => run("b", "refundBill", { ...refund, reductions: { b: "45" } }),
    /合计/,
  );
  assert.throws(
    () => run("b", "refundBill", { ...refund, reductions: { a: "60.01" } }),
    /超过/,
  );
  assert.equal(b.cents, 10001);
  run("b", "refundBill", refund);
  assert.deepEqual(b.paid, { a: 4000, b: 0 });
  assert.deepEqual(b.owed, { a: 0, b: 4000 });
  assert.throws(
    () => run("a", "refundBill", { ...refund, expectedCents: 10001 }),
    /有变/,
  );
  run("a", "refundBill", { id: b.id, refunded: "40", reductions: { b: "40" } });
  assert.equal(b.cents, 0);
  const undo = (me) =>
    run(me, "undoRefund", { id: b.id, at: b.refunds.at(-1).at });
  assert.throws(() => undo("b"), /撤销/);
  undo("a");
  undo("b");
  assert.deepEqual(b.paid, { a: 4000, b: 6001 });
  assert.deepEqual(b.owed, { a: 1501, b: 8500 });
  assert.equal(b.cents, 10001);
});
test("打卡推荐只返回计数与自己的选择，改名后不串票，支持撤回", (ctx) => {
  const t = trip(),
    handle = archives(open(ctx)),
    read = (me = "a", p = {}) => handle(t, me, { action: "highlights", ...p });
  const [first] = read().rows;
  const voted = read("a", { version: "", picks: [first.key] });
  assert.equal(voted.rows[0].count, 1);
  assert.equal(read("b").rows[0].mine, false);
  assert.deepEqual(Object.keys(read("b").rows[0]).sort(), [
    "count",
    "d",
    "id",
    "key",
    "meal",
    "mine",
    "title",
  ]);
  assert.throws(() => read("a", { version: "", picks: [] }), /设备/);
  t.items[0].title = "另一家店";
  assert.equal(read().rows[0].count, 0);
  assert.throws(() => read("b", { version: "", picks: [first.key] }), /变化/);
  read("a", { version: voted.version, picks: [] });
  t.items[0].title = "小馆";
  assert.equal(read().rows[0].count, 0);
});
