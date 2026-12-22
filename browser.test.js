import { compareQuotes } from "./public/quotes.js";
import { listedStops } from "./public/imports.js";
import test from "node:test";
import assert from "node:assert/strict";
import { sourceLink, publicAddress } from "./browser.js";
import { offersFrom, guideFrom } from "./reader.js";
import { pageWatch, confirmPrice, filterPage, attachPrices } from "./prices.js";
import { sample, routes } from "./public/core.js";
import { bagResult, baggage, bagKey, verdict } from "./public/bags.js";

test("分享文案、短链接、平台与用途校验，归档不保留跟踪参数", () => {
  for (const [source, url] of [
    ["小红书", "http://xhslink.com/a/AbCdEF1"],
    ["B站", "https://b23.tv/ABc"],
    ["B站", "https://www.bilibili.com/zh-Hans/video/BV1ThXHY2EpQ/"],
    ["抖音", "https://v.douyin.com/abc-d/"],
    ["抖音", "https://www.douyin.com/video/123456"],
  ])
    assert.equal(
      sourceLink("好玩的地方 " + url + "，点开看看", "guide").source,
      source,
    );
  assert.equal(
    sourceLink("https://live.douyin.com/123", "deal").source,
    "抖音直播",
  );
  assert.equal(
    sourceLink(
      "https://hotels.ctrip.com/hotels/123.html?token=secret&checkin=2027-01-01#private",
      "price",
    ).safe,
    "https://hotels.ctrip.com/hotels/123.html?checkin=2027-01-01",
  );
  for (const url of [
    "https://127.0.0.1/",
    "https://i.meituan.com.evil.com/",
    "https://abc@hotels.ctrip.com/",
    "https://i.meituan.com:8888/",
    "https://m.ctrip.com/order/detail",
    "https://www.douyin.com/video/1",
  ]) {
    assert.throws(() => sourceLink(url, "price"));
  }
  for (const ip of [
    "127.0.0.1",
    "169.254.169.254",
    "192.168.0.1",
    "172.16.2.2",
    "10.0.0.1",
    "::1",
    "::ffff:127.0.0.1",
    "0.0.0.0",
    "100.64.1.1",
  ])
    assert.equal(publicAddress(ip), false);
  assert.equal(publicAddress("1.1.1.1"), true);
});
test("简介、章节、字幕和抽帧按实际读取范围标注", () => {
  assert.equal(guideFrom({ title: "没有正文" }).text, "");
  assert.equal(
    guideFrom({ title: "攻略", description: "地点", frames: [{}] }).scope,
    "正文与简介、画面",
  );
  assert.match(guideFrom({ captions: "10s 景区" }).text, /10s 景区/);
});
const trip = () => {
  const t = sample();
  t.items = routes(t)[0].items.map((x, i) => ({ ...x, id: "p" + i }));
  return t;
};
const hotel = {
  kind: "酒店",
  link: "https://hotels.ctrip.com/hotels/123.html?token=secret",
  query: "解放碑酒店",
  match: "双床房",
  target: 800,
  dateIn: "2027-03-01",
  dateOut: "2027-03-04",
  hours: 6,
  adults: 2,
  amount: 600,
  detail: "三晚含税",
  anchor: "p1",
  checkedPrice: true,
};
test("多档房价 · 早餐、免费取消与到店付需同一档明确支持，限制资格和不同房型分开比较", () => {
  const t = trip(),
    w = pageWatch(t, {
      ...hotel,
      breakfast: true,
      freeCancel: true,
      payAtHotel: true,
      observe: true,
    });
  const rate = (detail, price = 600) =>
    offersFrom("", "price", [
      {
        hotel: hotel.query,
        name: hotel.match,
        amount: "¥" + price,
        taxTotal: true,
        stay: "2027-03-01 至 2027-03-04 1间房 2成人",
        detail,
      },
    ])[0];
  const good = rate("双早 · 入住前一日可免费取消 · 到店付");
  const rejected = [
    rate("无早餐 · 免费取消 · 到店付", 340),
    rate("含早餐 · 不可免费取消 · 前台付", 500),
    rate("双早 · 免费取消 · 在线付", 400),
  ];
  assert.throws(() => filterPage(w, { offers: rejected }), /未明确满足/);
  const result = filterPage(w, { offers: [...rejected, good] });
  assert.equal(result.length, 1);
  assert.equal(result[0].eligible, true);
  const member = filterPage(w, {
    offers: [rate("新客 · 含早 · 免费取消 · 到店付")],
  })[0];
  assert.equal(member.eligible, false);
  assert.equal(member.projection, null);
  const now = Date.now(),
    h = { ...w, history: [{ price: 600, at: now, name: w.query }] };
  t.watches = [
    h,
    { ...h, platform: "美团" },
    { ...h, terms: [] },
    { ...h, match: "大床房" },
  ];
  assert.equal(compareQuotes(t, now).length, 3);
});
test("网页更新不得把每晚、券面或起价直接写入总价", () => {
  const t = trip();
  assert.throws(() => pageWatch(t, { ...hotel, checkedPrice: false }));
  const w = pageWatch(t, hotel);
  assert.equal(w.history[0].price, 600);
  assert.equal(w.history[0].loc[0], 29.5602);
  assert.ok(!JSON.stringify(t.pageSources).includes("secret"));
  const offers = offersFrom(
    "解放碑酒店\n双床房\n每晚￥180起\n满减券 20元",
    "price",
  );
  assert.deepEqual(
    offers.map((x) => x.label),
    ["起价或单价", "优惠或原价"],
  );
  assert.equal(filterPage(w, { offers }).length, 1);
  assert.throws(() => filterPage(w, { reason: "需要登录" }));
  assert.equal(w.history.length, 1);
  confirmPrice(t, w, { ...hotel, amount: 540 });
  assert.deepEqual(
    w.history.map((x) => x.price),
    [540, 600],
  );
  assert.equal(offersFrom("礼物\n￥5\n点赞", "deal").length, 0);
  const deal = pageWatch(t, {
    ...hotel,
    kind: "优惠",
    link: "https://live.douyin.com/123",
  });
  assert.equal(deal.coupon.amount, 600);
  assert.equal(deal.history.length, 0);
  assert.throws(() => confirmPrice(t, deal, hotel));
});
test("机票页面按航班号匹配，保留人工核对的总价", () => {
  const t = trip(),
    w = pageWatch(t, {
      ...hotel,
      kind: "机票",
      from: "PVG",
      to: "CKG",
      match: "MU1234",
      link: "https://flights.ctrip.com/online/list/oneway-sha-ckg",
    });
  assert.equal(w.hotel, false);
  const offers = offersFrom("航班 MU1234\n经济舱\n¥\n1,200", "price");
  assert.equal(filterPage(w, { offers })[0].price, 1200);
  assert.throws(() => filterPage({ ...w, match: "MU8765" }, { offers }));
});
test("首站建议与实际交通一致，模型不能选择冲突路线，时刻变化后重新计算", () => {
  const t = trip(),
    first = t.items[0];
  assert.match(bagResult(t, first).title, /先去.*酒店寄存.*11:59/);
  const input = {
    d: 0,
    hotel: "p1",
    early: "已确认能寄存",
    checkin: "14:00",
    deadline: "21:00",
    meetMinutes: 15,
  };
  const v = baggage(t, input);
  assert.match(verdict(v, "station").title, /酒店/);
  t.bagAdvice = {
    0: { first: first.id, input, key: bagKey(v), pick: "hotel" },
  };
  assert.match(bagResult(t, first).source, /AI/);
  t.items[1].time = "11:25";
  assert.doesNotMatch(bagResult(t, first).source, /AI/);
  assert.doesNotMatch(bagResult(t, first).title, /先去.*酒店寄存/);
  first.done = true;
  assert.equal(bagResult(t, first), null);
});
test("定时网页检查只增加待核实项，登录失效不覆盖已确认价格", async () => {
  const t = trip();
  const w = pageWatch(t, {
    ...hotel,
    dateIn: "2098-03-01",
    dateOut: "2098-03-04",
    auto: true,
  });
  t.watches = [w];
  let count = 0;
  const run = attachPrices(
    { prepare: () => ({ all: () => [] }) },
    () => t,
    () => {},
    async (code, p, scheduled) => {
      assert.equal(code, "x");
      count++;
      assert.ok(scheduled);
      assert.equal(p.kind, "price");
      return count === 1
        ? { offers: offersFrom("双床房 每晚 ￥199起", "price") }
        : { reason: "需要登录", loginRequired: true };
    },
  );
  await run("x", w.id);
  assert.equal(count, 0);
  w.next = 0;
  await run("x", w.id);
  assert.equal(w.notice, false);
  assert.equal(w.candidates[0].price, 199);
  assert.equal(w.history[0].price, 600);
  await run("x", w.id, true);
  assert.equal(w.notice, false);
  assert.equal(w.error, "需要登录");
  assert.equal(w.loginRequired, true);
  w.next = 0;
  await run("x", w.id);
  assert.equal(count, 2);
  assert.equal(w.history.length, 1);
});

