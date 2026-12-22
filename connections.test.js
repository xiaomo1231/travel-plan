import { searchNotes } from "./guide-queue.js";
import { calendarRows, buildCalendar } from "./public/calendar.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { sourceLink } from "./browser.js";
import {
  searchPage,
  searchTarget,
  discovery,
  candidates,
} from "./discovery.js";
import { phoneNotices, subscription } from "./push.js";
import { tripClock } from "./public/field.js";
import { submitListings } from "./prices.js";
import { memberChats } from "./chat-travel.js";
import { groupTiming, matchQuestion, shareAnswers } from "./public/brief.js";
import { openRound, vote } from "./rounds.js";
import { filterPage, leadFor, projectedRate } from "./prices.js";
import { offersFrom } from "./reader.js";

const trip = () => ({
  code: "ABC",
  members: [
    { id: "a", name: "小林" },
    { id: "b", name: "小南" },
  ],
  currency: "CNY",
  city: "重庆",
  start: "2027-02-02",
  end: "2027-02-04",
  auth: { alice: "a", bob: "b" },
  bills: [],
  items: [],
});
function memory(ctx) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  return db;
}
test("按平台搜作品，只取指定站点的详情，保留分集，去除分享令牌", async () => {
  const queries = [];
  const result = await discovery(
    { mode: "攻略", sites: ["小红书", "B站", "抖音"], query: "黄桷坪 摄影" },
    async (q, domains) => {
      queries.push(domains[0]);
      if (domains[0] === "douyin.com") throw Error("超时");
      return [
        {
          title: "胶片",
          url: "https://www.xiaohongshu.com/explore/0123456789abcdef01234567?xsec_token=private",
        },
        {
          title: "黄桷坪",
          url: "https://www.bilibili.com/video/BV1abc/?p=2&secret=private",
        },
        { title: "重复", url: "https://www.bilibili.com/video/BV1abc/?p=2" },
        {
          title: "测试",
          url: "https://www.bilibili.com.evil.invalid/video/BV1abc",
        },
        { title: "登录", url: "https://www.xiaohongshu.com/user/login" },
      ];
    },
    sourceLink,
  );
  assert.deepEqual(queries, ["xiaohongshu.com", "bilibili.com", "douyin.com"]);
  assert.deepEqual(
    result.groups.map((x) => x.items.length),
    [1, 1, 0],
  );
  assert.equal(result.groups[2].failed, true);
  assert.match(result.groups[1].items[0].link, /\?p=2$/);
  assert.doesNotMatch(JSON.stringify(result), /private/);
  await assert.rejects(
    discovery(
      { mode: "酒店", sites: ["抖音"], query: "重庆" },
      null,
      sourceLink,
    ),
  );
  await assert.rejects(
    discovery(
      {
        mode: "攻略",
        sites: ["小红书", "B站", "抖音", "大众点评"],
        query: "城市",
      },
      null,
      sourceLink,
    ),
  );
});
test("浏览器搜索地址固定，不接收账号页、任意源或其他平台", () => {
  const x = searchTarget({
    site: "抖音",
    mode: "攻略",
    query: "重庆 #半天? 上海",
  });
  assert.equal(searchPage(x, x.url), true);
  assert.equal(new URL(x.url).hash, "");
  assert.equal(new URL(x.url).search, "");
  assert.equal(searchPage(x, "https://www.douyin.com/user/foo"), false);
  assert.equal(
    searchPage(x, "https://www.douyin.com.example.org/search/1"),
    false,
  );
  assert.throws(() =>
    searchTarget({ site: "__proto__", mode: "攻略", query: "重庆" }),
  );
  assert.ok(searchTarget({ site: "美团", mode: "酒店", query: "重庆" }).manual);
  const pages = (urls) => urls.map((url) => ({ title: "江边双床房", url }));
  const hotels = candidates(
    pages([
      "https://hotels.ctrip.com/hotels/detail/?hotelId=789&token=a",
      "https://hotels.ctrip.com/hotels/789.html?adults=5",
      "https://hotels.ctrip.com/hotels/list?hotelid=23",
      "https://www.dianping.com/shop/abc",
    ]),
    "酒店",
    "携程",
    sourceLink,
  );
  assert.equal(hotels.length, 1);
  assert.equal(hotels[0].hotel, "789");
  assert.equal(hotels[0].link, "https://hotels.ctrip.com/hotels/789.html");
  assert.equal(
    candidates(
      pages(["https://hotel.meituan.com/hotel/678?tag=private"]),
      "酒店",
      "美团",
      sourceLink,
    )[0].link,
    "https://hotel.meituan.com/hotel/678",
  );
  assert.equal(
    candidates(
      pages([
        "https://www.dianping.com/shop/abc?tag=private",
        "https://www.dianping.com/note/abc",
      ]),
      "酒店",
      "大众点评",
      sourceLink,
    ).length,
    1,
  );
});
test("房价按晚、机票按人估算，优惠不触发总价提醒", () => {
  const w = {
    hotel: true,
    query: "江边酒店",
    match: "双床房",
    date: "2027-08-12",
    end: "2027-08-15",
    adults: 2,
    target: 390,
    checked: 123,
    page: "price",
    currency: "CNY",
  };
  const offers = offersFrom("", "price", [
    { hotel: "江边酒店", name: "双床房", amount: "¥200", average: true },
  ]);
  w.candidates = filterPage(w, { offers });
  assert.equal(w.candidates[0].projection.amount, 600);
  leadFor(w);
  assert.equal(w.lead, undefined);
  w.target = 610;
  leadFor(w);
  assert.equal(w.lead.price, 600);
  assert.equal(w.candidates[0].eligible, false);
  assert.equal(projectedRate(w, { price: 88, label: "优惠或原价" }), null);
  assert.equal(
    projectedRate(
      { ...w, hotel: false },
      { price: 235, label: "航班报价", snippet: "每人" },
    ).amount,
    470,
  );
  assert.equal(
    projectedRate(
      { ...w, hotel: false },
      { price: 235, label: "航班报价", snippet: "票价" },
    ),
    null,
  );
  const explicit = offersFrom("", "price", [
    {
      taxTotal: true,
      hotel: "江边酒店",
      name: "双床房",
      amount: "¥500",
      stay: "2027-08-12 至 2027-08-15 · 1间房 2成人",
    },
  ]);
  assert.equal(filterPage(w, { offers: explicit })[0].eligible, true);
});
for (const kind of ["QQ私聊", "微信私聊"])
  test(kind + " 二次确认、并发投票、账本、未认领和群聊权限", (ctx) => {
    const db = memory(ctx),
      t = trip(),
      link = { id: "L", code: t.code, kind };
    db.exec("CREATE TABLE links(id,code,kind)");
    db.prepare("INSERT INTO links VALUES(?,?,?)").run(
      link.id,
      t.code,
      link.kind,
    );
    const chat = memberChats(db, () => {});
    const q = (s) => chat.incoming(t, link, s);
    const ack = (s) => s.match(/\/trip (确认\S+ [A-F0-9]{6})/)[1];
    assert.match(q("我的账单"), /请先/);
    chat.manage(t, "a", {
      action: "chatConnect",
      pin: q("认领").match(/[A-F0-9]{12}/)[0],
    });
    openRound(
      t,
      [
        { name: "北线", items: [{ d: 0, title: "车站" }] },
        { name: "南线", items: [] },
      ],
      "快速",
    );
    vote(t, "a", { round: t.round.id, pick: 0, days: [0], note: "自己的备注" });
    vote(t, "b", { round: t.round.id, pick: 0, note: "他人的留言" });
    assert.doesNotMatch(q("我的投票"), /自己的备注|他人的留言/);
    const first = ack(q("投票 2"));
    assert.equal(t.ballots.a.pick, 0);
    assert.match(
      chat.incoming(t, { ...link, kind: "QQ群" }, first),
      /请在已绑定的私聊/,
    );
    assert.match(q(first), /已选择/);
    assert.equal(t.ballots.a.pick, 1);
    assert.equal(t.ballots.a.days[0], 0);
    assert.equal(t.ballots.a.note, "自己的备注");
    assert.match(q(first), /过期/);
    assert.match(q("选日 1 2"), /核对日期/);
    const clearDay = ack(q("选日 1 清除"));
    assert.match(q(clearDay), /整套投票保持不变/);
    assert.equal(t.ballots.a.days[0], -1);
    assert.match(q(ack(q("选日 1 1"))), /已更新/);
    assert.equal(t.ballots.a.days[0], 0);
    assert.equal(t.ballots.a.pick, 1);
    assert.equal(t.ballots.a.note, "自己的备注");
    const stale = ack(q("撤票"));
    vote(t, "a", { round: t.round.id, pick: 0, previous: t.ballots.a.id });
    assert.match(q(stale), /另一台/);
    assert.equal(t.ballots.a.pick, 0);
    const revoke = ack(q("撤票"));
    assert.match(q(revoke), /已撤回/);
    const bill = ack(q("我垫付 68.50 晚餐"));
    assert.match(q(bill), /核对/);
    assert.equal(t.drafts[0].payer, "a");
    assert.equal(t.bills.length, 0);
    assert.match(q("我垫付 68.50 晚餐"), /已有/);
    t.bills.push({ who: ["a", "b"], payer: "b", cents: 8600 });
    assert.match(q("我的账单"), /转给 小南 CNY 43.00/);
    t.payments = [{ from: "a", to: "b", amount: 4300, status: "待收款人确认" }];
    assert.doesNotMatch(q("我的账单"), /转给/);
    t.payments[0].status = "已收款";
    assert.match(q("我的账单"), /已平/);
    assert.match(q("分摊名单"), /小南/);
    assert.match(
      chat.incoming(t, { ...link, kind: "QQ群" }, "分摊名单"),
      /私聊/,
    );
    assert.match(q("我垫付 6 饭钱 分给 1,1"), /核对序号/);
    assert.match(q("我垫付 6 饭钱 分给 1,4"), /核对序号/);
    const pending = ack(q("我垫付 6 饭钱 分给 2"));
    t.members.reverse();
    assert.match(q(pending), /名单已变化/);
    t.members.reverse();
    const split = ack(q("我垫付 6 饭钱 分给 2"));
    assert.match(q(split), /核对/);
    assert.deepEqual(t.drafts.at(-1).who, ["b"]);
    assert.equal(t.drafts.at(-1).roster, undefined);
    assert.match(q("我的垫付"), /饭钱/);
    t.drafts.pop();
    const other = ack(q("我垫付 12 车费"));
    q("解除认领");
    assert.match(q(other), /请先/);
    assert.equal(t.drafts.length, 1);
  });
