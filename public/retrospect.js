import { tripClock, rolls } from "./field.js";
import { balances, day, days } from "./core.js";
import { coords } from "./map.js";
import { expense } from "./expenses.js";
import { describe } from "./rhythm.js";

export function possibleRepeat(t, p) {
  const b = expense(t, p);
  const fixed = (s) =>
    String(s).normalize("NFKC").toLowerCase().replace(/\s/g, "");
  const names = (b) =>
    Object.keys(b.paid || { [b.payer]: 1 })
      .sort()
      .join(",");
  return t.bills.find(
    (item) =>
      item.cents === b.cents &&
      names(item) === names(b) &&
      fixed(item.title) === fixed(b.title) &&
      (!item.spentOn || !b.spentOn || item.spentOn === b.spentOn),
  );
}
export function reviewTrip(t) {
  const rows = balances(t.members, t.bills, t.payments);
  const stops = t.items
    .filter((x) => x.done)
    .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
  const groups = Array.from({ length: days(t) }, (_, d) => ({
    d,
    date: day(t, d),
    stops: [],
    photos: [],
    notes: [],
    cost: 0,
  }));
  const other = {
    d: null,
    date: "日期待整理",
    stops: [],
    photos: [],
    notes: [],
    cost: 0,
  };
  for (const s of stops) (groups[s.d] || other).stops.push(s);
  for (const [field, items] of [
    ["photos", t.photos],
    ["notes", t.memories],
  ]) {
    for (const x of items || [])
      ((Number.isInteger(x.d) && groups[x.d]) || other)[field].push(x);
  }
  const types = new Map();
  let total = 0;
  for (const b of t.bills) {
    const group = groups.find((x) => x.date === b.spentOn) || other;
    group.cost += b.cents;
    total += b.cents;
    const k = b.category || "未分类";
    types.set(k, (types.get(k) || 0) + b.cents);
  }
  const tops = new Map();
  for (const x of t.hearts || [])
    if (stops.some((s) => s.title === x.title))
      tops.set(x.title, {
        title: x.title,
        count: x.count,
        meal: stops.some((s) => s.title === x.title && s.category === "用餐"),
      });
  const picks = [...tops.values()].sort((a, b) => b.count - a.count);
  const personal = (t.memories || []).filter((x) => x.by === t.me);
  const budget = Math.round(t.budget * 100) * t.size;
  return {
    groups: [...groups, other].filter(
      (x) => x.stops.length || x.cost || x.photos.length || x.notes.length,
    ),
    stops,
    rows,
    total,
    budget,
    personal,
    types: [...types].sort((a, b) => b[1] - a[1]),
    picks,
  };
}

// Use only the member's own favorites. A team check-in doesn't prove anyone's attendance.
export function inspirations(t) {
  const titles = new Map();
  for (const item of t.hearts || [])
    if (item.mine) titles.set(item.title, "我想去");
  for (const note of t.memories || [])
    if (t.me && note.by === t.me && note.favorite?.trim())
      titles.set(note.favorite.trim(), "我的手记");
  const themes = [
    ["摄影", /胶片|摄影|照相|拍照|机位/],
    ["老街与建筑", /老街|建筑|古镇|旧址|古城|老巷/],
    ["自然风光", /徒步|公园|登山|瀑布|山顶|日出|日落/],
    ["博物馆与展览", /博物馆|美术馆|艺术馆|展览|画廊/],
    ["咖啡与茶馆", /咖啡|茶馆|茶室/],
    ["当地小吃", /小吃|夜市|菜市场|小面|烧烤/],
  ];
  const result = [];
  const arrivals = [];
  if (t.me && t.members?.length && t.items)
    for (let d = 0; d < days(t); d++) {
      const entry = rolls(t, d)[t.me];
      if (entry?.state !== "已到达" || !Number.isFinite(entry.at)) continue;
      const local = tripClock(t, entry.at);
      if (local.index === d) arrivals.push(local.min);
    }
  if (arrivals.length >= 2) {
    const late = arrivals.filter((n) => n >= 660).length;
    if (late / arrivals.length >= 0.7)
      result.push({
        title: "尽量午餐前后集合",
        why:
          arrivals.length +
          " 天有本人到达记录，其中 " +
          late +
          " 天在 11 点后报到。下次还想这样安排吗？",
      });
  }
  for (const [title, re] of themes) {
    const matches = [...titles.keys()].filter((s) => re.test(s));
    if (matches.length >= 2)
      result.push({
        title,
        why: "你标过「" + matches.slice(0, 2).join("」「") + "」",
      });
  }
  return result.concat(
    [...titles].slice(0, 60).map(([title, why]) => ({ title, why })),
  );
}
export function mergeNotes(base, add) {
  const text = [
    ...new Set(
      [base, ...add]
        .flatMap((x) => String(x || "").split(/[、\n]/))
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ].join("、");
  if (text.length > 2500) throw Error("合并后超过 2500 字，请先精简");
  return text;
}
export function recurring(books) {
  const unique = new Map();
  for (const b of books) {
    if (!b?.at) continue;
    for (const tag of new Set(
      b.wish
        .split(/[、\n]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ))
      unique.set(tag, (unique.get(tag) || 0) + 1);
  }
  return [...unique].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
}
// Normalize longitude at the antimeridian and leave breaks for missing coordinates.
export function tracks(t, stops) {
  let previous;
  const points = stops.map((s, i) => {
    const pos = coords(s, t);
    if (!pos || !pos.every(Number.isFinite)) return null;
    let [lat, lng] = pos;
    if (previous != null) lng += 360 * Math.round((previous - lng) / 360);
    previous = lng;
    return { lat, lng, i, d: s.d };
  });
  const valid = points.filter(Boolean);
  if (valid.length < 2) return [];
  const box = (key) => {
    const values = valid.map((p) => p[key]);
    return [Math.min(...values), Math.max(...values)];
  };
  const [west, east] = box("lng"),
    [south, north] = box("lat"),
    cos = Math.cos(((north + south) * Math.PI) / 360);
  const scale = Math.min(
    282 / Math.max(0.0001, (east - west) * cos),
    100 / Math.max(0.0001, north - south),
  );
  return valid.map((p) => ({
    x: 160 + (p.lng - (east + west) / 2) * cos * scale,
    y: 67 - (p.lat - (north + south) / 2) * scale,
    n: p.i + 1,
    link: points[p.i - 1]?.d === p.d,
  }));
}
export function reportText(t, r, money) {
  return [
    t.title + "　旅行小结",
    t.start + " 至 " + t.end,
    "小队打卡 " + r.stops.length + " 站 · 照片 " + t.photos.length + " 张",
    ...r.groups.map(
      (g) =>
        g.date +
        "　" +
        g.stops.map((s) => s.title).join(" → ") +
        "　" +
        money(g.cost),
    ),
    "全队已记 " + money(r.total),
    ...r.types.map(([k, v]) => k + "　" + money(v)),
    "我的分摊 " +
      money(r.rows[t.me].owed) +
      "　垫付 " +
      money(r.rows[t.me].paid),
    "个人手记",
    ...r.personal.map((x) => x.text),
    describe(t.profile?.rhythm),
  ].join("\n");
}
