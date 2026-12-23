import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  writeFileSync,
  readFileSync,
  readdirSync,
  mkdtempDisposableSync,
} from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { resolveChat } from "./plugins/escape-trip/index.js";
import { makeBridge } from "./bridge.js";
import { createMonitor } from "./monitor.js";

async function until(predicate) {
  for (let i = 0; i < 300; i++) {
    if (predicate()) return;
    await pause(20);
  }
  assert.fail("等待本地网关未收到预期事件");
}

for (const [channel, from] of [
  ["openclaw-weixin", "friend123@im.wechat"],
  ["qqbot", "qqbot:c2c:FRIEND123"],
  ["qqbot", "qqbot:group:GROUP123"],
])
  test(
    from + " · 本地回执断线，重启只补回执，不重发",
    { timeout: 20000 },
    async (ctx) => {
      const db = new DatabaseSync(":memory:");
      const tmp = mkdtempDisposableSync(join(tmpdir(), "local-trip-ack-"));
      const dir = tmp.path;
      const key = "local-fixture-not-real-123456789";
      const config = join(dir, "cfg.json"),
        cli = join(dir, "local.cjs");
      writeFileSync(
        config,
        JSON.stringify({
          channels: {
            qqbot: { groupAllowFrom: ["GROUP123"], allowFrom: ["FRIEND123"] },
          },
        }),
      );
      // No provider SDK, login, secrets or external message delivery. The service
      // invokes a fixture executable, preserving the actual spawn and JSON path.
      writeFileSync(
        cli,
        'const fs=require("node:fs");if(process.env.TRIP_GATEWAY_KEY)process.exit(2);fs.appendFileSync(__dirname+"/log","called\\n");console.log(JSON.stringify({payload:{messageId:"fixture"}}))',
      );
      let bridge,
        deny = true,
        claims = 0,
        failed = 0,
        worker;
      const server = createServer(async (req, res) => {
        const data = [];
        for await (const x of req) data.push(x);
        const input = JSON.parse(Buffer.concat(data));
        if (input.op === "ack" && deny) {
          failed++;
          res.writeHead(503);
          res.end();
          return;
        }
        if (input.op === "claim") claims++;
        const text = bridge.message(req.headers.authorization, input);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ text }));
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const env = {
        TRIP_URL: "http://127.0.0.1:" + server.address().port,
        TRIP_RELAY_DIR: dir,
        TRIP_RELAY_CHANNEL: channel,
        TRIP_GATEWAY_KEY: key,
        TRIP_CLI: cli,
        TRIP_CHAT_PUSH: "1",
        OPENCLAW_CONFIG_PATH: config,
      };
      const before = Object.fromEntries(
        Object.keys(env).map((x) => [x, process.env[x]]),
      );
      Object.assign(process.env, env);
      ctx.after(async () => {
        worker?.stop();
        server.closeAllConnections();
        server.close();
        await pause(10);
        for (const [k, v] of Object.entries(before))
          if (v === undefined) delete process.env[k];
          else process.env[k] = v;
        db.close();
        tmp.remove();
      });
      db.exec("CREATE TABLE trips(code TEXT PRIMARY KEY,json TEXT)");
      const team = {
        city: "重庆",
        code: "temp",
        members: [{ id: "a" }],
        items: [{ d: 0, id: "a", title: "广场", time: "10:00" }],
        start: "2099-10-01",
        end: "2099-10-02",
        profiles: {},
        size: 1,
      };
      const read = () => team;
      const monitor = createMonitor(db, read);
      bridge = makeBridge(db, read, () => monitor.sync(team), monitor);
      const context = {
        channel,
        from,
        isAuthorizedSender: true,
        accountId: "test",
      };
      const chat = resolveChat(context);
      const load = (i) =>
        import("./plugins/escape-trip/relay.js?test=" + from + "-" + i);
      const first = await load(1);
      const send = (args) => first.command(chat, { ...context, args });
      bridge.bind(team, { pin: (await send("绑定")).match(/[0-9A-F]{12}/)[0] });
      const id = bridge.list(team.code)[0].id;
      monitor.update(team, { id, journey: true });
      assert.match(await send("订阅"), /^已订阅/);
      team.conditions = [
        {
          id: "a",
          title: "广场",
          d: 0,
          state: "下雨",
          until: Date.now() + 3600000,
        },
      ];
      monitor.sync(team);
      const state = () =>
        db.prepare("SELECT status FROM pushq WHERE link=?").get(id)?.status;
      assert.equal(state(), "ready");
      const start = (instance) => {
        instance.service({ registerService: (s) => (worker = s) }, resolveChat);
        worker.start();
      };
      start(first);
      await until(() => failed > 0);
      worker.stop();
      const ack = join(dir, chat.room + ".json.ack");
      const receipt = JSON.parse(readFileSync(ack, "utf8"));
      assert.deepEqual(Object.keys(receipt).sort(), ["claim", "ok"]);
      assert.equal(receipt.ok, true);
      db.exec("UPDATE pushq SET claimed=0");
      monitor.tick();
      assert.equal(state(), "unknown");
      deny = false;
      start(await load(2));
      await until(() => claims === 2);
      worker.stop();
      assert.equal(state(), "sent");
      assert.equal(readFileSync(join(dir, "log"), "utf8"), "called\n");
      assert.equal(
        readdirSync(dir).some((x) => x.endsWith(".ack")),
        false,
      );
      assert.match(await send("退订"), /已关闭/);
      assert.equal(state(), undefined);
    },
  );
