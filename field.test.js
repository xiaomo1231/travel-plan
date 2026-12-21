import test from "node:test";
import assert from "node:assert/strict";
import {
  tripClock,
  meetFor,
  rolls,
  bookingWarnings,
  nearby,
  commitment,
  onDay,
} from "./public/field.js";
import { tripAction } from "./trip-actions.js";

function fixture() {
  let seq = 0;
  const t = {
    code: "sample",
    city: "测试城市",
    size: 2,
    start: "2030-01-01",
    end: "2030-01-03",
    meet: "北站",
    monitor: { zone: "Asia/Shanghai" },
    members: [{ id: "one" }, { id: "two" }],
    bills: [
      { cents: 1790, spentOn: "2030-01-02" },
      { cents: 300, spentOn: "2030-01-01" },
    ],
    items: [
      { id: "train", d: 0, title: "北站", time: "11:00" },
      { id: "first", d: 1, title: "酒店", time: "12:00", loc: [29.5, 106.4] },
      { id: "last", d: 1, title: "公园", time: "15:00", loc: [29.6, 106.5] },
    ],
    tasks: [],
    groups: [],
    profiles: {},
    me: "one",
  };
  const uid = () => String(++seq);
  function run(action, p, who = "one") {
    return tripAction(t, who, action, p, {
      uid,
      cap: who === "one",
      required: (v) => {
        assert.ok(v);
        return v;
      },
      check: (v, reason) => {
        if (!v) throw Error(reason || "invalid");
      },
      backup() {},
      item: (x) => ({ ...x, id: uid() }),
    });
  }
  return { t, run };
}
test("旅行日期按目的地时区切换，手机的账单统计取所选日", () => {
  const { t } = fixture();
  const when = Date.parse("2030-01-01T16:25:00Z");
  assert.equal(tripClock(t, when).index, 1);
  const x = onDay(t, 1, when);
  assert.equal(x.next.id, "first");
  assert.equal(x.spent, 1790);
  assert.equal(x.gap, 695);
  t.monitor.zone = "America/Vancouver";
  assert.equal(tripClock(t, when).index, 0);
  assert.equal(onDay(t, 1, when).gap, null);
});
test("每天的集合独立，地点或时间变动后旧报到失效", () => {
  const { t, run } = fixture();
  assert.equal(meetFor(t, 0).confirmed, true);
  assert.equal(meetFor(t, 1).confirmed, false);
  const meeting = { d: 1, place: "酒店大堂", time: "12:15" };
  assert.throws(() => run("meeting", meeting, "two"));
  run("meeting", meeting);
  const p = { d: 1, state: "已到达", meetKey: meetFor(t, 1).key };
  run("roll", p, "two");
  run("roll", { d: 0, state: "已出发" }, "two");
  assert.equal(rolls(t, 1).two.state, "已到达");
  run("meeting", { ...meeting, time: "12:30" });
  assert.throws(() => run("roll", p, "two"));
  assert.equal(rolls(t, 1).two, undefined);
  assert.equal(rolls(t, 0).two.state, "已出发");
  assert.equal(t.meet, "北站");
});
test("随身夹在改道时提示提前量与缺站风险，队员不能更改全队预约", () => {
  const { t, run } = fixture();
  const p = {
    d: 1,
    kind: "门票",
    time: "15:30",
    buffer: 20,
    stop: "last",
    title: "展览",
    place: "南门",
  };
  assert.throws(() => run("reservation", p, "two"));
  assert.throws(() => run("reservation", { ...p, buffer: 20, time: "00:15" }));
  run("reservation", p);
  const r = t.reservations[0];
  assert.equal(commitment(t, r).by, "15:10");
  assert.match(bookingWarnings(t, 1, [t.items[1]])[0], /移除/);
  assert.match(
    bookingWarnings(t, 1, [{ ...t.items[2], time: "15:20" }])[0],
    /赶不上/,
  );
  assert.throws(() => run("finishBooking", r, "two"));
  run("finishBooking", r);
  assert.deepEqual(bookingWarnings(t, 1, []), []);
});
test("按当天站点算直线距离，批量打卡不跨日", () => {
  const { t, run } = fixture();
  assert.equal(nearby(t, 1, [29.6, 106.5])[0].x.id, "last");
  assert.throws(() => run("catchUp", { d: 1, ids: ["train", "first"] }));
  assert.ok(!t.items[1].done);
  run("catchUp", { d: 1, ids: ["first"] });
  assert.equal(onDay(t, 1).next.id, "last");
  assert.ok(!t.items[0].done);
});
test("切到晚出发备选，唯一同名地点继续关联车票，原计划留下", () => {
  const { t, run } = fixture();
  run("reservation", {
    d: 1,
    kind: "门票",
    time: "16:00",
    buffer: 15,
    stop: "last",
    title: "预约",
    place: "南门",
  });
  run("variant", {
    d: 1,
    title: "晚出发",
    stops: [{ ...t.items[2], time: "15:45" }],
  });
  run("useVariant", { id: t.variants[0].id });
  assert.equal(t.items.at(-1).id, "last");
  assert.equal(commitment(t, t.reservations[0]).risk, "");
  assert.equal(t.variants[0].items.length, 2);
});
