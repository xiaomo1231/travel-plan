import test from "node:test";
import assert from "node:assert/strict";
import { meetFor } from "./public/field.js";
import { DatabaseSync } from "node:sqlite";
import { createMonitor, settings } from "./monitor.js";
import { makeBridge } from "./bridge.js";
import { attachPrices, pageWatch } from "./prices.js";
import { sourceLink } from "./browser.js";

function group(ctx, job) {
  const db = new DatabaseSync(":memory:");
  ctx.after(() => db.close());
  db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
  const t = {
    code: "t1",
    start: "2099-01-01",
    end: "2099-01-03",
    currency: "CNY",
    members: [{ id: "a" }, { id: "b" }],
    items: [{ id: "s", d: 0, title: "会合处", done: false }],
    drafts: [{ id: "d1" }],
  };
  const read = () => t;
  const monitor = createMonitor(db, read, job);
  const old = process.env.TRIP_GATEWAY_KEY,
    origin = process.env.TRIP_PUBLIC_URL;
  process.env.TRIP_GATEWAY_KEY = "fake-test-key-123456789012345";
  process.env.TRIP_PUBLIC_URL = "https://example.org";
  const auth = "Bearer " + process.env.TRIP_GATEWAY_KEY;
  const bridge = makeBridge(db, read, () => monitor.sync(t), monitor);
  for (const [key, val] of [
    ["TRIP_GATEWAY_KEY", old],
    ["TRIP_PUBLIC_URL", origin],
  ])
    if (val == null) delete process.env[key];
    else process.env[key] = val;
  const chat = {
    room: "a".repeat(64),
    kind: "QQ群",
    channel: "qqbot",
    push: true,
    canSubscribe: true,
  };
  const send = (q, data = {}) => bridge.message(auth, { ...chat, q, ...data });
  const pin = send("绑定").match(/[A-F0-9]{12}/)[0];
  bridge.bind(t, { pin, label: "测试群" });
  const id = bridge.list(t.code)[0].id;
  const report = (state = "下雨") => {
    t.conditions = [
      { id: "s", d: 0, title: "会合处", state, until: Date.now() + 3600000 },
    ];
    monitor.sync(t);
  };
  return { db, t, monitor, id, send, bridge, report };
}
test("手动重发后旧网关回执不能误确认新消息", (ctx) => {
  const { db, t, id, monitor, send, report } = group(ctx);
  monitor.update(t, { id, journey: true });
  send("订阅");
  report();
  const packet = send("", { op: "claim" });
  assert.ok(packet.claim);
  db.exec("UPDATE pushq SET claimed=0");
  monitor.tick();
  const item = monitor.inbox(t, "a", true).links[0].queue[0];
  monitor.retry(t, { id, seq: item.seq, content: item.send });
  const second = send("", { op: "claim" });
  assert.ok(second.claim);
  assert.notEqual(second.claim, packet.claim);
  assert.equal(
    send("", { op: "ack", claim: packet.claim, ok: true }).ok,
    false,
  );
  assert.equal(send("", { op: "ack", claim: second.claim, ok: true }).ok, true);
});
test("同一提醒只计一次，个人已读独立，普通队员看不到待核对消费", (ctx) => {
  const { t, monitor, report } = group(ctx);
  report();
  report();
  const captain = monitor.inbox(t, "a", true),
    member = monitor.inbox(t, "b", true);
  assert.equal(captain.count, 2);
  assert.equal(member.count, 1);
  assert.equal(member.links, undefined);
  monitor.mark(t, "b", member.top, true);
  assert.equal(monitor.inbox(t, "b").count, 0);
  assert.equal(monitor.inbox(t, "a").count, 2);
  t.items[0].done = true;
  monitor.sync(t);
  assert.equal(monitor.inbox(t, "b").count, 0);
  assert.equal(monitor.inbox(t, "b", true).past.length, 1);
});
test("双向订阅、同一消息仅领取一次、变更权限需要重订、解绑清理队列", (ctx) => {
  const { t, monitor, id, send, bridge, report } = group(ctx);
  assert.doesNotMatch(send("订阅"), /^已订阅/);
  monitor.update(t, { id, journey: true });
  assert.doesNotMatch(send("订阅", { canSubscribe: false }), /^已订阅/);
  assert.match(send("订阅"), /^已订阅/);
  report();
  report();
  const pull = (p = {}) => send("", { op: "claim", ...p });
  assert.equal(pull({ room: "f".repeat(64) }).forget, true);
  assert.equal(pull({ push: false }).claim, undefined);
  const packet = pull();
  assert.match(packet.text, /下雨/);
  assert.doesNotMatch(packet.text, /消费|会合处/);
  assert.equal(pull().claim, undefined);
  assert.equal(
    send("", { op: "ack", claim: packet.claim, ok: false }).ok,
    true,
  );
  assert.equal(pull().claim, undefined);
  assert.ok(monitor.inbox(t, "a", true).links[0].lastFail);
  report("临时关闭");
  monitor.update(t, { id, journey: true, weather: true });
  assert.equal(pull().forget, true);
  send("订阅");
  assert.equal(pull().claim, undefined);
  report("已恢复");
  send("退订");
  assert.equal(pull().forget, true);
  bridge.remove(t, id);
  assert.equal(monitor.inbox(t, "a", true).links.length, 0);
});
for (const kind of ["微信私聊", "QQ私聊"])
  test(kind + " · 仅队长本人可订阅待办，解绑后清除待投递和订阅", (ctx) => {
    let job;
    const { db, t, monitor, id, send, bridge } = group(ctx, () => job);
    const ch = {
      kind,
      room: "c".repeat(64),
      channel: kind === "微信私聊" ? "openclaw-weixin" : "qqbot",
    };
    const command = (text, p = {}) => send(text, { ...ch, ...p });
    const pin = command("绑定").match(/[A-F0-9]{12}/)[0];
    bridge.bind(t, { pin });
    const priv = bridge.list(t.code).find((x) => x.kind === kind).id;
    assert.throws(() => monitor.update(t, { id, private: true }), /仅可/);
    assert.throws(() => monitor.update(t, { id: priv, private: true }), /仅可/);
    function claim(me) {
      bridge.personal(t, me, {
        action: "chatConnect",
        pin: command("认领").match(/[A-F0-9]{12}/)[0],
      });
    }
    claim("b");
    assert.throws(() => monitor.update(t, { id: priv, private: true }), /仅可/);
    command("解除认领");
    claim("a");
    monitor.update(t, { id: priv, private: true });
    assert.match(command("订阅"), /已订阅/);
    t.watches = [
      {
        id: "w",
        platform: "美团",
        date: t.start,
        query: "PRIVATE酒店",
        hotel: true,
        active: true,
        page: "price",
        loginRequired: true,
        history: [],
      },
    ];
    monitor.sync(t);
    const pull = () => command("", { op: "claim" });
    const packet = pull();
    assert.match(packet.text, /需要本人验证/);
    assert.doesNotMatch(packet.text, /PRIVATE|美团|酒店/);
    assert.match(command("队长待办"), /需要本人验证/);
    assert.doesNotMatch(send("队长待办"), /需要本人验证/);
    assert.ok(
      monitor
        .inbox(t, "a", true)
        .rows.filter((x) => x.topic === "private")
        .every((x) => !x.send),
    );
    assert.equal(pull().claim, undefined);
    job = {
      id: "j",
      state: "paused",
      waitingPrices: true,
      priceChecks: [
        {
          label: "机密酒店",
          value: "CNY 655",
          reason: "待人工核实",
          review: true,
        },
      ],
    };
    assert.match(command("规划进度"), /等待核价.*\n.*0\/1.*1 项待核实/);
    assert.doesNotMatch(command("规划进度"), /机密|655/);
    assert.doesNotMatch(send("规划进度"), /等待核价/);
    assert.match(pull().text, /等你核对报价/);
    job.priceChecks = [{ reason: "", expires: Date.now() + 3600000 }];
    job.pricesReady = true;
    assert.match(pull().text, /重点报价已齐/);
    assert.match(command("核价进度"), /重点报价已齐/);
    assert.equal(pull().claim, undefined);
    command("解除认领");
    assert.equal(pull().forget, true);
    assert.equal(
      db.prepare("SELECT COUNT(*) n FROM pushq WHERE link=?").get(priv).n,
      0,
    );
    claim("b");
    assert.doesNotMatch(command("提醒"), /本人验证/);
  });
