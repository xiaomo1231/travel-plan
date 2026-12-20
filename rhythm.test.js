import test from "node:test";
import assert from "node:assert/strict";
import { sample, routes } from "./public/core.js";
import { plan, legKey } from "./public/legs.js";
import { bagResult } from "./public/bags.js";
import { rhythm, describe, rankLodging } from "./public/rhythm.js";
function trip() {
  const t = sample();
  t.items = routes(t)[0].items.map((x, i) => ({ ...x, id: "point" + i }));
  return t;
}
test("通勤上限联动推荐、到店时间与手动指定", () => {
  const t = trip();
  const [a, b] = t.items;
  assert.equal(plan(t, 0).minutes, 75);
  t.rhythm = rhythm({ daily: "70" });
  const v = plan(t, 0);
  assert.equal(v.minutes, 66);
  assert.equal(v.legs[0].saved, 9);
  assert.match(bagResult(t, a).title, /11:50/);
  t.legs = { [legKey(t, a, b)]: { mode: "transit" } };
  const locked = plan(t, 0);
  assert.equal(locked.legs[0].choice.mode, "transit");
  assert.match(locked.warnings.join(" "), /路上超出/);
  assert.match(bagResult(t, a).title, /11:59/);
});
test("零换乘、单段上限、额外休息与起止时间", () => {
  const t = trip();
  const free = plan(t, 0);
  t.rhythm = rhythm({
    changes: 0,
    single: 19,
    beginAt: "12:00",
    finishAt: "18:00",
    rest: 20,
  });
  assert.match(describe(t.rhythm), /换乘 0 次/);
  const adjusted = plan(t, 0);
  assert.equal(adjusted.legs[0].choice.mode, "taxi");
  assert.equal(adjusted.legs[1].choice.slack, free.legs[1].choice.slack - 20);
  for (const re of [/首站早于/, /结束晚于/, /单段上限/])
    assert.match(adjusted.warnings.join(" "), re);
  assert.throws(() => rhythm({ daily: 0 }));
  assert.throws(() => rhythm({ beginAt: "18:00", finishAt: "10:00" }));
  assert.throws(() => rhythm({ changes: 2.5 }));
  assert.deepEqual(rhythm({ daily: "", single: "", changes: "" }), {});
});
test("住宿排序优先符合往返上限，交通费和房费仍取真实合计", () => {
  const t = trip();
  t.lodging = [
    { title: "远", night: 180, minutes: 90, rooms: 2, commute: 10 },
    { title: "近", night: 250, minutes: 20, rooms: 2, commute: 1 },
  ];
  assert.equal(rankLodging(t)[0].title, "远");
  t.rhythm = { roundTrip: 40 };
  const offers = rankLodging(t);
  assert.equal(offers[0].title, "近");
  assert.equal(offers[0].total, 1516);
  assert.equal(offers[1].over, 50);
});
