import test from "node:test";
import assert from "node:assert/strict";
import { sample, routes } from "./public/core.js";
import { plan, detours, leg, legKey, fare } from "./public/legs.js";
import { baggage, applyBag } from "./public/bags.js";
import { makeWatch, parseQuote } from "./prices.js";
import { parseAmap } from "./routes.js";
import { wavData } from "./public/video.js";
function demo() {
  const t = sample();
  t.items = routes(t)[0].items.map((x, i) => ({ ...x, id: "p" + i }));
  return t;
}
const form = {
  d: 0,
  hotel: "p1",
  hotelName: "步行街酒店",
  checkin: "14:00",
  deadline: "21:00",
  early: "已确认能寄存",
  meetMinutes: 15,
};
test("实测路网、分车、排期冲突、绕行与改点缓存", () => {
  let t = demo(),
    [a, b] = t.items;
  let l = leg(t, a, b);
  assert.equal(l.options.length, 3);
  assert.equal(l.options.find((x) => x.mode === "taxi").meters, 10950);
  assert.ok(l.options[0].steps.length);
  assert.equal(l.choice.mode, "transit");
  assert.ok(detours(t, 0, "walk").length >= 2);
  t.size = 9;
  t.legs = { [l.key]: { mode: "taxi" } };
  b.time = "11:55";
  const v = plan(t, 0).legs[0];
  assert.equal(v.choice.count, 3);
  assert.equal(v.choice.total, 77.7);
  assert.ok(v.late > 0);
  assert.equal(fare(2500, 1380), 11);
  assert.equal(fare(2500, 700), 10);
  b.loc = [10, 20];
  assert.notEqual(legKey(t, a, b), l.key);
  assert.equal(leg(t, a, b).options.length, 0);
});
test("酒店有条件寄存、待确认、超预算、过期和取件截止", () => {
  let t = demo();
  const early = baggage(t, form);
  assert.equal(early.use, "前台寄存");
  assert.ok(early.getAt + 10 > early.deadline);
  assert.throws(() => applyBag(t, form, "station", (x) => x));
  assert.ok(baggage(t, { ...form, early: "尚未确认" }).late > 0);
  assert.ok(baggage(t, { ...form, manualPrice: 300, manualTarget: 250 }).above);
  t.watches = [
    {
      id: "w",
      hotel: true,
      date: t.start,
      hours: 6,
      target: 400,
      history: [
        { name: "酒店", price: 280, at: Date.now(), loc: [29.56, 106.573] },
      ],
    },
  ];
  assert.ok(baggage(t, { ...form, hotel: "w", reviewed: 1 }).uncertain);
  applyBag(t, form, "hotel", (x) => ({ ...x, id: x.title }));
  const v = plan(t, 0);
  assert.equal(v.items.length, 7);
  assert.ok(v.items.at(-1).note.includes("领取"));
  assert.equal(v.legs.filter((l) => l.late).length, 0);
});
test("超过入住时间直接入住，早于取件截止可加回站方案", () => {
  let t = demo();
  assert.equal(
    baggage(t, { ...form, checkin: "11:20", early: "尚未确认" }).use,
    "办理入住",
  );
  applyBag(t, { ...form, deadline: "23:30" }, "station", (x) => ({
    ...x,
    id: x.title,
  }));
  assert.ok(plan(t, 0).items.at(-2).title.includes("取件"));
});
test("高德公交解析保留步行、上下车和票价，空价不当免费", () => {
  let x = parseAmap(
    {
      transits: [
        {
          distance: "9000",
          duration: "2222",
          cost: "4",
          segments: [
            {
              walking: { steps: [{ instruction: "进站" }] },
              bus: {
                buslines: [
                  {
                    name: "10号线",
                    departure_stop: { name: "北广场" },
                    arrival_stop: { name: "曾家岩" },
                    polyline: "106.55,29.5;106.57,29.6",
                  },
                ],
              },
            },
          ],
        },
      ],
    },
    "transit",
  );
  assert.equal(x.minutes, 38);
  assert.equal(x.price, 4);
  assert.match(x.steps[1], /曾家岩/);
  assert.equal(x.path.length, 2);
  assert.equal(parseAmap({ paths: [{ duration: 120 }] }, "taxi").price, null);
});
test("查价拒绝不同入住条件和误匹配航班号，城市覆盖的机场允许中转", () => {
  const hotel = {
    hotel: true,
    date: "2027-05-01",
    end: "2027-05-03",
    adults: 2,
    currency: "CNY",
  };
  for (const params of [
    { check_in_date: hotel.end },
    { check_out_date: hotel.date },
    { currency: "USD" },
    { adults: 1 },
    { children: 1 },
  ])
    assert.throws(
      () =>
        parseQuote(hotel, {
          search_parameters: params,
          properties: [{ name: "江景", total_rate: { extracted_lowest: 150 } }],
        }),
      /不一致/,
    );
  const w = { date: hotel.date, from: "SHA", to: "BJS", match: "CA123" };
  const flights = (number, from = "PVG", to = "PKX", time = w.date) => [
    {
      flight_number: number,
      departure_airport: { id: from, time: time + " 10:25" },
      arrival_airport: { id: "CKG" },
    },
    {
      flight_number: "CA 78",
      departure_airport: { id: "CKG" },
      arrival_airport: { id: to },
    },
  ];
  const result = {
    best_flights: [
      flights("CA 1234"),
      flights("CA123", "YVR"),
      flights("CA123", "PVG", "CKG"),
      flights("CA123", "PVG", "PEK", hotel.end),
      flights("CA 123"),
    ].map((flights, i) => ({ price: 10 + i, flights })),
  };
  assert.equal(parseQuote(w, result).price, 14);
  assert.throws(
    () => parseQuote(w, { ...result, search_parameters: { type: 1 } }),
    /不一致/,
  );
});

