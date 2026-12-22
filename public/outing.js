import { day } from "./core.js";
import { mins, clock, names, plan, dayList, legKey } from "./legs.js";
import { coords } from "./map.js";
import { dueList, meetFor, bookingWarnings } from "./field.js";
import { routeCity } from "./nights.js";

export function lockedStop(t, s, manual = false) {
  if (!s || s.done) return "这站已打卡或移除";
  const m = meetFor(t, s.d);
  if (m.confirmed && m.stop?.id === s.id)
    return "这是集合点，请先与队长确认集合安排";
  if (dueList(t, s.d).some((x) => !x.done && x.stop === s.id))
    return "这站已关联预约，请先与队长确认改签";
  if (s.bag || s.category === "住宿") return "涉及行李或住宿，请队长先确认交接";
  if (!manual && !routeCity(t, s.d))
    return "换城日请先确认两地接驳，再手工提出方案";
  return "";
}

export function pendingIdeas(t) {
  return (t.ideas || []).filter(
    (v) =>
      !v.status &&
      t.items.some(
        (s) =>
          s.id === v.old.id &&
          !s.done &&
          s.time === v.old.time &&
          s.title === v.old.title &&
          s.d === v.old.d,
      ),
  );
}

// Only fields affecting the comparison. Votes and unrelated bills do not invalidate it.
export function swapKey(t, d) {
  return JSON.stringify([
    day(t, d),
    routeCity(t, d),
    t.size,
    t.currency,
    t.traffic,
    t.rhythm,
    meetFor(t, d).key,
    dayList(t, d).map((x) => [
      x.id,
      x.title,
      x.time,
      x.stay,
      x.done,
      x.category,
      x.bag,
      coords(x, t),
    ]),
    plan(t, d).legs.map((l) => [
      l.choice?.mode,
      l.choice?.minutes,
      l.choice?.total,
      l.checked,
      l.options.map((o) => [o.mode, o.minutes, o.total, o.currency]),
    ]),
    dueList(t, d).map((x) => [
      x.stop,
      x.stopTitle,
      x.time,
      x.buffer,
      x.approach,
      x.done,
    ]),
  ]);
}
export function swapPairs(t, old, alt) {
  const line = dayList(t, old.d),
    i = line.findIndex((s) => s.id === old.id);
  return i < 0
    ? []
    : [
        [line[i - 1], alt],
        [alt, line[i + 1]],
      ].filter(([a, b]) => a && b);
}

export function attachRoads(t, old, alt, roads) {
  const legs = { ...t.legs };
  swapPairs(t, old, alt).forEach(([a, b], i) => {
    if (roads[i]) legs[legKey(t, a, b)] = roads[i];
  });
  return legs;
}
export function compareSwap(t, old, alt, roads) {
  const legs = attachRoads(t, old, alt, roads);
  const temp = {
    ...t,
    legs,
    items: t.items.map((s) => (s.id === old.id ? alt : s)),
  };
  const before = plan(t, old.d),
    after = plan(temp, old.d);
  const summarize = (route, id) => {
    const sides = route.legs.filter((l) => l.a.id === id || l.b.id === id);
    const known = sides.length > 0 && sides.every((l) => l.choice);
    const minutes = known
      ? sides.reduce((n, l) => n + l.choice.minutes, 0)
      : null;
    const total =
      known &&
      sides.every(
        (l) =>
          l.choice.total === 0 ||
          (l.choice.total != null && l.choice.currency === t.currency),
      )
        ? +sides.reduce((n, l) => n + l.choice.total, 0).toFixed(2)
        : null;
    return {
      minutes,
      total,
      segments: sides.map((l) => ({
        from: l.a.title,
        to: l.b.title,
        mode: names[l.choice?.mode],
        minutes: l.choice?.minutes,
        checked: l.checked,
        late: l.late,
      })),
    };
  };
  const a = summarize(before, old.id),
    b = summarize(after, alt.id);
  const diff = (key, unit) =>
    a[key] == null || b[key] == null
      ? ""
      : b[key] === a[key]
        ? "相同"
        : (b[key] > a[key] ? "多 " : "少 ") +
          Number(Math.abs(b[key] - a[key]).toFixed(2)) +
          " " +
          unit;
  const warnings = [
    ...new Set([
      ...after.warnings,
      ...bookingWarnings(temp, old.d, after.items),
      ...after.legs
        .filter((l) => l.late)
        .map((l) => l.b.title + " 可能晚 " + l.late + " 分钟"),
      ...(b.segments.length < 2
        ? ["只比较当日相邻站，另核对住处或车站接驳"]
        : []),
      ...(b.segments.some((s) => !s.mode) ? ["替代路线有未查到的路段"] : []),
    ]),
  ];
  const label = [
    diff("minutes", "分钟") ? "路程" + diff("minutes", "分钟") : "路程待核对",
    diff("total", t.currency)
      ? "全队车费" + diff("total", t.currency)
      : "车费待核对",
  ].join("，");
  return { before: a, after: b, label, warnings };
}

