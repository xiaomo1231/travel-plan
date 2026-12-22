import { scheduled, period, routeCity } from "./public/nights.js";
import { stayEdges } from "./public/stay.js";
import { compact } from "./stays.js";
import { priceSnapshot, priceWarning } from "./public/quotes.js";
import { randomUUID } from "node:crypto";
import { basis, openRound, results } from "./rounds.js";
import {
  audit,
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
  dayList,
  plan as trafficPlan,
  straight,
} from "./public/legs.js";

function mergeParts(parts, name) {
  const extras = {};
  for (const k of ["summary", "food", "hotel", "rain", "access"]) {
    extras[k] = [...new Set(parts.map((x) => x[k]).filter(Boolean))]
      .join("\n")
      .slice(0, 8000);
  }
  return { ...extras, name, items: parts.flatMap((x) => x.items) };
}
const active = "running";
const hours = 3600000;
const clean = (s) =>
  String(s || "")
    .trim()
    .slice(0, 2000);
function topics(t, depth) {
  const cities = [
    ...new Set(
      scheduled(t)
        .filter((x) => x.block)
        .map((x) => x.block.city),
    ),
  ];
  const city = [t.city, ...cities.filter((x) => !t.city.includes(x))]
    .join(" ")
    .slice(0, 90);
  return [
    city + " " + t.start + " 交通 预约 景点 开放",
    city + " 美食 本地餐馆 特色菜 人均",
    city + " 住宿片区 地铁 通勤 " + t.start,
    ...(depth === "深度"
      ? [
          city + " " + t.start + " 闭馆 避雷 节假日 限流",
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
      priority: (booked ? 0 : 3) + Math.min(platforms, 2),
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

function addReferences(j) {
  const urls = new Set(j.catalog.map((x) => x.url));
  let added = 0,
    gaps = 0;
  for (const { title, q } of j.targets) {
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
    `逐站补查 ${j.targets.length} 处，新增 ${added} 条同名资料。${gaps ? gaps + " 处未查到同名结果。" : ""}请对照分店、日期与原文。`,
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
      warnings: [...v.warnings, ...bookingWarnings(t, d, line)],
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
export function planningQueue({
  db,
  read,
  ask,
  search,
  places,
  lookup,
  notify = () => {},
}) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS planning(code TEXT PRIMARY KEY,stamp TEXT NOT NULL,json TEXT NOT NULL)",
  );
  const controllers = new Map();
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
      message,
      stage,
      updated,
      started,
      lookups,
      hits,
      errors,
      calls: j.calls || 0,
      usage: j.usage,
      searches: queries.length + (j.targets?.length || 0),
      completed,
      checks,
      matched,
      notes,
      stages,
      changes: j.changes,
      priceWarning: priceWarning(t, j.prices),
      changed: j.basis !== basis(t),
    };
    if (detail && state === "ready") {
      data.q = j.q;
      data.plans = j.plans;
      data.legs = j.legs;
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
    write(j.previous);
    notify(t);
  }
  function start(t, p) {
    if (!t.key) throw Error("请先配置 AI 模型和密钥");
    const code = t.code,
      depth = p.depth;
    let j = load(code);
    if (controllers.has(code)) throw Error("上一次请求正在收尾，请稍后继续");
    if (p.action === "resumePlan") {
      if (!j || j.id !== p.id || j.state !== "paused" || j.basis !== basis(t))
        throw Error("任务或队伍要求已变化，请重新规划");
    } else {
      if (
        j &&
        (j.state !== "ready" || j.id !== p.fromDraft || j.basis !== basis(t))
      )
        throw Error("已有规划，请先处理或放弃上一份草稿");
      if (p.fromDraft && !j) throw Error("草稿已变更，请重新选择");
      if (!["快速", "认真", "深度"].includes(depth))
        throw Error("请选择规划深度");
      const queries =
        p.research && depth !== "快速" && t.searchKey ? topics(t, depth) : [];
      const seed =
        p.seed !== "" && p.seed != null ? (j || t).plans[Number(p.seed)] : null;
      if (p.seed !== "" && p.seed != null && !seed) throw Error("原方案已变更");
      const round = results(t);
      j = {
        previous: j ? { ...j, previous: undefined } : null,
        id: randomUUID(),
        code,
        basis: basis(t),
        depth,
        started: Date.now(),
        queries,
        limit:
          depth === "深度" && queries.length && [3, 6, 12].includes(+p.followup)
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
        legs: {},
        queriesDone: {},
        positions: {},
        roads: {},
        stages: [],
      };
    }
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
              : e.message === "changed"
                ? "队伍要求或行程有变动，请放弃旧稿后重新规划。"
                : "本步未完成。请检查模型、额度与 JSON 输出后继续。";
          write(j);
        }
      } finally {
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
        j.lookups++;
        try {
          found = await search(t, q, signal);
        } catch {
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
        ],
      });
      // Leave room for both the team's guides and live searches.
      j.catalog = [
        ...all.filter((x) => x.spots.length).slice(0, 12),
        ...all.filter((x) => !x.spots.length).slice(0, 24),
      ].map((x, i) => ({ ...x, id: i + 1 }));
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
      const current = fresh();
      j.prices ??= priceSnapshot(current);
      j.calls = (j.calls || 0) + 1;
      step();
      return ask(
        current,
        {
          action: "generate",
          q: j.q,
          depth: j.depth,
          work: {
            constraintsToResolve: preflight(publicTrip),
            seed: j.seed,
            feedback: j.feedback,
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
    j.parts ??= [];
    for (let start = j.parts.length * span; start < days(t); start += span) {
      const end = Math.min(days(t), start + span) - 1;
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
      if (!part.length) throw Error("range");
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
    await enrich(j, t, j.plans, step, fresh);
    if (j.depth === "深度") {
      j.revised ??= [];
      const original = j.plans[0];
      if (j.limit && !j.supplemented) {
        j.targets ??= targeted(t, original.items, j.catalog, j.limit);
        for (const [i, target] of j.targets.entries())
          await collect(target.q, `逐站补查 · ${i + 1}/${j.targets.length}`);
        if (j.targets.length) addReferences(j);
        else
          j.notes.push("初稿没有可从共享资料对照的具体站名，已跳过逐站补查。");
        j.supplemented = true;
        step();
      }
      if (!j.orderIdeas) {
        await compareOrders(j, t, original.items, step, fresh);
      }
      const before = audit(
        {
          ...publicTrip,
          checkLinks: j.hotelLinks || {},
          legs: { ...t.legs, ...j.legs },
        },
        original.items,
      );
      for (
        let start = j.revised.length * span;
        start < days(t);
        start += span
      ) {
        const end = Math.min(days(t), start + span) - 1;
        step("复核交通与预约 · 第 " + (start + 1) + " 至 " + (end + 1) + " 天");
        const within = (x) => x.d >= start && x.d <= end;
        const items = original.items.filter(within);
        try {
          const [v] = await call({
            range: [start, end],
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
                coverage: r.reason,
                sameName: r.related.map((v) => v.id),
                unmatched: r.rejected,
              };
            }),
            routeChecks: before.daily.filter(within),
            orderIdeas: j.orderIdeas.filter(within),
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
        } catch {
          fresh();
          j.notes.push(
            "第 " +
              (start + 1) +
              " 至 " +
              (end + 1) +
              " 天二次复核失败，保留原稿。",
          );
          j.revised.push({ ...j.parts[start / span][0], items });
        }
        step();
      }
      const alt = mergeParts(j.revised, original.name + " · 复核稿");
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
                /预约|关联地点|到场|集合|赶不上|迟到|前一段交通/.test(w),
            ),
          );
        const prefer =
          !newProblems &&
          after.count <= before.count &&
          after.unknown <= before.unknown;
        j.plans = prefer ? [alt, original] : [original, alt];
        j.notes.push(
          prefer
            ? "复核稿排在前面，初稿保留供逐日挑选。"
            : "复核稿有新增约束风险、提醒或待查路段，优先展示初稿。",
        );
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

  async function enrich(j, t, plans, step, fresh) {
    step("核对地点与路段");
    const points = t.items.filter((x) => x.loc);
    for (const plan of plans) {
      for (const x of plan.items) {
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
            (j.pois || 0) < 16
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
      for (let d = 0; d < days(t); d++) {
        const candidate = { ...t, items: plan.items };
        const list = dayList(candidate, d);
        if (j.network)
          for (const base of scheduled(t, d)) {
            j.hotelLinks ??= {};
            for (const e of stayEdges(candidate, base, d)) {
              if (
                !e.pinned ||
                e.same ||
                t.stayRoutes?.[base.id]?.[e.id]?.key === e.key ||
                e.key in j.hotelLinks ||
                j.checks - (j.orderChecks || 0) >= 12
              )
                continue;
              fresh();
              j.checks++;
              let result = null;
              try {
                const v = await lookup(t, e.a, e.b, period(t, base).city);
                result = {
                  key: e.key,
                  data: compact(v.data),
                  checked: v.checked,
                };
              } catch {}
              fresh();
              j.hotelLinks[e.key] = result;
              step();
            }
          }
        if (!routeCity(t, d)) continue;
        for (let i = 1; i < list.length; i++) {
          const a = list[i - 1],
            b = list[i],
            from = coords(a, t),
            to = coords(b, t);
          if (!from || !to) continue;
          const unique = (s) =>
            points.filter(
              (y) =>
                y.d === s.d &&
                y.title === s.title &&
                JSON.stringify(y.loc) === JSON.stringify(s.loc),
            );
          const left = unique(a),
            right = unique(b);
          if (left.length === 1 && right.length === 1) {
            const known =
              t.legs?.[
                legKey(t, { ...a, id: left[0].id }, { ...b, id: right[0].id })
              ];
            if (known?.data && !j.network) j.legs[legKey(t, a, b)] = known;
          }
          if (!j.network) continue;
          const k = roadId(t, a, b);
          if (!(k in j.roads) && j.checks - (j.orderChecks || 0) < 12) {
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
          if (j.roads[k]) j.legs[legKey(t, a, b)] = j.roads[k];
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
