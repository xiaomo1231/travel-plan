import { tripClock, meetFor } from "./field.js";
import { instant } from "./companion.js";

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
