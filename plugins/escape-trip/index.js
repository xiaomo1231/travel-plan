import { createHash } from "node:crypto";
import { service, command } from "./relay.js";
export function resolveChat(ctx) {
  if (!ctx.isAuthorizedSender) return null;
  const channel = ctx.channelId || ctx.channel;
  const from = ctx.from;
  if (typeof from !== "string" || !from.trim()) return null;
  let kind;
  if (channel === "qqbot" && /^qqbot:group:[^\s:]+$/i.test(from)) kind = "QQ群";
  else if (
    channel === "qqbot" &&
    (!ctx.chatType || ctx.chatType === "direct") &&
    /^qqbot:c2c:[^\s:]+$/i.test(from)
  )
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
    service(api, resolveChat);
    api.registerCommand({
      name: "trip",
      description:
        "出逃计划 · 绑定、私聊认领、报到、投票、垫付与个人账单、集合、住宿、预约、下一站、私聊需求和通勤、方案适配、收集链接、延误试算、今日站点、报告现场、建议换站与赞同、行程、方案、记账、送查价、查价、比价、攻略与进度、晒单与订阅",
      acceptsArgs: true,
      requireAuth: true,
      async handler(ctx) {
        const chat = resolveChat(ctx);
        if (!chat)
          return { text: "未识别到已授权的 QQ 群、QQ 私聊或微信私聊。" };
        const key = process.env.TRIP_GATEWAY_KEY;
        if (!key) return { text: "请管理员配置旅行网关。" };
        try {
          return { text: await command(chat, ctx) };
        } catch {}
        return { text: "无法连接出逃计划，请检查网关地址和密钥。" };
      },
    });
  },
};
