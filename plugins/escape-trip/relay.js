import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const {
  TRIP_RELAY_DIR: dir,
  TRIP_RELAY_CHANNEL: channel,
  TRIP_CLI: cli,
} = process.env;
const push = !!(dir && cli && process.env.TRIP_CHAT_PUSH === "1");
export async function call(payload) {
  const url = new URL(process.env.TRIP_URL || "http://127.0.0.1:4317");
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
          (process.env.TRIP_CONTAINER === "1" &&
            url.href === "http://trip:4317/"))
      ))
  )
    throw Error("网关地址不可用");
  const res = await fetch(new URL("/bridge", url), {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(7000),
    headers: {
      authorization: "Bearer " + process.env.TRIP_GATEWAY_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({ ...payload, channel, push }),
  });
  if (!res.ok) throw Error("网关连接失败");
  return (await res.json()).text;
}
function valid(r) {
  if (
    !push ||
    r.channel !== channel ||
    !/^([a-z0-9_.-]{1,120})?$/i.test(r.accountId)
  )
    return false;
  if (channel === "qqbot")
    return /^qqbot:(c2c|group):[a-z0-9_-]{1,160}$/i.test(r.from);
  return (
    channel === "openclaw-weixin" &&
    /^[a-z0-9_.-]{1,160}@im\.wechat$/i.test(r.from)
  );
}
export async function command(chat, ctx) {
  const q = (ctx.args || "").trim();
  const target = {
    channel: ctx.channelId || ctx.channel,
    accountId: ctx.accountId || "",
    from: ctx.from,
  };
  const canSubscribe = valid(target);
  const file = dir && join(dir, chat.room + ".json");
  if (q === "订阅" && canSubscribe) {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = join(dir, randomUUID() + ".tmp");
    await writeFile(tmp, JSON.stringify(target), { mode: 0o600, flag: "wx" });
    // Activate a local destination only after the server confirms the subscription.
    try {
      const text = await call({ ...chat, q, canSubscribe });
      if (text.startsWith("已订阅")) {
        try {
          await rename(tmp, file);
        } catch {
          await call({ ...chat, q: "退订" });
          return "本机无法保存投递地址，请稍后重新订阅。";
        }
      }
      return text;
    } finally {
      await rm(tmp, { force: true });
    }
  }
  const text = await call({ ...chat, q });
  if (file && q === "退订") await rm(file, { force: true });
  return text;
}
async function stillAllowed(r) {
  if (channel !== "qqbot") return true;
  const cfg = JSON.parse(
    await readFile(process.env.OPENCLAW_CONFIG_PATH, "utf8"),
  ).channels?.qqbot;
  const [, kind, id] = r.from.split(":");
  const list =
    kind.toLowerCase() === "group" ? cfg?.groupAllowFrom : cfg?.allowFrom;
  return (
    Array.isArray(list) &&
    list.some((x) => String(x).toUpperCase() === id.toUpperCase())
  );
}
async function deliver(r, text) {
  const env = { ...process.env };
  for (const key of Object.keys(env))
    if (key.startsWith("TRIP_")) delete env[key];
  const args = [
    cli,
    "message",
    "send",
    "--channel",
    channel,
    ...(r.accountId ? ["--account", r.accountId] : []),
    "--target",
    r.from,
    "--message",
    text,
    "--json",
  ];
  const { stdout } = await promisify(execFile)(process.execPath, args, {
    env,
    windowsHide: true,
    shell: false,
    timeout: 30000,
    maxBuffer: 512000,
  });
  const out = JSON.parse(stdout);
  return (
    !!out &&
    !out.error &&
    !out.payload?.error &&
    out.ok !== false &&
    out.payload?.ok !== false &&
    out.payload?.success !== false &&
    out.success !== false &&
    !out.dryRun
  );
}
export function service(api, resolveChat) {
  if (!channel || !process.env.TRIP_GATEWAY_KEY || !dir) return;
  let timer,
    running = false;
  async function tick() {
    if (running || !timer) return;
    running = true;
    try {
      await call({ op: "pulse" });
      if (!push) return;
      await mkdir(dir, { recursive: true, mode: 0o700 });
      for (const path of await readdir(dir, { withFileTypes: true })) {
        if (!timer) return;
        if (!path.isFile() || !/^[a-f0-9]{64}\.json$/.test(path.name)) continue;
        try {
          const file = join(dir, path.name);
          const r = JSON.parse(await readFile(file, "utf8"));
          if (!valid(r)) continue;
          const chat = resolveChat({
            channel,
            from: r.from,
            accountId: r.accountId,
            isAuthorizedSender: true,
          });
          if (!chat || chat.room + ".json" !== path.name) continue;
          if (!(await stillAllowed(r))) {
            await call({ ...chat, q: "退订" });
            await rm(file, { force: true });
            continue;
          }
          const item = await call({ ...chat, op: "claim" });
          if (item.forget) {
            await rm(file, { force: true });
            continue;
          }
          if (!item.claim || !item.text || !timer) continue;
          const ok = await deliver(r, item.text).catch(() => false);
          await call({ ...chat, op: "ack", claim: item.claim, ok });
        } catch {
          api.logger?.warn?.("暂时无法处理一条旅行订阅");
        }
      }
    } catch {
      api.logger?.warn?.("出逃计划心跳失败，将自动重试");
    } finally {
      running = false;
    }
  }
  api.registerService?.({
    id: "escape-trip-relay",
    start() {
      if (!timer) {
        timer = setInterval(tick, 60000);
        timer.unref?.();
        void tick();
      }
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  });
}
