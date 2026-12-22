import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { planningQueue, targeted } from "./planning.js";
import { mealCandidate, mealWindows, compareMeal } from "./meal-trial.js";
import { legKey } from "./public/legs.js";
import { listTarget, searchPage } from "./discovery.js";
import { sourceLink, pageIdentity, samePage } from "./browser.js";

test("同平台跳转或重读不能换成别家酒店、另一篇笔记或不同分集", () => {
  const same = (a, b, k = "price") =>
    samePage(
      pageIdentity(sourceLink("https://" + a, k)),
      pageIdentity(sourceLink("https://" + b, k)),
    );
  assert.ok(
    same(
      "hotels.ctrip.com/hotels/123.html",
      "hotels.ctrip.com/hotels/detail?hotelId=123",
    ),
  );
  assert.ok(
    !same(
      "hotels.ctrip.com/hotels/123.html",
      "hotels.ctrip.com/hotels/132.html",
    ),
  );
  assert.ok(
    !same("hotel.meituan.com/hotel/123", "i.meituan.com/awp/h5/hotel/poi/145"),
  );
  assert.ok(!same("www.dianping.com/shop/123", "m.dianping.com/shop/321"));
  assert.ok(
    !same(
      "www.bilibili.com/video/BV123?p=2",
      "www.bilibili.com/video/BV123",
      "guide",
    ),
  );
  assert.ok(same("v.douyin.com/abc", "www.douyin.com/video/123", "guide"));
  assert.ok(
    !same("www.douyin.com/video/123", "www.douyin.com/video/124", "guide"),
  );
  assert.ok(!same("live.douyin.com/123", "live.douyin.com/124", "deal"));
  assert.ok(
    !same(
      "www.xiaohongshu.com/explore/1234567812345678",
      "www.xiaohongshu.com/discovery/item/1234567812345679",
      "guide",
    ),
  );
});

test("公开列表只保留允许的条件，分集不能被推荐的下一作品替代", () => {
  const x = listTarget(
    "酒店",
    "https://hotels.ctrip.com/hotels/list?city=4&CheckIn=2099-09-04&token=secret&from=xxx#any",
    "重庆",
  );
  assert.equal(
    x.url,
    "https://hotels.ctrip.com/hotels/list?city=4&CheckIn=2099-09-04",
  );
  const y = listTarget(
    "攻略",
    "https://www.bilibili.com/video/BV1ThXHY2EpQ/?p=3&session=private",
    "重庆",
  );
  assert.equal(searchPage(y, y.url), true);
  assert.equal(
    searchPage(y, "https://www.bilibili.com/video/BV1tM4y1h7Zg/"),
    false,
  );
  for (const link of [
    "https://user@hotels.ctrip.com/hotels/list",
    "https://www.dianping.com/search/order",
    "https://i.meituan.com.evil.org/hotel/list",
    "https://www.bilibili.com/video/BV123/",
    "https://i.meituan.com/hotel/list/%2Faccount",
  ])
    assert.throws(() => listTarget("酒店", link, "重庆"));
});

const point = (id, title, time, loc, category = "游玩") => ({
  id,
  title,
  category,
  d: 0,
  loc,
  time,
  stay: 40,
  cost: 60,
});
const a = point("a", "山城公园", "10:00", [29.54, 106.51]),
  b = point("b", "城东博物馆", "15:00", [29.55, 106.53]),
  meal = point("m", "城北火锅", "12:30", [29.6, 106.6], "用餐");
