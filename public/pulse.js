import { day } from "./core.js";
import { tripClock } from "./field.js";
import { routeCity } from "./nights.js";

export function trackWindow(t, w, now = Date.now()) {
  const here = tripClock(
    w.kind === "air" && w.zone
      ? { ...t, monitor: { zone: w.zone } }
      : w.kind === "rail"
        ? { ...t, monitor: { zone: "Asia/Shanghai" } }
        : t,
    now,
  );
  const delta = (Date.parse(w.date) - Date.parse(here.date)) / 86400000;
  if (
    w.kind === "spot" &&
    !t.items.some(
      (x) =>
        x.id === w.stop &&
        x.category === "游玩" &&
        x.title === w.title &&
        !x.done &&
        day(t, x.d) === w.date &&
        routeCity(t, x.d) === w.city,
    )
  )
    return "地点已调整或打卡";
  if (delta < (w.kind === "air" ? -1 : 0)) return "已过期";
  if (delta > (w.kind === "air" ? 1 : w.kind === "rail" ? 14 : 3))
    return "等待开始";
  return "";
}
export function liveTracks(t, now = Date.now()) {
  return (t.tracks || []).filter(
    (w) =>
      w.active &&
      !trackWindow(t, w, now) &&
      w.result &&
      !w.error &&
      w.validUntil > now,
  );
}
export function trackSummary(t, now = Date.now()) {
  return liveTracks(t, now).map((w) => ({
    date: w.date,
    title: w.title,
    detail: w.result.detail,
    alert: w.result.alert,
    checked: w.checked,
  }));
}
export function trackReply(t, now = Date.now(), date) {
  if (date)
    t = { ...t, tracks: (t.tracks || []).filter((x) => x.date === date) };
  const rows = trackSummary(t, now);
  const failed = (t.tracks || []).filter(
    (w) =>
      w.active &&
      !trackWindow(t, w, now) &&
      !rows.some((x) => x.title === w.title && x.date === w.date),
  );
  const clock = (ms) => {
    const x = tripClock(t, ms);
    return x.date.slice(5) + " " + x.time;
  };
  return (
    [
      ...rows.map(
        (w) =>
          w.date +
          " " +
          w.title +
          " · " +
          w.detail +
          "（" +
          clock(w.checked) +
          " 更新）",
      ),
      ...failed.map((w) => w.title + " · 等待复核，暂无有效结果"),
    ]
      .join("\n")
      .slice(0, 1050) +
    (rows.length || failed.length
      ? "\n请以车站、航司和场馆公告为准。行程未自动改变。"
      : "暂时没有处于查询期的出行动态。")
  );
}
