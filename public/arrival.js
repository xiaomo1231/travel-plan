import { tripClock, meetFor, rolls } from "./field.js";
import { instant, depart, localTime } from "./companion.js";

// The private departure is expressed in the traveller's own time zone.
// A team meeting can have a different date and time zone.
export function personalDeparture(t, person, now = Date.now()) {
  const p = t.profiles?.[person];
  if (!p?.zone || !p.meetTime) return;
  if (
    p.plannedMeet != null &&
    (p.plannedMeet !== t.meet ||
      (p.plannedMeetTime || "") !== (t.meetings?.[0]?.time || ""))
  )
    return { issue: "集合已调整，请在个人需求里重新核对出发时间。" };
  const at = depart(p);
  if (!Number.isFinite(at))
    return {
      issue: "请核对出发地时区与时间，夏令时切换可能导致时刻不存在或重复。",
    };
  const state = rolls(t, 0, now)[person];
  const sent =
    ["已出发", "已到达"].includes(state?.state) && state.at >= at - 2 * 3600000;
  const until = Math.min(
    at + 30 * 60000,
    at + Math.max(1, Number(p.travel) + Number(p.buffer)) * 60000,
  );
  const label = localTime(at, p.zone) + " 前出门（" + p.zone + "）";
  return {
    at,
    until,
    sent,
    label,
    detail:
      label +
      " · 路程 " +
      p.travel +
      " 分钟，预留 " +
      p.buffer +
      " 分钟" +
      (sent ? " · 已报到" : at < now ? " · 已过建议时间" : ""),
  };
}

export function arrivalAt(t, p) {
  const zone = tripClock(t).zone;
  const at = instant(p.arrival, zone),
    minutes = +p.transfer;
  if (
    at == null ||
    !Number.isInteger(minutes) ||
    minutes < 0 ||
    minutes > 1440 ||
    p.transfer == null ||
    p.transfer === ""
  )
    return null;
  const ms = at + minutes * 60000;
  const { date, time } = tripClock(t, ms);
  return { ms, date, time };
}
export function arrivalPlan(t) {
  const meet = meetFor(t, 0),
    zone = tripClock(t).zone;
  const values = t.members.flatMap((m) => {
    const p = t.profiles?.[m.id];
    if (!p?.shareArrival || p.arrivalKey !== meet.key || p.arrivalZone !== zone)
      return [];
    const v = arrivalAt(t, p);
    return v ? [v] : [];
  });
  if (!values.length) return null;
  const last = values.sort((a, b) => b.ms - a.ms)[0];
  const target = instant(t.start + "T" + meet.time, zone);
  const late =
    target != null ? Math.max(0, Math.round((last.ms - target) / 60000)) : null;
  const count = values.length;
  const summary =
    count +
    "/" +
    t.size +
    " 人分享了预计到场时间，最晚 " +
    (last.date === t.start ? "" : last.date + " ") +
    last.time +
    " 到" +
    (late
      ? "，比集合晚 " + late + " 分钟"
      : target == null
        ? "，集合时间待核对"
        : "") +
    (count < t.size ? "。还有人未分享" : "");
  return { count, summary, late, date: last.date, time: last.time };
}
