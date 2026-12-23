import { liveTracks } from "./pulse.js";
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
export function connection(t, p, now = Date.now()) {
  const manual = arrivalAt(t, p);
  if (!manual) return null;
  const original = { ...manual, basis: "手填" };
  if (!p.arrivalTrack) return original;
  const w = liveTracks(t, now).find(
    (x) => x.kind === "air" && x.id === p.arrivalTrack,
  );
  if (!w) return { ...original, issue: "航班动态暂不可用，仅按手填时间参考" };
  if (w.result.disrupted)
    return {
      issue: "航班取消、备降或异常，请重新安排接驳",
      blocked: true,
      until: w.validUntil,
    };
  const arrival = w.result.arrivalMs;
  if (
    !Number.isFinite(arrival) ||
    Math.abs(arrival - (manual.ms - Number(p.transfer) * 60000)) > 36 * 3600000
  )
    return { ...original, issue: "未获得可核对的到港时间，仅按手填时间参考" };
  const ms = arrival + Number(p.transfer) * 60000;
  const { date, time } = tripClock(t, ms);
  return {
    ms,
    date,
    time,
    basis: w.result.actual ? "实际到港" : "预计到港",
    until: w.validUntil,
    arrivalInfo: w.result.arrivalInfo,
  };
}
export function connectionText(t, p, now = Date.now()) {
  if (
    (p?.arrivalZone && p.arrivalZone !== tripClock(t, now).zone) ||
    (p?.arrivalKey && p.arrivalKey !== meetFor(t, 0).key)
  )
    return "集合或时区已变，请在网页重新核对接驳。";
  const eta = p && connection(t, p, now);
  if (!eta) return "请在网页填写抵达时间和接驳分钟数。";
  if (eta.blocked) return eta.issue + "。";
  const zone = tripClock(t, now).zone;
  const target = instant(t.start + "T" + meetFor(t, 0).time, zone);
  const late = target == null ? 0 : Math.ceil((eta.ms - target) / 60000);
  return [
    eta.issue,
    eta.arrivalInfo && eta.arrivalInfo + "（以机场屏显为准）",
    eta.basis + " + 接驳 " + p.transfer + " 分钟",
    "预计 " + eta.date + " " + eta.time + " 到集合处（" + zone + "）",
    late > 0 ? "比集合晚 " + late + " 分钟，请联系同行" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
// A private alert is independent of the opt-in team rollup. A changed
// meeting or a completed check-in makes queued connection messages stale.
export function personalConnection(t, person, now = Date.now()) {
  const p = t.profiles?.[person];
  if (!p?.arrivalTrack || !p.arrivalKey || !p.arrivalZone) return;
  const meet = meetFor(t, 0);
  if (
    p.arrivalKey !== meet.key ||
    p.arrivalZone !== tripClock(t, now).zone ||
    rolls(t, 0, now)[person]?.state === "已到达" ||
    meet.stop?.done
  )
    return;
  const target = instant(t.start + "T" + meet.time, p.arrivalZone);
  const eta = connection(t, p, now);
  if (!eta?.until || (eta.issue && !eta.blocked) || target == null) return;
  const until = Math.min(
    eta.until,
    Math.max(target, eta.ms || target) + 30 * 60000,
  );
  if (now >= until || now < target - 36 * 3600000) return;
  const late = eta.blocked ? 0 : Math.ceil((eta.ms - target) / 60000);
  const actual = eta.basis === "实际到港";
  if (!eta.blocked && !actual && late <= 0) return;
  const title = eta.blocked
    ? "我的航班异常，请另排接驳"
    : late > 0
      ? "我可能赶不上集合"
      : "已到港，核对接驳时间";
  const detail = connectionText(t, p, now);
  const bucket =
    late <= 0 ? 0 : late < 15 ? 1 : late < 30 ? 15 : late < 60 ? 30 : 60;
  return {
    title,
    detail,
    until,
    stamp: JSON.stringify([
      p.arrivalTrack,
      meet.key,
      !!eta.blocked,
      actual,
      bucket,
      eta.arrivalInfo || "",
    ]),
  };
}
export function arrivalPlan(t, now = Date.now()) {
  const meet = meetFor(t, 0),
    zone = tripClock(t).zone;
  const values = t.members.flatMap((m) => {
    const p = t.profiles?.[m.id];
    if (!p?.shareArrival || p.arrivalKey !== meet.key || p.arrivalZone !== zone)
      return [];
    const v = connection(t, p, now);
    return v ? [v] : [];
  });
  if (!values.length) return null;
  const usable = values.filter((x) => !x.blocked);
  const blocked = values.length - usable.length;
  const until = Math.min(...values.map((x) => x.until || Infinity));
  const tracking = {
    ...(Number.isFinite(until) ? { until } : {}),
    ...(blocked ? { blocked } : {}),
  };
  if (!usable.length)
    return {
      ...tracking,
      count: 0,
      summary: "有同行航班异常，到场时间待重新确认。",
    };
  const last = usable.sort((a, b) => b.ms - a.ms)[0];
  const target = instant(t.start + "T" + meet.time, zone);
  const late =
    target != null ? Math.max(0, Math.round((last.ms - target) / 60000)) : null;
  const count = usable.length;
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
    (values.length < t.size ? "。还有人未分享" : "") +
    (blocked ? "。另有同行航班异常，暂未计入" : "") +
    (usable.some((x) => x.until) ? "。已计入近期航班动态" : "") +
    (usable.some((x) => x.issue) ? "。部分航班待查，暂按手填时间" : "");
  return {
    ...tracking,
    count,
    summary,
    late,
    date: last.date,
    time: last.time,
  };
}
