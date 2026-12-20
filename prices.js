import { coords } from "./public/map.js";
import { browse, sourceLink } from "./browser.js";
import { randomUUID } from "node:crypto";
const airport = /^[A-Z]{3}$/;
const clean = (x) =>
  String(x || "")
    .trim()
    .slice(0, 120);
export function makeWatch(p, deal = false) {
  const hotel = p.kind === "酒店";
  let w = {
    id: randomUUID(),
    hotel,
    query: clean(p.query),
    match: clean(p.match),
    from: clean(p.from).toUpperCase(),
    to: clean(p.to).toUpperCase(),
    date: clean(p.dateIn),
    end: clean(p.dateOut),
    target: +p.target,
    adults: +p.adults,
    hours: +p.hours,
    history: [],
    active: true,
    version: randomUUID(),
  };
  if (
    !hotel &&
    !deal &&
    (!airport.test(w.from) || !airport.test(w.to) || w.from === w.to)
  )
    throw Error("请填写不同的三字机场代码");
  if ((hotel || deal) && !w.query) throw Error("请填写酒店名称或区域");
  const valid = (d) =>
    /^\d{4}-\d\d-\d\d$/.test(d) &&
    Number.isFinite(Date.parse(d)) &&
    new Date(d).toISOString().startsWith(d);
  if (
    !valid(w.date) ||
    (hotel && (!valid(w.end) || w.end <= w.date)) ||
    !Number.isInteger(w.adults) ||
    w.adults < 1 ||
    w.adults > 9 ||
    ![3, 6, 12, 24].includes(w.hours) ||
    !(w.target > 0 && isFinite(w.target))
  )
    throw Error("请核对日期、人数和提醒价格");
  return w;
}
export function pageWatch(t, p) {
  if (t.currency !== "CNY") throw Error("网页报价暂只支持人民币行程");
  const kind = p.kind === "优惠" ? "deal" : "price";
  const target = sourceLink(p.link, kind);
  const w = makeWatch(p, kind === "deal");
  if (!w.match) throw Error("请输入房型、航班或商品特征词");
  w.page = kind;
  w.platform = target.source;
  w.active = !!p.auto;
  w.next = Date.now() + w.hours * 3600000;
  w.checked = Date.now();
  (t.pageSources ??= {})[w.id] = target.safe;
  if (kind !== "deal") confirmPrice(t, w, p);
  else
    w.coupon = { amount: +p.amount, detail: clean(p.detail), at: Date.now() };
  return w;
}
export function confirmPrice(t, w, p) {
  if (
    !p.checkedPrice ||
    !(+p.amount > 0 && +p.amount <= 1000000) ||
    !clean(p.detail) ||
    w.page !== "price" ||
    t.currency !== "CNY"
  )
    throw Error("请核实日期、房型或航班、人数、含税总价及条件");
  const anchor = t.items.find((x) => x.id === p.anchor);
  const loc = anchor ? coords(anchor, t) : w.history[0]?.loc || null;
  const q = {
    name: w.hotel ? w.query : w.match,
    price: +p.amount,
    at: Date.now(),
    detail:
      w.platform +
      " · 人工复核 · " +
      clean(p.detail) +
      (anchor ? " · 位置按" + anchor.title + "附近估算" : ""),
    loc,
    link: sourceLink(t.pageSources[w.id], w.page).credit,
  };
  w.history = [q, ...w.history].slice(0, 60);
  w.error = "";
  delete w.loginRequired;
  delete w.candidates;
  delete w.notice;
  delete w.alert;
  if (q.price <= w.target) w.alert = q;
  w.version = randomUUID();
}
export function filterPage(w, data) {
  if (data.reason) throw Error(data.reason);
  const found = data.offers.filter((o) =>
    [data.title, o.snippet]
      .join(" ")
      .toLowerCase()
      .includes(w.match.toLowerCase()),
  );
  if (!found.length) throw Error("未见匹配的房型、航班或商品，保留上次记录");
  return found.slice(0, 8);
}
export function parseQuote(w, json) {
  const offers = [];
  if (w.hotel) {
    const hotels = json.properties || [];
    if (json.name && json.gps_coordinates)
      hotels.push({
        ...json,
        total_rate:
          json.total_rate ||
          json.prices
            ?.filter((x) => x.total_rate?.extracted_lowest > 0)
            .sort(
              (a, b) =>
                a.total_rate.extracted_lowest - b.total_rate.extracted_lowest,
            )[0]?.total_rate,
      });
    for (const h of hotels) {
      if (
        !h.name ||
        (w.match && !h.name.toLowerCase().includes(w.match.toLowerCase()))
      )
        continue;
      const price = h.total_rate?.extracted_lowest;
      const a = h.gps_coordinates;
      offers.push({
        name: h.name,
        price,
        loc:
          a && Number.isFinite(a.latitude) && Number.isFinite(a.longitude)
            ? [a.latitude, a.longitude]
            : null,
        detail: "1 间 · " + w.adults + " 成人 · 全程房费，税费及房型请复核",
      });
    }
  } else {
    for (const v of [
      ...(json.best_flights || []),
      ...(json.other_flights || []),
    ]) {
      let f = v.flights;
      if (!f?.length) continue;
      const name = f.map((x) => x.flight_number || x.airline).join(" / ");
      if (w.match && !name.toLowerCase().includes(w.match.toLowerCase()))
        continue;
      offers.push({
        name,
        price: v.price,
        detail: [
          f[0].departure_airport?.time,
          f.at(-1).arrival_airport?.time,
          f.length - 1 + " 次中转",
          v.total_duration + " 分钟",
        ].join(" · "),
      });
    }
  }
  const offer = offers
    .filter((x) => Number.isFinite(x.price) && x.price > 0)
    .sort((a, b) => a.price - b.price)[0];
  if (!offer) throw Error("当前无符合条件的完整报价，保留上次记录");
  return {
    ...offer,
    at: Date.now(),
    link:
      json.search_metadata?.google_hotels_url ||
      json.search_metadata?.google_flights_url ||
      "",
  };
}
export async function quote(w, t) {
  const api_key = t.priceKey || process.env.SERPAPI_KEY;
  if (!api_key) throw Error("未配置 SerpApi 密钥");
  const params = w.hotel
    ? {
        engine: "google_hotels",
        q: w.query,
        check_in_date: w.date,
        check_out_date: w.end,
      }
    : {
        engine: "google_flights",
        departure_id: w.from,
        arrival_id: w.to,
        outbound_date: w.date,
        type: 2,
      };
  const query = new URLSearchParams({
    ...params,
    adults: w.adults,
    currency: t.currency,
    hl: "zh-cn",
    api_key,
  });
  const r = await fetch("https://serpapi.com/search.json?" + query, {
    signal: AbortSignal.timeout(38000),
    redirect: "error",
  });
  if (!r.ok) throw Error("报价服务返回 " + r.status + "，请检查密钥或额度");
  const json = await r.json();
  if (json.error) throw Error("报价请求失败，请检查日期、参数与服务额度");
  return parseQuote(w, json);
}
export function attachPrices(db, read, save, readPage = browse) {
  const pending = new Set();
  async function run(code, id, manual = false) {
    const t = read(code),
      w = t.watches?.find((x) => x.id === id);
    if (
      !w ||
      pending.has(id) ||
      (!manual && (!w.active || w.loginRequired || w.next > Date.now()))
    )
      return;
    if (
      new Date(Date.now() - 12 * 3600000).toISOString().slice(0, 10) > w.date
    ) {
      w.active = false;
      w.error = "日期已过，监控结束";
      save(t);
      return;
    }
    pending.add(id);
    try {
      let result,
        loginRequired = false,
        personal = false,
        error = "";
      try {
        if (w.page) {
          const data = await readPage(
            code,
            { link: t.pageSources[w.id], kind: w.page },
            true,
          );
          if (data.busy) {
            if (!manual) return;
            throw Error("请先关闭本次浏览或登录窗口，再复查");
          }
          loginRequired = !!data.loginRequired;
          personal = !!data.personal;
          result = filterPage(w, data);
        } else result = await quote(w, t);
      } catch (e) {
        error = e.message;
      }
      if (manual && error.startsWith("请先关闭本次")) throw Error(error);
      const fresh = read(code),
        now = fresh.watches.find((x) => x.id === id);
      if (!now || now.version !== w.version) return;
      now.checked = Date.now();
      now.next = now.checked + w.hours * 3600000;
      now.error = error;
      if (w.page) {
        now.loginRequired = loginRequired;
        now.personal = personal;
        now.candidates = result || [];
        now.notice = now.candidates.some(
          (x) => x.price <= w.target && x.label !== "优惠或原价",
        );
      } else if (result) {
        const old = now.history[0];
        if (result.price > w.target) delete now.alert;
        if (
          result.price <= w.target &&
          (!old || old.price > result.price || old.name !== result.name)
        )
          now.alert = result;
        now.history = [result, ...now.history].slice(0, 60);
      }
      save(fresh);
    } finally {
      pending.delete(id);
    }
  }
  let polling = false;
  async function tick() {
    if (polling) return;
    polling = true;
    try {
      for (const { code } of db
        .prepare(
          "SELECT code FROM trips WHERE json_array_length(json,'$.watches')>0",
        )
        .all()) {
        for (const w of read(code).watches) if (w.active) await run(code, w.id);
      }
    } finally {
      polling = false;
    }
  }
  setInterval(tick, 60000).unref();
  return run;
}
