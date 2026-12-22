import { scheduled } from "./public/nights.js";
import { stayEdges } from "./public/stay.js";
import { priceWarning } from "./public/quotes.js";
import { randomUUID, createHash } from "node:crypto";
import { days } from "./public/core.js";
import { audit, combine, support } from "./public/review.js";
import { legKey, dayList } from "./public/legs.js";

export function hearts(t, me) {
  const byTitle = new Map();
  for (const [id, list] of Object.entries(t.favorites || {})) {
    for (const title of list) {
      if (!byTitle.has(title)) byTitle.set(title, { title, count: 0 });
      const row = byTitle.get(title);
      row.count++;
      if (me === id) row.mine = true;
    }
  }
  return [...byTitle.values()].sort(
    (a, b) => b.count - a.count || a.title.localeCompare(b.title, "zh"),
  );
}
const digest = (value) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function basis(t) {
  const {
    city,
    origin,
    start,
    end,
    size,
    budget,
    currency,
    style,
    criteria,
    rhythm,
    traffic,
    meet,
    meetings,
    reservations,
    items,
    lodging,
    stayId,
    stayRoutes,
    notes,
    members,
    groups,
    profiles,
    favorites,
    model,
    legs,
    bagAdvice,
    plans,
  } = t;
  return digest({
    city,
    origin,
    start,
    end,
    size,
    budget,
    currency,
    style,
    criteria,
    rhythm,
    traffic,
    meet,
    meetings,
    reservations,
    items,
    lodging,
    stayId,
    stayRoutes,
    notes,
    members,
    groups,
    profiles,
    favorites,
    model,
    legs,
    bagAdvice,
    plans,
  });
}
export function openRound(t, plans, depth, report) {
  t.plans = plans;
  t.ballots = {};
  t.round = { id: randomUUID(), at: Date.now(), depth, report };
  t.roundBasis = basis(t);
}
export function results(t, me) {
  if (!t.round) return null;
  const all = Object.values(t.ballots || {});
  return {
    ...t.round,
    priceWarning: priceWarning(t, t.round.report?.prices),
    changed: t.roundBasis !== basis(t) && !t.round.closed,
    count: all.length,
    my: t.ballots?.[me],
    scores: t.plans.map((p, i) => {
      const votes = all.filter((x) => x.pick === i);
      return {
        total: votes.length,
        notes: votes
          .map((x) => x.note)
          .filter(Boolean)
          .sort(),
        days: Array.from(
          { length: days(t) },
          (_, d) => all.filter((x) => x.days[d] === i).length,
        ),
      };
    }),
  };
}
export function vote(t, me, p) {
  if (!t.round || p.round !== t.round.id || t.round.closed)
    throw Error("本轮已结束，请刷新路线工坊");
  if ((t.ballots[me]?.id || "") !== (p.previous || ""))
    throw Error("你的另一台设备已提交意见，请刷新");
  if (p.remove) {
    delete t.ballots[me];
    return;
  }
  if (!Number.isInteger(p.pick) || !t.plans[p.pick])
    throw Error("请选择一套路线");
  const list = Array.from({ length: days(t) }, (_, d) => {
    const pick = p.days?.[d] ?? -1;
    if (
      pick !== -1 &&
      (!Number.isInteger(pick) || !t.plans[pick]?.items.some((x) => x.d === d))
    )
      throw Error("请核对每日选择");
    return pick;
  });
  t.ballots[me] = {
    pick: p.pick,
    days: list,
    note: String(p.note || "")
      .trim()
      .slice(0, 380),
    id: randomUUID(),
  };
}
export function preview(t, picks) {
  if (
    !Array.isArray(picks) ||
    picks.length !== days(t) ||
    picks.some((k) => !Number.isInteger(k) || k < -1 || k >= t.plans.length) ||
    picks.every((k) => k === -1)
  )
    throw Error("请至少选一天候选路线");
  const items = combine(t, t.plans, picks);
  return { items, review: audit(t, items) };
}
export function publish(t, p, make) {
  if (p.round !== (t.round?.id || "")) throw Error("候选已更新，请重新挑选");
  const { items, review } = preview(t, p.picks);
  const summary = results(t);
  if (
    (review.count ||
      review.unknown ||
      summary?.changed ||
      summary?.priceWarning) &&
    !p.confirmed
  )
    throw Error("请先核对冲突和待查路段");
  const links = new Map();
  const next = items.map((x) => {
    const v = t.items.includes(x) ? x : make(x, t);
    if (v !== x) {
      const same = (y) => y.title === x.title && y.d === x.d;
      const previous = t.items.filter(same);
      if (x.category) v.category = x.category;
      if (
        previous.length === 1 &&
        !previous[0].done &&
        items.filter(same).length === 1
      ) {
        v.id = previous[0].id;
        v.loc ??= previous[0].loc;
      }
      const citations = support(t.round?.report?.catalog || [], x).cited;
      if (citations.length)
        v.citations = citations.map(
          ({ url, platform, title, at, ad, times }) => ({
            ...(times?.length ? { times } : {}),
            url,
            platform,
            title,
            at,
            ad,
          }),
        );
      if (x.match)
        v.guide = (
          "自动匹配高德地点 · " +
          x.match +
          "，请核对分店和入口。\n" +
          (v.guide || "")
        ).slice(0, 3000);
    }
    links.set(x, v);
    return v;
  });
  const roads = {};

  for (let d = 0; d < days(t); d++) {
    const list = dayList({ ...t, items }, d);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i],
        key = legKey(t, a, b);
      if (t.legs?.[key])
        roads[legKey(t, links.get(a), links.get(b))] = t.legs[key];
    }
  }
  // Preserve existing route data for history/variants. Never rebind a reservation by fuzzy name.
  Object.assign((t.legs ??= {}), roads);
  for (const r of t.reservations || []) {
    if (!r.stop || r.done || next.some((x) => x.id === r.stop)) continue;
    const match = next.filter((x) => x.d === r.d && x.title === r.stopTitle);
    if (match.length === 1) r.stop = match[0].id;
  }
  t.items = next;
  const hotel = t.round?.report?.hotelLinks;
  if (hotel)
    for (const chosen of scheduled(t)) {
      const cache = ((t.stayRoutes ??= {})[chosen.id] ??= {});
      for (let d = 0; d < days(t); d++)
        for (const e of stayEdges(t, chosen, d)) {
          if (cache[e.id]?.key !== e.key && hotel[e.key])
            cache[e.id] = hotel[e.key];
        }
    }
  if (t.round) {
    t.round.closed = Date.now();
    t.round.picks = p.picks;
  }
}
