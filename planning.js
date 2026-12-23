import {
  selectPrices,
  priceChecklist,
  checkDuePrices,
  focusPrices,
} from "./plan-prices.js";
import { browserTasks } from "./guide-queue.js";
import { mealWindows, mealCandidate, compareMeal } from "./meal-trial.js";
import {
  transfersForDay,
  scheduled,
  period,
  routeCity,
} from "./public/nights.js";
import { stayEdges } from "./public/stay.js";
import { compact } from "./stays.js";
import { priceSnapshot, priceWarning } from "./public/quotes.js";
import { randomUUID } from "node:crypto";
import { basis, openRound, results } from "./rounds.js";
import {
  audit,
  mealReview,
  visitChecks,
  scheduleTrial,
  rainTrial,
  personalFit,
  datedHours,
  evidence,
  sourceInfo,
  preflight,
  support,
  mentions,
} from "./public/review.js";
import { day, days } from "./public/core.js";
import { coords } from "./public/map.js";
import { bookingWarnings, dueList } from "./public/field.js";
import {
  legKey,
  clock,
  mins,
  dayList,
  plan as trafficPlan,
  straight,
} from "./public/legs.js";

// Only AI-consented preferences participate. Aggregate by day without
// names, raw wishes, personal limits or per-person hotel labels.
export function teamPace(t, items, daysToCheck) {
  const people = (t.members || []).filter(
    (m) => t.profiles?.[m.id]?.scope === "AI",
  );
  if (!people.length) return [];
  return daysToCheck.flatMap(({ d }) => {
    const issues = {},
      unknown = new Set(),
      affected = new Set();
    for (const m of people) {
      const fit = personalFit(t, items, d, m.id, t.profiles[m.id].rhythm);
      if (!fit) continue;
      if (fit.uncertain) unknown.add(m.id);
      if (fit.limits.length) affected.add(m.id);
      for (const raw of fit.limits) {
        const label = raw.replace(/ \d+ 分钟$/, "");
        issues[label] = (issues[label] || 0) + 1;
      }
    }
    return affected.size || unknown.size
      ? [{ d, issues, affected: affected.size, unknown: unknown.size }]
      : [];
  });
}
function mergeParts(parts, name) {
  const extras = {};
  for (const k of ["summary", "food", "hotel", "rain", "access"]) {
    extras[k] = [...new Set(parts.map((x) => x[k]).filter(Boolean))]
      .join("\n")
      .slice(0, 8000);
  }
  return { ...extras, name, items: parts.flatMap((x) => x.items) };
}
// Some compatible servers return text parts or a fenced code block.
// Don't guess at incomplete JSON or accept hidden reasoning as a route.
export function planOutput(choice) {
  if (choice?.finish_reason === "length") throw Error("model-length");
  if (choice?.finish_reason === "content_filter" || choice?.message?.refusal)
    throw Error("model-refusal");
  const content = choice?.message?.content;
  const text = Array.isArray(content)
    ? content
        .filter((x) => x?.type === "text" && typeof x.text === "string")
        .map((x) => x.text)
        .join("")
    : content;
  if (typeof text !== "string" || !text.trim()) throw Error("model-empty");
  if (text.length > 100000) throw Error("model-length");
  const visible = text.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, "");
  const body = visible.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] || visible;
  let value;
  try {
    value = JSON.parse(
      body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1),
    );
  } catch {
    throw Error("model-format");
  }
  if (!Array.isArray(value?.plans) || !value.plans.length)
    throw Error("model-format");
  return value.plans;
}
function splitRange(j) {
  if (j.depth === "快速" || j.plans || !j.segments) return;
  const segment = j.segments[j.parts?.length || 0];
  if (segment && segment[0] < segment[1]) return segment;
}
const active = "running";
const hours = 3600000;
const clean = (s) =>
  String(s || "")
    .trim()
    .slice(0, 2000);
function topics(t, depth, scope) {
  const start = scope ? day(t, scope.from) : t.start;
  const end = scope ? day(t, scope.to) : t.end;
  const cities = [
    ...new Set(
      scheduled(t)
        .filter((x) => x.block && x.block.from <= end && x.block.until >= start)
        .map((x) => x.block.city),
    ),
  ];
  const city = [t.city, ...cities.filter((x) => !t.city.includes(x))]
    .join(" ")
    .slice(0, 90);
  return [
    city + " " + start + " 交通 预约 景点 开放",
    city + " 美食 本地餐馆 特色菜 人均",
    city + " 住宿片区 地铁 通勤 " + start,
    ...(depth === "深度"
      ? [
          city + " " + start + " 闭馆 避雷 节假日 限流",
          city + " 雨天 室内 小众 路线",
          city +
            " " +
            clean(t.criteria?.must || t.criteria?.via || "火车站").slice(
              0,
              80,
            ) +
            " 入口 行李寄存 官方",
        ]
      : []),
  ];
}
// Query only names already present in shared material. A model-generated string
// on its own is never sent to a second service.
export function targeted(t, items, catalog, limit) {
  const pool = [],
    seen = new Set();
  const allowed = new Set([
    ...(t.notes || []).flatMap((n) => (n.spots || []).map((x) => x.title)),
    ...(t.items || []).map((x) => x.title),
    ...(t.criteria?.must || "").split(/[,，、\n]/).map((x) => x.trim()),
  ]);
  for (const x of items) {
    const city = routeCity(t, x.d);
    const name = x.title.trim();
    if (
      !city ||
      !["用餐", "游玩", "交通"].includes(x.category) ||
      !/^[\p{L}\p{N}·•&'（）() -]{2,42}$/u.test(name) ||
      /[0-9]{5}|住址|住处|家里|集合|酒店|宾馆|民宿|公寓|小区|宿舍|公司|单元|幢|栋|号楼|住宅|出发点|联系人|电话/.test(
        name,
      ) ||
      (x.category === "交通" && !/(站|机场|码头|车站|航站楼)$/.test(name))
    )
      continue;
    const { platforms } = support(catalog, x);
    if (!allowed.has(name) && !mentions(catalog, name).length) continue;
    const key = city + " " + name + " " + x.d;
    if (seen.has(key)) continue;
    seen.add(key);
    const need =
      x.category === "交通"
        ? "出入口 行李寄存 服务时间 官方"
        : x.category === "用餐"
          ? "分店 营业时间 人均 招牌菜 排队"
          : "官方 开放时间 预约 闭馆 入口";
    const booked = t.reservations?.some(
      (r) => !r.done && r.d === x.d && r.stopTitle === name,
    );
    pool.push({
      q: [city.slice(0, 48), name, day(t, x.d), need].join(" "),
      title: name,
      city,
      d: x.d,
      category: x.category,
      priority: (booked ? 0 : 3) + Math.min(platforms, 2),
    });
  }
  if (t.criteria?.sideTrip && items.length) {
    const d = items[0].d;
    const city = clean(routeCity(t, d) || t.city).slice(0, 48);
    if (city && !/https?:|@|[0-9]{7}/i.test(city))
      pool.push({
        city,
        d,
        title: city,
        category: "周边",
        priority: 2.5,
        q: [
          city,
          day(t, d),
          "出发 周边一日游 两日游 集合 回程时间 自费项目 价格",
        ].join(" "),
      });
  }
  const chosen = [],
    cities = new Set(),
    dates = new Set();
  while (chosen.length < limit && pool.length) {
    const rank = (x) =>
      x.priority + (cities.has(x.city) ? 2 : 0) + (dates.has(x.d) ? 1 : 0);
    pool.sort((a, b) => rank(a) - rank(b) || a.d - b.d);
    const pick = pool.shift();
    chosen.push(pick);
    cities.add(pick.city);
    dates.add(pick.d);
  }
  return chosen;
}

// Only reuse already approved public names. Never build a query from model
// free text, search snippets, participant preferences or hotel addresses.
export function researchGaps(t, targets, catalog) {
  return targets
    .map(({ title, d, city, category, priority }) => {
      const used = new Set(),
        sites = new Set(),
        prices = new Set(),
        refs = [],
        signals = new Set();
      let hours = false,
        closed = false,
        dated = false;
      const date = day(t, d);
      for (const hit of mentions(catalog, title)) {
        if (hit.ad) continue;
        const lines = [hit.title, hit.text]
          .flatMap((x) => String(x || "").split(/[\n。！？；]/))
          .filter((x) => x.includes(title));
        // Ignore syndicated snippets even if their headlines differ.
        const key = (lines.at(-1) || "")
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]/gu, "");
        if (!key || used.has(key)) continue;
        used.add(key);
        sites.add(hit.platform);
        refs.push(hit.id);
        for (const s of lines) {
          const exact = s
            .replace(/年|月|\//g, "-")
            .replace(/-(\d)(?!\d)/g, "-0$1")
            .includes(date);
          dated ||= exact;
          if (
            /暂停开放|临时闭馆|暂停营业|停止接待|无限期关闭|暂停运营/.test(s)
          ) {
            closed = true;
            signals.add(exact ? "有当天停开线索" : "有停开线索，日期待核");
          }
          if (
            /(?:营业|开放|开馆|寄存|入场|接待|服务时间).{0,18}\d{1,2}[:：点时]/.test(
              s,
            )
          )
            hours = true;
          if (category === "用餐")
            for (const v of s.matchAll(
              /人均(?:消费|价格)?[\s约:：￥¥]*(\d{1,4})(?![\d.])/g,
            ))
              if (+v[1]) prices.add(+v[1]);
        }
      }
      const diff =
        prices.size > 1 && Math.max(...prices) > 1.4 * Math.min(...prices);
      if (diff)
        signals.add(
          "人均跨度较大（" +
            Math.min(...prices) +
            "–" +
            Math.max(...prices) +
            " 元），核对分店",
        );
      if (!sites.size) signals.add("缺少非推广同名原文");
      else if (sites.size < 2) signals.add("缺少第二个不同来源");
      if (!hours)
        signals.add(
          category === "交通" ? "缺寄存服务时间" : "缺开放或营业时间",
        );
      if (sites.size && !dated) signals.add("未找到出行当天的明确日期");
      if (category === "用餐" && !prices.size) signals.add("缺少人均价格");
      const focus = closed
        ? "官方通知 恢复开放 停运 临时调整"
        : diff
          ? "分店 菜单 价格 实拍"
          : category === "用餐"
            ? "门店 地址 营业时段 菜单"
            : category === "交通"
              ? "车站公告 行李服务点 开放时段"
              : "官方公告 最晚入场 休息日 购票渠道";
      return {
        title,
        d,
        refs: refs.slice(0, 6),
        sites: sites.size,
        dated,
        problems: [...signals],
        rank: (closed ? -12 : diff ? -6 : 0) + priority,
        q: [city.slice(0, 48), title, date, focus].join(" "),
      };
    })
    .filter((x) => x.problems.length)
    .sort((a, b) => a.rank - b.rank || a.d - b.d);
}

