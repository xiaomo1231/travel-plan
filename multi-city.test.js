import { accessTime } from "./public/field.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { manageStay } from "./stays.js";
import { nightSheet, routeCity, groupBase, billKey } from "./public/nights.js";
import { activeStay, stayEdges, priceStay } from "./public/stay.js";
import { assignSky, forecastFor, weatherWindows } from "./public/weather.js";
import { shareAnswers } from "./public/brief.js";
import { queuePages, attachPrices, filterPage } from "./prices.js";
import { quoteState, lodgingInputs } from "./public/quotes.js";
import { tripAction } from "./trip-actions.js";
import { makeBridge } from "./bridge.js";
import { createMonitor } from "./monitor.js";

function trip() {
  const t = {
    code: "hotel-demo",
    city: "成都",
    start: "2099-03-11",
    end: "2099-03-14",
    size: 3,
    currency: "CNY",
    title: "小队",
    members: ["a", "b", "c"].map((id) => ({ id, name: id })),
    items: [],
    bills: [],
    lodging: [],
  };
  for (let d = 0; d < 4; d++) {
    t.items.push(
      { id: "am" + d, title: "车站", d, time: "10:00", loc: [30, 104] },
      { id: "pm" + d, title: "街区", time: "19:00", d, loc: [29, 106] },
    );
  }
  for (const id of ["old", "new", "other"])
    t.lodging.push({
      id,
      title: id,
      base: { name: "门口", loc: [30, 105] },
      night: 200,
      rooms: 2,
      pending: true,
    });
  return t;
}
function block(t, id, from, until, opts = {}) {
  manageStay(t, {
    action: "stayBlock",
    id,
    from,
    until,
    city: "重庆",
    all: true,
    capacity: 2,
    units: 2,
    ...opts,
  });
}
test("跨城日从原住处出发，两个小组分别入住。并行时间取较长的一组，车费累加", () => {
  const t = trip();
  block(t, "old", t.start, "2099-03-12", { city: "成都" });
  block(t, "new", "2099-03-12", t.end, {
    all: false,
    people: ["a", "b"],
    units: 1,
  });
  block(t, "other", "2099-03-12", t.end, {
    all: false,
    people: ["c"],
    units: 1,
  });
  assert.deepEqual(
    nightSheet(t).map((x) => x.covered),
    [3, 3, 3],
  );
  assert.equal(groupBase(t, 0).id, "old");
  assert.equal(groupBase(t, 1), undefined);
  assert.equal(routeCity(t, 1), "");
  assert.equal(routeCity(t, 2), "重庆");
  t.stayRoutes = {};
  for (const [i, row] of t.lodging.entries()) {
    const [e] = stayEdges(t, row, 1);
    t.stayRoutes[row.id] = {
      [e.id]: {
        key: e.key,
        data: {
          transit: {
            minutes: 15 + i * 5,
            currency: "CNY",
            price: 3,
            transfers: 0,
            steps: [],
          },
        },
      },
    };
  }
  const v = activeStay(t, 1);
  assert.equal(v.out.owner, "old");
  assert.equal(v.backs.length, 2);
  assert.equal(v.minutes, 40);
  assert.equal(v.cents, 1800);
  assert.equal(activeStay(t, 1, "c").back.owner, "other");
  assert.equal(activeStay(t, 1, "a").back.owner, "new");
  assert.equal(priceStay(t, t.lodging[1]).roomCents, 40000);
  assert.match(v.change, /成都.*重庆/);
});
test("入住名单不能重叠、超出床位或超出旅行日期，取消安排恢复原报价", () => {
  const t = trip();
  const one = { all: false, people: ["a"], units: 1 };
  block(t, "old", t.start, t.end, one);
  assert.throws(() => block(t, "new", t.start, t.end, one), /已有住处/);
  assert.throws(
    () => block(t, "new", t.start, t.end, { units: 1, capacity: 2 }),
    /容纳/,
  );
  assert.throws(
    () =>
      block(t, "new", t.start, t.end, {
        all: false,
        people: ["b", "c"],
        extra: 1,
      }),
    /超过/,
  );
  assert.throws(() => block(t, "new", t.start, "2099-03-15"), /日期/);
  assert.equal(nightSheet(t)[0].covered, 1);
  manageStay(t, { action: "stayUnplan", id: "old" });
  assert.equal(t.lodging[0].rooms, 2);
  assert.equal(nightSheet(t)[0].covered, 0);
});
test("住宿金额要由人确认，分组变更拦住旧表单，重复账单只收一笔", () => {
  const t = trip();
  block(t, "old", t.start, t.end);
  const p = {
    stayBill: "old",
    stayKey: billKey(t.lodging[0]),
    payer: "a",
    who: ["a", "b"],
    amount: "999.99",
    title: "住宿",
  };
  const submit = () =>
    tripAction(t, "a", "bill", p, {
      uid: () => "entry",
      check: (ok, msg) => {
        if (!ok) throw Error(msg);
      },
    });
  block(t, "old", t.start, t.end, { all: false, people: ["a", "b"] });
  assert.throws(submit, /分组已变/);
  p.stayKey = billKey(t.lodging[0]);
  submit();
  assert.equal(t.bills[0].cents, 99999);
  assert.throws(submit, /入账/);
});
test("按日期切换预报，缺数据不能退回另一个城市", () => {
  const t = trip(),
    now = Date.now();
  const city = (name, p) => ({
    city: name,
    date: now,
    hourly: { [t.start]: Array(24).fill(p) },
  });
  t.weather = city("成都", 80);
  assignSky(t, [t.start], city("重庆", 0));
  assert.equal(weatherWindows(t, 0, now).affected.length, 0);
  assert.equal(forecastFor(t, t.end).city, "成都");
  t.skies[0].report.error = true;
  assert.equal(weatherWindows(t, 0, now).valid, false);
  assignSky(t, [t.start], null);
  assert.equal(weatherWindows(t, 0, now).affected.length, 2);
});
test("网页批量监控全有或全无，链接净化，降价线索不当实价，部分日期可单独核价", async () => {
  const t = trip();
  const p = {
    kind: "酒店",
    query: "山城酒店",
    match: "双床房",
    adults: 2,
    hours: 3,
    target: 300,
    dateIn: t.start,
    dateOut: "2099-03-12",
    links:
      "12345\nhttps://hotel.meituan.com/hotel/678?checkin=2099-03-11&tag=private",
  };
  assert.throws(() => queuePages(t, { ...p, links: "12345\n12345" }), /已经/);
  assert.equal(t.pageSources, undefined);
  queuePages(t, p);
  const [w, mt] = t.watches;
  assert.ok(!t.pageSources[mt.id].includes("private"));
  assert.throws(
    () =>
      filterPage(mt, {
        productLink: "https://hotel.meituan.com/hotel/678?checkInDate=20990313",
        offers: [],
      }),
    /日期/,
  );
  let price = 320;
  const run = attachPrices(
    { prepare: () => ({ all: () => [] }) },
    () => t,
    () => {},
    async () => ({
      offers: [
        {
          hotel: p.query,
          name: p.match,
          label: "房型起价",
          price,
          currency: "CNY",
          snippet: "山城酒店 双床房 ￥" + price,
        },
      ],
    }),
  );
  await run(t.code, w.id, true);
  price = 220;
  await run(t.code, w.id, true);
  assert.equal(w.lead.price, 220);
  assert.match(w.change.note, /320.*220/);
  assert.equal(w.notice, false);
  assert.equal(quoteState(w), "待人工核实");
  w.history = [{ at: Date.now(), price: 300, name: p.query }];
  delete w.candidates;
  Object.assign(t.lodging[0], {
    product: p.query,
    watch: w.id,
    range: { from: w.date, until: w.end },
  });
  assert.equal(lodgingInputs(t)[0].night, 300);
  w.end = t.end;
  assert.ok(lodgingInputs(t)[0].stale);
});
test("私聊码限旅行、限一次，群不认领，撤销后丢失个人权限。失败消息须明确重发", (ctx) => {
  const t = trip(),
    db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  const monitor = createMonitor(db, () => t);
  const old = process.env.TRIP_GATEWAY_KEY;
  const key = "local-only-for-testing-123456789";
  process.env.TRIP_GATEWAY_KEY = key;
  const bridge = makeBridge(
    db,
    () => t,
    () => {},
    monitor,
  );
  if (old == null) delete process.env.TRIP_GATEWAY_KEY;
  else process.env.TRIP_GATEWAY_KEY = old;
  const send = (q, data = {}) =>
    bridge.message("Bearer " + key, {
      room: "a".repeat(64),
      kind: "微信私聊",
      channel: "openclaw-weixin",
      push: true,
      canSubscribe: true,
      q,
      ...data,
    });
  const pin = (q) => q.match(/[A-F0-9]{12}/)[0];
  bridge.bind(t, { pin: pin(send("绑定")), label: "本人" });
  const id = bridge.list(t.code)[0].id;
  const group = { room: "b".repeat(64), kind: "QQ群", channel: "qqbot" };
  bridge.bind(t, { pin: pin(send("绑定", group)), label: "小队" });
  assert.match(send("认领", group), /私聊/);
  const p = { action: "chatConnect", pin: pin(send("认领")) };
  assert.throws(() => bridge.personal({ ...t, code: "elsewhere" }, "a", p));
  assert.equal(bridge.personal(t, "a", p)[0].id, id);
  assert.throws(() => bridge.personal(t, "b", p));
  block(t, "old", t.start, t.end, { people: ["a"], all: false });
  assert.match(send("我的住宿 2"), /old/);
  t.reservations = [
    {
      d: 1,
      date: "2099-03-12",
      time: "10:30",
      buffer: 30,
      approach: 25,
      title: "私人票名",
      kind: "车票",
      note: "私人备注",
    },
  ];
  const leave = send("我的出发 2");
  assert.match(leave, /09:35 前出发/);
  assert.doesNotMatch(leave, /私人/);
  assert.match(send("我的出发 2", group), /请在已绑定的私聊/);
  assert.doesNotMatch(send("我的住宿 2", group), /old/);
  assert.match(send("解除认领"), /已解除/);
  assert.match(send("我的住宿 2"), /请先/);
  monitor.update(t, { id, journey: true });
  send("订阅");
  t.conditions = [
    {
      id: "am0",
      d: 0,
      title: "车站",
      state: "下雨",
      until: Date.now() + 3600000,
    },
  ];
  monitor.sync(t);
  const packet = send("", { op: "claim" });
  assert.ok(packet.claim);
  send("", { op: "ack", claim: packet.claim, ok: false });
  assert.equal(send("", { op: "claim" }).claim, undefined);
  const entry = monitor.inbox(t, "a", true).links.find((x) => x.id === id)
    .queue[0];
  assert.throws(() =>
    monitor.retry(t, { id, seq: entry.seq, content: "过期" }),
  );
  monitor.retry(t, { id, seq: entry.seq, content: entry.send });
  assert.ok(send("", { op: "claim" }).claim);
});
test("只读问答只从共享信息取上一段交通", () => {
  const r = {
    meet: "车站",
    items: [
      { title: "车站", ride: "地铁 25 分钟", done: true },
      { title: "街区", time: "11:00", ride: "步行 5 分钟" },
    ],
  };
  assert.match(shareAnswers(r)[2][1], /地铁 25 分钟/);
});
test("两组不同住处前往同一预约，个人随身夹按各自的通勤倒推", () => {
  const t = trip();
  block(t, "old", t.start, t.end, { all: false, people: ["a"], units: 1 });
  block(t, "new", t.start, t.end, { all: false, people: ["b", "c"], units: 1 });
  const r = {
    d: 1,
    date: "2099-03-12",
    time: "10:30",
    stop: "am1",
    stopTitle: "车站",
    buffer: 30,
    kind: "车票",
  };
  t.reservations = [r];
  t.stayRoutes = {};
  for (const row of t.lodging.slice(0, 2)) {
    const e = stayEdges(t, row, 1).find((x) => x.out);
    t.stayRoutes[row.id] = {
      [e.id]: {
        key: e.key,
        data: {
          transit: {
            minutes: row.id === "old" ? 12 : 40,
            currency: "CNY",
            price: 3,
            transfers: 0,
            steps: [],
          },
        },
      },
    };
  }
  const a = accessTime(t, r, "a"),
    b = accessTime(t, r, "b");
  assert.equal(a.travel, 12);
  assert.equal(b.travel, 40);
  assert.equal(a.leave - b.leave, 28);
  assert.equal(accessTime(t, r).leave, b.leave);
});