test("酒店按总价筛选，机票按指定航班筛选，不接受错误日期或仅每晚房价", () => {
  let w = makeWatch({
    kind: "酒店",
    query: "重庆",
    match: "江景",
    dateIn: "2027-05-01",
    dateOut: "2027-05-03",
    adults: 2,
    hours: 6,
    target: 500,
  });
  const h = { name: "江景", rate_per_night: { extracted_lowest: 220 } };
  assert.throws(() => parseQuote(w, { properties: [h] }));
  assert.equal(
    parseQuote(w, {
      properties: [{ ...h, total_rate: { extracted_lowest: 440 } }],
    }).price,
    440,
  );
  assert.throws(() =>
    makeWatch({
      kind: "酒店",
      dateIn: "2027-05-03",
      dateOut: "2027-05-01",
      query: "重庆",
      adults: 1,
      target: 300,
      hours: 3,
    }),
  );
  assert.equal(
    parseQuote(
      { match: "CA" },
      {
        best_flights: [{ price: 120, flights: [{ flight_number: "HU 12" }] }],
        other_flights: [{ price: 800, flights: [{ flight_number: "CA 2" }] }],
      },
    ).price,
    800,
  );
});
test("浏览器音频编码为 16k 单声道 PCM", () => {
  const buf = Buffer.from(wavData(new Float32Array(16000)), "base64");
  assert.equal(buf.readUInt32LE(24), 16000);
  assert.equal(buf.readUInt16LE(22), 1);
  assert.equal(buf.length, 32044);
});
import { attachPrices } from "./prices.js";
test("报价服务出错保留成功记录，暂停不轮询，跌破目标触发提醒", async (ctx) => {
  let price = 530,
    calls = 0;
  const w = makeWatch({
    kind: "酒店",
    query: "样例",
    dateIn: "2099-01-01",
    dateOut: "2099-01-03",
    adults: 2,
    hours: 6,
    target: 500,
  });
  const t = { priceKey: "test", currency: "CNY", watches: [w] };
  ctx.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    assert.equal(new URL(url).searchParams.get("check_out_date"), "2099-01-03");
    return price
      ? Response.json({
          properties: [
            { name: "样例", total_rate: { extracted_lowest: price } },
          ],
        })
      : new Response("", { status: 429 });
  });
  const run = attachPrices(
    { prepare: () => ({ all: () => [] }) },
    () => t,
    () => {},
  );
  await run("trip", w.id);
  await run("trip", w.id);
  assert.equal(calls, 1);
  assert.ok(!w.alert);
  price = 400;
  await run("trip", w.id, true);
  assert.equal(w.alert.price, 400);
  price = null;
  await run("trip", w.id, true);
  assert.equal(w.history.length, 2);
  assert.equal(w.history[0].price, 400);
  assert.ok(w.error);
  w.next = 0;
  w.active = false;
  await run("trip", w.id);
  assert.equal(calls, 3);
});
