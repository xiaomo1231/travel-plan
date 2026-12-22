import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { settle, leave } from "./public/core.js";

test("跨日倒推", () =>
  assert.equal(
    leave({ meetTime: "2027-07-01T01:00", travel: 40, buffer: 150 }),
    "2027-06-30 21:50",
  ));
test("三方抵扣含余分", () => {
  let members = ["a", "b", "c"].map((id) => ({ id }));
  assert.deepEqual(
    settle(members, [
      { payer: "a", cents: 100, who: ["a", "b", "c"] },
      { payer: "b", cents: 33, who: ["a"] },
    ]),
    [{ from: "c", to: "a", amount: 33 }],
  );
});
test("队员隔离、并发保护、匿名建议、队长审核与回滚", async (ctx) => {
  let port = "0";
  let server = spawn(process.execPath, ["server.js"], {
    env: {
      ...process.env,
      DATA_DIR: mkdtempSync(join(tmpdir(), "escape-")),
      PORT: port,
      HOST: "127.0.0.1",
      HOST_KEY: "",
    },
  });
  ctx.after(() => server.kill());
  const [output] = await once(server.stdout, "data", {
    signal: AbortSignal.timeout(5000),
  });
  port = String(output).trim().split(" ").at(-1);

  const call = async (action, x) =>
    (
      await fetch("http://127.0.0.1:" + port + "/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...x, action }),
      })
    ).json();
  let c = await call("create", {
    title: "a",
    name: "队长",
    city: "重庆",
    size: 2,
    budget: 1200,
    currency: "CNY",
    start: "2027-01-01",
    end: "2027-01-05",
  });
  let { ticket } = await call("pair", c);
  let second = await call("redeem", { ticket });
  assert.ok((await call("get", second)).captain);
  assert.ok((await call("redeem", { ticket })).error);
  let m = await call("join", { code: c.code, name: "member" });
  assert.ok((await call("draftRecap", { ...m, picks: [] })).error);
  assert.ok(
    (await call("publishRecap", { ...m, edition: "", text: "仅队长可写" }))
      .error,
  );
  const published = await call("publishRecap", {
    ...c,
    edition: "",
    text: "第一篇",
  });
  assert.ok(published.recap.id);
  assert.ok(
    (await call("publishRecap", { ...second, edition: "", text: "旧窗口" }))
      .error,
  );
  assert.equal((await call("get", m)).recap.text, "第一篇");
  assert.ok(
    (
      await call("publishRecap", {
        ...m,
        edition: published.recap.id,
        clear: true,
      })
    ).error,
  );
  assert.equal(
    (
      await call("publishRecap", {
        ...c,
        edition: published.recap.id,
        clear: true,
      })
    ).recap,
    undefined,
  );
  let t = await call("get", m);
  assert.equal(t.captain, false);
  assert.equal(t.browser, false);
  assert.ok((await call("platforms", m)).error);
  assert.ok((await call("platform", { ...m, op: "start", id: "ctrip" })).error);
  assert.ok(
    (await call("platform", { ...m, op: "forget", id: "ctrip" })).error,
  );
  const accounts = (await call("platforms", c)).accounts;
  assert.deepEqual(accounts.map((x) => x.id).sort(), [
    "bili",
    "ctrip",
    "dianping",
    "douyin",
    "meituan",
    "red",
  ]);
  assert.ok(
    (
      await call("findLinks", {
        ...m,
        mode: "攻略",
        sites: ["B站"],
        query: "重庆",
      })
    ).error,
  );
  assert.ok(
    (
      await call("readPage", {
        ...m,
        kind: "discover",
        site: "B站",
        mode: "攻略",
        query: "重庆",
      })
    ).error,
  );
  assert.equal((await call("phoneSettings", m)).active, false);
  assert.ok((await call("readPage", { ...m, kind: "rooms" })).error);
  assert.ok((await call("closePage", m)).error);
  assert.ok((await call("bagAdvice", { ...m, rev: t.rev, d: 0 })).error);
  assert.ok((await call("edit", { ...m, rev: t.rev })).error);
  let r = await call("profile", {
    ...m,
    rev: t.rev,
    scope: "AI",
    wish: "私人需求",
    daily: 61,
    paceNote: "个人节奏隐私",
  });
  assert.ok((await call("task", { ...c, rev: t.rev, title: "旧版" })).error);
  let p = await call("get", c);
  assert.ok(!JSON.stringify(p).includes("私人需求"));
  assert.equal(r.profile.rhythm.daily, 61);
  assert.ok(!JSON.stringify(p).includes("个人节奏隐私"));
  assert.ok(!JSON.stringify(p).includes(m.token));
  let u = await call("edit", {
    ...c,
    rev: r.rev,
    title: "公园",
    time: "12:00",
    d: 0,
  });
  let i = await call("idea", {
    ...m,
    rev: u.rev,
    id: u.items[0].id,
    why: "雨",
    anon: true,
    title: "美术馆",
    time: "13:00",
    d: 0,
  });
  assert.equal(i.ideas[0].by, "");
  assert.equal(i.items[0].title, "公园");
  let v = await call("decide", {
    ...c,
    rev: i.rev,
    id: i.ideas[0].id,
    accept: true,
  });
  assert.equal(v.items[0].title, "美术馆");
  let old = await call("restore", { ...c, rev: v.rev, index: 0 });
  assert.equal(old.items[0].title, "公园");
  assert.ok((await call("shareDay", { ...m, d: 0 })).error);
  const { token: share } = await call("shareDay", { ...c, d: 0 });
  const brief = await call("brief", { share });
  assert.equal(brief.items.length, 1);
  assert.equal(brief.items[0].title, "公园");
  for (const k of [
    "members",
    "profiles",
    "notes",
    "auth",
    "bills",
    "history",
    "links",
    "priceKey",
    "legs",
  ])
    assert.ok(!(k in brief));
  await call("unshare", { ...c, d: 0 });
  assert.ok((await call("brief", { share })).error);
  assert.ok(
    (
      await call("bill", {
        ...m,
        rev: old.rev,
        payer: t.me,
        who: [],
        amount: 12,
        title: "餐",
      })
    ).error,
  );
  const report = await call("condition", {
    ...m,
    rev: old.rev,
    id: old.items[0].id,
    state: "排队较长",
    wait: 28,
    detail: "现场备注不外传",
  });
  assert.ok(!report.error, report.error);
  const plain = await call("shareDay", { ...c, d: 0 });
  assert.equal(
    (await call("brief", { share: plain.token })).items[0].report,
    undefined,
  );
  const shared = await call("shareDay", { ...c, d: 0, reports: true });
  assert.ok((await call("brief", { share: plain.token })).error);
  const payload = await call("brief", { share: shared.token });
  assert.equal(payload.items[0].report.wait, 28);
  assert.doesNotMatch(JSON.stringify(payload), /现场备注不外传|"by"/);
  const idea = await call("idea", {
    ...m,
    id: old.items[0].id,
    rev: report.rev,
    title: "山城博物馆",
    why: "下雨",
    time: "14:00",
    d: 0,
  });
  const done = await call("done", {
    ...c,
    id: old.items[0].id,
    rev: idea.rev,
    value: true,
  });
  assert.match(done.ideas[0].status, /有变/);
  assert.equal(
    (await call("brief", { share: shared.token })).items[0].report,
    undefined,
  );
  assert.ok(
    (await call("vote", { ...m, id: done.ideas[0].id, rev: done.rev })).error,
  );
  assert.ok(
    (
      await call("decide", {
        ...c,
        id: done.ideas[0].id,
        rev: done.rev,
        accept: true,
      })
    ).error,
  );
});
