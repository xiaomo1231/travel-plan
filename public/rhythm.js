import { lodgingInputs } from "./quotes.js";
import { days } from "./core.js";
export const priorities = [
  "综合考虑",
  "少坐车，住近一点",
  "少走路",
  "优先公共交通",
  "尽量少花钱",
  "时间优先",
];
const limits = {
  daily: [1, 1440],
  single: [1, 720],
  roundTrip: [1, 720],
  changes: [0, 12],
  rest: [0, 240],
};
export function rhythm(p) {
  const out = {};
  if (p.priority && p.priority !== priorities[0]) {
    if (!priorities.includes(p.priority)) throw Error("请选择出行偏好");
    out.priority = p.priority;
  }
  for (const [k, [min, max]] of Object.entries(limits)) {
    if (p[k] == null || p[k] === "") continue;
    const n = Number(p[k]);
    if (!Number.isInteger(n) || n < min || n > max)
      throw Error("请核对通勤时间、休息时间和换乘次数");
    out[k] = n;
  }
  for (const k of ["beginAt", "finishAt"]) {
    if (!p[k]) continue;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p[k])) throw Error("请填写有效时间");
    out[k] = p[k];
  }
  if (out.beginAt && out.finishAt && out.beginAt >= out.finishAt)
    throw Error("每天结束时间应晚于开始时间，跨日要求可写在补充说明");
  if (typeof p.paceNote === "string" && p.paceNote.trim())
    out.paceNote = p.paceNote.trim().slice(0, 600);
  return out;
}
export function describe(v = {}) {
  return [
    v.priority,
    v.daily && "每天路上 ≤ " + v.daily + " 分钟",
    v.single && "单段 ≤ " + v.single + " 分钟",
    v.roundTrip && "酒店往返 ≤ " + v.roundTrip + " 分钟",
    v.changes != null && "最多换乘 " + v.changes + " 次",
    v.rest && "每站休息 " + v.rest + " 分钟",
    v.beginAt && "最早 " + v.beginAt + " 开始",
    v.finishAt && "最晚 " + v.finishAt + " 结束",
    v.paceNote,
  ]
    .filter(Boolean)
    .join(" · ");
}
export const paceTemplates = [
  {
    label: "就近慢逛",
    values: {
      daily: 60,
      single: 25,
      roundTrip: 30,
      changes: 1,
      priority: priorities[1],
    },
  },
  {
    label: "跨区也行",
    values: {
      daily: 120,
      single: 55,
      roundTrip: 60,
      changes: 2,
      priority: priorities[0],
    },
  },
  {
    label: "不限通勤",
    values: {
      daily: "",
      single: "",
      roundTrip: "",
      changes: "",
      priority: priorities[0],
    },
  },
];
export function rhythmFields({ grid, field, select, area, btn }, v = {}) {
  const number = (k, title) =>
    field(
      k,
      title,
      v[k] ?? "",
      "number",
      'min="' +
        limits[k][0] +
        '" max="' +
        limits[k][1] +
        '" placeholder="不限"',
    );
  return (
    '<div class="row">' +
    paceTemplates.map((x, i) => btn("pace", x.label, "", "soft", i)).join("") +
    "</div>" +
    select("priority", "最看重什么", priorities, v.priority) +
    grid(
      number("daily", "每天路上最多 / 分") +
        number("single", "单段最多 / 分") +
        number("roundTrip", "酒店每天往返最多 / 分") +
        number("changes", "每段最多换乘 / 次") +
        field("beginAt", "最早开始", v.beginAt, "time") +
        field("finishAt", "最晚结束", v.finishAt, "time"),
    ) +
    number("rest", "每站额外休息 / 分") +
    area(
      "paceNote",
      "其他习惯，供 AI 规划参考",
      v.paceNote,
      'maxlength="600" placeholder="例如不爬长坡，晚饭后不跨江，午饭后回酒店午休"',
    )
  );
}
export function rankLodging(t) {
  const v = t.rhythm || {};
  const offers = lodgingInputs(t)
    .filter((x) => !x.stale)
    .map((x) => ({
      ...x,
      total:
        (x.nightlyCents != null ? x.nightlyCents / 100 : x.night * x.rooms) *
          (days(t) - 1) +
        x.commute * t.size * days(t),
      over: v.roundTrip ? Math.max(0, x.minutes - v.roundTrip) : 0,
    }));
  return offers.sort(
    (a, b) =>
      a.over - b.over ||
      (["少坐车，住近一点", "时间优先"].includes(v.priority)
        ? a.minutes - b.minutes
        : 0) ||
      a.total - b.total ||
      a.minutes - b.minutes,
  );
}
export function routePenalty(r = {}, mode, minutes, transfers, fare) {
  let score =
    (r.single ? Math.max(0, minutes - r.single) * 6 : 0) +
    (mode === "transit" && r.changes != null && transfers != null
      ? Math.max(0, transfers - r.changes) * 45
      : 0);
  if (r.priority === "少走路" && mode === "walk") score += minutes * 2;
  if (r.priority === "优先公共交通" && mode === "taxi") score += 25;
  if (r.priority === "尽量少花钱") score += Math.min(50, (fare ?? 8) * 3);
  if (r.priority === "时间优先" || r.priority === "少坐车，住近一点")
    score += minutes * 2;
  return score;
}
export function fitDay(legs, r = {}) {
  if (!r.daily) return;
  let excess = legs.reduce((n, l) => n + (l.choice?.minutes || 0), 0) - r.daily;
  if (excess <= 0) return;
  const swaps = [];
  for (const l of legs) {
    if (!l.choice || l.fixed) continue;
    for (const c of l.options) {
      const saved = l.choice.minutes - c.minutes;
      if (saved <= 0 || (r.changes != null && c.transfers > r.changes))
        continue;
      swaps.push({ l, c, saved, loss: (c.score - l.choice.score) / saved });
    }
  }
  for (const { l, c } of swaps.sort((a, b) => a.loss - b.loss)) {
    const delta = l.choice.minutes - c.minutes;
    if (delta <= 0) continue;
    excess -= delta;
    l.originalChoice ??= l.choice;
    l.saved = (l.saved || 0) + delta;
    l.choice = c;
    if (excess <= 0) break;
  }
}
export function warnings(r = {}, v) {
  const notes = [];
  if (!v.items.length) return notes;
  if (r.daily && v.minutes > r.daily)
    notes.push("路上超出 " + (v.minutes - r.daily) + " 分钟");
  if (r.daily && v.legs.some((l) => !l.choice))
    notes.push("部分路线待查，全天时长不完整");
  for (const l of v.legs) {
    const c = l.choice;
    if (!c) continue;
    if (r.single && c.minutes > r.single)
      notes.push(
        "去" + l.b.title + "超出单段上限 " + (c.minutes - r.single) + " 分钟",
      );
    if (
      r.changes != null &&
      c.mode === "transit" &&
      (c.transfers == null || c.transfers > r.changes)
    )
      notes.push(
        "去" +
          l.b.title +
          (c.transfers == null
            ? "的换乘次数待查"
            : "要换乘 " + c.transfers + " 次"),
      );
  }
  const first = v.items[0],
    last = v.items.at(-1);
  if (r.beginAt && first.time < r.beginAt) notes.push("首站早于 " + r.beginAt);
  const mins = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(-2));
  if (r.finishAt && mins(last.time) + (last.stay ?? 45) > mins(r.finishAt))
    notes.push("末站结束晚于 " + r.finishAt);
  return notes;
}