// Simulate from a departure minute, without changing the team's timetable. Once
// a segment is missing, later arrival times are lower bounds only.
export function project(x, depart, mode) {
  const { route, next, inbound, fromHotel } = x;
  const start = route.items.indexOf(next);
  if (start < 0) return [];
  let leave = depart,
    uncertain = false;
  const rows = [];
  for (let i = start; i < route.items.length; i++) {
    const s = route.items[i];
    if (s.done) {
      uncertain = true;
      continue;
    }
    const edge = route.legs[i - 1];
    const pick =
      i === start
        ? inbound?.options.find((c) => c.mode === mode) ||
          inbound?.choice ||
          fromHotel
        : edge?.choice;
    const manual = i === start && Number.isInteger(x.approach);
    const ride = manual ? x.approach : pick?.minutes;
    const buffer = manual
      ? 0
      : (edge?.pref.buffer ??
        (fromHotel && !fromHotel.same ? (x.buffer ?? 8) : 0));
    if (ride == null) uncertain = true;
    const arrival = ride == null ? null : leave + ride + buffer;
    const at = Math.max(mins(s.time), arrival ?? leave);
    const deadlines = x.open
      .filter((r) => r.stop === s.id && r.stopTitle === s.title)
      .map((r) => ({
        title: r.title,
        due: mins(r.time) - r.buffer,
        approach: r.approach || 0,
      }));
    if (x.meet.confirmed && x.meet.stop?.id === s.id && x.meet.time)
      deadlines.push({ title: "集合", due: mins(x.meet.time) });
    const missed = deadlines.filter(
      (y) => y.due < Math.max(at, leave + (y.approach || 0)),
    );
    const outbound = route.legs[i];
    const stay = outbound?.stay ?? s.stay ?? 45;
    const cut = Math.min(
      flexible(s, deadlines, stay),
      Math.max(0, Math.trunc(x.trim?.[s.id] || 0)),
    );
    rows.push({
      s,
      stay,
      cut,
      at,
      arrival,
      ride,
      mode: manual ? "manual" : pick?.mode,
      buffer,
      leave,
      uncertain,
      deadlines,
      missed,
      late: Math.max(0, at - mins(s.time)),
      label: clock(at),
    });
    leave =
      at + stay - cut + (outbound?.rest || 0) + (i === start ? x.wait || 0 : 0);
  }
  return rows;
}

function flexible(s, deadlines, stay) {
  // Never suggest skipping a booking, dropping a meal or using up rest time.
  if (
    s.done ||
    s.bag ||
    deadlines.length ||
    !["游玩", "自由"].includes(s.category)
  )
    return 0;
  return Math.max(0, Math.min(Math.floor(stay / 2), stay - 20));
}

// Work backwards from each commitment, preserving scheduled starts and buffers.
// A fixed start later than the propagated bound cannot be fixed by leaving earlier.
export function timeLimit(rows) {
  let tight = null,
    incomplete = false;
  for (const [i, row] of rows.entries()) {
    for (const slot of row.deadlines) {
      if (row.uncertain) {
        incomplete = true;
        continue;
      }
      let latest = slot.due;
      let stuck = "";
      for (let n = i; n >= 0; n--) {
        const r = rows[n];
        if (latest < mins(r.s.time)) stuck = r.s.title;
        latest -= Math.max(r.ride + r.buffer, n === i ? slot.approach || 0 : 0);
        if (n) latest -= r.leave - rows[n - 1].at;
      }
      const v = {
        latest,
        stuck,
        title: slot.title,
        due: slot.due,
        stop: row.s.title,
      };
      if (
        !tight ||
        (stuck && !tight.stuck) ||
        (!!stuck === !!tight.stuck && latest < tight.latest)
      )
        tight = v;
    }
  }
  return { tight, incomplete };
}

// Compare one change of transport on the first leg and a shorter visit.
// Always re-simulate the full remainder, since unused gaps absorb delays.
export function recoverTime(x, depart, mode, rows = project(x, depart, mode)) {
  if (
    !rows.some((r) => r.missed.length) ||
    rows.some((r) => r.uncertain && r.deadlines.length)
  )
    return [];
  const options = Number.isInteger(x.approach) ? [] : x.inbound?.options || [];
  const first = options.find((c) => c.mode === mode) || x.inbound?.choice;
  const faster = options.filter((c) => c.minutes < first?.minutes);
  const solutions = [];
  for (const c of [first, ...faster]) {
    const trim = {};
    const run = () => project({ ...x, trim }, depart, c?.mode);
    let trial = run();
    for (let i = 0; i < trial.length; i++) {
      if (!trial[i].missed.length) continue;
      for (let k = i - 1; k >= 0 && trial[i].missed.length; k--) {
        const r = trial[k],
          id = r.s.id;
        const cap = flexible(r.s, r.deadlines, r.stay);
        const current = trim[id] || 0;
        if (cap <= current) continue;
        const before = trial[k + 1].at;
        trim[id] = cap;
        const full = run();
        if (full[k + 1].at === before) {
          trim[id] = current;
          continue;
        }
        if (full[i].missed.length) {
          trial = full;
          continue;
        }
        let low = current,
          high = cap;
        while (high - low > 1) {
          const mid = Math.floor((low + high) / 2);
          trim[id] = mid;
          if (run()[i].missed.length) low = mid;
          else high = mid;
        }
        trim[id] = high;
        trial = run();
      }
      if (trial[i].missed.length) break;
    }
    if (trial.some((r) => r.missed.length)) continue;
    // Remove any unnecessary cuts before offering the change.
    for (const id of Object.keys(trim)) {
      const minutes = trim[id];
      delete trim[id];
      if (run().some((r) => r.missed.length)) trim[id] = minutes;
    }
    trial = run();
    const cuts = trial.filter((r) => r.cut);
    solutions.push({
      rows: trial,
      mode: c?.mode,
      change: c !== first ? c : null,
      cuts,
      shortened: cuts.reduce((s, r) => s + r.cut, 0),
    });
  }
  return solutions
    .sort(
      (a, b) =>
        a.shortened - b.shortened || Number(!!a.change) - Number(!!b.change),
    )
    .slice(0, 3);
}
