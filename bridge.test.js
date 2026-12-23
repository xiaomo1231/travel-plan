import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "./plugins/escape-trip/index.js";

test("聊天插件与真实本地网关 · 会话隔离、候选账单、角色授权、解绑", async (ctx) => {
  let port = "0";
  process.env.TRIP_GATEWAY_KEY = "test-only-123456789012345678";

  const child = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      PORT: port,
      HOST: "127.0.0.1",
      HOST_KEY: "",
      TRIP_PUBLIC_URL: "https://trip.example.org",
      DATA_DIR: mkdtempSync(join(tmpdir(), "trip-")),
    },
  });
  ctx.after(() => child.kill());
  const [output] = await once(child.stdout, "data", {
    signal: AbortSignal.timeout(5000),
  });
  port = String(output).trim().split(" ").at(-1);
  process.env.TRIP_URL = "http://127.0.0.1:" + port;
  let cmd;
  plugin.register({
    registerCommand: (c) => {
      cmd = c;
    },
  });
  assert.equal(cmd.name, "trip");
  const qq = {
    channel: "qqbot",
    accountId: "a",
    from: "qqbot:group:123",
    isAuthorizedSender: true,
  };
  const weixin = {
    channel: "openclaw-weixin",
    accountId: "b",
    from: "wx-friend",
    isAuthorizedSender: true,
  };
  const chat = async (args, context = qq) =>
    (await cmd.handler({ ...context, args })).text;
  const call = async (action, p) =>
    (
      await fetch(process.env.TRIP_URL + "/api", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...p, action }),
      })
    ).json();
  const id = await call("create", {
    title: "山城周末",
    city: "重庆",
    size: 2,
    budget: 1200,
    name: "队长",
    currency: "CNY",
    meet: "北广场",
    start: "2027-03-01",
    end: "2027-03-03",
  });
  const member = await call("join", { code: id.code, name: "队员" });
  let rev = (await call("get", id)).rev;
  const pin = (await chat("绑定")).match(/[A-F0-9]{12}/)[0];
  assert.ok((await call("linkChat", { ...member, pin, rev })).error);
  assert.ok((await call("platforms", member)).error);
  assert.ok((await call("desktop", member)).error);
  const linked = await call("linkChat", { ...id, pin, rev });
  assert.equal(linked.links.length, 1);
  assert.match(await chat("集合"), /北广场/);
  assert.doesNotMatch(
    await chat("集合", { ...qq, isAuthorizedSender: false }),
    /北广场/,
  );
  assert.doesNotMatch(
    await chat("集合", { ...qq, from: "qqbot:group:456" }),
    /北广场/,
  );
  assert.doesNotMatch(await chat("集合", weixin), /北广场/);
  assert.match(
    await chat("攻略 https://www.bilibili.com/video/BV12/?p=2&token=private"),
    /送交/,
  );
  assert.match(
    await chat("攻略 https://www.bilibili.com/video/BV12/?p=2"),
    /已经/,
  );
  assert.equal((await call("get", member)).guideInbox.length, 0);
  const pending = await call("get", id);
  assert.equal(
    pending.guideInbox[0].url,
    "https://www.bilibili.com/video/BV12/?p=2",
  );
  assert.ok(
    (
      await call("dismissGuide", {
        ...member,
        id: pending.guideInbox[0].id,
        rev: pending.rev,
      })
    ).error,
  );
  assert.equal(
    (
      await call("dismissGuide", {
        ...id,
        id: pending.guideInbox[0].id,
        rev: pending.rev,
      })
    ).guideInbox.length,
    0,
  );
  assert.match(
    await chat(
      "送查价 酒店 https://hotels.ctrip.com/hotels/112.html?checkin=2027-03-01&xsec_token=private",
    ),
    /送交队长/,
  );
  assert.match(
    await chat("送查价 机票 https://hotel.meituan.com/hotel/112"),
    /未新增/,
  );
  assert.equal((await call("get", member)).priceInbox.length, 0);
  const listing = await call("get", id);
  assert.equal(listing.priceInbox.length, 1);
  assert.doesNotMatch(listing.priceInbox[0].url, /private/);
  assert.ok(
    (
      await call("dismissListing", {
        ...member,
        id: listing.priceInbox[0].id,
        rev: listing.rev,
      })
    ).error,
  );
  assert.equal(
    (
      await call("dismissListing", {
        ...id,
        id: listing.priceInbox[0].id,
        rev: listing.rev,
      })
    ).priceInbox.length,
    0,
  );
  assert.match(await chat("报告现场 2 排队 20"), /私聊/);
  const channelMessage = { ...qq, messageId: "fixture-message-one" };
  assert.match(await chat("记账 12.05 晚饭", channelMessage), /尚未入账/);
  assert.match(await chat("记账 12.05 晚饭", channelMessage), /未重复提交/);
  assert.match(await chat("记账 12.05 晚饭"), /相同草稿/);
  let trip = await call("get", id);
  assert.equal(trip.bills.length, 0);
  assert.equal(trip.drafts.length, 1);
  assert.equal((await call("get", member)).drafts.length, 0);
  let bill = await call("bill", {
    ...id,
    rev: trip.rev,
    draft: trip.drafts[0].id,
    payer: trip.me,
    who: [trip.me],
    amount: 12.05,
    title: "晚饭",
  });
  assert.equal(bill.bills[0].cents, 1205);
  assert.equal(bill.drafts.length, 0);
  assert.match(await chat("记账 12.05 晚饭", channelMessage), /未重复提交/);
  assert.match(await chat("还剩几站？"), /还剩/);
  await call("unlinkChat", { ...id, rev: bill.rev, id: linked.links[0].id });
  assert.doesNotMatch(await chat("集合"), /北广场/);
  const demo = await call("create", { demo: true });
  const wxPin = (await chat("绑定", weixin)).match(/[A-F0-9]{12}/)[0];
  await call("linkChat", {
    ...demo,
    pin: wxPin,
    rev: (await call("get", demo)).rev,
  });
  assert.match(await chat("集合", weixin), /11:00/);
  assert.doesNotMatch(
    await chat("集合", { ...weixin, chatType: "group" }),
    /11:00/,
  );
  assert.match(await chat("攻略 http://localhost/internal", weixin), /请发送/);
  assert.match(await chat("攻略 https://v.douyin.com/abc/", weixin), /送交/);
  assert.match(
    await chat(
      "送查价 机票 https://flights.ctrip.com/online/list/oneway-sha-ckg?depdate=2029-05-20&adult=2",
      weixin,
    ),
    /送交队长/,
  );
  assert.match(await chat("查价", weixin), /还没有/);
  const qqPerson = {
    ...qq,
    from: "qqbot:c2c:travelFriend",
    chatType: "direct",
  };
  for (const channel of [qq, qqPerson]) {
    const pin = (await chat("绑定", channel)).match(/[A-F0-9]{12}/)[0];
    const bind = await call("linkChat", {
      ...demo,
      pin,
      rev: (await call("get", demo)).rev,
    });
    assert.ok(!bind.error, bind.error);
  }
  for (const channel of [qqPerson, weixin]) {
    const pin = (await chat("认领", channel)).match(/[A-F0-9]{12}/)[0];
    const claim = await call("chatConnect", { ...demo, pin });
    assert.ok(!claim.error, claim.error);
  }
  const books = await call("get", demo);
  assert.match(await chat("我的接驳"), /私聊/);
  assert.match(await chat("我的接驳", weixin), /抵达|接驳|集合/);
  for (const channel of [qqPerson, weixin]) {
    assert.match(await chat("第1天第2站", channel), /解放碑/);
    assert.match(await chat("那打车要多久？", channel), /北广场.*解放碑/);
    assert.match(await chat("再下一站呢", channel), /较场口/);
    assert.match(await chat("晚餐我付了68元", channel), /确认垫付/);
  }
  assert.match(await chat("晚餐我付了68元", qq), /私聊/);
  assert.match(await chat("那打车要多久", qq), /群里请带上/);
  const roomId = books.links.find((x) => x.kind === "微信私聊").id;
  const scope = { ...demo, d: 0, rev: books.rev, chats: [roomId] };
  assert.ok((await call("shareDay", { ...scope, chats: ["fake"] })).error);
  const book = await call("shareDay", scope);
  assert.ok(book.token, book.error);
  const tag = roomId.slice(-8).toUpperCase();
  assert.ok((await chat("会话编号", weixin)).includes(tag));
  const permissions = await call("dayAccess", { ...demo, d: 0 });
  assert.ok(permissions.rooms[0].includes(tag));
  assert.ok(!JSON.stringify(permissions).includes(book.token));
  assert.ok(
    (await chat("路书 1", weixin)).includes(
      "https://trip.example.org/#day=" + book.token,
    ),
  );
  for (const other of [qq, qqPerson])
    assert.doesNotMatch(await chat("路书 1", other), /#day=/);
  assert.ok((await call("brief", { share: book.token })).items.length);
  await call("unshare", scope);
  assert.doesNotMatch(await chat("路书 1", weixin), /#day=/);
  assert.ok((await call("brief", { share: book.token })).error);
  const split = (await chat("我垫付 12.50 午餐 分给 1,3", weixin)).match(
    /\/trip (确认垫付 \w+)/,
  )[1];
  assert.match(await chat(split, qqPerson), /过期/);
  assert.match(await chat(split, weixin), /已交队长/);
  const recorded = await call("get", demo);
  assert.equal(recorded.bills.length, books.bills.length);
  assert.equal(recorded.drafts.at(-1).who.length, 2);
  assert.match(await chat("我的垫付", weixin), /午餐/);
  const waiting = await chat("等我", weixin);
  assert.match(waiting, /确认到站/);
  const confirmWait = waiting.match(/\/trip (确认到站 \w+)/)[1];
  assert.match(await chat(confirmWait, qqPerson), /过期/);
  assert.match(await chat(confirmWait, weixin), /没有替大家打卡/);
  assert.match(await chat("到站情况"), /1 人希望等一下/);
  const group = await call("get", demo);
  assert.match(
    (await call("done", { ...demo, rev: group.rev, id: group.items[0].id }))
      .error,
    /等一等/,
  );
  const undoStatus = (await chat("撤回到站", weixin)).match(
    /\/trip (确认到站 \w+)/,
  )[1];
  assert.match(await chat(undoStatus, weixin), /已撤回/);
  assert.match(await chat("到站情况"), /0 人希望等一下/);
  assert.match(await chat("今日站点"), /2 · 13:00 解放碑步行街/);
  const report = (await chat("报告现场 2 排队 35", weixin)).match(
    /\/trip (确认现场 \w+)/,
  )[1];
  assert.match(await chat(report, qqPerson), /过期/);
  assert.match(await chat(report, weixin), /告知/);
  assert.match(await chat("现场"), /解放碑步行街.*35 分钟/);
  const propose = (
    await chat("匿名换站 2 交通茶馆 私聊提议的原因", weixin)
  ).match(/\/trip (确认换站 \w+)/)[1];
  assert.match(await chat(propose, weixin), /已提交/);
  const list = await chat("换站");
  assert.match(list, /解放碑步行街 → 交通茶馆/);
  assert.doesNotMatch(list, /私聊提议的原因/);
  const support = (await chat("赞同换站 1", qqPerson)).match(
    /\/trip (确认赞同换站 \w+)/,
  )[1];
  assert.match(await chat(support, qqPerson), /已赞同/);
  assert.match(await chat("换站"), /1 人赞同/);
  const before = await call("get", demo);
  assert.equal(before.ideas[0].by, "");
  assert.equal(before.items[1].title, "解放碑步行街");
  const decision = await call("decide", {
    ...demo,
    id: before.ideas[0].id,
    accept: false,
    rev: before.rev,
  });
  assert.equal(decision.ideas[0].status, "保留原计划");
  assert.match(await chat("换站"), /暂时没有/);
  const current = await call("get", demo);
  const quote = await call("webWatch", {
    ...demo,
    rev: current.rev,
    kind: "酒店",
    link: "https://hotels.ctrip.com/hotels/1.html",
    query: "测试酒店",
    match: "双床",
    dateIn: "2098-10-02",
    dateOut: "2098-10-03",
    amount: 650,
    adults: 2,
    hours: 12,
    target: 620,
    checkedPrice: true,
    detail: "测试私有备注",
  });
  assert.ok(!quote.error, quote.error);
  const text = await chat("酒店价格", weixin);
  assert.match(text, /CNY 650/);
  assert.doesNotMatch(text, /测试私有备注|https:/);
  assert.match(await chat("通勤 1", weixin), /已排路程 75 分钟/);
  assert.match(await chat("行李", weixin), /先去.*酒店寄存/);
  assert.match(await chat("几点出发", weixin), /前出发/);
  assert.match(await chat("记账 15 行李寄存", weixin), /尚未入账/);
  const beforeShares = await call("get", demo);
  const item = "https://www.bilibili.com/video/BV7788?p=2&secret=PRIVATE";
  assert.match(
    await chat("收集 " + item + " https://localhost/private", weixin),
    /未新增/,
  );
  assert.equal(
    (await call("get", demo)).guideInbox.length,
    beforeShares.guideInbox.length,
  );
  const mixed = await chat(
    "收集 分享给你 " +
      item +
      " https://hotels.ctrip.com/hotels/654321.html?session=PRIVATE https://live.douyin.com/678912",
    qq,
  );
  assert.match(mixed, /攻略 1 条、酒店 1 条、优惠 1 条/);
  assert.match(await chat(item, weixin), /已经/);
  const shared = await call("get", demo);
  assert.equal(shared.guideInbox.length, beforeShares.guideInbox.length + 1);
  assert.equal(shared.priceInbox.length, beforeShares.priceInbox.length + 2);
  assert.doesNotMatch(
    JSON.stringify([shared.guideInbox, shared.priceInbox]),
    /PRIVATE/,
  );
  assert.equal(shared.guideInbox[0].url, item.split("&")[0]);
  assert.equal(shared.watches.length, beforeShares.watches.length);
  const newWish = await chat("需求 AI 想逛街头美术馆", qqPerson);
  const challenge = newWish.match(/\/trip (确认需求 \w+)/)[1];
  assert.match(await chat(challenge, weixin), /过期/);
  assert.match(await chat(challenge, qqPerson), /已保存/);
  assert.match((await call("get", demo)).profile.wish, /街头美术馆/);
  assert.doesNotMatch(
    await chat("集合", { ...weixin, from: "different" }),
    /北广场/,
  );
});

test("QQ 机器人账号、群和私聊使用不同的会话标识", async () => {
  const { resolveChat } = await import("./plugins/escape-trip/index.js");
  const ctx = {
    channelId: "qqbot",
    from: "qqbot:group:ABC",
    accountId: "first",
    isAuthorizedSender: true,
  };
  const a = resolveChat(ctx);
  assert.equal(a.kind, "QQ群");
  const b = resolveChat({ ...ctx, from: "qqbot:c2c:ABC" });
  assert.equal(b.kind, "QQ私聊");
  assert.equal(
    resolveChat({ ...ctx, from: "qqbot:c2c:ABC", chatType: "group" }),
    null,
  );
  assert.notEqual(a.room, b.room);
  assert.notEqual(a.room, resolveChat({ ...ctx, accountId: "second" }).room);
  assert.equal(resolveChat({ ...ctx, from: "qqbot:group:ABC:other" }), null);
  assert.equal(resolveChat({ ...ctx, isAuthorizedSender: false }), null);
});