test("按日期、人数、航班号和币种筛选，只有明确总价才提醒", () => {
  const t = trip(),
    w = pageWatch(t, hotel);
  const line =
    "解放碑酒店 双床房\n2027-03-01 至 2027-03-04\n2成人 1间房\n含税总价 ¥580";
  const parse = (v) => filterPage(w, { offers: offersFrom(v, "price") });
  assert.ok(parse(line)[0].eligible);
  for (const txt of ["2成人", "1间房", "2027-03-01", "¥", "2027-03-04"])
    assert.throws(() =>
      parse(
        line.replace(
          txt,
          {
            "2成人": "1成人",
            "1间房": "2间房",
            "2027-03-01": "2027-04-01",
            "¥": "HK$",
            "2027-03-04": "2027-03-09",
          }[txt],
        ),
      ),
    );
  assert.ok(!parse(line.replace("2027-03-01 至 2027-03-04", ""))[0].eligible);
  assert.equal(
    offersFrom(
      "酒店 大床房\n押金 ¥100\n客房 早餐费 28元\n双床房 售罄 ¥200",
      "price",
    ).length,
    0,
  );
  const stay = (dates) =>
    filterPage(w, {
      offers: offersFrom("", "price", [
        {
          name: "双床房",
          hotel: "解放碑酒店",
          amount: "¥290",
          average: true,
          dates,
          stay: "1间房 2成人 0儿童",
          detail: "2份早餐",
        },
      ]),
    });
  assert.equal(stay(["3月1日", "3月4日"])[0].eligible, false);
  assert.throws(() => stay(["3月2日", "3月5日"]));
  const f = { ...w, hotel: false, from: "HKG", to: "CKG", match: "HX123" };
  const flight = (no) =>
    filterPage(f, {
      offers: offersFrom(
        "航班 " + no + " 单程 HKG → CKG 2027-03-01 2成人 含税总价 ￥720",
        "price",
      ),
    });
  assert.ok(flight("HX 123")[0].eligible);
  assert.throws(() => flight("HX1234"));
});
test("Trip.com 推荐卡单独留存，去掉跟踪参数，不覆盖全程总价", async () => {
  const t = trip();
  const link = "https://hk.trip.com/hotels/chongqing-hotels-list-4/?invite=abc";
  assert.throws(() => sourceLink("https://hk.trip.com/profile", "price"));
  assert.throws(() =>
    sourceLink("https://hk.trip.com/hotels/order/1", "price"),
  );
  const w = pageWatch(t, {
    ...hotel,
    link,
    dateIn: "2098-10-01",
    reference: true,
    currency: "HKD",
    match: "测试酒店",
  });
  assert.ok(!t.pageSources[w.id].includes("invite"));
  t.watches = [w];
  const offers = offersFrom("早餐 HK$15", "price", [
    { name: "测试酒店", amount: "HK$ 1,290", detail: "渝中" },
    { name: "另一酒店", amount: "HK$100", detail: "渝中" },
  ]);
  const run = attachPrices(
    { prepare: () => ({ all: () => [] }) },
    () => t,
    () => {},
    async () => ({ offers }),
  );
  await run("x", w.id, true);
  assert.equal(w.history.length, 0);
  assert.equal(w.samples[0].price, 1290);
  assert.equal(w.notice, false);
  assert.throws(() => confirmPrice(t, w, hotel));
});
test("无模型时提取编号、时码和分隔地点，保留注释，跳过推广", () => {
  const items = listedStops(
    "1️⃣解放碑（拍夜景）\n🚩洪崖洞（夜景）\n02:30 交通茶馆：喝茶\n▫️小什字/较场口：住宿（淡季）\n3.关注链接（优惠）\n2️⃣解放碑（重复）",
  );
  assert.deepEqual(items, [
    "解放碑｜拍夜景",
    "洪崖洞｜夜景",
    "交通茶馆｜02:30 · 喝茶",
    "小什字｜住宿（淡季）",
    "较场口｜住宿（淡季）",
  ]);
});