function addReferences(j, targets = j.targets) {
  const urls = new Set(j.catalog.map((x) => x.url));
  let added = 0,
    gaps = 0;
  for (const { title, q } of targets) {
    const found = evidence({ sources: j.found.filter((x) => x.q === q) });
    const hits = mentions(found, title).sort(
      (a, b) => Number(a.ad) - Number(b.ad),
    );
    if (!hits.length) gaps++;
    const platforms = new Set();
    for (const entry of hits) {
      if (urls.has(entry.url) || platforms.has(entry.platform)) continue;
      j.catalog.push({ ...entry, id: j.catalog.length + 1 });
      urls.add(entry.url);
      platforms.add(entry.platform);
      added++;
      if (platforms.size === 2) break;
    }
  }
  j.notes.push(
    `${targets === j.targets ? "逐站补查" : "追查缺口"} ${targets.length} 处，新增 ${added} 条同名资料。${gaps ? gaps + " 处未查到同名结果。" : ""}请对照分店、日期与原文。`,
  );
}

const roadId = (t, a, b) =>
  JSON.stringify([coords(a, t), coords(b, t), a.d, a.time, a.stay]);

// Swap the middle two stops of a four-stop window. Keep the day boundaries,
// meal slots, tickets and transport fixed. Straight lines only rank which
// swaps to check. Require all timings and show missing fares as unknown.
export function orderCandidates(t, items) {
  const trip = { ...t, items },
    out = [];
  for (let d = 0; d < days(t); d++) {
    if (
      !routeCity(t, d) ||
      t.groups?.some((g) => g.d === d) ||
      t.items.some((x) => x.d === d && x.done)
    )
      continue;
    const line = dayList(trip, d);
    const booked = dueList(t, d).filter((r) => !r.done);
    if (booked.some((r) => !r.stopTitle)) continue;
    for (let i = 0; i + 3 < line.length; i++) {
      const [a, b, c, z] = line.slice(i, i + 4);
      if (
        [b, c].some(
          (x) =>
            x.category !== "游玩" ||
            x.bag ||
            x.done ||
            booked.some((r) => r.stopTitle === x.title) ||
            x.title === t.meetings?.[d]?.place,
        )
      )
        continue;
      if (b.title === c.title || b.time === c.time) continue;
      const [A, B, C, Z] = [a, b, c, z].map((x) => coords(x, t));
      if (!A || !B || !C || !Z) continue;
      const rank =
        straight(A, B) + straight(C, Z) - straight(A, C) - straight(B, Z);
      const changed = [a, { ...c, time: b.time }, { ...b, time: c.time }, z];
      out.push({ d, i, changed, rank });
    }
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, 10);
}
export function assessOrder(t, items, { d, i, changed }) {
  const original = dayList({ ...t, items }, d),
    next = original.slice();
  next.splice(i, 4, ...changed);
  const metrics = (line) => {
    const v = trafficPlan({ ...t, items: line }, d);
    if (v.legs.some((l) => !l.choice)) return;
    const cost = v.legs.every(
      (l) =>
        l.choice.total === 0 ||
        (l.choice.currency === t.currency && l.choice.total != null),
    )
      ? +v.legs.reduce((n, l) => n + l.choice.total, 0).toFixed(2)
      : null;
    return {
      minutes: v.minutes,
      cost,
      walk: v.legs.reduce(
        (n, l) => n + (l.choice.mode === "walk" ? l.choice.minutes : 0),
        0,
      ),
      late: v.legs.reduce((n, l) => n + (l.late || 0), 0),
      warnings: [
        ...v.warnings,
        ...bookingWarnings(t, d, line),
        ...visitChecks(t, d, v).warnings,
      ],
    };
  };
  const a = metrics(original),
    b = metrics(next);
  if (
    !a ||
    !b ||
    b.minutes + 5 > a.minutes ||
    b.late > a.late ||
    b.warnings.some((w) => !a.warnings.includes(w))
  )
    return;
  if (
    t.rhythm?.priority === "尽量少花钱" &&
    (b.cost == null || a.cost == null || b.cost > a.cost)
  )
    return;
  if (t.rhythm?.priority === "少走路" && b.walk > a.walk) return;
  return {
    d,
    from: changed[0].title,
    to: changed.at(-1).title,
    proposed: changed
      .slice(1, 3)
      .map((x) => ({ title: x.title, time: x.time })),
    minutes: [a.minutes, b.minutes],
    groupFares: [a.cost, b.cost],
    currency: t.currency,
    saved: a.minutes - b.minutes,
  };
}
// A refinement is scoped on the server. The model never gets to rewrite
// the other dates, even if it emits a complete trip in both passes.
function selection(t, p, seed, parent) {
  if (!p.partial) return;
  if (!seed || !["认真", "深度"].includes(p.depth))
    throw Error("请选择原方案，并使用认真或深度规划");
  const from = +p.firstDay,
    to = +p.lastDay;
  if (
    ![p.firstDay, p.lastDay].every((x) => /^\d+$/.test(String(x))) ||
    !Number.isSafeInteger(from) ||
    !Number.isSafeInteger(to) ||
    from < 0 ||
    to >= days(t) ||
    from > to
  )
    throw Error("请核对需要重排的日期");
  if (from === 0 && to === days(t) - 1) return;
  const kept = seed.items
    .filter((x) => x.d < from || x.d > to)
    .map((x) => (x.id ? x : { ...x, id: randomUUID() }));
  const ids = new Set(kept.map((x) => x.id));
  const report = parent || t.round?.report || {};
  const refs = new Set(kept.flatMap((x) => x.refs || []));
  const links = {};
  for (const d of new Set(kept.map((x) => x.d))) {
    for (const base of scheduled(t, d)) {
      for (const e of stayEdges({ ...t, items: kept }, base, d)) {
        if (report.hotelLinks?.[e.key]) links[e.key] = report.hotelLinks[e.key];
      }
    }
  }
  return {
    from,
    to,
    kept,
    catalog: (report.catalog || []).filter((x) => refs.has(x.id)),
    links,
    legs: Object.fromEntries(
      Object.entries(parent?.legs || t.legs || {}).filter(([key]) => {
        const [a, b] = key.split("|");
        return ids.has(a) && ids.has(b);
      }),
    ),
  };
}
function keepOtherDays(j) {
  const { kept, catalog } = j.scope;
  const numbers = new Map();
  for (const source of catalog) {
    // A newer snippet at the same URL is not evidence for the older statement.
    let copy = j.catalog.find(
      (x) =>
        x.url === source.url &&
        x.title === source.title &&
        x.text === source.text &&
        JSON.stringify(x.spots) === JSON.stringify(source.spots) &&
        JSON.stringify(x.cues) === JSON.stringify(source.cues) &&
        x.at === source.at,
    );
    if (!copy) {
      copy = { ...source, id: j.catalog.length + 1 };
      j.catalog.push(copy);
    }
    numbers.set(source.id, copy.id);
  }
  j.scope.kept = kept.map((x) => ({
    ...x,
    refs: (x.refs || []).map((n) => numbers.get(n)).filter(Boolean),
  }));
  j.notes.push(
    "仅重排第 " +
      (j.scope.from + 1) +
      (j.scope.from === j.scope.to ? "" : " 至 " + (j.scope.to + 1)) +
      " 天，保留其他日期的站点和已查路程。新餐宿与备选说明仅针对重排日期，请核对两端接驳。",
  );
}
function whole(j, p) {
  return j.scope
    ? {
        ...p,
        items: [...j.scope.kept, ...p.items].sort(
          (a, b) => a.d - b.d || a.time.localeCompare(b.time),
        ),
      }
    : p;
}

