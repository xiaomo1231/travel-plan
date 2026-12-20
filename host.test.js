import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("自托管创建口令、模拟兼容模型、重启后保留旅行", async (ctx) => {
  const ai = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const payload = JSON.parse(data);
    if (req.url === "/v1/images/generations") {
      assert.equal(req.headers.authorization, "Bearer other-secret");
      assert.equal(payload.model, "illustrator");
      res.end(JSON.stringify({ data: [{ b64_json: "cGl4ZWxz" }] }));
      return;
    }
    if (
      req.url !== "/v1/chat/completions" ||
      req.headers.authorization !== "Bearer fake" ||
      payload.model !== "test"
    )
      res.statusCode = 400;
    const content = Array.isArray(payload.messages[0].content)
      ? { amount: 88, title: "晚餐" }
      : {
          plans: [
            { name: "A", items: [{ title: "车站", time: "10:00", d: 0 }] },
          ],
        };
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify(content) } }],
      }),
    );
  });
  ai.listen(0, "127.0.0.1");
  await once(ai, "listening");
  ctx.after(() => ai.close());
  let port = "0";
  const env = {
    ...process.env,
    PORT: port,
    HOST_KEY: "test-host",
    HOST: "127.0.0.1",
    DATA_DIR: mkdtempSync(join(tmpdir(), "escape-")),
    IMAGE_BASE: "http://127.0.0.1:" + ai.address().port + "/v1",
    AI_BASE: "http://127.0.0.1:" + ai.address().port + "/v1",
  };
  const start = async () => {
    let child = spawn(process.execPath, ["server.js"], { env });
    ctx.after(() => child.kill());
    const [output] = await once(child.stdout, "data", {
      signal: AbortSignal.timeout(5000),
    });
    port = String(output).trim().split(" ").at(-1);

    return child;
  };
  let child = await start();
  const call = async (action, x) =>
    (
      await fetch("http://127.0.0.1:" + port + "/api", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...x, action }),
      })
    ).json();
  assert.ok((await call("create", { demo: true })).error);
  const id = await call("create", { demo: true, hostKey: "test-host" });
  let t = await call("get", id);
  let c = await call("config", {
    ...id,
    rev: t.rev,
    key: "fake",
    model: "test",
  });
  assert.ok(!JSON.stringify(c).includes("fake"));
  let r = await call("generate", { ...id, rev: c.rev, depth: "快速" });
  assert.equal(r.plans[0].name, "A");
  let draft = await call("receipt", {
    ...id,
    img: "data:image/jpeg;base64,AA==",
  });
  assert.equal(draft.amount, 88);
  assert.ok((await call("paint", { ...id, q: "photo" })).error);
  const pic = await call("pictures", {
    ...id,
    rev: r.rev,
    imageModel: "illustrator",
    imageKey: "other-secret",
    mode: "模型生图",
  });
  assert.equal(pic.hasImage, true);
  assert.ok(!JSON.stringify(pic).includes("other-secret"));
  assert.equal((await call("paint", { ...id, q: "photo" })).data, "cGl4ZWxz");
  const exit = once(child, "exit");
  child.kill();
  await exit;
  await start();
  assert.equal((await call("get", id)).plans[0].name, "A");
});