for (const kind of ["微信私聊", "QQ私聊"])
  test(
    kind + " · 接驳只给本人，更新到港和行李转盘、过期与报到后撤回",
    (ctx) => {
      const now = Date.parse("2099-01-01T01:00:00Z");
      ctx.mock.timers.enable({ apis: ["Date"], now });
      const { db, t, monitor, id, send, bridge } = group(ctx);
      const ch = {
        kind,
        room: "c".repeat(64),
        channel: kind === "微信私聊" ? "openclaw-weixin" : "qqbot",
      };
      const command = (q, p = {}) => send(q, { ...ch, ...p });
      bridge.bind(t, { pin: command("绑定").match(/[A-F0-9]{12}/)[0] });
      const link = bridge.list(t.code).find((x) => x.kind === kind).id;
      for (const target of [id, link])
        assert.throws(
          () => monitor.update(t, { id: target, arrival: true }),
          /已认领/,
        );
      const claim = (me) =>
        bridge.personal(t, me, {
          action: "chatConnect",
          pin: command("认领").match(/[A-F0-9]{12}/)[0],
        });
      claim("b");
      monitor.update(t, { id: link, arrival: true });
      assert.match(command("订阅"), /^已订阅/);
      const w = {
        id: "tracking",
        kind: "air",
        active: true,
        date: t.start,
        validUntil: now + 3600000,
        result: { arrivalMs: now + 50 * 60000, actual: false },
      };
      t.items[0].time = "10:00";
      t.tracks = [w];
      t.profiles = {
        b: {
          arrivalTrack: w.id,
          arrivalKey: meetFor(t, 0).key,
          arrivalZone: "Asia/Shanghai",
          arrival: "2099-01-01T09:30",
          transfer: 30,
          shareArrival: false,
        },
      };
      monitor.sync(t);
      const pull = () => command("", { op: "claim" });
      const notes = (person) =>
        monitor
          .inbox(t, person, true)
          .rows.filter((x) => x.topic === "arrival");
      assert.equal(notes("a").length, 0);
      assert.equal(notes("b").length, 1);
      assert.equal(notes("b")[0].send, "");
      assert.match(command("我赶得上集合吗？"), /晚 20 分钟/);
      assert.doesNotMatch(send("我赶得上集合吗？"), /晚 20 分钟/);
      assert.match(pull().text, /晚 20 分钟/);
      w.result.arrivalMs += 60000;
      assert.equal(pull().text, undefined);
      assert.match(notes("b")[0].detail, /晚 21 分钟/);
      w.result.actual = true;
      w.result.arrivalInfo = "行李转盘 07";
      assert.match(pull().text, /行李转盘 07/);
      assert.match(command("我的行李转盘在哪？"), /转盘 07/);
      assert.doesNotMatch(
        JSON.stringify(monitor.inbox(t, "a", true)),
        /转盘 07|晚 21 分钟/,
      );
      const row = db
        .prepare("SELECT seq FROM pushq WHERE link=? ORDER BY seq DESC")
        .get(link);
      assert.throws(
        () => monitor.retry(t, { id: link, seq: row.seq }),
        /提醒已变更/,
      );
      t.roll = { b: { d: 0, meet: "会合处", state: "已到达", at: now } };
      monitor.sync(t);
      assert.equal(notes("b").length, 0);
      assert.doesNotMatch(
        JSON.stringify(monitor.inbox(t, "a", true)),
        /转盘 07/,
      );
      delete t.roll;
      w.result = { disrupted: true };
      assert.match(pull().text, /航班异常/);
      w.validUntil = now;
      monitor.sync(t);
      assert.equal(notes("b").length, 0);
      command("解除认领");
      claim("a");
      assert.doesNotMatch(command("订阅状态"), /本人接驳/);
    },
  );
