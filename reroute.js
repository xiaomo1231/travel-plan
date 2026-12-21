import { day, days } from "./public/core.js";
import { dayList, plan } from "./public/legs.js";
import {
  meetFor,
  dueList,
  tripClock,
  bookingWarnings,
} from "./public/field.js";

export function remaining(t, p) {
  const d = Number(p.d);
  if (!Number.isInteger(d) || d < 0 || d >= days(t))
    throw Error("请选择当天行程");
  const list = dayList(t, d);
  const open = list.filter((x) => !x.done);
  if (!open.length) throw Error("当天没有待完成的行程");
  const last = list.filter((x) => x.done).at(-1);
  const meet = meetFor(t, d);
  const booked = new Set(
    dueList(t, d)
      .filter((r) => !r.done && r.stop)
      .map((x) => x.stop),
  );
  const chosen = new Set(Array.isArray(p.keep) ? p.keep : []);
  const locked = open.filter(
    (x) =>
      booked.has(x.id) ||
      chosen.has(x.id) ||
      (meet.confirmed && meet.stop === x),
  );
  if (locked.some((x) => last && x.time <= last.time))
    throw Error("已打卡时段里还有固定安排，请先核对进度");
  const local = tripClock(t);
  const earliest = local.index === d ? local.time : "00:00";
  return { d, last, earliest, locked, open, date: day(t, d) };
}

export function normalizeOptions(t, part, options, make) {
  const { d, locked, open, earliest, last } = part;
  const out = [];
  if (!Array.isArray(options)) throw Error("暂未生成备选，请换个要求再试");
  for (const v of options.slice(0, 2)) {
    if (!Array.isArray(v?.items) || v.items.length > 30) continue;
    const stops = [...locked];
    for (const x of v.items) {
      if (
        typeof x?.title !== "string" ||
        !x.title.trim() ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time) ||
        x.time < earliest ||
        (last && x.time <= last.time)
      )
        continue;
      if (stops.some((y) => y.time === x.time || y.title === x.title.trim()))
        continue;
      if (
        t.items.some((y) => y.d === d && y.done && y.title === x.title.trim())
      )
        continue;
      const existing = open.filter((y) => y.title === x.title.trim());
      stops.push(
        make(
          { ...x, d, loc: existing.length === 1 ? existing[0].loc : null },
          t,
        ),
      );
    }
    if (
      !stops.length ||
      stops.length > 40 ||
      new Set(stops.map((x) => x.time)).size !== stops.length
    )
      continue;
    stops.sort((a, b) => a.time.localeCompare(b.time));
    const signature = (list) =>
      JSON.stringify(list.map((x) => [x.time, x.title]));
    if (
      signature(stops) === signature(open) ||
      out.some((x) => signature(x.stops) === signature(stops))
    )
      continue;
    const route = plan(
      {
        ...t,
        items: [...t.items.filter((x) => x.done && x.d === d), ...stops],
      },
      d,
    );
    const issues = [
      ...route.warnings,
      ...bookingWarnings(t, d, stops),
      ...stops
        .filter((x) => x.time < earliest)
        .map((x) => x.title + " 计划时间已过，请先确认"),
      ...route.legs
        .filter((x) => x.late)
        .map((x) => x.b.title + " 可能晚 " + x.late + " 分钟"),
    ];
    out.push({
      title: String(v.name || "临时备选").slice(0, 60),
      reason: String(v.reason || "").slice(0, 500),
      stops,
      removed: open
        .filter((x) => !stops.some((y) => y.title === x.title))
        .map((x) => x.title),
      warnings: [...new Set(issues)],
      minutes: route.minutes,
      missing: route.legs.filter((l) => !l.choice).length,
    });
  }
  if (!out.length)
    throw Error("没有生成与原线不同且满足固定时段的备选，请调整要求");
  return out;
}
