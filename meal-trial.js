// Rank only real restaurant POIs between two public, mapped stops.
// A shorter straight line only chooses which offer to route. It is never
// used as evidence of saved time or known fares.
import { dayList, straight, plan, legKey, mins } from "./public/legs.js";
import { coords } from "./public/map.js";
import { routeCity } from "./public/nights.js";
import { day } from "./public/core.js";
import { dueList, bookingWarnings } from "./public/field.js";
import { venueWarnings } from "./public/review.js";
import { pointOk } from "./routes.js";

const words = (v) =>
  String(v || "")
    .split(/[、，,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const same = (a, b) => a.title === b.title && a.d === b.d;
export function mealWindows(t, items, approved) {
  const pool = [],
    selected = new Set();
  for (const d of new Set(items.map((x) => x.d))) {
    const list = dayList({ items }, d),
      city = routeCity(t, d);
    if (
      !city ||
      list.some((x) => x.done) ||
      t.items.some((x) => x.done && x.d === d) ||
      t.groups?.some((g) => g.d === d)
    )
      continue;
    const open = dueList(t, d).filter((r) => !r.done);
    for (let i = 1; i < list.length - 1; i++) {
      const [a, m, b] = list.slice(i - 1, i + 2);
      if (
        m.category !== "用餐" ||
        m.bag ||
        a.bag ||
        b.bag ||
        open.some((x) => !x.stopTitle || x.stopTitle === m.title) ||
        words(t.criteria?.must).some((x) => m.title.includes(x))
      )
        continue;
      if (
        ![a, b].every(
          (s) =>
            approved.some((x) => same(x, s)) &&
            ["游玩", "交通"].includes(s.category) &&
            pointOk(coords(s, t)),
        )
      )
        continue;
      const start = coords(a, t),
        end = coords(b, t),
        middle = coords(m, t);
      if (straight(start, end) > 30000) continue;
      const extra = middle
        ? straight(start, middle) + straight(middle, end) - straight(start, end)
        : Infinity;
      pool.push({ d, i, a, m, b, city, start, end, extra, list });
    }
  }
  pool.sort((a, b) => b.extra - a.extra || a.d - b.d);
  return pool
    .filter((x) => !selected.has(x.d) && selected.add(x.d))
    .slice(0, 3);
}

export function mealCandidate(t, slot, rows, used) {
  const min = Number(t.criteria?.foodScore) || 0,
    avoid = words(t.criteria?.avoid);
  const candidates = rows.filter(
    (p) =>
      p.title &&
      p.title.length <= 50 &&
      pointOk(p.loc) &&
      straight(p.loc, slot.start) <= 1150 &&
      !used.has(p.title) &&
      !avoid.some((word) => (p.title + " " + p.tag).includes(word)) &&
      !/休业|停业|已关闭|配送站|暂停营业|仅外卖|电话|\d{7}/.test(
        p.title + (p.week || ""),
      ) &&
      (!min || (p.rating != null && p.rating >= min)) &&
      rows.filter((x) => x.title === p.title).length === 1,
  );
  const rank = (p) =>
    straight(p.loc, slot.start) +
    straight(p.loc, slot.end) -
    (p.rating || 0) * 55 +
    (p.cost ? 0 : 60);
  return candidates.sort((a, b) => rank(a) - rank(b))[0];
}
function costs(v, i) {
  const pair = v.legs.slice(i - 1, i + 1);
  if (pair.length !== 2 || pair.some((l) => !l.choice)) return null;
  const legs = pair.map((l) => l.choice);
  return {
    minutes: legs.reduce((s, c) => s + c.minutes, 0),
    modes: legs.map((c) => c.mode),
    fares: legs.some(
      (c) => c.total == null || (c.total > 0 && c.currency !== "CNY"),
    )
      ? null
      : +legs.reduce((s, c) => s + c.total, 0).toFixed(2),
    walk: legs.reduce((s, c) => s + (c.mode === "walk" ? c.minutes : 0), 0),
  };
}

export function compareMeal(t, slot, place, routes) {
  const { a, b, m, d, i, list } = slot;
  if (!routes.every((r) => r?.data) || routes.length !== 2) return;
  const meal = {
    ...m,
    loc: place.loc,
    title: place.title,
    cost: place.cost || 0,
  };
  const shifted = list.map((s) => (s === m ? meal : s));
  const legs = {
    ...t.legs,
    [legKey(t, a, meal)]: routes[0],
    [legKey(t, meal, b)]: routes[1],
  };
  const before = plan({ ...t, items: list }, d),
    after = plan({ ...t, items: shifted, legs }, d);
  const prior = costs(before, i),
    alt = costs(after, i);
  if (
    !alt ||
    after.legs.slice(0, i + 1).some((l) => !l.choice || l.late) ||
    after.warnings.some((w) => !before.warnings.includes(w)) ||
    bookingWarnings({ ...t, legs }, d, shifted).some(
      (w) => !bookingWarnings(t, d, list).includes(w),
    ) ||
    venueWarnings(t, meal).length ||
    after.legs
      .slice(i - 1, i + 1)
      .some((l) => l.choice.mode === "walk" && l.choice.minutes > l.pref.walk)
  )
    return;
  const saved = prior ? prior.minutes - alt.minutes : null;
  const old =
    t.currency === "CNY" && m.cost > 0 && prior?.fares != null
      ? m.cost * t.size + prior.fares
      : null;
  const proposed =
    place.cost > 0 && alt.fares != null
      ? place.cost * t.size + alt.fares
      : null;
  const diff =
    old == null || proposed == null ? null : +(proposed - old).toFixed(2);
  if (
    (t.rhythm?.priority === "尽量少花钱" && (diff === null || diff > 0)) ||
    (prior &&
      (saved < 0 ||
        after.minutes > before.minutes ||
        (t.rhythm?.priority === "少走路" && alt.walk > prior.walk) ||
        (saved < 5 && !(diff !== null && diff < 0))))
  )
    return;
  if (mins(m.time) >= mins(b.time) || mins(a.time) >= mins(m.time)) return;
  return {
    d,
    date: day(t, d),
    time: m.time,
    from: a.title,
    to: b.title,
    original: m.title,
    alternative: place.title,
    address: place.address,
    rating: place.rating,
    perPersonCNY: place.cost,
    week: place.week,
    prior,
    alt,
    saved,
    groupDeltaCNY: diff,
  };
}
