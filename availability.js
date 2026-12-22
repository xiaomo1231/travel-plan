// Back off at the trip/provider boundary. Keep raw URLs, headers and
// thrown browser/network text out of the persistent scheduler state.
const minute = 60000;
export function retryDelay(value, now = Date.now()) {
  if (!value) return 0;
  const delay = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return delay > 0 ? Math.min(delay, 7 * 86400000) : 0;
}
export function serviceError(status, after) {
  const retry = retryDelay(after);
  if (status === 429)
    return {
      issue: "limit",
      retry: Math.max(30 * minute, retry),
      reason: "平台限制了请求频率，稍后自动复查",
    };
  if (status >= 500 && status <= 599)
    return {
      issue: "outage",
      retry,
      reason: "平台暂时不可用（" + status + "），稍后自动复查",
    };
  if (status === 403 || status === 401)
    return {
      issue: "access",
      retry,
      reason: "平台拒绝访问，请核对授权或登录状态",
    };
}
export const source = (w) => w.platform || "SerpApi";
export function gate(t, w, now = Date.now()) {
  const g = t.priceHealth?.[source(w)];
  return g?.until > now ? g : undefined;
}
export function recordProvider(t, w, problem, time) {
  const key = source(w),
    previous = t.priceHealth?.[key];
  if (!problem) {
    if (previous && previous.until <= time) delete t.priceHealth[key];
    return;
  }
  const streak =
    previous && time - previous.at < 86400000 ? previous.streak + 1 : 1;
  const delay = Math.max(
    problem.retry || 0,
    problem.issue === "access"
      ? 60 * minute
      : problem.issue === "limit"
        ? 30 * minute
        : 0,
    streak >= 2 ? Math.min(180, 10 * 2 ** Math.min(5, streak - 2)) * minute : 0,
  );
  (t.priceHealth ??= {})[key] = {
    at: time,
    streak,
    issue: problem.issue,
    until: Math.max(time + delay, previous?.until || 0),
  };
}
// A known account challenge pauses other scheduled reads on that platform.
// Expired and paused watches must not permanently block a newer trip date.
export function challenged(t, w, date) {
  return (
    w.page &&
    t.watches.some(
      (x) =>
        x.active &&
        x.page &&
        x.loginRequired &&
        x.date >= date &&
        source(x) === source(w),
    )
  );
}
export function statusText(entry) {
  return (
    {
      limit: "请求频率受限",
      access: "访问被拒绝",
      outage: "服务暂不可用",
      network: "连接不稳定",
    }[entry?.issue] || "连续连接失败"
  );
}