// Keep complete days, never splice a single leg across plans. A locally
// improved day can still repeat a restaurant or miss a multi-day obligation,
// so re-run the full audit before proposing a mix.
export function blendedPlan(t, base, other, catalog = [], scope) {
  if (days(t) < 2) return;
  t = { ...t, reviewCatalog: catalog };
  const left = audit(t, base.items),
    right = audit(t, other.items);
  const take = [],
    notes = [],
    items = [];
  const lessMoney = t.rhythm?.priority === "尽量少花钱";
  const profile = (list, z) => {
    const locked = list.filter(
      (x) => x.bag || ["集合", "交通", "住宿"].includes(x.category),
    );
    const cost = list
      .filter((x) => x.category !== "住宿")
      .reduce((n, x) => n + (Number(x.cost) || 0), 0);
    const reach = list.map((x) => support(catalog, x).platforms);
    const cover = reach.filter((n) => n > 0).length;
    const corroborated = reach.filter((n) => n > 1).length;
    const walk = z.routes
      .filter((l) => l.mode === "步行")
      .reduce((n, l) => n + (l.minutes || 0), 0);
    const gap =
      list.filter((x) => x.category !== "住宿" && !(x.cost > 0)).length +
      z.routes.filter((l) => l.total == null).length;
    return {
      locked: JSON.stringify(
        locked.map((x) => [x.title, x.category, x.time, x.loc, x.stay, x.bag]),
      ),
      cost,
      cover,
      corroborated,
      walk,
      gap,
    };
  };
  for (const z of left.daily) {
    const d = z.d,
      alt = right.daily[d];
    const a = base.items.filter((x) => x.d === d),
      b = other.items.filter((x) => x.d === d);
    const keep = () => items.push(...a);
    if (
      (scope && (d < scope.from || d > scope.to)) ||
      !b.length ||
      t.items.some((x) => x.d === d && x.done) ||
      t.groups?.some((g) => g.d === d) ||
      !routeCity(t, d)
    ) {
      keep();
      continue;
    }
    const x = profile(a, z),
      y = profile(b, alt);
    const lost = ["游玩", "用餐"].some(
      (kind) =>
        a.filter((i) => i.category === kind).length >
        b.filter((i) => i.category === kind).length,
    );
    const changedBooking = (t.reservations || []).some(
      (r) =>
        !r.done &&
        r.d === d &&
        (!r.stopTitle || !b.some((i) => i.title === r.stopTitle)),
    );
    if (
      lost ||
      changedBooking ||
      x.locked !== y.locked ||
      y.cover < x.cover ||
      y.corroborated < x.corroborated ||
      (t.rhythm?.priority === "少走路" && y.walk > x.walk) ||
      (t.criteria?.must || "")
        .split(/[,，、\n]/)
        .map((name) => name.trim())
        .some(
          (name) =>
            name &&
            a.some((i) => i.title.includes(name)) &&
            !b.some((i) => i.title.includes(name)),
        ) ||
      b.some(
        (i) =>
          ["用餐", "游玩"].includes(i.category) &&
          base.items.some(
            (j) =>
              j.d !== d && i.title === j.title && i.category === j.category,
          ),
      ) ||
      y.gap > x.gap ||
      alt.unknown > z.unknown ||
      alt.warnings.some((w) => !z.warnings.includes(w))
    ) {
      keep();
      continue;
    }
    const fewer = z.warnings.length - alt.warnings.length;
    const saved = z.minutes - alt.minutes;
    if ((lessMoney && y.cost > x.cost) || (!z.unknown && saved < 0)) {
      keep();
      continue;
    }
    const reason =
      fewer > 0
        ? "少 " + fewer + " 条需核对的提醒"
        : alt.unknown < z.unknown
          ? "少 " + (z.unknown - alt.unknown) + " 段待查交通"
          : !z.unknown && saved >= 5
            ? "通勤少 " + saved + " 分钟"
            : lessMoney && y.cost < x.cost && !x.gap
              ? "已列景点和餐食人均少 " +
                (x.cost - y.cost).toFixed(2) +
                " " +
                t.currency
              : "";
    if (!reason) {
      keep();
      continue;
    }
    items.push(...b);
    take.push(d);
    notes.push("第 " + (d + 1) + " 天" + reason);
  }
  if (!take.length) return;
  const key = (p) =>
    JSON.stringify(
      [...p]
        .sort((x, y) => x.d - y.d || x.time.localeCompare(y.time))
        .map((x) => [x.d, x.time, x.title, x.stay, x.cost, x.category]),
    );
  if ([base, other].some((p) => key(p.items) === key(items))) return;
  const seen = new Set();
  for (const i of items.filter((i) => ["游玩", "用餐"].includes(i.category))) {
    if (seen.has(i.title)) return;
    seen.add(i.title);
  }
  const mixed = audit(t, items);
  if (
    mixed.issues.some((v) => !left.issues.includes(v)) ||
    mixed.daily.some((v, i) =>
      v.warnings.some((w) => !left.daily[i].warnings.includes(w)),
    ) ||
    mixed.unknown > left.unknown ||
    mixed.priceGaps > left.priceGaps ||
    mixed.spending.unpricedStops > left.spending.unpricedStops ||
    (lessMoney && mixed.cost > left.cost) ||
    (!mixed.unknown && mixed.minutes > left.minutes)
  )
    return;
  const top = left.count - mixed.count,
    delta = left.minutes - mixed.minutes;
  if (
    top <= 0 &&
    mixed.unknown >= left.unknown &&
    (mixed.unknown || delta < 5) &&
    !(lessMoney && mixed.cost < left.cost)
  )
    return;
  const cost = Math.round((mixed.cost - left.cost) * 100) / 100;
  return {
    name: "逐日优选",
    items,
    summary:
      "以「" +
      base.name +
      "」为底稿，换用「" +
      other.name +
      "」中的安排。" +
      notes.join("，") +
      "。" +
      (cost
        ? "已列人均费用" +
          (cost > 0 ? "增加 " : "减少 ") +
          Math.abs(cost) +
          " " +
          t.currency +
          "。"
        : "") +
      "请再确认跨日接驳、住宿和预约。",
  };
}

