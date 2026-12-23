import { serviceError } from "./availability.js";
import { randomUUID } from "node:crypto";
import { tripClock } from "./public/field.js";
import { day } from "./public/core.js";
import { routeCity } from "./public/nights.js";
import { sourceInfo } from "./public/review.js";
import { trackWindow } from "./public/pulse.js";

const hour = 3600000,
  interval = { spot: 6 * hour, air: hour, rail: 3 * hour };
const clean = (value) =>
  typeof value === "string" ? value.trim().toUpperCase() : "";
const guard = (ok, why) => {
  if (!ok) throw Error(why);
};
const seats = {
  ZE: "二等座",
  ZY: "一等座",
  SWZ: "商务座",
  YZ: "硬座",
  YW: "硬卧",
  RW: "软卧",
  WZ: "无座",
};
// Faster checks are opt-in and limited per track, even when the ETA
// keeps slipping. Never shorten a failure, quota or in-flight lease timer.
function arrivalSchedule(w, now) {
  if (
    !w.active ||
    w.lease ||
    w.error ||
    w.deferred ||
    !w.checked ||
    w.validUntil <= now
  )
    return;
  const regular = w.checked + hour;
  if (w.next > regular) return;
  w.next = regular;
  delete w.extraDue;
  if (
    !w.nearArrival ||
    (w.extraUsed || 0) >= 6 ||
    !Number.isFinite(w.result?.arrivalMs)
  )
    return;
  const at = w.result.arrivalMs;
  const earlier = Math.max(now, w.checked + hour / 4, at - hour);
  if (earlier < regular && earlier <= at + hour / 2) {
    w.next = earlier;
    w.extraDue = true;
  }
}
export function editTrack(t, p, features, now = Date.now()) {
  const list = (t.tracks ??= []);
  const w = list.find((x) => x.id === p.id);
  if (p.op === "nearArrival") {
    guard(
      w?.kind === "air" && typeof p.enabled === "boolean",
      "请重新选择航班",
    );
    guard(!p.enabled || (w.extraUsed || 0) < 6, "本次航班的额外查询次数已用完");
    w.nearArrival = p.enabled;
    arrivalSchedule(w, now);
    return;
  }
  if (p.op === "remove" || p.op === "toggle") {
    guard(w, "动态已移除，请刷新");
    if (p.op === "remove") {
      t.tracks = list.filter((x) => x !== w);
      return;
    }
    delete w.deferred;
    delete w.extraDue;
    if (w.active) {
      w.active = false;
      delete w.lease;
      return;
    }
    guard(features[w.kind], "服务尚未启用");
    guard(
      !["已过期", "地点已调整或打卡"].includes(trackWindow(t, w, now)),
      "请重新选择日期或地点",
    );
    w.active = true;
    delete w.blocked;
    w.failures = 0;
    w.validUntil = 0;
    delete w.error;
    w.next = Math.max(now, (w.lastTry || 0) + 15 * 60000);
    return;
  }
  guard(!p.op && list.length < 8, "一趟旅行最多保留 8 项动态，请先移除旧项");
  const kind = p.kind;
  guard(
    Object.hasOwn(interval, kind) && features[kind],
    "请先配置对应的数据服务",
  );
  const entry = {
    id: randomUUID(),
    kind,
    active: true,
    next: now,
    history: [],
  };
  if (kind === "spot") {
    const x = t.items.find(
      (x) => x.id === p.stop && !x.done && x.category === "游玩",
    );
    guard(
      x &&
        x.title.length >= 2 &&
        x.title.length <= 50 &&
        !/电话|地址|住处|住址|小区|公寓|家里|\d{5}/.test(x.title),
      "请选行程中尚未打卡的公开景点",
    );
    Object.assign(entry, {
      title: x.title,
      stop: x.id,
      city: routeCity(t, x.d),
      date: day(t, x.d),
    });
  } else {
    const { date } = p;
    guard(
      typeof date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().startsWith(date) &&
        Date.parse(date) >= Date.parse(t.start) - 3 * 86400000 &&
        Date.parse(date) <= Date.parse(t.end) + 3 * 86400000,
      "日期须在旅行前后三天以内",
    );
    const from = clean(p.from),
      to = clean(p.to),
      number = clean(p.number);
    guard(from !== to, "出发地与目的地不能相同");
    if (kind === "air") {
      const zone = p.zone || tripClock(t, now).zone;
      let valid = false;
      if (
        typeof zone === "string" &&
        zone.length <= 60 &&
        /^[a-zA-Z0-9_+\-/]+$/.test(zone)
      ) {
        try {
          new Intl.DateTimeFormat("en", { timeZone: zone });
          valid = true;
        } catch {}
      }
      guard(valid, "请填写起飞机场的时区，例如 America/Vancouver");
      entry.zone = zone;
      if (p.nearArrival === "yes" || p.nearArrival === true)
        entry.nearArrival = true;
      guard(
        /^[A-Z0-9]{2}\d{1,4}$/.test(number) &&
          [from, to].every((x) => /^[A-Z]{3}$/.test(x)),
        "请填写航班号与三字机场代码",
      );
    } else {
      guard(
        /^[GCDZTKYS]?\d{1,5}$/.test(number) &&
          [from, to].every((x) => /^[\u3400-\u9fff]{2,15}$/.test(x)),
        "请填写车次与具体车站名，例如重庆北",
      );
      guard(Object.hasOwn(seats, p.seat), "请选席别");
      entry.seat = p.seat;
    }
    Object.assign(entry, {
      date,
      number,
      from,
      to,
      title:
        number +
        " " +
        from +
        " → " +
        to +
        (kind === "rail" ? " " + seats[p.seat] : ""),
    });
  }
  guard(
    !list.some(
      (x) =>
        x.date === entry.date && x.kind === kind && x.title === entry.title,
    ),
    "已添加同一动态",
  );
  guard(trackWindow(t, entry, now) !== "已过期", "日期已过，请重新选择");
  list.push(entry);
}
export function railResult(w, rows) {
  const times = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const hits = rows.filter(
    (x) =>
      x.train === w.number &&
      x.stations?.length === 2 &&
      x.stations[0] === w.from &&
      x.stations[1] === w.to &&
      x.times?.length === 2 &&
      x.times.every((v) => times.test(v)),
  );
  if (hits.length !== 1) return null;
  const x = hits[0],
    value = x.seats?.[w.seat];
  if (typeof value !== "string" || !/^(有|候补|无|[1-9]\d{0,2})$/.test(value))
    return null;
  return {
    detail:
      x.times[0] +
      " 发 · " +
      x.times[1] +
      " 到 · " +
      seats[w.seat] +
      " " +
      (/^\d/.test(value) ? value + " 张" : value),
    alert: !["候补", "无"].includes(value),
    source: "铁路12306",
    url: "https://kyfw.12306.cn/otn/leftTicket/init",
  };
}
const flightStates = {
  active: "飞行中",
  scheduled: "计划中",
  cancelled: "已取消",
  incident: "异常",
  diverted: "备降",
  landed: "已落地",
};
export function airResult(w, data) {
  const hits = (data?.data || []).filter(
    (x) =>
      x.flight_date === w.date &&
      x.flight?.iata === w.number &&
      x.departure?.iata === w.from &&
      x.arrival?.iata === w.to,
  );
  if (hits.length !== 1 || !Object.hasOwn(flightStates, hits[0].flight_status))
    return null;
  const { flight_status: state, departure: a, arrival: b } = hits[0];
  const local = (o, verb) => {
    for (const [k, prefix] of [
      ["actual", "实际"],
      ["estimated", "预计"],
      ["scheduled", "计划"],
    ]) {
      const v = o[k];
      if (
        typeof v === "string" &&
        Number.isFinite(Date.parse(v)) &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)
      )
        return (
          prefix +
          verb +
          " " +
          (v.startsWith(w.date) ? "" : v.slice(5, 10) + " ") +
          v.slice(11, 16)
        );
    }
  };
  const code = (x) => {
    if (typeof x !== "string" && !Number.isInteger(x)) return "";
    const s = String(x).trim();
    return /^[0-9A-Z][0-9A-Z-]{0,7}$/i.test(s) &&
      !/^(?:unknown|null|none|na|tbd|pending)$/i.test(s)
      ? s
      : "";
  };
  const late = Math.max(
    ...[a, b].map((o) =>
      Number.isFinite(+o.delay) && +o.delay >= 0 && +o.delay <= 2880
        ? +o.delay
        : 0,
    ),
  );
  // ETA calculations require an absolute instant. A local wall time or a
  // provider's delay on its own is not enough to move a member's arrival.
  const estimate = {};
  const disrupted = ["cancelled", "diverted", "incident"].includes(state);
  if (!disrupted) {
    const field = state === "landed" ? "actual" : "estimated";
    const raw = b[field];
    if (
      typeof raw === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(
        raw,
      )
    ) {
      const at = Date.parse(raw);
      if (
        Number.isFinite(at) &&
        Math.abs(at - Date.parse(w.date)) < 4 * 86400000
      ) {
        estimate.arrivalMs = at;
        estimate.actual = field === "actual";
      }
    }
  }
  const arrivalInfo = disrupted
    ? ""
    : [
        code(b.terminal) && "到达航站楼 " + code(b.terminal),
        code(b.gate) && "到达口 " + code(b.gate),
        code(b.baggage) && "行李转盘 " + code(b.baggage),
      ]
        .filter(Boolean)
        .join(" · ");
  const detail = [
    flightStates[state],
    local(a, "离港"),
    local(b, "抵达"),
    late && "延误 " + late + " 分钟",
    !disrupted && code(a.terminal) && "出发航站楼 " + code(a.terminal),
    !disrupted && code(a.gate) && "登机口 " + code(a.gate),
    arrivalInfo,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    detail,
    alert: late >= 15 || disrupted,
    disrupted,
    ...(arrivalInfo ? { arrivalInfo } : {}),
    ...estimate,
    source: "Aviationstack",
  };
}
export function venueResult(w, results) {
  const sites = new Set(),
    seen = new Set(),
    refs = [],
    warnings = new Set();
  let matches = 0,
    dated = 0;
  for (const row of results) {
    const meta = sourceInfo(row.url);
    if (
      !meta ||
      !meta.url.startsWith("https:") ||
      meta.url.length > 500 ||
      /团购|优惠券|广告|返佣|直播间|带货/.test(row.title + " " + row.text)
    )
      continue;
    const lines = [row.title, row.text]
      .flatMap((s) => String(s || "").split(/[。！？；\n]/))
      .filter((l) => l.includes(w.title));
    if (!lines.length) continue;
    matches++;
    for (const line of lines) {
      const normalized = line
        .replace(/年|月|\//g, "-")
        .replace(/-(\d)(?!\d)/g, "-0$1");
      if (!normalized.includes(w.date)) continue;
      dated++;
      const key = line.replace(/[^\p{L}\p{N}]/gu, "");
      if (
        seen.has(key) ||
        sites.has(meta.platform) ||
        /取消限流|恢复开放|恢复营业|解除限流|正常开放|不限流|无需排队/.test(
          line,
        )
      )
        continue;
      const cause = /暂停开放|闭馆|暂停营业|临时关闭|临时封闭|暂停接待/.test(
        line,
      )
        ? "停开"
        : /客流预警|售罄|约满|限流|停止入园|排队超过/.test(line)
          ? "客流或余票紧张"
          : "";
      if (!cause) continue;
      seen.add(key);
      sites.add(meta.platform);
      warnings.add(cause);
      refs.push(meta);
    }
  }
  if (!matches) return null;
  if (!warnings.size)
    return {
      alert: false,
      detail: dated
        ? "同日片段未发现明确风险，开放状态待确认"
        : "仅有同名资料，未核实当天情况",
      source: "联网检索",
    };
  return {
    alert: true,
    detail:
      "发现" +
      [...warnings].join("、") +
      "线索 · " +
      sites.size +
      " 个来源，需核实原文",
    refs: refs.slice(0, 3),
    source: "联网检索",
  };
}
async function flight(w, token) {
  if (!token) throw Error("missing");
  const url = new URL("https://api.aviationstack.com/v1/flights");
  url.search = new URLSearchParams({
    access_key: token,
    flight_iata: w.number,
    dep_iata: w.from,
    arr_iata: w.to,
  });
  const r = await fetch(url, {
    signal: AbortSignal.timeout(16000),
    redirect: "error",
  });
  if ([401, 403].includes(r.status)) throw Error("missing");
  if (!r.ok)
    throw Object.assign(Error("network"), {
      problem: serviceError(r.status, r.headers.get("retry-after")),
    });
  const json = await r.json();
  if (json.error) throw Error("network");
  return airResult(w, json);
}

export function pulseQueue({
  db,
  read,
  save,
  search,
  readRail,
  airKey,
  browser,
  clock = Date.now,
}) {
  let running = false;
  // One departure feed key per deployment, one search credential per trip.
  // A quota response affects pending siblings as well as the item that hit it.
  db.exec(
    "CREATE TABLE IF NOT EXISTS pulse_holds(service TEXT PRIMARY KEY,until INTEGER)",
  );
  const getHold = db.prepare("SELECT until FROM pulse_holds WHERE service=?");
  const hold = db.prepare(
    "INSERT INTO pulse_holds(service,until) VALUES (?,?) ON CONFLICT(service) DO UPDATE SET until=MAX(until,excluded.until)",
  );
  const service = (t, w) =>
    w.kind === "air" ? "air" : w.kind === "spot" ? "spot:" + t.code : null;
  const features = (t) => ({
    air: !!airKey,
    rail: !!browser,
    spot: !!t.searchKey,
  });
  const due = (t, w, now) =>
    w.active && !trackWindow(t, w, now) && w.next <= now;
  async function run(code, id) {
    const t = read(code),
      w = t?.tracks?.find((v) => v.id === id),
      start = clock();
    if (!w || !due(t, w, start)) return false;
    if (
      w.extraDue &&
      start < w.checked + hour &&
      (!w.nearArrival || start > w.result.arrivalMs + hour / 2)
    ) {
      delete w.extraDue;
      w.next = w.checked + hour;
      save(t);
      return false;
    }
    const source = service(t, w);
    const retryAt = source && getHold.get(source)?.until;
    if (retryAt > start) {
      delete w.lease;
      w.next = retryAt;
      w.deferred = true;
      save(t);
      return false;
    }
    delete w.deferred;
    const lease = randomUUID();
    // Persist the claim before making a metered request. A process restart will
    // wait for the normal cadence, and edits can invalidate this attempt.
    w.lease = lease;
    if (w.extraDue && start < w.checked + hour)
      w.extraUsed = (w.extraUsed || 0) + 1;
    delete w.extraDue;
    w.lastTry = start;
    w.next = start + interval[w.kind];
    save(t);
    let result,
      error,
      block = false,
      busy = false,
      unmatched = false,
      postpone = 0;
    try {
      if (!features(t)[w.kind]) throw Error("missing");
      if (w.kind === "air") result = await flight(w, airKey);
      else if (w.kind === "spot") {
        const rows = await search(
          t,
          [w.city, w.title, w.date, "官方公告 临时闭馆 客流预警 限流"].join(
            " ",
          ),
          AbortSignal.timeout(20000),
        );
        result = venueResult(w, rows);
      } else {
        const rows = await readRail(code, w);
        if (rows.busy) busy = true;
        else result = railResult(w, rows);
      }
      unmatched = !busy && !result;
      if (!result)
        error =
          w.kind === "rail"
            ? "未匹配车站、班次及席别，请到 12306 确认"
            : w.kind === "air"
              ? "未匹配唯一的同日同航段航班，请核对航司信息"
              : "未查到同名资料，请核对官方公告";
    } catch (e) {
      const issue = e.problem || serviceError(e.status, e.retryAfter);
      if (
        source &&
        issue &&
        (issue.issue === "limit" || (issue.issue === "outage" && issue.retry))
      ) {
        postpone = clock() + Math.max(issue.retry, 900000);
        hold.run(source, postpone);
      }
      block =
        [401, 403].includes(e.status) ||
        ["missing", "rail-disabled", "rail-block", "rail-context"].includes(
          e.message,
        );
      error = postpone
        ? "外部服务要求延后，已安排自动复查"
        : e.message === "missing" || [401, 403].includes(e.status)
          ? "服务未配置或授权失败"
          : e.message === "rail-block"
            ? "铁路页面需要本人验证，请直接在 12306 查询"
            : e.message === "rail-context"
              ? "未能核对铁路页面的日期或车站，请到 12306 确认"
              : "数据服务暂时不可用";
    }
    const fresh = read(code),
      target = fresh?.tracks?.find((x) => x.id === id),
      now = clock();
    if (!target?.active || target.lease !== lease) return false;
    delete target.lease;
    if (trackWindow(fresh, target, now)) {
      save(fresh);
      return false;
    }
    if (busy) {
      target.next = now + 300000;
      save(fresh);
      return false;
    }
    target.attempt = now;
    if (!result) {
      if (postpone) {
        target.error = error;
        target.next = postpone;
        target.deferred = true;
        save(fresh);
        return false;
      }
      target.failures = unmatched ? 0 : (target.failures || 0) + 1;
      target.error = error;
      target.next =
        now +
        Math.min(
          12 * hour,
          interval[w.kind] * 2 ** Math.max(0, Math.min(target.failures - 1, 3)),
        );
      if (block || target.failures >= 4) {
        target.active = false;
        target.blocked = true;
      }
    } else {
      if (target.result?.detail !== result.detail) {
        target.history.unshift({ at: now, detail: result.detail });
        target.history.length = Math.min(6, target.history.length);
        target.changed = !!target.result;
        target.changeAt = now;
      }
      Object.assign(target, {
        result,
        checked: now,
        next: now + interval[w.kind],
        validUntil: now + interval[w.kind] + 600000,
        failures: 0,
      });
      delete target.error;
      delete target.blocked;
      if (target.kind === "air") arrivalSchedule(target, now);
    }
    save(fresh);
    return true;
  }
  async function tick() {
    if (running) return;
    running = true;
    try {
      const now = clock(),
        queue = [];
      for (const { code } of db
        .prepare(
          "SELECT code FROM trips WHERE json_array_length(json,'$.tracks')>0",
        )
        .all()) {
        const t = read(code);
        for (const w of t?.tracks || [])
          if (due(t, w, now)) queue.push({ code, id: w.id, next: w.next });
      }
      const teams = new Map();
      for (const row of queue.sort((a, b) => a.next - b.next)) {
        if (!teams.has(row.code)) teams.set(row.code, []);
        teams.get(row.code).push(row);
      }
      let used = 0;
      while (teams.size && used < 4)
        for (const [code, rows] of teams) {
          const { id } = rows.shift();
          if (!rows.length) teams.delete(code);
          try {
            await run(code, id);
          } catch {
            console.warn("单项出行动态暂缓");
          }
          if (++used >= 4) break;
        }
    } catch {
      console.warn("出行动态将在下一轮更新");
    } finally {
      running = false;
    }
  }
  return { tick, features };
}