test("只读群行程按目的地时区估算晚出发", () => {
  const r = {
    date: "2027-03-12",
    zone: "Asia/Shanghai",
    items: [
      { done: true, title: "码头", leave: 690, minutes: 28 },
      { title: "午餐", meal: true, time: "12:00" },
    ],
  };
  const now = Date.parse("2027-03-12T03:20:00Z");
  assert.match(groupTiming(r, now, 15), /晚 5 分钟.*12:03/);
  assert.match(shareAnswers(r, now)[6][1], /午餐/);
  assert.deepEqual(matchQuestion("晚 15 分钟还来得及吗？"), {
    index: 5,
    delay: 15,
  });
  assert.equal(matchQuestion("下一站怎么走？").index, 2);
  assert.equal(matchQuestion("接下来吃什么").index, 6);
  assert.equal(matchQuestion("给我看私人需求"), null);
});
const sub = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abcd",
  keys: {
    p256dh: Buffer.alloc(65).toString("base64url"),
    auth: Buffer.alloc(16).toString("base64url"),
  },
};
test("系统通知拒绝私有地址与伪造域名", () => {
  for (const endpoint of [
    "http://fcm.googleapis.com/send/1",
    "https://fcm.googleapis.com.evil.invalid/send",
    "https://localhost/send",
    "https://127.0.0.1/send",
    "https://a:b@web.push.apple.com/123",
  ])
    assert.throws(() => subscription({ ...sub, endpoint }));
  assert.equal(subscription(sub).endpoint, sub.endpoint);
});
test("设备订阅从当前消息开始，静默、重试、撤销和隐私", async (ctx) => {
  const db = memory(ctx),
    t = trip(),
    sent = [];
  db.exec("CREATE TABLE notices(code,seq);INSERT INTO notices VALUES('ABC',1)");
  let status = 0;
  const rows = [1, 2, 3].map((seq) => ({
    seq,
    topic: seq === 3 ? "team" : "journey",
    unread: true,
    expires: Date.now() + 120000,
    detail: "隐私酒店地址",
  }));
  const cfg = {
    db,
    read: () => t,
    subject: "mailto:travel@example.org",
    inbox: () => ({ rows }),
    send: async (_, data) => {
      if (status)
        throw Object.assign(Error("provider"), { statusCode: status });
      sent.push(JSON.parse(data));
    },
  };
  const p = phoneNotices(cfg);
  const request = {
    action: "phoneOn",
    token: "bob",
    subscription: sub,
    topics: { journey: true, private: true },
  };
  const state = p.settings(t, "b", request);
  assert.deepEqual(state.topics, ["journey"]);
  assert.throws(() => p.settings(t, "a", { ...request, token: "alice" }));
  assert.equal(
    phoneNotices(cfg).settings(t, "b", { token: "bob" }).publicKey,
    state.publicKey,
  );
  const date = new Date(),
    hour = date.getUTCHours();
  t.monitor = {
    zone: "UTC",
    quietStart: hour.toString().padStart(2, "0") + ":00",
    quietEnd: ((hour + 2) % 24).toString().padStart(2, "0") + ":00",
  };
  await p.tick();
  assert.equal(sent.length, 0);
  delete t.monitor;
  await p.tick();
  await p.tick();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].seq, 2);
  assert.doesNotMatch(JSON.stringify(sent), /酒店地址|bob|ABC/);
  await p.sample(request);
  await assert.rejects(p.sample(request));
  rows.push({ ...rows[1], seq: 4 });
  status = 429;
  await p.tick();
  assert.match(p.settings(t, "b", { token: "bob" }).issue, /限流/);
  status = 0;
  await p.tick();
  assert.equal(sent.length, 2);
  db.exec("UPDATE phone_notices SET retry=0");
  status = 410;
  await p.tick();
  assert.equal(p.settings(t, "b", { token: "bob" }).active, false);
  p.settings(t, "b", request);
  p.forget("bob");
  assert.equal(p.settings(t, "b", { token: "bob" }).active, false);
});
test("日历跨日出发、只选本人住处、避开夏令时歧义，正文折行防注入", () => {
  const t = trip();
  t.me = "a";
  t.reservations = [
    {
      kind: "航班",
      d: 1,
      date: "2027-02-03",
      time: "01:00",
      buffer: 120,
      approach: 30,
      place: "航站楼\nBEGIN:VEVENT",
      title: "非公开备注",
      note: "证件",
    },
  ];
  t.lodging = ["a", "b"].map((id) => ({
    title: id === "a" ? "山城宾馆" : "另一组住处",
    block: {
      city: "重庆",
      people: [id],
      from: t.start,
      until: t.end,
      inAt: "14:00",
      outAt: "12:00",
    },
  }));
  const options = { zone: "Asia/Shanghai", locations: true, now: 0 };
  const { events } = calendarRows(t, options);
  assert.equal(events.length, 5);
  assert.equal(events[1].wall, "2027-02-02 22:30");
  assert.equal(events[2].wall, "2027-02-02 23:00");
  assert.equal(events[1].at, Date.parse("2027-02-02T14:30Z"));
  const result = buildCalendar(
    [...events, { at: 100000, title: "行程".repeat(50) }],
    15,
  );
  assert.doesNotMatch(result, /另一组住处|非公开备注|证件/);
  assert.equal(
    result.split("\r\n").filter((x) => x === "BEGIN:VEVENT").length,
    6,
  );
  assert.ok(result.split("\r\n").every((x) => Buffer.byteLength(x) <= 75));
  assert.doesNotMatch(
    buildCalendar(calendarRows(t, { ...options, locations: false }).events, 15),
    /山城宾馆|航站楼/,
  );
  t.start = "2024-03-10";
  t.end = t.start;
  t.meetings = { 0: { date: t.start, place: "车站", time: "02:30" } };
  t.meet = "车站";
  const gap = calendarRows(t, { ...options, zone: "America/Vancouver" });
  assert.equal(gap.events.length, 0);
  assert.match(gap.skipped.join(), /时区/);
  t.start = t.end = t.meetings[0].date = "2024-11-03";
  t.meetings[0].time = "01:30";
  const repeated = calendarRows(t, { ...options, zone: "America/Vancouver" });
  assert.equal(repeated.events.length, 0);
  assert.match(repeated.skipped.join(), /时区/);
});
test("站内搜索笔记参数仅供原设备打开同一篇笔记", () => {
  const temp = searchNotes();
  const link = "https://www.xiaohongshu.com/explore/0123456789abcdef01234567";
  const [x] = candidates(
    [{ url: link + "?xsec_token=note-access&secret=hidden", title: "攻略" }],
    "攻略",
    "小红书",
    sourceLink,
    (v) => temp.remember("owner", v),
  );
  assert.doesNotMatch(JSON.stringify(x), /note-access|hidden/);
  assert.equal(
    temp.use("owner", x.noteKey, link),
    link + "?xsec_token=note-access",
  );
  assert.equal(temp.use("second", x.noteKey, link), link);
  assert.equal(temp.use("owner", x.noteKey, link + "1"), link + "1");
});
test("查价收件箱只保存公开选择条件，类型和批次一致", () => {
  const t = trip();
  const hotel =
    "https://hotels.ctrip.com/hotels/123.html?checkin=2027-03-01&token=secret#private";
  assert.throws(() =>
    submitListings(
      t,
      "酒店",
      hotel + " https://hotel.meituan.com/order/123",
      "旅行网页",
    ),
  );
  assert.equal(t.priceInbox, undefined);
  assert.equal(submitListings(t, "酒店", hotel + " " + hotel, "旅行网页"), 1);
  assert.doesNotMatch(t.priceInbox[0].url, /private|secret/);
  assert.match(t.priceInbox[0].url, /checkin=/);
  assert.throws(() => submitListings(t, "机票", hotel, "旅行网页"));
  assert.throws(() =>
    submitListings(t, "优惠", "https://www.douyin.com/video/123", "QQ群"),
  );
  assert.equal(
    submitListings(
      t,
      "优惠",
      "https://live.douyin.com/123456?shareid=private",
      "QQ群",
    ),
    1,
  );
  assert.equal(t.priceInbox[0].url, "https://live.douyin.com/123456");
  assert.ok(!t.watches);
});
for (const kind of ["微信私聊", "QQ私聊"])
  test(
    kind + " 报告排队、匿名提议与赞同需要确认，进度变化阻止误操作",
    (ctx) => {
      const db = memory(ctx),
        t = trip(),
        link = { id: "L", code: t.code, kind };
      t.start = t.end = tripClock(t).date;
      t.size = 2;
      t.items = [
        { id: "a", d: 0, time: "10:00", title: "集合地" },
        { id: "b", d: 0, time: "12:00", title: "长江索道" },
      ];
      db.exec("CREATE TABLE links(id,code,kind)");
      db.prepare("INSERT INTO links VALUES(?,?,?)").run(
        link.id,
        link.code,
        link.kind,
      );
      let saves = 0;
      const chat = memberChats(db, () => saves++);
      const q = (s) => chat.incoming(t, link, s);
      const pin = (s) => q(s).match(/\/trip (确认\S+ [A-F0-9]{6})/)[1];
      assert.match(q("报告现场 2 排队 20"), /认领/);
      assert.match(
        chat.incoming(t, { ...link, kind: "QQ群" }, "建议换站 2 茶馆 想喝茶"),
        /私聊/,
      );
      chat.manage(t, "a", {
        action: "chatConnect",
        pin: q("认领").match(/[A-F0-9]{12}/)[0],
      });
      assert.match(q("报告现场 2 排队 500"), /240/);
      const code = pin("报告现场 2 排队 35");
      assert.equal(t.conditions, undefined);
      assert.match(q(code), /告知/);
      assert.match(q(code), /过期/);
      assert.equal(t.conditions[0].wait, 35);
      const replace = pin("报告现场 2 已恢复");
      t.conditions[0].at++;
      assert.match(q(replace), /更新/);
      const stale = pin("建议换站 2 交通茶馆 避雨");
      t.items[0].done = true;
      assert.match(q(stale), /变化/);
      t.meet = "集合地";
      t.items[0].done = false;
      assert.match(q("建议换站 1 茶馆 避雨"), /集合点/);
      t.notes = [
        {
          text: "旅行笔记",
          spots: [{ title: "交通茶馆", note: "营业时间 15:00-20:00" }],
        },
      ];
      const proposal = pin("匿名换站 2 交通茶馆 避雨");
      assert.equal(t.ideas, undefined);
      assert.match(q(proposal), /主线未变/);
      assert.equal(t.ideas[0].by, "");
      assert.equal(t.ideas[0].alt.title, "交通茶馆");
      assert.match(t.ideas[0].warnings[0], /营业/);
      assert.equal(t.items[1].title, "长江索道");
      const endorse = pin("赞同换站 1");
      assert.deepEqual(t.ideas[0].votes, []);
      assert.match(q(endorse), /已赞同/);
      assert.deepEqual(t.ideas[0].votes, ["a"]);
      const remove = pin("撤回赞同 1");
      t.ideas[0].status = "已采纳";
      assert.match(q(remove), /变化/);
      assert.equal(saves, 3);
    },
  );
test("群分享仅在队长开启后计入现场等待，过期后自动排除", () => {
  const now = Date.parse("2027-03-12T03:20:00Z");
  const r = {
    date: "2027-03-12",
    zone: "Asia/Shanghai",
    items: [
      {
        title: "码头",
        time: "10:30",
        done: true,
        leave: 690,
        minutes: 28,
        buffer: 2,
      },
      {
        title: "午餐",
        time: "12:00",
        report: { state: "排队较长", wait: 35, until: now + 1000 },
        leave: 780,
        minutes: 15,
        buffer: 5,
        visit: 45,
      },
      { title: "博物馆", time: "13:20" },
    ],
  };
  assert.doesNotMatch(groupTiming(r, now), /排队/);
  assert.match(shareAnswers(r, now)[8][1], /未在/);
  r.reports = true;
  assert.equal(matchQuestion("现场人多吗").index, 8);
  assert.match(groupTiming(r, now), /排队较长.*博物馆.*晚 20 分钟/);
  assert.match(shareAnswers(r, now)[8][1], /35 分钟/);
  assert.doesNotMatch(groupTiming(r, now + 1000), /排队/);
  assert.match(shareAnswers(r, now + 1000)[8][1], /没有现场/);
});