test("关闭网页后监控订阅会话，区分网关掉线、关闭推送和单个会话漏取", (ctx) => {
  ctx.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { db, t, id, monitor, send } = group(ctx);
  t.drafts = [];
  db.prepare("INSERT INTO trips VALUES (?,?)").run(t.code, JSON.stringify(t));
  monitor.update(t, { id, journey: true });
  assert.match(send("订阅"), /^已订阅/);
  const status = () => monitor.inbox(t, "a", true);
  const alerts = () => status().rows.filter((x) => x.action === "chat");
  monitor.tick();
  assert.equal(alerts().length, 0);
  ctx.mock.timers.tick(310000);
  monitor.tick();
  assert.match(status().links[0].relayIssue, /网关失联/);
  assert.equal(alerts().length, 1);
  assert.equal(alerts()[0].send, "");
  const seq = alerts()[0].seq;
  assert.equal(monitor.inbox(t, "b", true).rows.length, 0);
  send("", { op: "pulse", push: false });
  monitor.tick();
  assert.match(status().links[0].relayIssue, /只允许回复/);
  send("", { op: "pulse" });
  send("订阅状态");
  monitor.tick();
  assert.match(status().links[0].relayIssue, /此会话未取/);
  assert.equal(alerts()[0].seq, seq);
  assert.equal(status().links[0].queue.length, 0);
  send("", { op: "claim" });
  monitor.tick();
  assert.equal(alerts().length, 0);
  assert.equal(status().links[0].lastPoll, Date.now());
  send("退订");
  ctx.mock.timers.tick(310000);
  monitor.tick();
  assert.equal(alerts().length, 0);
});
test("晒单需单独授权，每会话只有一个有效链接，撤销后失效", (ctx) => {
  const { t, monitor, id, send, bridge } = group(ctx);
  assert.doesNotMatch(send("晒单"), /slip=/);
  monitor.update(t, { id, slips: true });
  const ticket = () => send("晒单").split("slip=")[1];
  const first = ticket(),
    second = ticket();
  assert.throws(() => bridge.slip(first, "info"));
  assert.equal(bridge.slip(second, "scan").code, t.code);
  assert.throws(() => bridge.slip(second, "scan"));
  monitor.update(t, { id });
  assert.throws(() => bridge.slip(second, "info"));
});
for (const kind of ["微信私聊", "QQ私聊"])
  test(
    kind + " · 私聊填需求和通勤，出门提醒只给本人，改权限或撤销时阻止误投",
    (ctx) => {
      const { db, t, monitor, id, send, bridge } = group(ctx);
      const ch = {
        kind,
        room: "d".repeat(64),
        channel: kind === "微信私聊" ? "openclaw-weixin" : "qqbot",
      };
      const command = (q, p = {}) => send(q, { ...ch, ...p });
      bridge.bind(t, { pin: command("绑定").match(/[A-F0-9]{12}/)[0] });
      const link = bridge.list(t.code).find((l) => l.kind === kind).id;
      const claim = (me) =>
        bridge.personal(t, me, {
          action: "chatConnect",
          pin: command("认领").match(/[A-F0-9]{12}/)[0],
        });
      assert.throws(() => monitor.update(t, { id, depart: true }), /已认领/);
      assert.throws(
        () => monitor.update(t, { id: link, depart: true }),
        /已认领/,
      );
      assert.match(command("需求 AI 想拍剪纸"), /认领/);
      assert.match(send("需求 AI 想拍剪纸"), /私聊/);
      claim("b");
      const ack = (q) => command(q).match(/\/trip (确认需求 \w+)/)[1];
      const wish = ack("需求 AI 想拍剪纸");
      assert.equal(t.profiles, undefined);
      assert.match(command(wish), /已保存/);
      assert.match(command(wish), /过期/);
      assert.equal(t.profiles.b.wish, "想拍剪纸");
      assert.match(send("需求进度"), /1/);
      assert.doesNotMatch(command("我的需求"), /剪纸/);
      assert.match(command("需求 队长 改选美术馆"), /权限/);
      const old = ack("需求 AI 交通茶馆");
      t.profiles.b.wish = "博物馆";
      assert.match(command(old), /变化/);
      assert.equal(t.profiles.b.wish, "博物馆");
      assert.match(command(ack("通勤 AI 90 35 11:00 22:00")), /已保存/);
      assert.deepEqual(t.profiles.b.rhythm, {
        daily: 90,
        single: 35,
        beginAt: "11:00",
        finishAt: "22:00",
      });
      assert.equal(t.profiles.b.wish, "博物馆");
      assert.match(command("通勤 AI 10 35"), /核对/);
      monitor.update(t, { id: link, depart: true });
      assert.match(command("订阅"), /^已订阅/);
      Object.assign(t.profiles.b, {
        from: "秘密地址",
        zone: "UTC",
        meetTime: new Date(Date.now() + 80 * 60000).toISOString().slice(0, 16),
        travel: 45,
        buffer: 15,
      });
      monitor.sync(t);
      monitor.sync(t);
      const captain = monitor.inbox(t, "a", true);
      assert.doesNotMatch(
        JSON.stringify(captain),
        /秘密地址|博物馆|UTC|前出门/,
      );
      const person = monitor
        .inbox(t, "b", true)
        .rows.filter((n) => n.topic === "depart");
      assert.equal(person.length, 1);
      assert.equal(person[0].send, "");
      assert.match(person[0].detail, /UTC/);
      assert.doesNotMatch(send("提醒"), /UTC/);
      assert.match(command("提醒"), /前出门/);
      const packet = command("", { op: "claim" });
      assert.match(packet.text, /前出门/);
      assert.doesNotMatch(packet.text, /秘密地址|博物馆/);
      assert.equal(command("", { op: "claim" }).text, undefined);
      command("解除认领");
      assert.equal(
        db.prepare("SELECT COUNT(*) n FROM pushq WHERE link=?").get(link).n,
        0,
      );
      claim("a");
      assert.doesNotMatch(command("提醒"), /前出门/);
      t.meet = "新的集合";
      t.profiles.b.plannedMeet = "原集合";
      monitor.sync(t);
      assert.ok(
        !monitor.inbox(t, "b", true).rows.some((n) => n.topic === "depart"),
      );
      assert.doesNotMatch(
        JSON.stringify(monitor.inbox(t, "a", true)),
        /前出门/,
      );
    },
  );

