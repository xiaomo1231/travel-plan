import { createHash } from "node:crypto";
export function resolveChat(ctx) {
  if (!ctx.isAuthorizedSender) return null;
  const channel = ctx.channelId || ctx.channel;
  const from = ctx.from;
  if (typeof from !== "string" || !from.trim()) return null;
  let kind;
  if (channel === "qqbot" && /^qqbot:group:[^\s:]+$/i.test(from)) kind = "QQ群";
  else if (channel === "qqbot" && /^qqbot:c2c:[^\s:]+$/i.test(from))
    kind = "QQ私聊";
  else if (
    channel === "openclaw-weixin" &&
    (!ctx.chatType || ctx.chatType === "direct") &&
    !/@chatroom$/i.test(from)
  )
    kind = "微信私聊";
  else return null;
  const room = createHash("sha256")
    .update(JSON.stringify([channel, ctx.accountId || "default", from]))
    .digest("hex");
  return { room, kind };
}
export default {
  id: "escape-trip",
  name: "出逃计划",
  register(api) {
    api.registerCommand({
      name: "trip",
      description: "出逃计划 · 绑定、集合、下一站、行程、记账、查价、提交攻略",
      acceptsArgs: true,
      requireAuth: true,
      async handler(ctx) {
        const chat = resolveChat(ctx);
        if (!chat)
          return { text: "未识别到已授权的 QQ 群、QQ 私聊或微信私聊。" };
        const key = process.env.TRIP_GATEWAY_KEY;
        if (!key) return { text: "请管理员配置旅行网关。" };
        try {
          const url = new URL(process.env.TRIP_URL || "http://127.0.0.1:4317");
          if (
            url.protocol !== "https:" &&
            !(
              url.protocol === "http:" &&
              ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
            )
          )
            throw Error();
          const result = await fetch(new URL("/bridge", url), {
            method: "POST",
            redirect: "error",
            signal: AbortSignal.timeout(7000),
            headers: {
              authorization: "Bearer " + key,
              "content-type": "application/json",
            },
            body: JSON.stringify({ ...chat, q: ctx.args || "" }),
          });
          if (result.ok) return { text: (await result.json()).text };
        } catch {}
        return { text: "无法连接出逃计划，请检查网关地址和密钥。" };
      },
    });
  },
};
