import { weatherWindows, rainDuring, forecastFor } from "./weather.js";
import { activeStay, stayLine } from "./stay.js";
import { scheduled, period, routeCity } from "./nights.js";
import { lodgingInputs } from "./quotes.js";
import { day, days } from "./core.js";
import { plan, mins, clock, names } from "./legs.js";
import { project, timeLimit, recoverTime } from "./outing.js";
import { meetFor, bookingWarnings, dueList, tripClock } from "./field.js";

const split = (s) =>
  (s || "")
    .split(/[,，、\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
const norm = (s) => s.replace(/\s/g, "").toLowerCase();
const matches = (spots, name) =>
  spots.some((x) => norm(x.title).includes(norm(name)));

// Preview and publication use the same cutoff, including on a partially completed day.
export function combine(t, plans, picks) {
  const last = t.items.reduce(
    (n, x) => (x.done ? Math.max(n, x.d * 1440 + mins(x.time)) : n),
    -1,
  );
  const result = [];
  for (let d = 0; d < days(t); d++) {
    const live = t.items.filter((x) => x.d === d);
    if (picks[d] === -1) {
      result.push(...live);
      continue;
    }
    const list =
      plans[picks[d]]?.items.filter(
        (x) => x.d === d && d * 1440 + mins(x.time) > last,
      ) || [];
    if (!list.length)
      throw Error("第 " + (d + 1) + " 天没有可替换的后续安排，请保留当天主线");
    result.push(...live.filter((x) => x.done), ...list);
  }
  return result.sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
}
// Average across the whole party, even when only one room group has a quote.
// A gap is a person-night without a usable rate, not a zero-cost stay.
export function roomBudget(t) {
  const rows = scheduled({ ...t, lodging: lodgingInputs(t) });
  let cents = 0,
    priced = 0;
  const byNight = Array.from({ length: Math.max(0, days(t) - 1) }, () => 0);
  for (const row of rows) {
    const { start, end, size, nights } = period(t, row);
    const rate = row.nightlyCents ?? row.night * row.rooms * 100;
    if (
      row.stale ||
      !Number.isFinite(rate) ||
      rate <= 0 ||
      !(size > 0) ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end > byNight.length ||
      nights <= 0
    )
      continue;
    cents += Math.round(rate * nights);
    priced += size * nights;
    for (let i = start; i < end; i++) byNight[i] += size;
  }
  return {
    amount: cents / 100,
    priced,
    gaps: byNight.reduce((s, n) => s + Math.max(0, t.size - n), 0),
  };
}

// Rebind only exact or unique same-day names in generated alternatives.
// Model-created IDs never identify an existing reservation by themselves.
function runway(t, d, route) {
  if (!route.items.length) return;
  const open = dueList(t, d).flatMap((r) => {
    if (!r.stop || r.done) return [];
    const list = route.items.filter((s) => s.title === r.stopTitle && !s.done);
    const item =
      list.find((s) => s.id === r.stop) || (list.length === 1 && list[0]);
    return item ? [{ ...r, stop: item.id }] : [];
  });
  if (!open.length) return;
  const next = route.items[0];
  if (next.done) return;
  // Start at stop one, excluding hotel access which is checked separately.
  const x = { open, route, next, meet: { confirmed: false }, approach: 0 };
  const start = mins(next.time);
  const rows = project(x, start);
  const { tight, incomplete } = timeLimit(rows);
  if (
    !tight ||
    (tight.stop === next.title &&
      rows.every((r, i) => !i || !r.deadlines.length))
  )
    return;
  const issue = !!tight.stuck || tight.latest < start;
  const [idea] = issue ? recoverTime(x, start, null, rows) : [];
  const action = idea?.cuts
    .map((r) => r.s.title + "停留 " + (r.stay - r.cut) + " 分钟")
    .join("，");
  const hint = issue
    ? "预约时间冲突 · " +
      tight.stop +
      " 要在 " +
      clock(tight.due) +
      " 前到" +
      (action ? "。可试试" + action : "，请调整前面的行程")
    : "从" +
      next.title +
      "最晚 " +
      clock(tight.latest) +
      " 开始，按计划停留可在 " +
      clock(tight.due) +
      " 前到" +
      tight.stop +
      "。不含到首站的路程" +
      (incomplete ? "，另有预约路段待查" : "");
  return { issue, hint };
}
// Only explicit labels from a saved place note. A bare video timestamp or
// transport schedule is never evidence for an admission window.
// Search results are leads, not a live schedule. Only use a same-day sentence
// that names this place and has a clear time/closure, never a clock from a video.
export function datedHours(
  t,
  stop,
  catalog = t.reviewCatalog ?? t.round?.report?.catalog,
) {
  if (!catalog?.length || !["用餐", "游玩"].includes(stop.category)) return [];
  const date = day(t, stop.d);
  const unique = new Set(),
    found = [];
  for (const hit of mentions(catalog, stop.title)) {
    if (hit.ad || hit.cues || !hit.text) continue;
    for (const excerpt of String(hit.text).split(/[。！？\n；]/)) {
      const s = excerpt.trim();
      if (
        s.length > 160 ||
        !s.includes(stop.title) ||
        /可能|原定|曾经|取消|并未|恢复|其他|分店|部分|除夕|春节|节假日|法定|调整前|不再|结束暂停|解除|并不|并非|例外|以往|不闭馆|预计|另行|除外|截至|截止至/.test(
          s,
        )
      )
        continue;
      const dates = [...s.matchAll(/(20\d\d)[年./-](\d\d?)[月./-](\d\d?)日?/g)];
      if (dates.length !== 1) continue;
      const [whole, y, m, d] = dates[0];
      if (y + "-" + m.padStart(2, "0") + "-" + d.padStart(2, "0") !== date)
        continue;
      const rest = s.replace(whole, "").trim();
      if (/(?:\d{1,2}月\d{1,2}日)|(?:至|到|[-~—])\s*\d{1,2}[-/.]\d/.test(rest))
        continue;
      const match = rest.match(
        /(?:临时闭馆|暂停开放|全天闭馆|全天闭园|暂停营业|暂停接待|闭馆一天|闭园一天)|(?:营业|开放|开馆)(?:时间|时段)?\s*[:：]?\s*(?:[01]?\d|2[0-3])[:：]\d\d\s*[-–—~～至到]\s*(?:(?:[01]?\d|2[0-3])[:：]\d\d|24:00)|(?:最晚|停止|截止)入(?:园|馆|场)\s*[:：]?\s*(?:[01]?\d|2[0-3])[:：]\d\d/,
      );
      if (!match || unique.has(match[0]) || /[:：][6-9]\d/.test(match[0]))
        continue;
      const start = rest.indexOf(stop.title),
        end = rest.indexOf(match[0]);
      if (
        start < 0 ||
        end < start ||
        !/^(?:[\s,，：:、（()）\-·]|当天|公告|通知|当日|周[一二三四五六日天]|将|于|全馆|正常)*$/.test(
          rest.slice(start + stop.title.length, end),
        )
      )
        continue;
      if (
        /(?:暂停|闭馆|闭园)/.test(match[0]) &&
        /上午|下午|晚间|部分|区域|展厅|时段|\d[:：时点]/.test(rest)
      )
        continue;
      const spans = rest.match(/\d{1,2}[:：]\d\d\s*[-–—~～至到]/g) || [];
      if (spans.length > 1) continue;
      unique.add(match[0]);
      found.push({ note: match[0], ref: hit.id });
    }
  }
  return found.slice(0, 4);
}
function venueLimits(t, stop, venue) {
  const entries = [...(venue?.entries || []), ...datedHours(t, stop)];
  if (!entries.length) return [];
  const weekday = "日一二三四五六"[new Date(day(t, stop.d)).getUTCDay()];
  const limits = [];
  const label = "(?:[01]?\\d|2[0-3])[:：][0-5]\\d";
  const span = new RegExp(
    "(" + label + ")\\s*(?:[-–—~～至到])\\s*(" + label + "|24:00)",
    "g",
  );
  const cutoff = new RegExp(
    "(?:最晚入(?:馆|园|场)|停止入(?:馆|园|场)|截止入(?:馆|园|场))\\s*[:：]?\\s*(" +
      label +
      ")|(" +
      label +
      ")\\s*停止入(?:馆|园|场)",
  );
  const tod = (s) => mins(s.replace("：", ":"));
  for (const { note, ref } of entries) {
    if (ref && /暂停|闭馆|闭园/.test(note)) {
      limits.push({
        text: "同日有" + note + "线索（资料 " + ref + "）",
        allowed: [],
      });
      continue;
    }
    for (const p of String(note || "").split(/[。\n；;·]/)) {
      if (/取消闭馆|不闭馆|不休息|暂停执行/.test(p)) continue;
      if (
        [
          ...p.matchAll(
            /(?:周|星期|礼拜)([一二三四五六日天])\s*(?:全天)?(?:闭馆|闭园|休馆|店休|公休|休息|不营业|不开放)/g,
          ),
        ].some((m) => m[1].replace("天", "日") === weekday)
      )
        limits.push({ text: "周" + weekday + "可能闭馆或休息", allowed: [] });
      // Skip conditional schedules instead of applying weekends to weekdays.
      if (/周|星期|礼拜|节假|工作日|旺季|淡季|季节|夏令|冬令|假日/.test(p))
        continue;
      const m = p.match(cutoff);
      if (m)
        limits.push({
          text:
            (ref ? "当日资料 " + ref + " 提示，" : "") +
            "已到或超过入场截止时间 " +
            (m[1] || m[2]),
          allowed: [[0, tod(m[1] || m[2]) - 1]],
        });
      const hours = p.match(
        /(?:营业|开放|开馆)(?:时间|时段)?\s*[:：]?\s*(\d.*)/,
      )?.[1];
      if (!hours) continue;
      const slots = [...hours.matchAll(span)].map(([, a, b]) => [
        tod(a),
        tod(b),
      ]);
      if (!slots.length || slots.some(([a, b]) => a === b)) continue;
      const windows = slots.flatMap(([a, b]) =>
        a > b
          ? [
              [a, b + 1440],
              [a - 1440, b],
            ]
          : [[a, b]],
      );
      limits.push({
        text:
          (ref ? "当日资料 " + ref + " 提示，" : "") +
          "计划停留超出营业时段 " +
          slots
            .map(([a, b]) => clock(a) + "–" + (b === 1440 ? "24:00" : clock(b)))
            .join("、"),
        allowed: windows.map(([a, b]) => [a, b - Math.max(1, stop.stay ?? 45)]),
      });
    }
  }
  return limits;
}
const fitsLimit = (rule, n) => rule.allowed.some(([a, b]) => a <= n && n <= b);
export function venueWarnings(
  t,
  stop,
  venue,
  limits = venueLimits(t, stop, venue),
) {
  return [
    ...new Set(
      limits
        .filter((rule) => !fitsLimit(rule, mins(stop.time)))
        .map((rule) => rule.text),
    ),
  ]
    .slice(0, 4)
    .map((m) => stop.title + " · 攻略提示" + m + "，请核对当日公告");
}
// Try a jointly feasible clock for the whole day. These are estimates from
// the draft legs, never saved route results for a different departure time.
export function scheduleTrial(t, items, d, weather) {
  const trip = { ...t, items },
    v = plan(trip, d),
    stops = v.items,
    pace = t.rhythm || {};
  if (
    stops.length < 3 ||
    stops.length > 36 ||
    t.groups?.some((g) => g.d === d) ||
    t.items?.some((x) => x.d === d && x.done) ||
    stops.some((s) => s.done || s.bag) ||
    v.legs.some((l) => !l.choice)
  )
    return;
  const tickets = dueList(t, d).filter((x) => !x.done);
  if (
    tickets.some(
      (r) =>
        !r.stop ||
        !r.stopTitle ||
        stops.filter((s) => s.title === r.stopTitle).length !== 1,
    )
  )
    return;
  const meeting = meetFor(t, d);
  if (
    meeting.confirmed &&
    (stops[0].title !== meeting.place ||
      (meeting.time && meeting.time !== stops[0].time))
  )
    return;
  const venues = new Map(
    venueNotes({ ...t, notes: t.notes || [] }).map((x) => [norm(x.title), x]),
  );
  // Each column is sorted by arrival. A prefix minimum over the previous
  // column selects the least disruptive reachable predecessor in linear time.
  let column = [{ end: 0, cost: 0 }];
  for (const [i, s] of stops.entries()) {
    const n = mins(s.time),
      stay = v.legs[i]?.stay ?? s.stay ?? 45,
      leg = v.legs[i - 1];
    const booked = tickets.filter((x) => x.stopTitle === s.title);
    const limit = Math.min(
      1440 - stay,
      ...booked.map((x) => mins(x.time) - (x.buffer || 0)),
    );
    const fixed =
      !i ||
      i === stops.length - 1 ||
      booked.length ||
      !["游玩", "用餐", "自由"].includes(s.category);
    const low = Math.max(
      t.criteria?.brunch && ["用餐", "游玩"].includes(s.category) ? 660 : 0,
      pace.beginAt ? mins(pace.beginAt) : 0,
    );
    const high = Math.min(
      limit,
      pace.finishAt ? mins(pace.finishAt) - stay : 1440,
    );
    const windows = venueLimits(t, s, venues.get(norm(s.title)));
    const travel = leg
      ? Math.max(
          leg.choice.minutes + leg.pref.buffer,
          ...booked.map((r) => r.approach || 0),
        ) + leg.rest
      : 0;
    const exposed = weather && ["户外", "室内外都有"].includes(s.exposure);
    const original = exposed && rainDuring(t, d, weather.sky, n, stay);
    if (original?.gap) return;
    const times = new Set([n]);
    if (!fixed)
      for (let h = Math.ceil((n - 90) / 5) * 5; h <= n + 90; h += 5)
        times.add(h);
    let best = null,
      cursor = 0;
    const next = [];
    for (const h of [...times].sort((a, b) => a - b)) {
      if (h < low || h > high || !windows.every((x) => fitsLimit(x, h)))
        continue;
      let penalty = 0;
      if (exposed) {
        const peak = rainDuring(t, d, weather.sky, h, stay);
        if (peak.gap || peak.peak > Math.max(weather.cutoff - 1, original.peak))
          continue;
        if (peak.peak >= weather.cutoff) penalty = 10000;
      }
      if (weather && h !== n && (!s.exposure || s.exposure === "未标注"))
        continue;
      while (cursor < column.length && column[cursor].end + travel <= h) {
        const row = column[cursor++];
        if (!best || row.cost < best.cost) best = row;
      }
      if (!best) continue;
      next.push({
        end: h + stay,
        h,
        cost: best.cost + penalty + (h === n ? 0 : 10 + Math.abs(h - n)),
        prev: best,
      });
    }
    if (!next.length) return;
    column = next;
  }
  let end = column[0];
  const shifts = [];
  for (let i = stops.length - 1; i >= 0; i--, end = end.prev) {
    const s = stops[i];
    if (end.h !== mins(s.time))
      shifts.unshift({ title: s.title, from: s.time, to: clock(end.h) });
  }
  if (shifts.length) return { d, shifts };
}

// Try a complete alternate timetable under the same constraints, minimizing
// affected stops first. Missing forecasts never count as dry intervals.
export function rainTrial(t, items, d, now = Date.now()) {
  const trip = { ...t, items },
    date = day(t, d),
    sky = forecastFor(t, date);
  if (!sky?.hourly?.[date]) return;
  const here = tripClock(t, now),
    city = routeCity(t, d);
  const canonical = (s) =>
    String(s || "")
      .trim()
      .replace(/市$/, "")
      .toLowerCase();
  if (
    !city ||
    !canonical(sky.city) ||
    canonical(sky.city) !== canonical(city) ||
    here.date > date ||
    t.conditions?.some((x) => x.d === d && x.until > now)
  )
    return;
  const z = weatherWindows(trip, d, now);
  const risky = z.affected.filter((x) =>
    ["户外", "室内外都有"].includes(x.exposure),
  );
  if (!risky.length || !z.valid || z.zone) return;
  const route = plan(trip, d).items;
  if (here.date === date && route[0]?.time <= here.time) return;
  if (new Set(route.map((s) => s.time)).size !== route.length) return;
  const idea = scheduleTrial(t, items, d, { sky, cutoff: z.cutoff });
  if (!idea) return;
  const improvements = [];
  for (const shift of idea.shifts) {
    const stop = route.find(
      (s) => s.time === shift.from && s.title === shift.title,
    );
    const before = risky.find((s) => s.time === shift.from);
    if (!before) continue;
    const after = rainDuring(trip, d, sky, mins(shift.to), stop.stay ?? 45);
    if (!after.gap && after.peak < z.cutoff)
      improvements.push({
        title: stop.title,
        from: before.peak,
        to: after.peak,
      });
  }
  if (!improvements.length) return;
  return {
    ...idea,
    improvements,
    cutoff: z.cutoff,
    city: sky.city,
    checked: sky.date,
  };
}
// A routine forecast refresh alone does not invalidate an otherwise
// identical suggestion. All time, city, threshold and probability changes do.
export function rainKey(trial) {
  if (!trial) return "";
  const { checked, ...conditions } = trial;
  return JSON.stringify(conditions);
}
export function rainText(v) {
  if (!v) return "";
  return (
    "避雨试排 · " +
    v.shifts.map((s) => s.title + " " + s.from + " → " + s.to).join("，") +
    "。" +
    v.improvements
      .map(
        (x) =>
          x.title + " 停留时段降水概率峰值 " + x.from + "% → " + x.to + "%",
      )
      .join("，") +
    "。请整组核对，改时后需重查交通和营业时间。"
  );
}
// Evaluate the team's actual mode choices against personal limits. Never
// silently choose a different taxi or count another party's hotel transfer.
export function personalFit(t, items, d, person, rhythm) {
  const r = rhythm || {};
  if (
    ![
      "daily",
      "single",
      "roundTrip",
      "beginAt",
      "finishAt",
      "changes",
      "rest",
    ].some((k) => r[k] != null && r[k] !== "")
  )
    return;
  const trip = {
    ...t,
    items,
    checkLinks: t.checkLinks ?? t.round?.report?.hotelLinks,
  };
  const v = plan(trip, d),
    first = v.items[0],
    last = v.items.at(-1);
  if (!first) return;
  const home = activeStay(trip, d, person);
  const minutes = home?.combined ?? v.minutes;
  const legs = v.legs.map((x) => x.choice).filter(Boolean);
  const outdoor = (home?.edges || []).filter((x) => x.mode);
  const unknown =
    v.legs.some((x) => !x.choice) ||
    !!home?.unmapped ||
    !!home?.edges.some((x) => !x.mode) ||
    (scheduled(t, d).some((x) => x.block) && !home);
  const limits = [];
  if (r.daily && minutes > r.daily)
    limits.push("全天通勤超 " + (minutes - r.daily) + " 分钟");
  const peak = Math.max(0, ...[...legs, ...outdoor].map((x) => x.minutes || 0));
  if (r.single && peak > r.single)
    limits.push("最长一段超 " + (peak - r.single) + " 分钟");
  if (r.roundTrip && home?.minutes > r.roundTrip)
    limits.push("住处往返超 " + (home.minutes - r.roundTrip) + " 分钟");
  const entrance = Math.min(mins(first.time), home?.out?.leave ?? Infinity);
  const finish = Math.max(
    mins(last.time) + (last.stay ?? 45),
    home?.back?.arrive ?? 0,
  );
  if (r.beginAt && entrance < mins(r.beginAt))
    limits.push("比期望早出发 " + (mins(r.beginAt) - entrance) + " 分钟");
  if (r.finishAt && finish > mins(r.finishAt))
    limits.push("比期望晚结束 " + (finish - mins(r.finishAt)) + " 分钟");
  const transfers = [
    ...legs,
    ...outdoor.map((x) => x.choices?.find((c) => c.mode === x.mode)),
  ]
    .filter((x) => x?.mode === "transit")
    .map((x) => x.transfers);
  if (r.changes != null && transfers.some((n) => n > r.changes))
    limits.push("换乘次数超限");
  if (
    r.rest &&
    v.legs.some((l) => !l.a.bag && l.choice && l.choice.slack + l.rest < r.rest)
  )
    limits.push("站间休息不足");
  const uncertain =
    unknown ||
    (r.changes != null && transfers.some((n) => n == null)) ||
    (!!r.roundTrip && !home);
  return {
    limits,
    minutes,
    uncertain,
    home: !!home,
    summary:
      "已知交通 " +
      minutes +
      " 分钟" +
      (home ? "（含本人已查住处路段）" : "（仅站间）") +
      " · " +
      (limits.join("，") || (uncertain ? "资料不足" : "符合已核对的时间偏好")) +
      (uncertain ? "，部分通勤条件待查" : ""),
  };
}
// Keep both neighbours fixed. Propose one independent change at a time.
// Shifting a departure invalidates the live route, so never copy leg records.
export function visitChecks(
  t,
  d,
  v,
  venues = new Map(
    venueNotes({ notes: t.notes || [] }).map((x) => [norm(x.title), x]),
  ),
) {
  const warnings = [],
    timeIdeas = [];
  const bookings = dueList(t, d).filter((x) => !x.done);
  const canShift =
    !t.groups?.some((g) => g.d === d) &&
    !v.items.some((s) => s.done) &&
    !bookings.some((r) => !r.stopTitle);
  for (const [i, s] of v.items.entries()) {
    const venue = venues.get(norm(s.title));
    const limits = venueLimits(t, s, venue);
    const messages = venueWarnings(t, s, venue, limits);
    warnings.push(...messages);
    if (
      !canShift ||
      !messages.length ||
      s.bag ||
      !["游玩", "用餐", "自由"].includes(s.category) ||
      bookings.some((x) => x.stopTitle === s.title) ||
      meetFor(t, d).place === s.title
    )
      continue;
    const inbound = v.legs[i - 1],
      outbound = v.legs[i];
    if (
      !inbound?.choice ||
      !outbound?.choice ||
      v.legs.slice(0, i).some((l) => !l.choice)
    )
      continue;
    const start = mins(s.time),
      stay = outbound.stay;
    const earliest = Math.max(
      start - inbound.choice.slack + (v.legs[i - 2]?.late || 0),
      t.criteria?.brunch ? 660 : 0,
    );
    let latest = Math.min(start + outbound.choice.slack, 1439 - stay);
    for (const ticket of bookings.filter(
      (r) => r.stopTitle === outbound.b.title,
    ))
      latest = Math.min(
        latest,
        mins(ticket.time) -
          ticket.buffer -
          Math.max(
            ticket.approach || 0,
            outbound.choice.minutes + outbound.pref.buffer,
          ) -
          outbound.rest -
          stay,
      );
    let chosen;
    for (let n = Math.ceil(earliest / 5) * 5; n <= latest; n += 5)
      if (
        (chosen == null || Math.abs(n - start) < Math.abs(chosen - start)) &&
        limits.every((rule) => fitsLimit(rule, n))
      )
        chosen = n;
    if (chosen != null)
      timeIdeas.push({
        title: s.title,
        from: s.time,
        to: clock(chosen),
        stay,
        slack: latest - chosen,
      });
  }
  return { warnings, timeIdeas };
}

export function audit(t, items) {
  const trip = {
      ...t,
      items,
      checkLinks: t.checkLinks ?? t.round?.report?.hotelLinks,
    },
    rules = t.criteria || {},
    daily = [],
    issues = [];
  const rooms = roomBudget(t);
  const venues = new Map(
    venueNotes({ ...t, notes: t.notes || [] }).map((x) => [norm(x.title), x]),
  );
  const eaten = new Map();
  const missing = split(rules.must).filter((x) => !matches(items, x));
  if (missing.length) issues.push("未找到必去项 · " + missing.join("、"));
  const avoid = split(rules.avoid).filter((x) => matches(items, x));
  if (avoid.length) issues.push("含避开项 · " + avoid.join("、"));
  const via = split(rules.via).filter((x) => !matches(items, x));
  if (via.length) issues.push("请核对途经 · " + via.join("、"));
  let minutes = 0,
    unknown = 0,
    traffic = 0,
    priceGaps = 0;
  for (let d = 0; d < days(t); d++) {
    const v = plan(trip, d);
    const warnings = [...v.warnings, ...bookingWarnings(t, d, v.items)];
    const visits = visitChecks(t, d, v, venues);
    warnings.push(...visits.warnings);
    const first = v.items[0],
      meet = meetFor(t, d);
    if (
      rules.count &&
      v.items.filter((x) => x.category === "游玩").length > rules.count
    )
      warnings.push("游玩地点超过 " + rules.count + " 个");
    if (v.items.some((x, i) => i && v.items[i - 1].time === x.time))
      warnings.push("有多个安排同时开始");
    if (v.items.some((x) => mins(x.time) + (x.stay ?? 45) > 1440))
      warnings.push("有安排持续到次日");
    if (!first) warnings.push("当天没有安排");
    if (
      rules.brunch &&
      v.items.some(
        (x) => ["用餐", "游玩"].includes(x.category) && mins(x.time) < 660,
      )
    )
      warnings.push("想从午餐开始，上午 11 点前仍有用餐或游玩");
    for (const x of v.items.filter((x) => x.category === "用餐")) {
      const key = norm(x.title);
      if (rules.noRepeat && eaten.has(key))
        warnings.push(
          x.title + " · 与第 " + (eaten.get(key) + 1) + " 天的餐馆重复",
        );
      eaten.set(key, d);
      const info = venues.get(key);
      if (rules.foodScore && info?.scores.some((n) => n < +rules.foodScore))
        warnings.push(
          x.title +
            " · 攻略中有评分低于 " +
            rules.foodScore +
            (rules.exception ? "，请确认是否破例" : "，建议换店"),
        );
      if (info?.disagree)
        warnings.push(x.title + " · 同名店资料有差异，请核对分店和价格");
    }
    if (
      meet.confirmed &&
      (!first ||
        first.title !== meet.place ||
        (meet.time && first.time !== meet.time))
    )
      warnings.push(
        "请核对集合 · " + [meet.time, meet.place].filter(Boolean).join(" "),
      );
    const routes = v.legs.map((l) => {
      const c = l.choice;
      if (c?.mode === "walk" && c.minutes > l.pref.walk)
        warnings.push(
          "去" +
            l.b.title +
            " 步行超过偏好 " +
            (c.minutes - l.pref.walk) +
            " 分钟",
        );
      if (l.late) warnings.push(l.b.title + " 可能迟到 " + l.late + " 分钟");
      if (!c) {
        unknown++;
        if (mins(l.a.time) + l.stay + l.rest + l.pref.buffer > mins(l.b.time))
          warnings.push(l.b.title + " 前停留时间不足");
      }
      if (c?.total != null && (!c.total || c.currency === t.currency))
        traffic += c.total;
      else priceGaps++;
      return {
        from: l.a.title,
        to: l.b.title,
        mode: names[c?.mode],
        minutes: c?.minutes,
        total: c?.total,
        currency: c?.currency,
        source: c?.source,
        checked: l.checked,
        late: l.late,
        detour: c?.factor >= 2.3 && l.direct > 300,
      };
    });
    const constraint = runway(trip, d, v);
    if (constraint?.issue) warnings.push(constraint.hint);
    const weather = weatherWindows(trip, d).affected;
    for (const x of weather)
      if (x.exposure !== "小雨照常")
        warnings.push(
          x.title +
            " · 停留时段降水概率最高 " +
            x.peak +
            "%" +
            (x.later ? "，" + x.later + " 起概率较低，需另核对开放时间" : ""),
        );
    const stay = activeStay(trip, d);
    const hotel = stay?.edges || [];
    unknown += stay?.unmapped || 0;
    if (stay) warnings.push(...stay.warnings.map((s) => "住处 · " + s));
    for (const e of hotel) {
      if (!e.mode) unknown++;
      if (e.fare == null) priceGaps++;
      else traffic += e.fare;
    }
    minutes += stay?.combined ?? v.minutes;
    daily.push({
      d,
      timeIdeas: visits.timeIdeas,
      deadline: constraint && !constraint.issue ? constraint.hint : undefined,
      hotel: hotel.map(stayLine),
      minutes: stay?.combined ?? v.minutes,
      unknown:
        [...routes, ...hotel].filter((x) => !x.mode).length +
        (stay?.unmapped || 0),
      warnings: [...new Set(warnings)],
      routes,
    });
  }
  const last = daily
    .flatMap((x) =>
      items
        .filter((y) => y.d === x.d)
        .sort((a, b) => a.time.localeCompare(b.time)),
    )
    .at(-1);
  if (rules.endAt && (!last || !matches([last], rules.endAt)))
    issues.push("核对结束地点 · " + rules.endAt);
  const stops = items.filter((x) => x.category !== "住宿");
  const stopCost =
    Math.round(stops.reduce((s, x) => s + (+x.cost || 0), 0) * 100) / 100;
  const perHead = (n) => Math.round((n * 100) / Math.max(1, t.size)) / 100;
  const cost =
    Math.round(
      (stopCost + (traffic + rooms.amount) / Math.max(1, t.size)) * 100,
    ) / 100;
  const spending = {
    stops: stopCost,
    rides: perHead(traffic),
    rooms: perHead(rooms.amount),
    unpricedStops: stops.filter((x) => !(x.cost > 0)).length,
    missingNights: rooms.gaps,
    pricedNights: rooms.priced,
  };
  if (t.budget && cost > t.budget)
    issues.push(
      "已列开支超过人均预算 " + (cost - t.budget).toFixed(2) + " " + t.currency,
    );
  return {
    daily,
    issues,
    unknown,
    minutes,
    cost,
    priceGaps,
    spending,
    count: issues.length + daily.reduce((s, x) => s + x.warnings.length, 0),
  };
}
export function sourceInfo(raw) {
  try {
    const url = new URL(raw);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    const host = url.hostname.replace(/^www\./, "");
    const platform =
      [
        ["dianping.com", "大众点评"],
        ["bilibili.com", "B站"],
        ["b23.tv", "B站"],
        ["xiaohongshu.com", "小红书"],
        ["rednote.com", "小红书"],
        ["xhslink.com", "小红书"],
        ["douyin.com", "抖音"],
        ["ctrip.com", "携程"],
        ["meituan.com", "美团"],
      ].find(([h]) => host === h || host.endsWith("." + h))?.[1] || host;
    url.hash = "";
    for (const k of [...url.searchParams.keys()])
      if (
        /token|session|^utm_|^share|^spm|signature|cookie|auth|ticket|^key$/i.test(
          k,
        )
      )
        url.searchParams.delete(k);
    return { url: url.href, platform };
  } catch {
    return null;
  }
}
export function evidence(t) {
  const entries = [],
    seen = new Set();
  function put(url, title, text, at, spots = [], origin) {
    const meta = sourceInfo(url);
    if (!meta || seen.has(meta.url)) return;
    seen.add(meta.url);
    entries.push({
      ...meta,
      id: entries.length + 1,
      title: String(title || meta.platform).slice(0, 110),
      text: String(text || "")
        .replace(/https?:\/\/\S+/g, "")
        .slice(0, 410),
      at,
      ...(origin ? { cues: origin.cues || [] } : {}),
      ad:
        !!origin?.ad ||
        /广告|带货|团购|推广|商务合作|返佣|返现|优惠券|直播间|赞助/.test(
          title + text,
        ),
      spots: (origin ? origin.cues || [] : spots)
        .map((x) => x.title)
        .slice(0, 30),
    });
  }
  for (const x of (t.notes || []).slice(0, 60)) {
    const url =
      x.origin?.url ||
      x.text.match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/i)?.[0];
    if (url)
      put(
        url,
        x.origin
          ? x.origin.title
          : x.text.split("\n")[0].replace(/https?:\/\/\S+/g, ""),
        x.text,
        x.origin?.at || x.at,
        x.spots,
        x.origin,
      );
  }
  for (const x of [...(t.sources || [])].reverse().slice(0, 100))
    put(x.url, x.title, x.text, x.date);
  return entries;
}
export function mentions(entries, title) {
  const key = norm(title);
  if (key.length < 2) return [];
  return entries.filter((x) =>
    x.cues
      ? x.cues.some((c) => norm(c.title) === key)
      : (x.spots || []).some((s) => norm(s) === key) ||
        norm(x.title || "").includes(key) ||
        norm(x.text || "").includes(key),
  );
}
// Same-name coverage is only a reading aid. Two sites can repeat a single claim.
export function support(entries, item) {
  const matching = mentions(entries, item.title).map((x) => {
    const times = x.cues?.find(
      (c) => norm(c.title) === norm(item.title),
    )?.times;
    return times?.length ? { ...x, times } : x;
  });
  const neutral = matching.filter((x) => !x.ad);
  const platforms = new Set(neutral.map((x) => x.platform)).size;
  const ids = new Set(item.refs || []);
  const cited = matching.filter((x) => ids.has(x.id));
  const related = [...new Set([...cited, ...neutral, ...matching])].slice(0, 5);
  const reason = !matching.length
    ? "暂无同名资料"
    : !platforms
      ? "仅见可能含推广的资料"
      : platforms === 1
        ? "同名资料来自一个平台"
        : platforms + " 个平台提及同名地点";
  return {
    reason,
    platforms,
    related,
    cited,
    rejected: ids.size - cited.length,
  };
}
export function venueNotes(t) {
  const rows = new Map();
  for (const [i, n] of t.notes.entries())
    for (const [j, s] of (n.spots || []).entries()) {
      const key = norm(s.title);
      if (!rows.has(key))
        rows.set(key, { title: s.title, entries: [], costs: [], scores: [] });
      const row = rows.get(key);
      row.entries.push({ i, j, note: s.note, by: n.by });
      const cost = String(s.note || "").match(
        /人均\s*[¥￥]\s*(\d{1,5}(?:\.\d{1,2})?)/,
      );
      const score = String(s.note || "").match(/评分\s*([0-5](?:\.\d)?)/);
      if (cost && +cost[1] > 0) row.costs.push(+cost[1]);
      if (score && +score[1] <= 5) row.scores.push(+score[1]);
    }
  const range = (arr, unit) =>
    !arr.length
      ? ""
      : Math.max(...arr) === Math.min(...arr)
        ? unit + arr[0]
        : unit + Math.min(...arr) + "–" + Math.max(...arr);
  return [...rows.values()].map((x) => ({
    ...x,
    range: [range(x.costs, "人均 ¥"), range(x.scores, "评分 ")]
      .filter(Boolean)
      .join(" · "),
    disagree: new Set(x.costs).size > 1 || new Set(x.scores).size > 1,
  }));
}
export function preflight(t) {
  const out = [];
  const rules = t.criteria || {},
    pace = t.rhythm || {};
  const must = split(rules.must),
    avoid = split(rules.avoid);
  for (const name of must)
    if (avoid.some((x) => norm(name).includes(norm(x))))
      out.push(name + " 同时在必去和避开要求里");
  if (rules.count && must.length > rules.count * days(t))
    out.push("必去项多于每天安排的游玩名额，请核对数量");
  if (rules.brunch && pace.finishAt && pace.finishAt <= "12:00")
    out.push("从午餐开始与每日结束时间冲突");
  if (pace.daily && pace.single && pace.single > pace.daily)
    out.push("单段上限比全天还长，将按全天上限核对");
  for (let d = 0; d < days(t); d++) {
    const meet = meetFor(t, d);
    const tag = "第 " + (d + 1) + " 天 · ";
    if (meet.confirmed && meet.time && pace.beginAt && meet.time < pace.beginAt)
      out.push(tag + "集合早于你们希望的出门时间");
    const bookings = (t.reservations || [])
      .filter((x) => x.d === d && !x.done)
      .sort((a, b) => a.time.localeCompare(b.time));
    for (let i = 0; i < bookings.length; i++) {
      const x = bookings[i],
        due = mins(x.time) - x.buffer;
      if (meet.confirmed && meet.time && mins(meet.time) > due)
        out.push(tag + x.title + " 需在集合前到场");
      const prev = bookings[i - 1];
      if (prev && mins(prev.time) >= due && x.place !== prev.place)
        out.push(tag + prev.title + " 与 " + x.title + " 之间没有留转场时间");
    }
  }
  return [...new Set(out)];
}
// Group headings cover only explicit dishes. Never infer a cuisine from a
// neighborhood, nor treat an optional supper as a required booking.
export function mealReview(t, items) {
  const notes = [],
    seen = new Map();
  const criteria = t.criteria || {};
  const meal = items
    .filter((x) => x.category === "用餐")
    .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
  const cuisines = [
    ["火锅", /火锅|串串/],
    ["烧烤", /烧烤|烤串/],
    ["面食", /小面|牛肉面|拉面|拌面/],
    ["烤鱼", /烤鱼/],
    ["烤肉", /烤肉/],
    ["寿司", /寿司/],
  ];
  for (const x of meal) {
    if (criteria.brunch && x.time < "10:30")
      notes.push({
        d: x.d,
        text:
          x.title +
          " 安排在 " +
          x.time +
          "，与午餐开始的偏好冲突，可改成自选早餐。",
      });
    const dish =
      cuisines.find(([, re]) => re.test(x.title))?.[0] || x.title.trim();
    const prev = seen.get(dish);
    if (criteria.noRepeat && prev && x.d - prev.d <= 1)
      notes.push({
        d: x.d,
        text:
          x.title +
          " 与第 " +
          (prev.d + 1) +
          " 天 " +
          prev.title +
          " 可能重复，核对菜品或改选附近的店。",
      });
    seen.set(dish, x);
  }
  for (const d of new Set(items.map((x) => x.d))) {
    const list = items.filter((x) => x.d === d);
    for (const [name, from, to] of [
      ["午餐", "11:00", "14:30"],
      ["晚餐", "17:00", "20:30"],
    ]) {
      if (
        list.some((x) => x.time <= from) &&
        list.some((x) => x.time >= to) &&
        !meal.some((x) => x.d === d && x.time >= from && x.time <= to)
      )
        notes.push({
          d,
          text:
            "行程跨过" + name + "时段，未列用餐站，核对自由活动或途中用餐。",
        });
    }
  }
  return notes.sort((a, b) => a.d - b.d);
}