test("目的地时区与跨午夜免打扰参数", () => {
  const p = {
    zone: "America/Vancouver",
    rain: 70,
    lead: 20,
    quietStart: "22:00",
    quietEnd: "06:30",
  };
  assert.equal(settings(p).rain, 70);
  assert.throws(() => settings({ ...p, zone: "bad/city" }));
  assert.throws(() => settings({ ...p, quietEnd: "24:55" }));
});
test("页面降价只作线索，复查失败保留读数，验证后暂停自动重试", async () => {
  const t = { currency: "CNY" };
  const p = {
    kind: "酒店",
    query: "假日酒店",
    match: "大床房",
    link: "https://hotels.ctrip.com/hotels/1.html?checkin=2099-01-01&checkout=2099-01-03&rooms=1&adult=2",
    dateIn: "2099-01-01",
    dateOut: "2099-01-03",
    adults: 2,
    hours: 3,
    target: 900,
    observe: true,
  };
  assert.throws(() => pageWatch(t, { ...p, adults: 3 }));
  const w = pageWatch(t, p);
  t.watches = [w];
  let i = 0;
  const run = attachPrices(
    { prepare: () => ({ all: () => [] }) },
    () => t,
    () => {},
    async () => {
      i++;
      if (i > 2) return { reason: "需验证", loginRequired: true };
      return {
        offers: [
          {
            hotel: "假日酒店",
            name: "大床房",
            snippet: "假日酒店 大床房",
            label: "每晚均价",
            currency: "CNY",
            price: i === 1 ? 500 : 399,
          },
        ],
      };
    },
  );
  await run("a", w.id, true);
  await run("a", w.id, true);
  assert.ok(w.change);
  assert.equal(w.notice, false);
  assert.equal(w.history.length, 0);
  await run("a", w.id, true);
  w.next = 0;
  await run("a", w.id);
  assert.equal(i, 3);
  assert.equal(w.observations[0].price, 399);
});
test("抖音单一作品链接丢弃动态流里的无关参数", () => {
  assert.equal(
    sourceLink(
      "https://www.douyin.com/?modal_id=123456789012345&extra=1",
      "guide",
    ).safe,
    "https://www.douyin.com/video/123456789012345",
  );
});
test("旅行前夜简报按小队时区只发一次，改动更新正文，不含票务备注", (ctx) => {
  const { t, monitor, id, send } = group(ctx);
  t.monitor = settings({
    zone: "Asia/Shanghai",
    lead: 0,
    rain: 50,
    morning: "09:30",
    evening: "20:30",
    quietStart: "22:30",
    quietEnd: "07:00",
  });
  const at = Date.parse("2098-12-31T12:30Z");
  t.items[0].time = "11:00";
  t.meet = t.items[0].title;
  t.reservations = [
    {
      d: 0,
      id: "flight",
      kind: "航班",
      date: t.start,
      title: "票号隐私",
      time: "01:30",
      buffer: 120,
      approach: 50,
      note: "私人行李",
    },
  ];
  monitor.update(t, { id, brief: true });
  assert.match(send("订阅"), /已订阅/);
  assert.match(send("订阅状态"), /次日准备 20:30/);
  const entries = () =>
    monitor.inbox(t, "a", true).rows.filter((x) => x.topic === "brief");
  monitor.sync(t, at - 60000);
  assert.equal(entries().length, 0);
  monitor.sync(t, at);
  const first = entries()[0];
  assert.ok(first);
  assert.match(first.send, /今晚 22:40/);
  assert.doesNotMatch(first.send, /隐私|私人/);
  t.meet = "东门";
  monitor.sync(t, at + 60000);
  assert.equal(entries()[0].seq, first.seq);
  assert.match(entries()[0].send, /东门/);
  assert.equal(
    monitor
      .inbox(t, "a", true)
      .links[0].queue.filter((x) => x.seq === first.seq).length,
    1,
  );
  monitor.sync(t, at + 180 * 60000);
  assert.equal(entries().length, 0);
  monitor.sync(t, at + 13 * 3600000);
  assert.equal(entries()[0].ref, "0");
  assert.match(entries()[0].title, /今日行程/);
  assert.throws(() => settings({ ...t.monitor, evening: "25:00" }));
});
