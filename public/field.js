import { day, days } from "./core.js";
import { plan, dayList, mins, clock, straight } from "./legs.js";
import { coords } from "./map.js";

export function tripClock(t, now = Date.now()) {
  let zone = t.monitor?.zone || t.weather?.zone || "Asia/Shanghai";
  let parts;
  const format = () =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: zone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(now)
        .map((x) => [x.type, x.value]),
    );
  try {
    parts = format();
  } catch {
    zone = "Asia/Shanghai";
    parts = format();
  }
  const date = [parts.year, parts.month, parts.day].join("-"),
    time = parts.hour + ":" + parts.minute;
  const index = (Date.parse(date) - Date.parse(t.start)) / 86400000;
  return {
    date,
    zone,
    time,
    min: mins(time),
    index,
    active: index >= 0 && index < days(t),
  };
}

// A later day's first stop is a suggestion until the captain confirms it.
export function meetFor(t, d) {
  const first = dayList(t, d)[0];
  const saved = t.meetings?.[d];
  const current =
    saved && (!d ? saved.place === t.meet : true) && saved.date === day(t, d)
      ? saved
      : null;
  const place = current?.place || (!d && t.meet) || first?.title || "";
  const stop = first && first.title === place ? first : null;
  const time = current?.time || stop?.time || "";
  const confirmed = !!current || (!d && !!t.meet);
  const key = JSON.stringify([day(t, d), place, time, current?.version || ""]);
  return { place, time, key, confirmed, detail: current?.detail || "", stop };
}
export function rolls(t, d) {
  const meet = meetFor(t, d),
    entries = t.rollDays?.[d] || {};
  return Object.fromEntries(
    t.members.flatMap((m) => {
      const x = entries[m.id] || t.roll?.[m.id];
      return x?.d === d &&
        x.meet === meet.place &&
        (x.key ? x.key === meet.key : !d && !t.meetings?.[d])
        ? [[m.id, x]]
        : [];
    }),
  );
}
export function dueList(t, d) {
  return (t.reservations || [])
    .filter((x) => x.d === d && x.date === day(t, d))
    .sort((a, b) => a.time.localeCompare(b.time));
}
export function commitment(t, r, items = t.items) {
  const item = items.find(
    (x) => x.id === r.stop && x.d === r.d && x.title === r.stopTitle,
  );
  const due = mins(r.time) - r.buffer;
  return {
    due,
    by: clock(due),
    risk: !r.stop
      ? ""
      : !item
        ? "原地点已调整，请重新关联"
        : mins(item.time) > due
          ? "计划到达比预留时间晚 " + (mins(item.time) - due) + " 分钟"
          : "",
  };
}
export function onDay(t, d, now = Date.now()) {
  const local = tripClock(t, now),
    today = d === local.index;
  const route = plan(t, d);
  const index = route.items.findIndex((x) => !x.done),
    next = route.items[index];
  const inbound = route.legs[index - 1],
    ride = inbound?.choice;
  const leave = next ? (ride?.latest ?? mins(next.time)) : null;
  const gap = today && leave != null ? leave - local.min : null;
  const meet = meetFor(t, d),
    status = rolls(t, d);
  const booked = dueList(t, d);
  const open = booked.filter((x) => !x.done);
  const group = (t.groups || []).find(
    (g) =>
      g.d === d && today && g.startAt <= local.time && g.until >= local.time,
  );
  const reports = (t.conditions || []).filter(
    (x) =>
      x.d === d &&
      x.until > now &&
      route.items.some((i) => !i.done && i.id === x.id && i.title === x.title),
  );
  const spent = t.bills
    .filter((x) => x.spentOn === day(t, d))
    .reduce((n, x) => n + x.cents, 0);
  return {
    local,
    today,
    route,
    next,
    inbound,
    ride,
    leave,
    gap,
    meet,
    status,
    booked,
    open,
    group,
    reports,
    spent,
  };
}
export function nearby(t, d, pos) {
  return dayList(t, d)
    .flatMap((x) => {
      const loc = coords(x, t);
      return loc ? [{ x, meters: straight(pos, loc) }] : [];
    })
    .sort((a, b) => a.meters - b.meters);
}
// Surface ticket timing risks before switching the remainder of a day.
export function bookingWarnings(t, d, items) {
  const route = plan(
    {
      ...t,
      items: [
        ...t.items.filter((s) => s.d === d && s.done),
        ...items
          .filter((s) => !s.done)
          .map((s, i) => ({ ...s, id: s.id || "proposed" + i, d })),
      ],
    },
    d,
  );
  const notes = [];
  for (const r of dueList(t, d)) {
    if (r.done) continue;
    const due = mins(r.time) - r.buffer;
    const title = r.title + " · " + clock(due) + " 前到场";
    if (!r.stop) {
      notes.push(title + "，请另核对路程");
      continue;
    }
    const candidates = route.items.filter((x) => x.title === r.stopTitle);
    const s =
      candidates.find((x) => x.id === r.stop) ||
      (candidates.length === 1 ? candidates[0] : null);
    if (!s) {
      notes.push(title + "，关联地点已移除或不唯一");
      continue;
    }
    const leg = route.legs.find((l) => l.b === s);
    if (!s.done && mins(s.time) + (leg?.late || 0) > due)
      notes.push(title + "，调整后可能赶不上");
    else if (!s.done && leg && !leg.choice)
      notes.push(title + "，前一段交通还没核实");
  }
  return notes;
}
export const types = ["车票", "航班", "住宿", "门票", "餐厅", "行李", "其他"];
