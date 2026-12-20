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
  assert.match(await chat("记账 12.05 晚饭"), /尚未入账/);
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
  assert.match(await chat("通勤 1", weixin), /已排路程 75 分钟/);
  assert.match(await chat("行李", weixin), /先去.*酒店寄存/);
  assert.match(await chat("几点出发", weixin), /前出发/);
  assert.match(await chat("记账 15 行李寄存", weixin), /尚未入账/);
  assert.doesNotMatch(
    await chat("集合", { ...weixin, from: "different" }),
    /北广场/,
  );
});
