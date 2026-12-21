import { weatherSummary } from "./weather.js";
import { activeStay, stayLine } from "./stay.js";
import { day, days } from "./core.js";
import { plan, names, clock } from "./legs.js";
import {
  meetFor,
  rolls,
  tripClock,
  dueList,
  accessTime,
  delaySummary,
} from "./field.js";

// Only shared, structured fields. Free-form reservation, member and expense notes stay out.
export function dailyBrief(t, d, now = Date.now()) {
  if (!Number.isInteger(d) || d < 0 || d >= days(t)) return "请核对行程天数";
  const date = day(t, d);
  const local = tripClock(t, now),
    m = meetFor(t, d);
  const v = plan(t, d),
    open = v.items.filter((x) => !x.done),
    next = open[0];
  const count = Object.values(rolls(t, d)).filter(
    (x) => x.state === "已到达",
  ).length;
  const lines = [
    date +
      " · 第 " +
      (d + 1) +
      " 天 · " +
      (v.items.length - open.length) +
      "/" +
      v.items.length +
      " 站已完成",
  ];
  if (m.place)
    lines.push(
      (m.confirmed ? "集合" : "首站参考") +
        "　" +
        [m.time, m.place].filter(Boolean).join(" ") +
        (count ? " · 已到 " + count + " 人" : ""),
    );
  const stay = activeStay(t, d);
  if (stay?.out && next === v.items[0]) lines.push(stayLine(stay.out));
  if (next) {
    lines.push("下一站　" + next.time + " " + next.title);
    const inbound = v.legs.find((x) => x.b === next);
    if (inbound) {
      const c = inbound.choice;
      if (c)
        lines.push(
          "从" +
            inbound.a.title +
            "出发，" +
            names[c.mode] +
            "约 " +
            c.minutes +
            " 分钟" +
            (local.index === d && local.min > c.latest
              ? "，已过建议出发时间，请重新核对"
              : "，建议 " + clock(c.latest) + " 前出发"),
        );
      else lines.push("上一站到这里的路程待核实");
    }
  } else lines.push(v.items.length ? "当天已全部打卡" : "当天还没有安排");
  if (stay?.back) lines.push(stayLine(stay.back));
  const f =
    t.weather &&
    !t.weather.error &&
    now - t.weather.date < 10800000 &&
    t.weather?.forecast?.find((x) => x.date === date);
  if (f && f.rain != null)
    lines.push(
      t.weather.city +
        " · 降水概率 " +
        f.rain +
        "%" +
        (f.high != null ? "，最高 " + f.high + "°C" : ""),
    );
  if (f?.rain >= (t.monitor?.rain ?? 50)) {
    const detail = weatherSummary(t, d, now);
    if (detail) lines.push("按停留时间　" + detail);
  }
  const delay = delaySummary(t, d);
  if (delay.count) lines.push(delay.summary);
  const bookings = dueList(t, d).filter((r) => !r.done);
  if (bookings.length)
    lines.push(
      "到场提醒　" +
        bookings
          .map((x) => {
            const v = accessTime(t, x);
            return (
              x.kind +
              " " +
              (v.hint && !v.arrived ? v.hint + "，" : "") +
              v.by +
              " 前"
            );
          })
          .join("、"),
    );
  for (const g of t.groups || [])
    if (g.d === d) lines.push("分组汇合　" + g.until + " " + g.meet);
  for (const r of t.conditions || [])
    if (
      r.until > now &&
      r.d === d &&
      open.some((x) => x.id === r.id && x.title === r.title)
    )
      lines.push("现场反馈　" + r.title + " · " + r.state);
  const n = (t.variants || []).filter((x) => x.d === d).length;
  if (n) lines.push("当天有 " + n + " 条备选，队长确认前仍按主线走");
  return lines.join("\n").slice(0, 1450);
}
