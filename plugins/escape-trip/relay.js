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
import { randomUUID, createHash } from "node:crypto";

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
// Only retry a write when this provider supplied a stable message identifier.
// Conversation IDs and message contents never leave this plugin as identifiers.
export function deliveryEvent(chat, ctx, q) {
  const id = ctx.messageId ?? ctx.message?.id;
  if (!(
    (typeof id === "string" && id.trim() && id.length <= 512) ||
    Number.isSafeInteger(id)
  ))
    return;
  if (
    !/^(?:提交避雨|到站|等我|在路上|撤回到站|记账|收集\s|https?:\/\/|攻略\s|送查价|确认|需求\s|通勤\s+(?:AI|队长)|我垫付|我?到了|出发|迟到|投票|选日|撤票|报告现场|建议换站|匿名换站|赞同换站|撤回赞同|解除认领|取消操作)/i.test(
      q,
    )
  )
    return;
  return createHash("sha256")
    .update(JSON.stringify([chat.room, String(id)]))
    .digest("hex");
}
export async function command(chat, ctx, send = call) {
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
  const event = deliveryEvent(chat, ctx, q);
  const request = { ...chat, q, event };
  let text;
  try {
    text = await send(request);
  } catch (e) {
    if (!event || !["TimeoutError", "AbortError"].includes(e.name)) throw e;
    text = await send(request);
  }
  if (file && q === "退订") await forgetDestination(file);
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
  return deliveryStatus(JSON.parse(stdout));
}
export function deliveryStatus(out) {
  const rows = [out, out?.payload, out?.result, out?.payload?.result].filter(
    Boolean,
  );
  if (
    rows.some(
      (r) => r.error || r.ok === false || r.success === false || r.dryRun,
    )
  )
    return false;
  if (
    rows.some(
      (r) =>
        r.ok === true ||
        r.success === true ||
        (typeof r.messageId === "string" && r.messageId.trim()) ||
        Number.isSafeInteger(r.messageId),
    )
  )
    return true;
  return null;
}
async function forgetDestination(file) {
  await Promise.all([file, file + ".ack"].map((f) => rm(f, { force: true })));
}
// An interrupted return path is not permission to send the chat message again.
// Journal only the opaque delivery id and its outcome, never text or tokens.
async function confirmDelivery(file, chat, next) {
  const path = file + ".ack";
  let receipt = next;
  if (!receipt) {
    try {
      receipt = JSON.parse(await readFile(path, "utf8"));
    } catch (e) {
      if (e.code === "ENOENT") return;
      throw e;
    }
  }
  if (
    !/^[a-f0-9-]{36}$/.test(receipt.claim) ||
    ![true, false, null].includes(receipt.ok)
  )
    throw Error("无法核对上次回执");
  if (next) {
    const temp = join(dir, randomUUID() + ".tmp");
    try {
      await writeFile(temp, JSON.stringify(receipt), {
        mode: 0o600,
        flag: "wx",
      });
      await rename(temp, path);
    } catch {
      // Even if disk space is exhausted, attempt the live acknowledgement.
      await rm(temp, { force: true }).catch(() => {});
    }
  }
  const response = await call({
    ...chat,
    op: "ack",
    claim: receipt.claim,
    ok: receipt.ok,
  });
  if (!response || (!response.forget && typeof response.ok !== "boolean"))
    throw Error("回执未确认");
  await rm(path, { force: true });
  return response;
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
            await forgetDestination(file);
            continue;
          }
          if ((await confirmDelivery(file, chat))?.forget) {
            await forgetDestination(file);
            continue;
          }
          if (!timer) return;
          const item = await call({ ...chat, op: "claim" });
          if (item.forget) {
            await forgetDestination(file);
            continue;
          }
          if (!item.claim || !item.text || !timer) continue;
          const ok = await deliver(r, item.text).catch(() => null);
          if (
            (await confirmDelivery(file, chat, { claim: item.claim, ok }))
              ?.forget
          )
            await forgetDestination(file);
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