const restaurant = {
  title: "山城面馆",
  address: "江边路一号",
  loc: [29.541, 106.512],
  week: "10:00-20:00",
  rating: 4.6,
  cost: 30,
};
const team = () => ({
  code: "food",
  key: "secret",
  model: "test",
  amapKey: "private",
  start: "2099-02-01",
  end: "2099-02-01",
  city: "重庆",
  currency: "CNY",
  size: 2,
  members: [{ id: "a" }, { id: "b" }],
  items: [a, meal, b],
  plans: [],
  notes: [],
  profiles: {},
  criteria: { foodScore: 4.3 },
  sources: [],
  legs: {},
  bills: [],
});
const ride = (minutes, price) => ({
  data: {
    transit: {
      minutes,
      meters: 1000,
      price,
      source: "fixture",
      currency: "CNY",
    },
  },
  checked: new Date().toISOString(),
});
function slots(t) {
  return mealWindows(t, [a, meal, b], targeted(t, [a, meal, b], [], 8));
}
test("顺路餐厅 · 必去、预约、临时分组、隐私地点和换城不自动替换", () => {
  const t = team();
  assert.equal(slots(t).length, 1);
  assert.equal(slots({ ...t, criteria: { must: meal.title } }).length, 0);
  assert.equal(slots({ ...t, groups: [{ d: 0 }] }).length, 0);
  assert.equal(
    slots({
      ...t,
      reservations: [{ d: 0, date: t.start, stopTitle: meal.title }],
    }).length,
    0,
  );
  assert.equal(slots({ ...t, items: [] }).length, 0);
  const slot = slots(t)[0];
  assert.equal(
    mealCandidate(
      t,
      slot,
      [
        { ...restaurant, rating: 3.9 },
        { ...restaurant, title: "另一家", rating: null },
      ],
      new Set(),
    ),
    undefined,
  );
  assert.equal(
    mealCandidate(t, slot, [restaurant, restaurant], new Set()),
    undefined,
  );
  assert.equal(
    mealCandidate(
      { ...t, criteria: { avoid: "面馆" } },
      slot,
      [restaurant],
      new Set(),
    ),
    undefined,
  );
  assert.equal(
    mealCandidate(t, slot, [restaurant], new Set([restaurant.title])),
    undefined,
  );
});
test("顺路餐厅 · 比较前后两段，缺价不算免费，过晚和绕远的备选不提供", () => {
  const t = team(),
    slot = slots(t)[0];
  t.legs[legKey(t, a, meal)] = ride(25, 4);
  t.legs[legKey(t, meal, b)] = ride(30, 5);
  const compare = (x, y) => compareMeal(t, slot, restaurant, [x, y]);
  assert.equal(compare(ride(10, 3), ride(15, 4)).groupDeltaCNY, -64);
  assert.equal(compare(ride(10), ride(15, 4)).groupDeltaCNY, null);
  assert.equal(compare(ride(25, 5), ride(31, 2)), undefined);
  assert.equal(compare(ride(150, 5), ride(24, 4)), undefined);
  assert.equal(compare(ride(5, 2), null), undefined);
  t.rhythm = { priority: "尽量少花钱" };
  assert.equal(compare(ride(8), ride(13, 2)), undefined);
});
test(
  "深度复核 · 仅显式启用后找餐厅，复用路段且不把坐标和凭据发给模型",
  { timeout: 5000 },
  async (ctx) => {
    for (const opt of [true, false]) {
      const t = team(),
        db = new DatabaseSync(":memory:");
      ctx.after(() => db.close());
      const done = Promise.withResolvers(),
        calls = [],
        places = [],
        lookups = [];
      const q = planningQueue({
        db,
        read: () => t,
        notify: () => {
          if (q.status(t).state !== "running") done.resolve();
        },
        around: async (_, loc, k, r) => {
          places.push([loc, k, r]);
          return [restaurant];
        },
        lookup: async (_, a, b) => {
          lookups.push(a.title + b.title);
          return [a, b].some((x) => x.title === restaurant.title)
            ? ride(10, 3)
            : ride(25, 4);
        },
        ask: async (_, p) => {
          calls.push(p.work);
          return [
            {
              name: "复核",
              items: [a, meal, b].map((x) => ({
                ...x,
                ...(x === meal && p.work.nearbyMeals?.length
                  ? { title: restaurant.title, loc: undefined }
                  : {}),
                id: x.id + calls.length,
              })),
            },
          ];
        },
      });
      q.start(t, { depth: "深度", checkRoutes: true, mealCheck: opt });
      await done.promise;
      const draft = q.status(t, true);
      assert.equal(draft.state, "ready", draft.message);
      assert.equal(calls.length, 2);
      assert.equal(places.length, opt ? 1 : 0);
      assert.equal(lookups.length, opt ? 4 : 2);
      if (opt) {
        assert.equal(calls[1].nearbyMeals[0].saved, 30);
        assert.doesNotMatch(
          JSON.stringify(calls[1].nearbyMeals),
          /106\.512|private/,
        );
        assert.deepEqual(draft.mealIdeas, calls[1].nearbyMeals);
        assert.deepEqual(
          draft.plans
            .flatMap((p) => p.items)
            .find((x) => x.title === restaurant.title).loc,
          restaurant.loc,
        );
      } else assert.equal(calls[1].nearbyMeals, undefined);
    }
  },
);
