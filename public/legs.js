import { day } from "./core.js";
import { routePenalty, fitDay, warnings } from "./rhythm.js";
import roads from "./sample-roads.js";
import { coords } from "./map.js";
export const names = { walk: "步行", taxi: "打车", transit: "公共交通" };
export const mins = (time) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(-2));
export const clock = (n) =>
  (n < 0 ? "前日 " : n >= 1440 ? "次日 " : "") +
  new Date(n * 60000).toISOString().slice(11, 16);
export const dist = (m) =>
  m >= 1000 ? (m / 1000).toFixed(2) + " 公里" : Math.round(m) + " 米";
export const dayList = (t, d) =>
  t.items.filter((x) => x.d === d).sort((a, b) => a.time.localeCompare(b.time));
export function straight(a, b) {
  if (!a || !b) return null;
  const r = Math.PI / 180;
  return (
    12742000 *
    Math.asin(
      Math.min(
        1,
        Math.sqrt(
          Math.sin(((a[0] - b[0]) * r) / 2) ** 2 +
            Math.cos(a[0] * r) *
              Math.cos(b[0] * r) *
              Math.sin(((a[1] - b[1]) * r) / 2) ** 2,
        ),
      ),
    )
  );
}
const idx = (p) =>
  p ? roads.points.findIndex((x) => x[0] === p[0] && x[1] === p[1]) : -1;
