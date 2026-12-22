import test from "node:test";
import assert from "node:assert/strict";
import { datedHours, audit } from "./public/review.js";
import { DatabaseSync } from "node:sqlite";
import { blendedPlan, planningQueue } from "./planning.js";
import { rolls, stopParty, updateParty } from "./public/field.js";
const spot = (d, time, title) => ({
  d,
  time,
  title,
  stay: 45,
  cost: 10,
  category: "游玩",
  id: "s" + d,
});
const team = () => ({
  start: "2099-01-08",
  end: "2099-01-09",
  city: "重庆",
  currency: "CNY",
  size: 2,
  members: [{ id: "a" }, { id: "b" }],
  items: [],
  profiles: {},
  notes: [],
  criteria: { brunch: true },
  bills: [],
});
test("当日开放核对 · 同一地点和日期，区分闭馆、广告、例外及多时段", () => {
  const t = team(),
    stop = spot(0, "18:00", "山城美术馆");
  const ref = (text) => ({ text, id: 1, platform: "馆方" });
  const valid = ref("山城美术馆 2099年1月8日 开放时间 09:00–17:00");
  t.reviewCatalog = [valid];
  assert.equal(datedHours(t, stop)[0].ref, 1);
  assert.match(
    audit(t, [stop]).daily[0].warnings.join(""),
    /当日资料 1.*17:00/,
  );
  assert.deepEqual(datedHours(t, { ...stop, d: 1 }), []);
  assert.equal(
    datedHours(t, stop, [ref("2099-01-08 山城美术馆临时闭馆")]).length,
    1,
  );
  assert.deepEqual(
    datedHours(t, stop, [
      { ...valid, ad: true },
      ...[
        "临时闭馆后恢复",
        "隔壁书店暂停营业",
        "部分展厅暂停开放",
        "上午暂停开放",
        "开放时间09:80–17:00",
        "开放时间09:00–12:00，14:00–18:00",
        "取消暂停开放",
        "至1月12日闭馆一天",
      ].map((s) => ref("山城美术馆 2099年1月8日" + s)),
    ]),
    [],
  );
});
test(
  "深度任务 · 日期证据进入模型复核，逐日优选可单独发布，全程只调用两次模型",
  { timeout: 5000 },
  async (ctx) => {
    const db = new DatabaseSync(":memory:");
    ctx.after(() => db.close());
    const t = {
      ...team(),
      code: "reviews",
      key: "fixture",
      model: "mock",
      sources: [
        {
          url: "https://example.org/hours",
          title: "山城美术馆",
          text: "山城美术馆 2099年1月8日 开放时间 10:30–19:00",
        },
      ],
      plans: [],
      legs: {},
      traffic: {},
    };
    const done = Promise.withResolvers(),
      calls = [];
    const q = planningQueue({
      db,
      read: () => t,
      notify: () => {
        if (q.status(t).state !== "running") done.resolve();
      },
      ask: async (_, p) => {
        calls.push(p.work);
        const alt = !!p.work.draft;
        return [
          {
            name: alt ? "复核" : "初稿",
            items: [
              spot(0, alt ? "12:00" : "09:00", "山城美术馆"),
              spot(1, alt ? "09:00" : "12:00", "江岸公园"),
            ].map((x) => ({ ...x, id: x.id + (alt ? "b" : "a") })),
          },
        ];
      },
    });
    q.start(t, { depth: "深度" });
    await done.promise;
    const j = q.status(t, true);
    assert.equal(j.state, "ready", j.message);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].sourceReview[0].datedHours[0].ref, 1);
    assert.equal(j.plans.length, 3);
    assert.equal(j.plans[0].name, "逐日优选");
    assert.equal(t.plans.length, 0);
    q.share(t, j.id, [0]);
    assert.deepEqual(
      t.plans[0].items.map((x) => x.time),
      ["12:00", "12:00"],
    );
    assert.equal(t.items.length, 0);
  },
);
test("逐日优选 · 合并两稿后必须重新通过全程检查，保留两个原稿", () => {
  const t = team(),
    a = {
      name: "初稿",
      items: [spot(0, "09:00", "公园"), spot(1, "12:00", "江滩")],
    },
    b = {
      name: "复核",
      items: [spot(0, "12:00", "广场"), spot(1, "09:00", "美术馆")],
    };
  const improved = blendedPlan(t, a, b);
  assert.deepEqual(
    improved.items.map((i) => i.time),
    ["12:00", "12:00"],
  );
  assert.equal(a.items[0].time, "09:00");
  assert.equal(blendedPlan(t, a, b, [], { from: 1, to: 1 }), undefined);
  for (const extra of [
    { groups: [{ d: 0 }] },
    { criteria: { brunch: true, must: "公园" } },
    { items: [{ ...a.items[0], done: true }] },
    { reservations: [{ d: 0, stopTitle: "公园" }] },
  ])
    assert.equal(blendedPlan({ ...t, ...extra }, a, b), undefined);
  assert.equal(
    blendedPlan(t, a, b, [{ text: "公园", id: 1, platform: "官网" }]),
    undefined,
  );
  b.items[0].title = "江滩";
  assert.equal(blendedPlan(t, a, b), undefined);
});
test("同一首站合并集合报到，变更集合后旧状态失效", () => {
  const t = team(),
    now = Date.parse("2099-01-08T07:00Z");
  t.meet = "山城广场";
  t.items = [spot(0, "16:00", t.meet)];
  const key = stopParty(t, now).key;
  updateParty(t, "a", { stopKey: key, previous: 0, state: "已到站" }, now);
  assert.equal(rolls(t, 0).a.state, "已到达");
  updateParty(t, "a", { stopKey: key, previous: now, state: "撤回" }, now + 1);
  assert.equal(rolls(t, 0).a, undefined);
  updateParty(t, "a", { stopKey: key, previous: 0, state: "等我" }, now + 2);
  assert.equal(rolls(t, 0, now + 3).a.state, "可能迟到");
  assert.equal(rolls(t, 0, now + 7200002).a, undefined);
  t.meet = "广场西口";
  assert.equal(stopParty(t, now + 3).waiting, 0);
  assert.deepEqual(rolls(t, 0), {});
});
test("途中报到 · 仅保留当前目的地两小时内本人提交的状态，同伴互不覆盖", () => {
  const t = team(),
    now = Date.parse("2099-01-08T07:00Z");
  t.items = [spot(0, "16:00", "江边")];
  const status = { state: "等我", stopKey: stopParty(t, now).key, previous: 0 };
  updateParty(t, "a", status, now);
  updateParty(t, "b", { ...status, state: "已到站" }, now + 1);
  assert.equal(stopParty(t, now + 1).waiting, 1);
  assert.equal(stopParty(t, now + 1).arrived, 1);
  assert.throws(() => updateParty(t, "a", status, now + 2), /已更新/);
  assert.equal(stopParty(t, now + 7200000).waiting, 0);
  t.items[0].time = "16:30";
  assert.equal(stopParty(t, now + 2000).arrived, 0);
  assert.throws(() => updateParty(t, "b", status, now + 2000), /下一站已变/);
});