export function planningQueue({
  db,
  read,
  ask,
  search,
  readForPlan,
  runPrice,
  places,
  around,
  lookup,
  notify = () => {},
}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS planning(code TEXT PRIMARY KEY,stamp TEXT NOT NULL,json TEXT NOT NULL)",
  );
  const controllers = new Map();
  // A price review may interrupt the run before its first browser task.
  // Keep opted-in note parameters only within the original job's 30 min window.
  const noteWindows = new Map();
  function forgetNotes(id) {
    const entry = noteWindows.get(id);
    if (!entry) return;
    entry.links.clear();
    clearTimeout(entry.timer);
    noteWindows.delete(id);
  }
  function holdNotes(id, links) {
    if (!links.size) return;
    const ttl = 30 * 60000;
    noteWindows.set(id, {
      links,
      expires: Date.now() + ttl,
      timer: setTimeout(() => forgetNotes(id), ttl).unref(),
    });
  }
  const load = (code) =>
    JSON.parse(
      db.prepare("SELECT json FROM planning WHERE code=?").get(code)?.json ||
        "null",
    );
  function write(j) {
    j.stamp = randomUUID();
    j.updated = Date.now();
    db.prepare("INSERT OR REPLACE INTO planning VALUES(?,?,?)").run(
      j.code,
      j.stamp,
      JSON.stringify(j),
    );
  }
  for (const row of db
    .prepare(
      "SELECT json FROM planning WHERE json_extract(json,'$.state')='running'",
    )
    .all()) {
    const j = JSON.parse(row.json);
    j.state = "paused";
    j.message = "服务已重启，可从最近一次保存处继续。";
    write(j);
  }
  function stamp(code) {
    return (
      db.prepare("SELECT stamp FROM planning WHERE code=?").get(code)?.stamp ||
      ""
    );
  }
  function status(t, detail = false) {
    const j = load(t.code);
    if (!j) return null;
    const {
      id,
      state,
      stamp,
      depth,
      message,
      stage,
      updated,
      started,
      lookups,
      hits,
      errors,
      queries,
      completed,
      checks,
      matched,
      notes,
      stages,
    } = j;
    let data = {
      id,
      state,
      stamp,
      depth,
      recoverable: !!j.previous,
      waitingPrices: !!j.waitingPrices,
      priceChecks: j.requiredPrices?.length
        ? priceChecklist(t, j.requiredPrices)
        : undefined,
      shorter:
        state === "paused" && !j.waitingPrices ? splitRange(j) : undefined,
      message,
      stage,
      updated,
      started,
      lookups,
      hits,
      errors,
      calls: j.calls || 0,
      usage: j.usage,
      searches:
        queries.length +
        (j.targets?.length || 0) +
        (j.extraTargets?.length || 0),
      findings: j.findings,
      budget: j.budget,
      completed,
      checks,
      matched,
      notes,
      stages,
      changes: j.changes,
      priceWarning: priceWarning(t, j.prices),
      changed: j.basis !== basis(t),
    };
    if (
      data.waitingPrices &&
      !data.changed &&
      data.priceChecks?.length &&
      !data.priceChecks.some((x) => x.reason)
    ) {
      data.pricesReady = true;
      data.message = "重点报价已齐。核对后继续规划，过期会再提示。";
    }
    if (detail && state === "ready") {
      data.q = j.q;
      data.plans = j.plans;
      data.legs = j.legs;
      data.mealIdeas = j.mealIdeas;
      data.scheduleIdeas = j.scheduleIdeas;
      data.rainIdeas = j.rainIdeas;
      data.platformSources = (j.platforms || []).flatMap((x) =>
        x.url ? [x.url] : [],
      );
      data.hotelLinks = j.hotelLinks;
      data.sources = j.found;
      data.catalog = j.catalog;
    }
    return data;
  }
  function stop(t, id, discard) {
    const j = load(t.code);
    if (!j || j.id !== id) throw Error("任务已更新，请刷新");
    controllers.get(t.code)?.abort();
    if (discard) {
      forgetNotes(id);
      db.prepare("DELETE FROM planning WHERE code=?").run(t.code);
    } else {
      if (j.state !== active) throw Error("任务已结束，请刷新");
      j.state = "paused";
      j.message = "已暂停，继续时会重新请求未完成的步骤。";
      write(j);
    }
    notify(t);
  }
  function restore(t, id) {
    const j = load(t.code);
    if (!j || j.id !== id || !j.previous || j.state === active)
      throw Error("请先暂停当前规划，或刷新查看可用草稿");
    forgetNotes(id);
    write(j.previous);
    notify(t);
  }
  function start(t, p) {
    if (!t.key) throw Error("请先配置 AI 模型和密钥");
    const code = t.code,
      depth = p.depth,
      temporary = new Map();
    let j = load(code);
    if (controllers.has(code)) throw Error("上一次请求正在收尾，请稍后继续");
    if (p.action === "resumePlan") {
      if (!j || j.id !== p.id || j.state !== "paused" || j.basis !== basis(t))
        throw Error("任务或队伍要求已变化，请重新规划");
      if (p.skipPrices === true) {
        if (!j.waitingPrices || p.stamp !== j.stamp)
          throw Error("报价检查已变化，请刷新");
        const missing = priceChecklist(t, j.requiredPrices)
          .filter((x) => x.reason)
          .map((x) => x.id);
        if (
          !Array.isArray(p.skipIds) ||
          !missing.length ||
          missing.length !== p.skipIds.length ||
          missing.some((id) => !p.skipIds.includes(id))
        )
          throw Error("待核对的报价已变化，请刷新后重新选择");
        j.skippedPrices = [...(j.skippedPrices || []), ...missing];
        j.requiredPrices = j.requiredPrices.filter(
          (x) => !missing.includes(x.id),
        );
        j.notes.push(
          "已跳过 " + missing.length + " 项未确认报价，未计入后续实价。",
        );
      }
      if (p.shorten === true) {
        const range = splitRange(j);
        if (!range || p.stamp !== j.stamp)
          throw Error("本段已变化，请刷新后再拆分");
        const [a, b] = range,
          mid = Math.floor((a + b) / 2);
        j.segments.splice(j.parts.length, 1, [a, mid], [mid + 1, b]);
        j.notes.push(
          "第 " +
            (a + 1) +
            " 至 " +
            (b + 1) +
            " 天已拆为两段，请核对第 " +
            (mid + 1) +
            " 天晚间与次日接驳。",
        );
      }
    } else {
      if (
        j &&
        (j.state !== "ready" || j.id !== p.fromDraft || j.basis !== basis(t))
      )
        throw Error("已有规划，请先处理或放弃上一份草稿");
      if (p.fromDraft && !j) throw Error("草稿已变更，请重新选择");
      if (!["快速", "认真", "深度"].includes(depth))
        throw Error("请选择规划深度");
      const seed =
        p.seed !== "" && p.seed != null ? (j || t).plans[Number(p.seed)] : null;
      if (p.seed !== "" && p.seed != null && !seed) throw Error("原方案已变更");
      const scope = selection(t, p, seed, j);
      const queries =
        p.research && depth !== "快速" && t.searchKey
          ? topics(t, depth, scope)
          : [];
      const round = results(t);
      const platforms = browserTasks(p, t, temporary);
      if (platforms.length && !readForPlan) throw Error("请先启用平台浏览器");
      j = {
        platforms,
        requiredPrices: selectPrices(t, p),
        previous: j ? { ...j, previous: undefined } : null,
        id: randomUUID(),
        code,
        basis: basis(t),
        depth,
        started: Date.now(),
        queries,
        budget:
          depth === "深度" &&
          queries.length &&
          [9, 18, 36].includes(+p.followup)
            ? +p.followup
            : 0,
        routeLimit:
          depth === "深度" && [24, 48].includes(+p.routeLimit)
            ? +p.routeLimit
            : 12,
        limit:
          depth === "深度" &&
          queries.length &&
          [9, 18, 36].includes(+p.followup)
            ? (+p.followup * 2) / 3
            : depth === "深度" &&
                queries.length &&
                [3, 6, 12].includes(+p.followup)
              ? +p.followup
              : 0,
        q: clean(p.q),
        seed: seed
          ? {
              name: seed.name,
              items: seed.items.map(({ d, time, title, stay }) => ({
                d,
                time,
                title,
                stay,
              })),
            }
          : null,
        feedback:
          p.feedback && round
            ? round.scores.map((x, k) => ({
                ...x,
                name: t.plans[k].name,
                notes: x.notes.slice(0, 12),
              }))
            : null,
        mealCheck: !!(
          depth === "深度" &&
          p.checkRoutes &&
          p.mealCheck &&
          around &&
          (t.amapKey || process.env.AMAP_KEY)
        ),
        refresh: !!p.fresh,
        network: p.checkRoutes && depth !== "快速",
        orderBudget: p.checkRoutes && depth === "深度" && p.orderCheck ? 9 : 0,
        lookups: 0,
        hits: 0,
        completed: 0,
        errors: 0,
        found: [],
        checks: 0,
        matched: 0,
        notes: [],
        scope,
        prices: scope ? [...((j || t.round?.report)?.prices || [])] : [],
        hotelLinks: scope?.links,
        legs: scope?.legs || {},
        queriesDone: {},
        positions: {},
        roads: {},
        stages: [],
      };
    }
    holdNotes(j.id, temporary);
    j.waitingPrices = false;
    j.state = active;
    j.stage = "整理小队要求";
    j.message = "";
    write(j);
    notify(t);
    const controller = new AbortController();
    controllers.set(code, controller);
    setImmediate(async () => {
      try {
        await run(j, controller.signal);
      } catch (e) {
        if (!controller.signal.aborted) {
          j.state = "paused";
          j.message =
            e.name === "TimeoutError"
              ? "请求超时。请核对模型或网络后继续。"
              : e.message?.startsWith("partial-days:")
                ? "模型遗漏第 " +
                  e.message.slice(13) +
                  " 天。已保留原方案，继续后重新请求这一段。"
                : e.message === "changed"
                  ? "队伍要求或行程有变动，请放弃旧稿后重新规划。"
                  : "本步未完成。请检查模型、额度与 JSON 输出后继续。";
          if (e.message === "quotes-needed") {
            j.waitingPrices = true;
            j.stage = "等待核对总价";
            j.message =
              "重点报价还没齐。请在下方核价后继续，也可跳过未确认项。";
          }
          const problems = {
            "model-length":
              "模型输出达到长度上限。可拆短日期或在模型服务中提高输出上限。",
            "model-empty": "模型没有返回正文，请确认当前模型能输出文字。",
            "model-format": "没有读到完整的路线 JSON，请核对模型输出格式。",
            "model-refusal": "模型未提供这次路线，可调整需求后重新规划。",
            "model-auth": "模型服务拒绝访问，请检查 API 密钥和模型权限。",
            "model-limit": "模型服务限流或额度不足，请稍后再试或核对额度。",
            "model-outage": "模型服务暂时不可用，已保存进度。",
          };
          if (Object.hasOwn(problems, e.message))
            j.message = problems[e.message];
          write(j);
        }
      } finally {
        if (!j.waitingPrices) forgetNotes(j.id);
        controllers.delete(code);
        if (!controller.signal.aborted) notify(read(code));
      }
    });
  }
  async function run(j, signal) {
    const fresh = () => {
      signal.throwIfAborted();
      const t = read(j.code);
      if (!t || basis(t) !== j.basis) throw Error("changed");
      return t;
    };
    const step = (label) => {
      fresh();
      if (label) {
        j.stage = label;
        if (j.stages.at(-1) !== label) j.stages.push(label);
      }
      write(j);
    };
    const checkQuotes = (current) => {
      if (
        j.requiredPrices?.length &&
        priceChecklist(current, j.requiredPrices).some((x) => x.reason)
      )
        throw Error("quotes-needed");
    };
    if (j.requiredPrices?.length) {
      await checkDuePrices(j, fresh, runPrice, step);
      checkQuotes(fresh());
    }
    const t = fresh();
    const collect = async (q, label) => {
      if (j.queriesDone[q]) return;
      step(label);
      const cached = j.refresh
        ? []
        : [...t.sources, ...(j.previous?.found || [])].filter(
            (v) => v.q === q && Date.now() - Date.parse(v.date) < 12 * hours,
          );
      let found = cached;
      if (cached.length) j.hits++;
      else {
        if (
          j.searchBlocked ||
          j.lookups >= j.queries.length + (j.budget || j.limit || 0)
        ) {
          j.queriesDone[q] = true;
          j.errors++;
          j.completed++;
          step();
          return;
        }
        j.lookups++;
        step();
        try {
          found = await search(t, q, signal);
          j.connectionErrors = 0;
        } catch (e) {
          signal.throwIfAborted();
          const rejected = [401, 402, 403, 429].includes(e.status);
          j.connectionErrors = (j.connectionErrors || 0) + 1;
          if (rejected || j.connectionErrors >= 3) {
            j.searchBlocked = true;
            const reason =
              e.status === 429
                ? "搜索服务限流"
                : rejected
                  ? "搜索服务拒绝访问，请核对授权和额度"
                  : "连续三次未能连接搜索服务";
            j.notes.push(
              reason +
                "。本次规划停止发起新检索，继续使用已有资料。未核实的地点请在出发前确认。",
            );
          }
          found = [];
        }
      }
      fresh();
      if (!found.length) j.errors++;
      j.found.push(...found.slice(-6));
      j.completed++;
      j.queriesDone[q] = true;
      step();
    };
    // Persist an attempt marker before navigation. Pausing or restarting
    // cannot silently repeat a search or use a rotated login.
    for (const task of j.platforms || []) {
      if (task.finished) continue;
      if (task.started) {
        task.finished = true;
        j.notes.push(task.source + " · 上次读取中断，本次跳过。");
        step();
        continue;
      }
      task.started = true;
      step("查平台攻略 · " + task.source);
      let result;
      try {
        const notes = noteWindows.get(j.id);
        const original =
          notes?.expires > Date.now() ? notes.links.get(task.link) : undefined;
        notes?.links.delete(task.link);
        result = await readForPlan(j.code, task, fresh, original);
      } catch {
        fresh();
        result = { skip: "读取未完成，请到攻略页单独核对" };
      }
      fresh();
      task.finished = true;
      if (result.entry && j.platforms.some((x) => x.url === result.entry.url)) {
        j.notes.push(task.source + " · 之前已读取同一作品，仅保留一份。");
        step();
        continue;
      }
      if (result.entry) {
        j.found.push(result.entry);
        task.url = result.entry.url;
      }
      j.notes.push(
        task.source +
          " · " +
          (result.skip ||
            "已读" +
              result.scope +
              (result.notice ? "，" + result.notice : "") +
              "。"),
      );
      step();
    }
    for (const q of j.queries)
      await collect(
        q,
        "查资料 · " + (j.completed + 1) + "/" + j.queries.length,
      );
    if (!j.catalog) {
      const balanced = [];
      for (let i = 0; i < 6; i++)
        for (const q of j.queries) {
          const hit = j.found.filter((x) => x.q === q)[i];
          if (hit) balanced.push(hit);
        }
      const all = evidence({
        ...t,
        sources: [
          ...t.sources,
          ...(j.previous?.found || []),
          ...balanced.reverse(),
          ...j.found.filter((x) => !x.q),
        ],
      });
      // Reserve space for the pages explicitly selected this run. An old
      // note for the same URL may still carry useful time-coded cues.
      const requested = new Set(
        (j.platforms || []).map((x) => x.url).filter(Boolean),
      );
      const excerpts = evidence({
        sources: j.found.filter((x) => requested.has(x.url)),
      });
      const other = all.filter((x) => !requested.has(x.url) || x.spots.length);
      j.catalog = [
        ...other.filter((x) => x.spots.length).slice(0, 12),
        ...excerpts,
        ...other.filter((x) => !x.spots.length).slice(0, 24 - excerpts.length),
      ].map((x, i) => ({ ...x, id: i + 1 }));
      if (j.scope) keepOtherDays(j);
      if (j.errors)
        j.notes.push(j.errors + " 组搜索无可用资料，未核实的信息仍须确认。");
    }
    const publicTrip = {
      ...t,
      reservations: (t.reservations || []).map((x) => ({
        ...x,
        title: [x.kind, x.time].join(" "),
      })),
    };
    const call = async (payload) => {
      const latest = fresh();
      const current = j.skippedPrices?.length
        ? {
            ...latest,
            watches: (latest.watches || []).filter(
              (w) => !j.skippedPrices.includes(w.id),
            ),
          }
        : latest;
      checkQuotes(current);
      // Preserve the first version used for each quote, including watches
      // that become available between the draft and its review.
      j.prices ??= [];
      for (const q of priceSnapshot(current)) {
        if (!j.prices.some((x) => x.id === q.id)) j.prices.push(q);
      }
      j.calls = (j.calls || 0) + 1;
      step();
      return ask(
        current,
        {
          action: "generate",
          q: j.q,
          depth: j.depth,
          work: {
            focusPrices:
              j.requiredPrices?.length || j.skippedPrices?.length
                ? focusPrices(current, j.requiredPrices)
                : undefined,
            constraintsToResolve: preflight(publicTrip),
            seed: j.seed,
            reviseOnly: j.scope ? [j.scope.from, j.scope.to] : undefined,
            dates: Array.from(
              { length: payload.range[1] - payload.range[0] + 1 },
              (_, i) => {
                const d = payload.range[0] + i;
                return {
                  d,
                  date: day(t, d),
                  weekday:
                    "周" + "日一二三四五六"[new Date(day(t, d)).getUTCDay()],
                  city: routeCity(t, d) || "换城日，请核对住处和接驳",
                  transfers:
                    j.depth === "深度"
                      ? transfersForDay(current, d)
                      : undefined,
                  stays: scheduled(t, d).map((s) => ({
                    city: period(t, s).city,
                    hotel: s.title,
                  })),
                  due: dueList(t, d)
                    .filter((r) => !r.done)
                    .map((r) => ({
                      kind: r.kind,
                      stop: r.stopTitle,
                      by: clock(mins(r.time) - r.buffer),
                    })),
                };
              },
            ),
            feedback: j.feedback,
            ...(j.searchBlocked ? { searchUnavailable: true } : {}),
            catalog: j.catalog,
            ...payload,
          },
          signal,
          usage: (n) => {
            if (Number.isSafeInteger(n) && n > 0)
              j.usage = {
                count: (j.usage?.count || 0) + 1,
                tokens: (j.usage?.tokens || 0) + n,
              };
          },
        },
        current.members[0].id,
      );
    };
    const span = j.depth === "快速" ? days(t) : 5;
    const first = j.scope?.from ?? 0,
      beyond = j.scope ? j.scope.to + 1 : days(t);
    const selected = (x) => x.d >= first && x.d < beyond;
    j.parts ??= [];
    j.segments ??= Array.from(
      { length: Math.ceil((beyond - first) / span) },
      (_, i) => [
        first + i * span,
        Math.min(beyond, first + (i + 1) * span) - 1,
      ],
    );
    for (let index = j.parts.length; index < j.segments.length; index++) {
      const [start, end] = j.segments[index];
      step("编排 " + day(t, start) + " 至 " + day(t, end));
      const drafts = await call({
        range: [start, end],
        prior: j.parts
          .flatMap((a) => a[0].items.map((x) => x.title))
          .slice(-100),
      });
      fresh();
      const part = drafts
        .map((x) => ({
          ...x,
          items: x.items.filter((y) => y.d >= start && y.d <= end),
        }))
        .filter((x) => x.items.length);
      if (!part.length)
        throw Error(
          j.scope
            ? "partial-days:" +
                Array.from(
                  { length: end - start + 1 },
                  (_, i) => start + i + 1,
                ).join("、")
            : "range",
        );
      if (j.scope) {
        part.splice(1);
        const filled = new Set(part[0].items.map((x) => x.d));
        const missing = Array.from(
          { length: end - start + 1 },
          (_, i) => start + i,
        ).filter((d) => !filled.has(d));
        if (missing.length)
          throw Error("partial-days:" + missing.map((d) => d + 1).join("、"));
      }
      j.parts.push(part);
      step();
    }
    j.plans ??=
      j.parts.length === 1
        ? j.parts[0]
        : [
            mergeParts(
              j.parts.map((x) => x[0]),
              j.parts[0][0].name,
            ),
          ];
    if (j.scope && !j.merged) {
      j.plans = j.plans.map((p) => whole(j, p));
      j.merged = true;
    }
    await enrich(j, t, j.plans, step, fresh);
    if (j.depth === "深度") {
      j.revised ??= [];
      const original = j.plans[0];
      if (j.limit && !j.supplemented) {
        j.targets ??= targeted(
          t,
          original.items.filter(selected),
          j.catalog,
          j.limit,
        );
        for (const [i, target] of j.targets.entries())
          await collect(target.q, `逐站补查 · ${i + 1}/${j.targets.length}`);
        if (!j.firstPass) {
          if (j.targets.length) addReferences(j);
          else
            j.notes.push(
              "初稿没有可从共享资料对照的具体站名，已跳过逐站补查。",
            );
          j.firstPass = true;
          step();
        }
        if (j.budget) {
          j.extraTargets ??= researchGaps(t, j.targets, j.catalog).slice(
            0,
            j.budget - j.targets.length,
          );
          for (const [i, x] of j.extraTargets.entries())
            await collect(
              x.q,
              "追查缺口 · " + (i + 1) + "/" + j.extraTargets.length,
            );
          if (j.extraTargets.length) addReferences(j, j.extraTargets);
          j.findings = researchGaps(t, j.targets, j.catalog).map(
            ({ q, rank, ...v }) => v,
          );
          j.notes.push(
            "自主调查 · 追加检索上限 " +
              j.budget +
              " 次，复核后仍有 " +
              j.findings.length +
              " 站需要核对。",
          );
        }
        j.supplemented = true;
        step();
      }
      if (!j.orderIdeas) {
        await compareOrders(j, t, original.items.filter(selected), step, fresh);
      }
      if (j.mealCheck && !j.mealsDone) {
        await compareMeals(j, t, original.items.filter(selected), step, fresh);
      }
      publicTrip.reviewCatalog = j.catalog;
      const before = audit(
        {
          ...publicTrip,
          checkLinks: j.hotelLinks || {},
          legs: { ...t.legs, ...j.legs },
        },
        original.items,
      );
      const planningTrip = {
        ...publicTrip,
        checkLinks: j.hotelLinks || {},
        legs: { ...t.legs, ...j.legs },
      };
      const checkedDays = before.daily.filter(selected);
      const paceBefore = teamPace(planningTrip, original.items, checkedDays);
      if (!j.scheduleIdeas) {
        j.scheduleIdeas = checkedDays
          .map((z) => scheduleTrial(planningTrip, original.items, z.d))
          .filter(Boolean);
        if (j.scheduleIdeas.length)
          j.notes.push(
            "已按营业、预约和站间交通试排 " +
              j.scheduleIdeas.length +
              " 天。改时后需重新核对班次。",
          );
        step();
      }
      for (let index = j.revised.length; index < j.segments.length; index++) {
        const [start, end] = j.segments[index];
        step("复核交通与预约 · 第 " + (start + 1) + " 至 " + (end + 1) + " 天");
        const within = (x) => x.d >= start && x.d <= end;
        const items = original.items.filter(within);
        try {
          if (j.reviewBlocked) throw Error("skip-request");
          const current = fresh();
          const skyTrip = {
            ...planningTrip,
            weather: current.weather,
            skies: current.skies,
            monitor: current.monitor,
            conditions: current.conditions,
          };
          const rainIdeas = checkedDays
            .filter(within)
            .map((x) => rainTrial(skyTrip, original.items, x.d))
            .filter(Boolean);
          j.rainIdeas = [
            ...(j.rainIdeas || []).filter((x) => !within(x)),
            ...rainIdeas,
          ];
          const [v] = await call({
            range: [start, end],
            rainIdeas,
            prior: j.revised
              .flatMap((p) => p.items.map((x) => x.title))
              .slice(-100),
            draft: items.map(({ id, loc, ...rest }) => rest),
            issues: before.issues,
            fullTripSpending: {
              ...before.spending,
              total: before.cost,
              missingFares: before.priceGaps,
            },
            sourceReview: items.map((x) => {
              const r = support(j.catalog, x);
              return {
                d: x.d,
                title: x.title,
                datedHours: datedHours(publicTrip, x, j.catalog),
                coverage: r.reason,
                sameName: r.related.map((v) => v.id),
                unmatched: r.rejected,
              };
            }),
            evidenceGaps: j.findings?.filter(within),
            routeChecks: before.daily.filter(within),
            mealReview: mealReview(t, original.items)
              .filter(within)
              .slice(0, 20),
            partyPace: paceBefore.filter(within),
            scheduleIdeas: j.scheduleIdeas.filter(within),
            orderIdeas: j.orderIdeas.filter(within),
            nearbyMeals: j.mealIdeas?.filter(within),
          });
          fresh();
          v.items = v.items.filter(within);
          if (!v.items.length) throw Error("empty");
          const retained = new Set(v.items.map((x) => x.d));
          const fallback = items.filter((x) => !retained.has(x.d));
          if (fallback.length) {
            const missed = [...new Set(fallback.map((x) => x.d + 1))].sort(
              (a, b) => a - b,
            );
            j.notes.push(
              "复核稿缺少第 " +
                missed.join("、") +
                " 天，已沿用这些日期的初稿。请核对跨天交通与住宿。",
            );
            v.items.push(...fallback);
            v.items.sort((a, b) => a.d - b.d || a.time.localeCompare(b.time));
          }
          j.revised.push(v);
        } catch (e) {
          fresh();
          if (e.message === "quotes-needed") throw e;
          if (
            ["model-limit", "model-auth", "model-outage"].includes(e.message)
          ) {
            j.reviewBlocked = true;
            j.notes.push(
              "模型服务限流、授权失败或暂不可用，已停止余下的复核请求。",
            );
          }
          j.notes.push(
            "第 " +
              (start + 1) +
              " 至 " +
              (end + 1) +
              " 天二次复核失败，保留原稿。",
          );
          j.revised.push({ ...j.parts[index][0], items });
        }
        step();
      }
      const alt = whole(j, mergeParts(j.revised, original.name + " · 复核稿"));
      await enrich(j, t, [alt], step, fresh);
      const after = audit(
        {
          ...publicTrip,
          checkLinks: j.hotelLinks || {},
          legs: { ...t.legs, ...j.legs },
        },
        alt.items,
      );
      j.notes.push(
        "复核前 " +
          before.count +
          " 处需留意，复核后 " +
          after.count +
          " 处。未查路段 " +
          before.unknown +
          " → " +
          after.unknown +
          " 段。",
      );
      const content = ({ name, ...rest }) =>
        JSON.stringify(rest, (k, v) => (k === "id" ? undefined : v));
      if (content(alt) !== content(original)) {
        const newProblems =
          after.issues.some((s) => !before.issues.includes(s)) ||
          after.daily.some((x, i) =>
            x.warnings.some(
              (w) =>
                !before.daily[i].warnings.includes(w) &&
                /预约|关联地点|到场|集合|赶不上|迟到|前一段交通|攻略提示/.test(
                  w,
                ),
            ),
          );
        const risks = [];
        const reviewTrip = {
          ...publicTrip,
          checkLinks: j.hotelLinks || {},
          legs: { ...t.legs, ...j.legs },
        };
        const noWorse = (candidate) =>
          teamPace(reviewTrip, candidate.items, checkedDays).every((now) => {
            const prev = paceBefore.find((x) => x.d === now.d);
            return (
              now.affected <= (prev?.affected || 0) &&
              now.unknown <= (prev?.unknown || 0) &&
              Object.entries(now.issues).every(
                ([k, n]) => n <= (prev?.issues[k] || 0),
              )
            );
          });
        if (!noWorse(alt))
          risks.push("个人通勤或作息冲突增加，或有更多条件待查");
        // Fewer warnings by deleting a visit or replacing priced options with
        // missing data is not a robust improvement.
        const loss = (p, d) =>
          p.items.filter(
            (x) =>
              x.d === d &&
              ["游玩", "用餐", "交通"].includes(x.category) &&
              support(j.catalog, x).platforms > 0,
          ).length;
        for (const z of after.daily) {
          if (!selected(z)) continue;
          const had = original.items.filter((x) => x.d === z.d);
          const has = alt.items.filter((x) => x.d === z.d);
          const label = "第 " + (z.d + 1) + " 天";
          if (
            had.some((x) => x.category === "用餐") &&
            !has.some((x) => x.category === "用餐")
          )
            risks.push(label + "没有保留用餐");
          if (loss(alt, z.d) < loss(original, z.d))
            risks.push(label + "有非推广同名资料的站点减少");
          const prior = before.daily[z.d];
          if (
            z.warnings.filter((x) => x.includes("停留时段降水概率")).length >
            prior.warnings.filter((x) => x.includes("停留时段降水概率")).length
          )
            risks.push(label + "有更多站点遇到降雨高峰");
          if (!z.unknown && !prior.unknown && z.minutes > prior.minutes + 20)
            risks.push(
              label + "通勤增加 " + (z.minutes - prior.minutes) + " 分钟",
            );
          for (const name of (t.criteria?.must || "")
            .split(/[,，、\n]/)
            .map((s) => s.trim())
            .filter(Boolean)) {
            if (
              had.some((x) => x.title.includes(name)) &&
              !alt.items.some((x) => x.title.includes(name))
            )
              risks.push(label + "未保留必去地点 " + name);
          }
          if (z.unknown > before.daily[z.d].unknown)
            risks.push(label + "待查路段增加");
        }
        if (after.spending.unpricedStops > before.spending.unpricedStops)
          risks.push("未标价地点增加，不能据此认定更省钱");
        if (after.priceGaps > before.priceGaps) risks.push("未计价路段增加");
        if (risks.length)
          j.notes.push("复核稿需确认 · " + risks.slice(0, 8).join("，") + "。");
        const prefer =
          !risks.length &&
          !newProblems &&
          after.count <= before.count &&
          after.unknown <= before.unknown;
        j.plans = prefer ? [alt, original] : [original, alt];
        j.notes.push(
          prefer
            ? "复核稿排在前面，初稿保留供逐日挑选。"
            : "复核稿有新增约束风险、提醒或待查路段，优先展示初稿。",
        );
        const mixed = blendedPlan(
          {
            ...publicTrip,
            checkLinks: j.hotelLinks || {},
            legs: { ...t.legs, ...j.legs },
          },
          j.plans[0],
          j.plans[1],
          j.catalog,
          j.scope,
        );
        if (mixed && noWorse(mixed)) {
          j.plans.unshift(mixed);
          j.notes.push(
            "已另排一套逐日优选，保留两份原稿。拼合只使用已有路程和资料。",
          );
        }
        for (const z of after.daily) {
          const old = before.daily[z.d];
          const change = z.minutes - old.minutes;
          if (
            z.unknown === old.unknown &&
            !change &&
            z.warnings.length === old.warnings.length
          )
            continue;
          (j.changes ??= []).push({
            d: z.d,
            minutes: [old.minutes, z.minutes],
            unknown: [old.unknown, z.unknown],
            warnings: [old.warnings.length, z.warnings.length],
          });
        }
      }
    }
    fresh();
    for (const [i, p] of j.plans.entries()) {
      const filled = new Set(p.items.map((x) => x.d));
      const missing = Array.from({ length: days(t) }, (_, d) => d).filter(
        (d) => !filled.has(d),
      );
      if (missing.length)
        j.notes.push(
          "方案 " +
            (i + 1) +
            " 缺少第 " +
            missing.map((d) => d + 1).join("、") +
            " 天，可从这套继续规划，选择缺失日期补排。",
        );
    }
    let rejected = 0;
    for (const p of j.plans)
      for (const x of p.items) {
        const r = support(j.catalog, x);
        if (r.rejected) {
          rejected += r.rejected;
          x.refs = r.cited.map((y) => y.id);
        }
      }
    if (rejected)
      j.notes.push(
        "已移除 " + rejected + " 条无法在资料摘要或收藏地点中对应站名的引用。",
      );
    j.stage = "待队长审阅";
    j.state = "ready";
    delete j.scope;
    delete j.segments;
    delete j.parts;
    delete j.revised;
    delete j.roads;
    delete j.positions;
    delete j.addresses;
    write(j);
  }

  async function compareOrders(j, t, items, step, fresh) {
    const best = new Map(),
      candidates = orderCandidates(t, items);
    for (const window of candidates) {
      const { d, changed } = window;
      const legs = { ...t.legs, ...j.legs };
      const route = trafficPlan({ ...t, items, legs }, d);
      if (route.legs.some((l) => !l.choice)) continue;
      for (let i = 1; i < changed.length; i++) {
        const a = changed[i - 1],
          b = changed[i],
          k = roadId(t, a, b);
        if (
          j.orderBudget &&
          (j.orderChecks || 0) < j.orderBudget &&
          !(k in j.roads)
        ) {
          step("比较第 " + (d + 1) + " 天游玩顺序");
          j.checks++;
          j.orderChecks = (j.orderChecks || 0) + 1;
          try {
            j.roads[k] = await lookup(t, a, b, routeCity(t, d));
          } catch {
            j.roads[k] = null;
          }
          fresh();
          step();
        }
        if (j.roads[k]) legs[legKey(t, a, b)] = j.roads[k];
      }
      const idea = assessOrder({ ...t, legs }, items, window);
      if (idea && idea.saved > (best.get(d)?.saved || 0)) best.set(d, idea);
    }
    j.orderIdeas = [...best.values()].sort((a, b) => a.d - b.d);
    for (const x of j.orderIdeas) {
      const fare = x.groupFares.includes(null)
        ? "车费待查"
        : "全队车费 " + x.groupFares.join(" → ") + " " + x.currency;
      j.notes.push(
        `第 ${x.d + 1} 天试排 · ${x.proposed.map((y) => y.title).join(" → ")}，当天站间路程 ${x.minutes.join(" → ")} 分钟，${fare}。供复核稿参考，需核对开放时间。`,
      );
    }
    if (j.orderBudget && !best.size)
      j.notes.push(
        candidates.length
          ? "没有找到满足路程与时间条件且节省至少 5 分钟的换序。路段资料不足时会跳过。"
          : "没有符合换序条件的连续游玩站点。",
      );
    step();
  }

  async function compareMeals(j, t, items, step, fresh) {
    const known = targeted(t, items, j.catalog, items.length);
    const windows = mealWindows(t, items, known);
    j.mealIdeas ??= [];
    j.mealAttempts ??= [];
    const used = new Set([
      ...items.map((x) => x.title),
      ...j.mealIdeas.map((x) => x.alternative),
    ]);
    for (const w of windows) {
      if (j.mealAttempts.includes(w.d)) continue;
      // Persist the attempt before IO. Resume never silently spends a second
      // set of requests on a partly completed day.
      j.mealAttempts.push(w.d);
      step("第 " + (w.d + 1) + " 天 · 核对绕路吃饭是否值得");
      let rows;
      try {
        rows = await around(t, w.start, "餐厅", 1000);
      } catch {
        rows = null;
      }
      fresh();
      if (!rows) {
        j.notes.push("附近餐厅查询中断，未继续消耗本轮餐厅查询额度。");
        break;
      }
      const place = mealCandidate(t, w, rows, used);
      if (!place) continue;
      const meal = { ...w.m, title: place.title, loc: place.loc },
        routes = [];
      for (const [a, b] of [
        [w.a, meal],
        [meal, w.b],
      ]) {
        const k = roadId(t, a, b);
        if (!(k in j.roads)) {
          j.checks++;
          j.mealChecks = (j.mealChecks || 0) + 1;
          step();
          try {
            j.roads[k] = await lookup(t, a, b, w.city);
          } catch {
            j.roads[k] = null;
          }
          fresh();
        }
        if (!j.roads[k]) break;
        routes.push(j.roads[k]);
      }
      const idea = compareMeal(
        { ...t, reviewCatalog: j.catalog, legs: { ...t.legs, ...j.legs } },
        w,
        place,
        routes,
      );
      if (!idea) continue;
      used.add(place.title);
      j.mealIdeas.push(idea);
      (j.mealPins ??= []).push({
        d: w.d,
        time: w.m.time,
        loc: place.loc,
        title: place.title,
        address: place.address,
      });
      step();
    }
    if (!j.mealIdeas.length)
      j.notes.push(
        windows.length
          ? "没有找到符合筛选条件、路程和时间要求的备选餐厅。"
          : "缺少前后均为公开标点、可替换的用餐站，跳过餐厅试算。",
      );
    j.mealsDone = true;
    step();
  }
  async function enrich(j, t, plans, step, fresh) {
    step("核对地点与路段");
    const points = t.items.filter((x) => x.loc);
    for (const plan of plans) {
      const candidate = { ...t, items: plan.items };
      const timeline = Array.from({ length: days(t) }, (_, d) => d)
        .filter((d) => !j.scope || (d >= j.scope.from && d <= j.scope.to))
        .map((d) => ({
          d,
          list: dayList(candidate, d),
          open: dueList(t, d).filter((r) => !r.done && r.stop),
        }));
      const priority = ({ open, d }, s) =>
        open.some((r) => r.stopTitle === s.title)
          ? 0
          : s.category === "交通" ||
              /机场|车站|火车站|高铁站|航站楼|客运站|码头/.test(s.title)
            ? 1
            : s.category === "集合" ||
                t.meetings?.[d]?.place === s.title ||
                (!d && t.meet === s.title)
              ? 2
              : 4;
      const ordered = (a, b) =>
        a.rank - b.rank || a.index - b.index || a.d - b.d;
      // Cover different dates before spending the whole lookup budget on day one.
      const pins = timeline
        .flatMap((slot) =>
          slot.list.map((x, index) => ({
            x,
            index,
            d: slot.d,
            rank: Math.min(
              priority(slot, x),
              slot.list[index + 1]
                ? priority(slot, slot.list[index + 1]) + 0.25
                : 5,
            ),
          })),
        )
        .sort(ordered);
      for (const { x } of pins) {
        const suggested = j.mealPins?.find(
          (v) =>
            v.d === x.d &&
            v.title === x.title &&
            v.time === x.time &&
            x.category === "用餐",
        );
        if (suggested && !x.loc) {
          x.loc = suggested.loc;
          x.match = suggested.address || "请核对高德标点";
        }
        if (coords(x, t)) continue;
        const city = routeCity(t, x.d);
        if (!city) continue;
        const k = JSON.stringify([city, x.title]);
        if (!(k in j.positions)) {
          const known = points.filter(
            (y) => y.title === x.title && routeCity(t, y.d) === city,
          );
          if (known.length === 1) j.positions[k] = known[0].loc;
          else if (
            j.network &&
            (t.amapKey || process.env.AMAP_KEY) &&
            (j.pois || 0) < (j.routeLimit || 12) + 4
          ) {
            j.pois = (j.pois || 0) + 1;
            fresh();
            let matches = [];
            try {
              matches = (await places(t, x.title, city)).places.filter(
                (y) => y.name === x.title && y.loc,
              );
            } catch {}
            fresh();
            j.positions[k] = matches.length === 1 ? matches[0].loc : null;
            if (j.positions[k]) {
              j.matched++;
              (j.addresses ??= {})[k] = matches[0].address || "地址待核对";
            }
            step();
          }
        }
        if (j.positions[k]) {
          x.loc = j.positions[k];
          if (j.addresses?.[k]) x.match = j.addresses[k];
        }
      }
      const tasks = [];
      for (const slot of timeline) {
        const { d, list } = slot;
        if (j.network)
          for (const base of scheduled(t, d)) {
            j.hotelLinks ??= {};
            for (const e of stayEdges(candidate, base, d)) {
              if (
                !e.pinned ||
                e.same ||
                t.stayRoutes?.[base.id]?.[e.id]?.key === e.key ||
                e.key in j.hotelLinks
              )
                continue;
              tasks.push({
                d,
                index: e.out ? 0 : 1,
                rank: e.out ? Math.min(priority(slot, e.stop), 3) : 4,
                base,
                e,
              });
            }
          }
        if (!routeCity(t, d)) continue;
        for (let i = 1; i < list.length; i++) {
          const a = list[i - 1],
            b = list[i];
          if (!coords(a, t) || !coords(b, t)) continue;
          tasks.push({
            d,
            index: i - 1,
            a,
            b,
            rank: Math.min(priority(slot, b), priority(slot, a) + 1),
          });
        }
      }
      for (const { a, b, d, e, base } of tasks.sort(ordered)) {
        const available =
          j.network &&
          j.checks - (j.orderChecks || 0) - (j.mealChecks || 0) <
            (j.routeLimit || 12);
        if (e) {
          if (!available || e.key in j.hotelLinks) continue;
          fresh();
          j.checks++;
          let result = null;
          try {
            const v = await lookup(t, e.a, e.b, period(t, base).city);
            result = { key: e.key, data: compact(v.data), checked: v.checked };
          } catch {}
          fresh();
          j.hotelLinks[e.key] = result;
          step();
          continue;
        }
        const key = legKey(t, a, b);
        const unique = (s) =>
          points.filter(
            (y) =>
              y.d === s.d &&
              y.title === s.title &&
              JSON.stringify(y.loc) === JSON.stringify(s.loc),
          );
        const left = unique(a),
          right = unique(b);
        const known =
          left.length === 1 && right.length === 1
            ? t.legs?.[
                legKey(t, { ...a, id: left[0].id }, { ...b, id: right[0].id })
              ]
            : null;
        if (!j.network) {
          if (known?.data) j.legs[key] = known;
          continue;
        }
        const k = roadId(t, a, b);
        if (!(k in j.roads) && available) {
          fresh();
          j.checks++;
          try {
            j.roads[k] = await lookup(t, a, b, routeCity(t, d));
          } catch {
            j.roads[k] = null;
          }
          fresh();
          step();
        }
        if (j.roads[k]) j.legs[key] = j.roads[k];
        else if (!(k in j.roads) && known?.data) {
          j.legs[key] = known;
          if (!j.reusedLegs)
            j.notes.push(
              "本次查路额度已用完，部分同日、同时间和同标点路段沿用上次记录。请核对记录时间。",
            );
          j.reusedLegs = true;
        }
      }
    }
  }
  function share(t, id, picks) {
    const j = load(t.code);
    if (!j || j.state !== "ready" || j.id !== id || j.basis !== basis(t))
      throw Error("要求或主线已变更，请重新生成");
    if (
      !Array.isArray(picks) ||
      !picks.length ||
      new Set(picks).size !== picks.length ||
      !picks.every((i) => Number.isInteger(i) && j.plans[i])
    )
      throw Error("请至少勾选一套草稿");
    const plans = picks.map((i) => j.plans[i]);
    const ids = new Set(plans.flatMap((v) => v.items.map((x) => x.id)));
    const used = Object.entries(j.legs).filter(([k]) => {
      const [a, b] = k.split("|");
      return ids.has(a) && ids.has(b);
    });
    Object.assign((t.legs ??= {}), Object.fromEntries(used));
    const urls = new Map(t.sources.map((x) => [x.url, x]));
    for (const s of j.found) {
      const u = sourceInfo(s.url);
      if (!u) continue;
      const prior = urls.get(u.url);
      if (!prior || Date.parse(s.date) >= Date.parse(prior.date)) {
        urls.delete(u.url);
        urls.set(u.url, { ...s, url: u.url });
      }
    }
    t.sources = [...urls.values()];
    // Reveal only the fact that an excerpt was shared, never a captain's
    // draft, skipped URLs or another chat's receipt.
    for (const task of j.platforms || []) {
      const row =
        task.inboxId &&
        t.guideInbox?.find((x) => x.id === task.inboxId && x.url === task.link);
      if (row && task.url && j.catalog.some((x) => x.url === task.url))
        row.inPlanAt = Date.now();
    }
    const hotelLinks = {};
    if (j.hotelLinks)
      for (const base of scheduled(t))
        for (const v of plans)
          for (let d = 0; d < days(t); d++) {
            for (const e of stayEdges({ ...t, items: v.items }, base, d)) {
              if (j.hotelLinks[e.key]) hotelLinks[e.key] = j.hotelLinks[e.key];
            }
          }
    openRound(t, plans, j.depth, {
      hotelLinks,
      at: j.updated,
      prices: j.prices,
      calls: j.calls,
      usage: j.usage,
      catalog: j.catalog,
      findings: j.findings,
      budget: j.budget,
      notes: j.notes,
      checks: j.checks,
      changes: j.changes,
      hits: j.hits,
      lookups: j.lookups,
    });
  }
  function clear(code) {
    db.prepare("DELETE FROM planning WHERE code=?").run(code);
  }
  return { start, stop, status, share, stamp, clear, restore };
}