export function legKey(t, a, b) {
  return [a.id, b.id, a.d, a.time, a.stay, coords(a, t), coords(b, t)].join(
    "|",
  );
}
export function fare(m, time) {
  const night = time >= 1380 || time < 360;
  const km = Math.max(0, m / 1000 - 3);
  return (
    Math.round(
      ((night ? 11 : 10) +
        (night ? 2.3 : 2) * (Math.min(km, 22) + 1.5 * Math.max(km - 22, 0))) *
        10,
    ) / 10
  );
}
// Never give a later departure on the day card than the one required by
// a confirmed meeting or linked ticket. The original timetable stays intact.
export function leaveBy(t, stop, travel = null) {
  const need = travel ?? 0;
  let latest = mins(stop.time) - need;
  const m = t.meetings?.[stop.d];
  if (
    m?.time &&
    m.place === stop.title &&
    m.date === day(t, stop.d) &&
    dayList(t, stop.d)[0]?.id === stop.id
  )
    latest = Math.min(latest, mins(m.time) - need);
  for (const r of t.reservations || []) {
    if (
      r.done ||
      !r.stop ||
      stop.d !== r.d ||
      stop.id !== r.stop ||
      stop.title !== r.stopTitle ||
      stop.done ||
      r.date !== day(t, r.d)
    )
      continue;
    const due = mins(r.time) - r.buffer;
    latest = Math.min(latest, due - (r.approach || need));
  }
  return latest;
}
export function leg(t, a, b) {
  const start = coords(a, t),
    end = coords(b, t),
    direct = straight(start, end);
  const i = idx(start),
    j = idx(end),
    key = legKey(t, a, b);
  const sample = i >= 0 && j >= 0;
  const entry = t.legs?.[key] || {};
  const options = [];
  const pref = { seats: 4, pickup: 10, buffer: 8, walk: 20, ...t.traffic };
  const rest = a.bag ? 0 : t.rhythm?.rest || 0;
  const cars = Math.ceil(t.size / pref.seats);
  const available = mins(b.time) - mins(a.time);
  const stay = a.stay ?? (a.title === "重庆北站北广场" ? 30 : 45);
  for (let mode of ["walk", "transit", "taxi"]) {
    let data =
      entry.data?.[mode] || t.roadCache?.[JSON.stringify([start, end])]?.[mode];
    if (mode === "walk" && direct != null && direct < 50)
      data = {
        minutes: 0,
        meters: 0,
        steps: ["同一标点。请另计入口、楼层和电梯时间。"],
        source: "同一位置",
      };
    if (!data && sample) {
      const path = roads.pairs[i + "-" + j]?.[mode];
      if (path) data = { ...path, source: "OSRM 重庆路网快照 · 2026-12-20" };
      else if (mode !== "transit" && roads[mode][i][j][0] > 0) {
        const [meters, minutes] = roads[mode][i][j];
        data = {
          meters,
          minutes,
          steps: ["仅有路网矩阵，暂无逐路口指引。"],
          source: "OSRM 路网矩阵 · 2026-12-20",
        };
      }
      if (mode === "transit" && i === 0 && j === 1)
        data = {
          minutes: 36,
          transfers: 1,
          price: 4,
          currency: "CNY",
          source: "重庆轨道换乘参考 · 票价按预算预留，现场核实",
          steps: [
            "从北广场进入轨道 10 号线，往兰花路方向，到曾家岩。",
            "站内换乘 2 号线，往较场口方向，到临江门下车。",
            "按解放碑指示出站，步行到步行街。已预留约 15 分钟进出站、换乘及步行。",
          ],
        };
    }
    if (!data) continue;
    const count = mode === "taxi" ? cars : mode === "walk" ? 0 : t.size;
    const price =
      mode === "walk"
        ? 0
        : (data.price ??
          (mode === "taxi" && sample
            ? fare(data.meters, mins(a.time) + stay)
            : null));
    const minutes = data.minutes + (mode === "taxi" ? pref.pickup : 0);
    const slack = available - stay - minutes - pref.buffer - rest;
    const factor = direct > 80 && data.meters ? data.meters / direct : 0;
    const score =
      minutes +
      (mode === "walk"
        ? Math.max(0, minutes - pref.walk) * 2
        : mode === "taxi"
          ? 8
          : 0) +
      Math.min(20, ((price ?? 5) * count) / t.size) +
      Math.max(0, -slack) * 4 +
      routePenalty(
        t.rhythm,
        mode,
        minutes,
        data.transfers,
        price == null ? null : (price * count) / t.size,
      );
    options.push({
      ...data,
      mode,
      price,
      count,
      total: price == null ? null : +(price * count).toFixed(2),
      currency: data.currency || "CNY",
      minutes,
      slack,
      factor,
      score,
      latest: leaveBy(t, b, minutes + pref.buffer),
    });
  }
  options.sort((a, b) => a.score - b.score);
  const choice = options.find((x) => x.mode === entry.mode) || options[0];
  return {
    a,
    b,
    start,
    end,
    key,
    choice,
    options,
    stay,
    rest,
    fixed: !!entry.mode,
    direct,
    pref,
    errors: entry.errors || [],
    checked: entry.checked,
  };
}
export function plan(t, d) {
  const items = dayList(t, d),
    legs = items.slice(1).map((b, i) => leg(t, items[i], b));
  fitDay(legs, t.rhythm);
  let minutes = 0,
    unknown = 0,
    late = 0;
  const totals = {};
  for (const l of legs) {
    const c = l.choice;
    if (!c) {
      unknown++;
      late = 0;
      continue;
    }
    minutes += c.minutes;
    late = Math.max(0, late - c.slack);
    l.late = late;
    if (c.total == null) unknown++;
    else if (c.total) totals[c.currency] = (totals[c.currency] || 0) + c.total;
  }
  const v = { items, legs, minutes, unknown, totals };
  v.warnings = warnings(t.rhythm, v);
  return v;
}
export function detours(t, d, mode) {
  const list = dayList(t, d);
  const distance = (a, b) => {
    const l = leg(t, a, b);
    return mode === "direct"
      ? l.direct
      : l.options.find((x) => x.mode === mode)?.meters;
  };
  const result = [];
  for (let i = 1; i < list.length - 1; i++) {
    let a = list[i - 1],
      b = list[i],
      c = list[i + 1];
    const ds = [distance(a, b), distance(b, c), distance(a, c)];
    if (ds.every(Number.isFinite))
      result.push({ b, extra: Math.max(0, ds[0] + ds[1] - ds[2]) });
  }
  return result.sort((a, b) => b.extra - a.extra);
}
