import { days, day } from "./core.js";
import { coords } from "./map.js";
import {
  plan,
  mins,
  clock,
  leg,
  legKey,
  names,
  straight,
  leaveBy,
} from "./legs.js";

// First day starts outside the hotel. Last day ends outside it.
// Only use a saved route for its original endpoints, direction and timetable.
export function stayEdges(t, row, d) {
  const base = row.base;
  if (!base || days(t) < 2 || d < 0 || d >= days(t)) return [];
  const list = t.items
    .filter((x) => x.d === d)
    .sort((a, b) => a.time.localeCompare(b.time));
  if (!list.length) return [];
  const hotel = {
    id: "base-" + row.id,
    title: base.name,
    loc: base.loc,
    stay: 0,
    bag: true,
    d,
  };
  const routes = [];
  for (const out of [true, false]) {
    if (out ? d === 0 : d === days(t) - 1) continue;
    const stop = out ? list[0] : list.at(-1);
    const time = mins(stop.time);
    const end =
      time +
      (stop.stay ?? (stop.title === "重庆北站北广场" ? 30 : 45)) +
      (stop.bag ? 0 : t.rhythm?.rest || 0);
    const same = straight(base.loc, coords(stop, t)) < 50 && !!coords(stop, t);
    // Query around the earliest known departure, even if a ticket moves it to the prior date.
    const start = out ? leaveBy(t, stop, 60) : end;
    const a = out
      ? {
          ...hotel,
          d: d + Math.floor(start / 1440),
          time: clock(start).slice(-5),
        }
      : { ...stop, stay: end - time, bag: true };
    const b = out ? stop : { ...hotel, time: "23:59" };
    const id = d + (out ? "a" : "b");
    const key = JSON.stringify([
      t.city,
      day(t, d),
      row.id,
      id,
      stop.title,
      stop.time,
      base.loc,
      coords(stop, t),
      start,
    ]);
    routes.push({
      id,
      key,
      a,
      b,
      out,
      stop,
      d,
      start,
      end,
      same,
      pinned: !!coords(stop, t),
    });
  }
  return routes;
}
export function stayLeg(t, row, e) {
  const saved = t.stayRoutes?.[row.id]?.[e.id];
  const entry = saved?.key === e.key ? saved : t.checkLinks?.[e.key] || null;
  const k = legKey(t, e.a, e.b);
  const result = leg({ ...t, legs: { [k]: entry || {} } }, e.a, e.b);
  const choices = entry
    ? result.options.filter((x) => entry.data[x.mode])
    : result.options;
  const pick = choices.find((x) => x.mode === entry?.mode) || choices[0];
  const travel = pick?.minutes;
  const leave = pick
    ? e.out
      ? leaveBy(t, e.b, travel + (e.same ? 0 : result.pref.buffer))
      : e.end
    : null;
  const arrive = pick ? leave + travel : null;
  const warnings = [],
    r = t.rhythm || {};
  if (!e.pinned) warnings.push("请先给" + e.stop.title + "标点");
  else if (!pick) warnings.push("路程待查");
  else {
    if (e.out && leave < 0) warnings.push("需要提前一天出发");
    else if (e.out && r.beginAt && leave < mins(r.beginAt))
      warnings.push("早于希望的出门时间");
    if (!e.out && arrive >= 1440) warnings.push("次日才能回到住处");
    else if (!e.out && r.finishAt && arrive > mins(r.finishAt))
      warnings.push("超过希望的结束时间");
    if (r.single && travel > r.single) warnings.push("超过单段上限");
    if (pick.mode === "walk" && travel > result.pref.walk)
      warnings.push("步行超过偏好");
    if (
      pick.mode === "transit" &&
      r.changes != null &&
      pick.transfers > r.changes
    )
      warnings.push("换乘过多");
    if (pick.mode === "transit" && Math.abs(leave - e.start) > 15)
      warnings.push("公交查询时刻与建议出发相差较大，请另查班次");
  }
  const manual =
    !!pick &&
    entry?.manual?.mode === pick.mode &&
    entry.manual.currency === t.currency;
  const fare = manual
    ? entry.manual.cents / 100
    : pick?.total != null && (pick.total === 0 || pick.currency === t.currency)
      ? pick.total
      : null;
  return {
    ...e,
    manual,
    mode: pick?.mode,
    modeName: names[pick?.mode],
    minutes: travel,
    leave,
    arrive,
    fare,
    warnings,
    choices,
    checked: entry?.checked,
    source: pick?.source,
    steps: pick?.steps,
    fixed: entry?.mode,
  };
}
export function stayDay(t, row, d) {
  const edges = stayEdges(t, row, d).map((e) => stayLeg(t, row, e));
  const warnings = edges.flatMap((e) => e.warnings);
  const minutes = edges.reduce((v, x) => v + (x.minutes || 0), 0);
  const route = plan(t, d);
  if (!edges.length) warnings.push("当天没有首末站");
  const over = Math.max(0, minutes - (t.rhythm?.roundTrip || Infinity));
  if (over) warnings.push("酒店通勤超过 " + over + " 分钟");
  const combined = route.minutes + minutes;
  if (t.rhythm?.daily && combined > t.rhythm.daily)
    warnings.push(
      "含当天站间交通，已超过全天上限 " + (combined - t.rhythm.daily) + " 分钟",
    );
  return {
    d,
    edges,
    warnings: [...new Set(warnings)],
    minutes,
    over,
    combined,
    unknown: route.legs.filter((l) => !l.choice).length,
    missing: !edges.length || edges.some((x) => x.minutes == null),
    unpriced: edges.some((x) => x.fare == null),
    cents: edges.reduce((n, x) => n + Math.round((x.fare || 0) * 100), 0),
  };
}
export function evaluateStay(t, row) {
  if (!row.base || days(t) < 2) return null;
  const daily = Array.from({ length: days(t) }, (_, d) => stayDay(t, row, d));
  const cents = daily.reduce((v, x) => v + x.cents, 0);
  return {
    daily,
    cents,
    minutes: daily.reduce((v, x) => v + x.minutes, 0),
    peak: Math.max(...daily.map((x) => x.minutes)),
    missing: daily.filter((x) => x.missing).length,
    unpriced: daily.filter((x) => x.unpriced && !x.missing).length,
    conflicts: daily.filter((x) => x.warnings.length).length,
  };
}
export function priceStay(t, row) {
  const report = evaluateStay(t, row);
  const nights = days(t) - 1;
  const roomCents = Math.round(
    (row.nightlyCents ?? row.night * row.rooms * 100) * nights,
  );
  const computed = report && row.base.use;
  const paused =
    row.stale ||
    (nights < 1
      ? "当天往返，未计算住宿"
      : computed
        ? report.missing
          ? report.missing + " 天缺少路程"
          : report.unpriced
            ? report.unpriced + " 天缺少同币种车费"
            : ""
        : row.pending
          ? "待补通勤资料"
          : "");
  const cost = computed
    ? report.cents
    : Math.round(row.commute * t.size * days(t) * 100);
  const minutes = computed ? Math.round(report.minutes / days(t)) : row.minutes;
  const peak = computed ? report.peak : minutes;
  return {
    ...row,
    report,
    minutes,
    peak,
    computed: !!computed,
    paused,
    roomCents,
    travelCents: cost,
    total: paused ? null : (roomCents + cost) / 100,
    over: Math.max(0, peak - (t.rhythm?.roundTrip || Infinity)),
  };
}
export function activeStay(t, d) {
  const row = t.stayId && t.lodging?.find((x) => x.id === t.stayId && x.base);
  if (!row) return null;
  const today = stayDay(t, row, d);
  return {
    row,
    ...today,
    out: today.edges.find((e) => e.out),
    back: today.edges.find((e) => !e.out),
  };
}
export function stayLine(e) {
  if (!e) return "";
  if (e.same) return "与住处同一标点，另留楼内时间";
  if (e.minutes == null)
    return (e.out ? "从住处去首站" : "末站回住处") + " · 路程待查";
  return (
    (e.out
      ? clock(e.leave) + " 前从住处出发"
      : clock(e.leave) + " 离开末站，约 " + clock(e.arrive) + " 回到住处") +
    " · " +
    e.modeName +
    " " +
    e.minutes +
    " 分钟"
  );
}
export function stayContext(t, offers) {
  return offers
    .map((row) => priceStay(t, row))
    .filter((x) => !x.stale)
    .sort((a, b) => Number(b.id === t.stayId) - Number(a.id === t.stayId))
    .slice(0, 8)
    .map((x) => ({
      title: x.title,
      note: x.note,
      rooms: x.rooms,
      roomTotal: x.roomCents / 100,
      source: x.source,
      quoteAt: x.quoteAt,
      chosen: x.id === t.stayId,
      base: x.base?.name,
      nearby: x.base?.nearby,
      allIn: x.total,
      averageDailyMinutes: x.paused ? undefined : x.minutes,
      peak: x.paused ? undefined : x.peak,
      check: x.paused || undefined,
      access: x.report?.daily
        .filter((v) => v.warnings.length || x.id === t.stayId)
        .slice(0, 12)
        .map((v) => ({
          d: v.d,
          knownMins: v.minutes,
          issues: v.warnings,
          route: v.edges.map(stayLine),
        })),
    }));
}
