import { weatherWindows } from "./weather.js";
import { activeStay } from "./stay.js";
import { day, days } from "./core.js";
import { plan, dayList, mins, clock, straight, leaveBy } from "./legs.js";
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
export function rolls(t, d, now = Date.now()) {
  const meet = meetFor(t, d),
    entries = t.rollDays?.[d] || {};
  return Object.fromEntries(
    t.members.flatMap((m) => {
      const x = entries[m.id] || t.roll?.[m.id];
      if (
        x?.waitAtStop &&
        (now - x.at >= 7200000 ||
          !t.rendezvous?.people?.[m.id] ||
          meet.stop?.done)
      )
        return [];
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
// Relative to local midnight on the reservation date. A negative value is the previous evening.
export function accessTime(t, r, person) {
  const target = commitment(t, r);
  const manual = Number.isInteger(r.approach) && r.approach > 0;
  const route = r.stop ? plan(t, r.d) : null;
  const i =
    route?.items.findIndex((s) => s.id === r.stop && s.title === r.stopTitle) ??
    -1;
  const leg = i > 0 ? route.legs[i - 1] : null;
  const hotel = i === 0 ? activeStay(t, r.d, person)?.out : null;
  const ride = leg?.choice;
  const travel = manual ? r.approach : (ride?.minutes ?? hotel?.minutes);
  const extra = manual
    ? 0
    : (leg?.pref.buffer ??
      (hotel && !hotel.same ? (t.traffic?.buffer ?? 8) : 0));
  const risk = [];
  if (target.risk) risk.push(target.risk);
  const from = manual
    ? "自行预留"
    : ride
      ? leg.a.title
      : hotel?.mode
        ? "计划住处"
        : "";
  const leave =
    travel == null
      ? null
      : Math.min(
          target.due - travel - extra,
          i >= 0 ? leaveBy(t, route.items[i], travel + extra) : Infinity,
        );
  if (
    leave != null &&
    leg &&
    !leg.a.done &&
    !manual &&
    mins(leg.a.time) + leg.stay + leg.rest > leave
  )
    risk.push("上一站按计划结束会来不及，请提早离开");
  if (
    leave != null &&
    hotel &&
    !manual &&
    t.rhythm?.beginAt &&
    leave < mins(t.rhythm.beginAt)
  )
    risk.push("需早于平常出门");
  if (!manual && travel == null && r.stop && i >= 0) risk.push("抵达路程待查");
  if (r.kind === "航班" && r.buffer < 120)
    risk.push("到场预留不足两小时，请核对航司要求");
  return {
    ...target,
    leave,
    travel,
    extra,
    from,
    risk: risk.join("。"),
    arrived: i >= 0 && !!route.items[i].done,
    hint: leave == null ? "" : clock(leave) + " 前出发",
    manual,
  };
}
export function preparation(t, d, person) {
  return dueList(t, d + 1)
    .filter((r) => !r.done)
    .map((r) => ({ r, v: accessTime(t, r, person) }))
    .filter(({ v }) => !v.arrived && (v.leave ?? v.due) < 0);
}
export function delaySummary(t, d) {
  const meet = meetFor(t, d),
    status = rolls(t, d);
  const late = Object.values(status).filter(
    (s) =>
      (s.state === "可能迟到" && !s.waitAtStop) ||
      (s.state === "已出发" && s.eta && meet.time && s.eta > meet.time),
  );
  const latest = late
    .flatMap((s) => (s.eta ? [s.eta] : []))
    .sort()
    .at(-1);
  const extra =
    latest && meet.time ? Math.max(0, mins(latest) - mins(meet.time)) : 0;
  const summary = late.length
    ? late.length +
      " 人可能迟到" +
      (latest ? " · 已报最晚 " + latest + " 到" : "")
    : "";
  return { count: late.length, latest, extra, summary };
}
export const reportText = (r) =>
  r.state +
  (r.state === "排队较长" && r.wait ? " · 约 " + r.wait + " 分钟" : "");
export function onDay(t, d, now = Date.now()) {
  const local = tripClock(t, now),
    today = d === local.index;
  const route = plan(t, d);
  const index = route.items.findIndex((x) => !x.done),
    next = route.items[index];
  const inbound = route.legs[index - 1],
    ride = inbound?.choice;
  const fromHotel = index === 0 ? activeStay(t, d, t.me)?.out : null;
  const leave = next
    ? (ride?.latest ?? fromHotel?.leave ?? leaveBy(t, next))
    : null;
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
    fromHotel,
    leave,
    gap,
    meet,
    status,
    booked,
    open,
    group,
    reports,
    queueReport: reports.find(
      (r) => r.id === next?.id && r.state === "排队较长" && r.wait,
    ),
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
// Compare the same completed portion and same-day matches used when switching variants.
export function variantReview(t, d, items) {
  const old = t.items.filter((x) => x.d === d && !x.done);
  const done = t.items.filter((x) => x.d === d && x.done);
  const proposed = items
    .filter((x) => !x.done)
    .map((s, i) => {
      const matches = old.filter((x) => x.title === s.title);
      const prior =
        matches.find((x) => x.time === s.time) ||
        (matches.length === 1 &&
        items.filter((x) => x.title === s.title).length === 1
          ? matches[0]
          : null);
      return {
        ...s,
        id: prior?.id || s.id || "preview" + i,
        loc: s.loc || prior?.loc,
        d,
      };
    });
  const trip = { ...t, items: [...done, ...proposed] };
  const route = plan(trip, d),
    stay = activeStay(trip, d);
  const missing =
    route.legs.filter((x) => !x.choice).length +
    (stay?.edges.filter((x) => !x.mode).length || 0) +
    (stay?.unmapped || 0);
  const issues = [
    ...route.warnings,
    ...bookingWarnings(t, d, proposed),
    ...(stay?.warnings || []),
  ];
  for (const s of weatherWindows(trip, d).affected)
    if (s.exposure !== "小雨照常")
      issues.push(s.time + " " + s.title + " 时段降水概率最高 " + s.peak + "%");
  const meet = meetFor(t, d),
    first = route.items[0];
  if (
    meet.confirmed &&
    !done.length &&
    (!first ||
      first.title !== meet.place ||
      (meet.time && first.time !== meet.time))
  )
    issues.push("请核对已确认的集合地点和时间");
  if (missing) issues.push(missing + " 段路程待查");
  for (const x of route.legs)
    if (x.late && !x.b.done)
      issues.push(x.b.title + " 可能晚 " + x.late + " 分钟");
  return {
    ...route,
    minutes: stay?.combined ?? route.minutes,
    missing,
    warnings: [...new Set(issues)],
  };
}
export const types = ["车票", "航班", "住宿", "门票", "餐厅", "行李", "其他"];

// Link the two entry points only while the confirmed meeting is the first
// unfinished stop. A personal signal never sets the team's shared done flag.
export function stopParty(t, now = Date.now()) {
  if (!t?.start || !t.end || !t.items?.length) return null;
  const local = tripClock(t, now);
  if (!local.active) return null;
  const list = dayList(t, local.index),
    index = list.findIndex((x) => !x.done);
  if (index < 0) return null;
  const stop = list[index],
    meet = meetFor(t, local.index),
    meeting = meet.confirmed && meet.stop?.id === stop.id,
    key = JSON.stringify([
      local.date,
      meeting ? meet.key : null,
      stop.id,
      stop.time,
      stop.title,
      stop.loc || null,
    ]);
  const data = t.rendezvous?.key === key ? t.rendezvous.people : {};
  const people = Object.fromEntries(
    (t.members || []).flatMap(({ id }) =>
      data[id] && data[id].at <= now && now - data[id].at < 7200000
        ? [[id, data[id]]]
        : [],
    ),
  );
  const waiting = Object.entries(people).filter(([, v]) => v.state === "等我");
  const arrived = Object.values(people).filter(
    (v) => v.state === "已到站",
  ).length;
  return {
    stop,
    key,
    people,
    meeting,
    number: index + 1,
    waiting: waiting.length,
    arrived,
    ack: waiting.length
      ? JSON.stringify(waiting.map(([id, v]) => [id, v.at]))
      : "",
  };
}
export function updateParty(t, me, p, now = Date.now()) {
  const current = stopParty(t, now);
  if (!current || current.key !== p.stopKey)
    throw Error("下一站已变，请重新核对");
  if ((current.people[me]?.at || 0) !== p.previous)
    throw Error("你的到站状态已更新，请重新核对");
  if (
    !["已到站", "在路上", "等我", "撤回"].includes(p.state) ||
    !t.members.some((y) => y.id === me)
  )
    throw Error("请核对到站状态");
  if (p.state === "撤回" && !current.people[me])
    throw Error("当前没有可撤回的到站状态");
  if (p.state === "撤回") delete current.people[me];
  else current.people[me] = { state: p.state, at: now };
  t.rendezvous = { key: current.key, people: current.people };
  if (current.meeting) {
    const d = current.stop.d,
      meet = meetFor(t, d),
      old = rolls(t, d, now)[me];
    if (p.state === "撤回") {
      if (t.roll?.[me]?.key === meet.key) delete t.roll[me];
      if (t.rollDays?.[d]) delete t.rollDays[d][me];
    } else {
      const result = {
        d,
        meet: meet.place,
        key: meet.key,
        at: now,
        state: { 已到站: "已到达", 在路上: "已出发", 等我: "可能迟到" }[
          p.state
        ],
        ...(p.state === "等我" ? { waitAtStop: true } : {}),
        eta: p.state === "已到站" ? "" : old?.eta || "",
        detail: old?.detail || "",
      };
      (t.roll ??= {})[me] = result;
      ((t.rollDays ??= {})[d] ??= {})[me] = result;
    }
  }
}
export function checkParty(t, id, ack) {
  if (!t.rendezvous) return;
  const party = stopParty(t);
  if (party?.stop.id === id && party.waiting && ack !== party.ack)
    throw Error("还有队友请大家等一等，请刷新后在下一站单独确认打卡");
}
// Only progress additions can be combined. Reversals and bills need their
// original, individual review. Validate the complete selection before writing.
export function progressChecks(t, me, rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 80)
    throw Error("一次可同步 1 至 80 项进度");
  const ids = new Set();
  return rows.map((r) => {
    if (
      !r ||
      !["done", "pack"].includes(r.action) ||
      r.p?.value !== true ||
      typeof r.p.id !== "string" ||
      ids.has(r.action + r.p.id)
    )
      throw Error("请逐条检查待同步的内容");
    const stop = r.action === "done",
      p = r.p;
    ids.add(r.action + p.id);
    const x = (stop ? t.items : t.tasks).find((o) => o.id === p.id);
    if (
      !x ||
      p.wasTitle !== x.title ||
      (stop &&
        (p.wasDay !== x.d ||
          p.wasTime !== x.time ||
          (!x.done && (x.doneAt || null) !== (p.wasDoneAt || null))))
    )
      throw Error("原地点、时间或清单已变动，请单独核对");
    if (stop) checkParty(t, x.id);
    return { x, stop, already: stop ? !!x.done : !!x.checked?.includes(me) };
  });
}
