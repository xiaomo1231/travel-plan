import { stayEdges, stayLeg } from "./public/stay.js";
import { days } from "./public/core.js";
import { coords } from "./public/map.js";

const limited = (v, n = 100) =>
  String(v || "")
    .trim()
    .slice(0, n);
const requireValue = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const find = (t, p) => {
  const row = t.lodging?.find((r) => r.id === p.id);
  requireValue(row, "住宿已移除，请刷新");
  return row;
};
export function manageStay(t, p) {
  const row = find(t, p);
  if (p.action === "stayPin") {
    requireValue(days(t) > 1, "当天往返无需设置过夜住宿");
    const stop = p.near && t.items.find((x) => x.id === p.near);
    const loc = stop ? coords(stop, t) : p.loc;
    requireValue(
      Array.isArray(loc) &&
        loc.length === 2 &&
        loc.every(Number.isFinite) &&
        Math.abs(loc[0]) < 86 &&
        Math.abs(loc[1]) <= 180,
      "请选择有效的住宿坐标",
    );
    const name = limited(stop ? stop.title : p.name);
    requireValue(name, "请填写住宿位置");
    row.base = {
      name,
      loc,
      nearby: !!stop || !!p.nearby,
      use: !!row.pending || !!row.base?.use,
    };
    if (t.stayRoutes) delete t.stayRoutes[row.id];
    if (t.bagAdvice?.[0]?.input?.hotel === "stay-" + row.id)
      delete t.bagAdvice[0];
    if (t.stayId === row.id) delete t.stayId;
  } else if (p.action === "stayManual") {
    const minutes = Number(p.minutes),
      commute = Number(p.commute);
    requireValue(
      String(p.minutes ?? "").trim() &&
        String(p.commute ?? "").trim() &&
        Number.isInteger(minutes) &&
        minutes >= 0 &&
        minutes <= 1440 &&
        Number.isFinite(commute) &&
        commute >= 0 &&
        commute <= 1000000,
      "请填写每人每天通勤费和每日往返分钟",
    );
    Object.assign(row, { minutes, commute, pending: false });
    if (row.base) row.base.use = false;
  } else {
    requireValue(row.base, "请先设置住处位置");
    if (p.action === "stayPick") {
      if (p.on === true) t.stayId = row.id;
      else if (t.stayId === row.id) delete t.stayId;
    } else if (p.action === "stayUse") {
      requireValue(p.on === true || !row.pending, "请先填写手动估算");
      row.base.use = p.on === true;
    } else throw Error("未知操作");
  }
}
function target(t, p) {
  const row = find(t, p);
  const e = stayEdges(t, row, p.d).find(
    (x) => x.id === p.edge && x.key === p.key,
  );
  requireValue(
    e && e.pinned && !e.same,
    "首末站、住处或时间已变动，请重新查看",
  );
  const old = t.stayRoutes?.[row.id]?.[e.id];
  return { row, e, old };
}
export function compact(data) {
  return Object.fromEntries(
    Object.entries(data).map(([mode, x]) => [
      mode,
      {
        minutes: x.minutes,
        meters: x.meters,
        transfers: x.transfers,
        price: x.price,
        currency: x.currency,
        source: x.source,
        steps: (x.steps || []).slice(0, 16).map((y) => limited(y, 140)),
      },
    ]),
  );
}
const running = new Set();
export async function checkStay(t, me, p, { read, save, lookup }) {
  requireValue(
    Number.isInteger(p.d) && p.d >= 0 && p.d < days(t),
    "请核对日期",
  );
  const { row, e, old } = target(t, p);
  const version = JSON.stringify(old);
  const cached = old?.key === e.key ? old : null;
  let result;
  if (p.action === "stayRoute") {
    requireValue(!running.has(t.code), "这趟旅行已有住宿算路请求，请稍后重试");
    running.add(t.code);
    try {
      const r = await lookup(t, e.a, e.b, t.city);
      result = {
        key: e.key,
        data: compact(r.data),
        checked: r.checked,
        errors: r.errors,
      };
      if (cached?.mode && result.data[cached.mode]) result.mode = cached.mode;
    } finally {
      running.delete(t.code);
    }
  } else {
    requireValue(cached, "请先联网查这段路线");
    requireValue(
      !p.mode ||
        (["walk", "taxi", "transit"].includes(p.mode) && cached.data[p.mode]),
      "请重新选择交通方式",
    );
    result = { ...cached, mode: p.mode || undefined };
    if (p.fare != null) {
      const pick = stayLeg(t, row, e).choices.find((x) => x.mode === p.mode);
      requireValue(
        pick &&
          p.mode !== "walk" &&
          String(p.fare).trim() &&
          Number.isFinite(+p.fare) &&
          +p.fare >= 0 &&
          +p.fare <= 1000000,
        "请检查费用",
      );
      result.manual = {
        mode: p.mode,
        cents: Math.round(+p.fare * 100),
        currency: t.currency,
      };
    }
    if (p.reset) delete result.manual;
  }
  const current = read(t.code);
  requireValue(
    current?.members[0]?.id === me && current.auth[p.token] === me,
    "请重新加入",
  );
  const fresh = target(current, p);
  requireValue(
    JSON.stringify(fresh.old) === version,
    "队伍刚更新了这段路线，请刷新",
  );
  ((current.stayRoutes ??= {})[row.id] ??= {})[e.id] = result;
  save(current);
  return current;
}
