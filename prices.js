import {
  serviceError,
  challenged,
  recordProvider,
  gate,
  source,
  statusText,
} from "./availability.js";
import { tripClock } from "./public/field.js";
import { moneyPattern } from "./reader.js";
import { coords } from "./public/map.js";
import { browse, sourceLink, isListing } from "./browser.js";
import { randomUUID } from "node:crypto";
const airport = /^[A-Z]{3}$/;
// A city-code search can cover several airports. Matching the URL alone
// never proves a specific airport pair for an eligible fare.
function covers(city, code) {
  city = city.toUpperCase();
  const airports = {
    SHA: ["PVG"],
    BJS: ["PEK", "PKX"],
    CTU: ["TFU"],
    TYO: ["HND", "NRT"],
    OSA: ["KIX", "ITM"],
    NYC: ["JFK", "LGA", "EWR"],
    LON: ["LHR", "LGW", "STN", "LTN", "LCY"],
    YTO: ["YYZ", "YTZ"],
    PAR: ["CDG", "ORY"],
  };
  return city === code || !!airports[city]?.includes(code);
}
const clean = (x) =>
  String(x || "")
    .trim()
    .slice(0, 120);
const valid = (d) =>
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().startsWith(d);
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
function checkCtrip(w, u) {
  const expected = {
    adult: w.adults,
    adults: w.adults,
    ...(w.hotel
      ? {
          checkin: w.date,
          checkindate: w.date,
          checkout: w.end,
          checkoutdate: w.end,
          rooms: 1,
          room: 1,
        }
      : { depdate: w.date }),
  };
  for (const [k, value] of u.searchParams) {
    const key = k.toLowerCase();
    if (Object.hasOwn(expected, key) && value !== String(expected[key]))
      throw Error(
        "携程链接的页面查询条件已变化，日期、人数或房间数不一致，请重新查价",
      );
    if (
      !w.hotel &&
      ["from", "to"].includes(key) &&
      /^[a-z]{3}$/i.test(value) &&
      !covers(value, w[key])
    )
      throw Error("页面航线与链接不一致，请重新查价");
  }
  const route = u.pathname.match(/oneway-([a-z]{3})-([a-z]{3})/i);
  if (
    !w.hotel &&
    route &&
    (!covers(route[1], w.from) || !covers(route[2], w.to))
  )
    throw Error("页面航线与链接不一致，请重新查价");
}
export function pageWatch(t, p) {
  const currency = p.currency || "CNY";
  if (p.reference) {
    const link = sourceLink(p.link, "price");
    if (link.source !== "Trip.com" || !["HKD", "USD", "CNY"].includes(currency))
      throw Error("不支持的参考报价");
    const hotel = new URL(link.safe).pathname.startsWith("/hotels/");
    const w = {
      id: randomUUID(),
      version: randomUUID(),
      hotel,
      match: clean(p.match),
      query: clean(p.match),
      history: [],
      date: clean(p.dateIn),
      hours: +p.hours,
    };
    if (!w.match || !valid(w.date) || ![3, 6, 12, 24].includes(w.hours))
      throw Error("请检查酒店或航线、截止日期和间隔");
    (t.pageSources ??= {})[w.id] = link.safe;
    return {
      ...w,
      reference: true,
      currency,
      page: "price",
      platform: link.source,
      next: Date.now(),
      active: true,
    };
  }
  if (
    !["HKD", "USD", "CNY"].includes(currency) ||
    t.currency !== currency ||
    (p.kind === "优惠" && currency !== "CNY")
  )
    throw Error("请使用与行程币种一致的报价");
  const kind = p.kind === "优惠" ? "deal" : "price";
  const target = sourceLink(p.link, kind);
  if (target.source === "大众点评" && p.kind !== "酒店")
    throw Error("点评仅支持按住宿房型核价");
  if (target.source === "Trip.com") throw Error("公开推荐卡只能追踪参考金额");
  const w = makeWatch(p, kind === "deal");
  if (!w.match) throw Error("请输入房型、航班或商品特征词");
  w.currency = currency;
  w.page = kind;
  if (w.hotel) {
    w.terms = [
      p.breakfast ? "含早" : "",
      p.freeCancel ? "免费取消" : "",
      p.payAtHotel ? "到店付" : "",
    ].filter(Boolean);
  }
  w.platform = target.source;
  const u = new URL(target.safe);
  if (target.source === "携程") {
    checkCtrip(w, u);
    if (p.observe === true) {
      const attrs = [...u.searchParams.keys()].map((k) => k.toLowerCase());
      const fill = (key, value, alias) => {
        if (!attrs.includes(key) && !attrs.includes(alias))
          u.searchParams.set(key, value);
      };
      if (
        w.hotel &&
        u.hostname === "hotels.ctrip.com" &&
        /^\/hotels\/\d+\.html\/?$/i.test(u.pathname)
      ) {
        fill("checkin", w.date, "checkindate");
        fill("checkout", w.end, "checkoutdate");
        fill("adult", w.adults, "adults");
        fill("rooms", 1, "room");
      } else if (
        !w.hotel &&
        u.hostname === "flights.ctrip.com" &&
        /^\/online\/list\/oneway-[a-z]{3}-[a-z]{3}\/?$/i.test(u.pathname)
      ) {
        fill("depdate", w.date);
        fill("adult", w.adults, "adults");
      }
      target.safe = u.href;
    }
  }
  if (p.observe === true) {
    if (
      kind !== "price" ||
      !["携程", "美团", "大众点评"].includes(target.source)
    )
      throw Error("请选择支持的报价页面");
    w.observing = true;
    w.active = true;
    w.next = Date.now();
    (t.pageSources ??= {})[w.id] = target.safe;
    return w;
  }
  w.active = !!p.auto;
  w.next = Date.now() + w.hours * 3600000;
  w.checked = Date.now();
  (t.pageSources ??= {})[w.id] = target.safe;
  if (kind !== "deal") confirmPrice(t, w, p);
  else
    w.coupon = { amount: +p.amount, detail: clean(p.detail), at: Date.now() };
  return w;
}
// Untrusted chat and web shares stay inert until a captain opens the form.
// Keep only product selectors, never a session parameter, fragment or referer.
export function submitListings(t, type, text, via, skipExisting = false) {
  if (!["酒店", "机票", "优惠"].includes(type))
    throw Error("请选择酒店、机票或优惠");
  const matches =
    String(text || "").match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/gi) ||
    [];
  if (!matches.length || matches.length > 6)
    throw Error("请一次分享 1 到 6 条同类公开链接");
  const saved = t.priceInbox || [],
    rows = [];
  for (const raw of matches) {
    if (raw.length > 4096) throw Error("链接过长，请重新分享公开页面");
    const { safe: url, source } = sourceLink(
      raw,
      type === "优惠" ? "deal" : "price",
    );
    const u = new URL(url);
    const flight = /^(flights?|air)\.|\/(?:flights?|airticket)/i.test(
      u.hostname + u.pathname,
    );
    if (
      type === "优惠"
        ? source !== "抖音直播"
        : !isListing(url) || flight !== (type === "机票")
    )
      throw Error("链接与类型不符，请分享酒店、单程航班页或抖音直播间");
    if ([...saved, ...rows].some((r) => r.url === url)) continue;
    rows.push({ url, source, type, via, at: Date.now(), id: randomUUID() });
  }
  if (!rows.length && skipExisting) return 0;
  if (!rows.length) throw Error("链接已在队长收件箱");
  if (rows.length + saved.length > 24) throw Error("请队长先清理查价收件箱");
  t.priceInbox = [...rows, ...saved];
  return rows.length;
}
// A batch is saved only after every URL, date and duplicate has been checked.
export function queuePages(t, p) {
  const hotel = p.kind === "酒店";
  if (!["酒店", "机票"].includes(p.kind)) throw Error("选择酒店或单程票");
  const proposed = makeWatch(p);
  if (
    !proposed.match ||
    (!hotel && !/^[A-Z0-9]{2}\s*\d{3,4}[A-Z]?$/i.test(proposed.match))
  )
    throw Error("请填写具体房型或航班号");
  // Each page has the same dates, party and conditions. A second room
  // type or flight is a separate watch with its own price and history.
  const products = [{ match: proposed.match, target: proposed.target }];
  const known = new Set([compact(proposed.match)]);
  const extras = String(p.otherMatches || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (extras.length > 3) throw Error("每批最多另加 3 个房型或航班");
  for (const row of extras) {
    const fields = row.split(/[|｜]/).map((x) => x.trim());
    const match = fields[0],
      amount = fields[1];
    if (
      fields.length > 2 ||
      !match ||
      match.length > 100 ||
      (!hotel && !/^[A-Z0-9]{2}\s*\d{3,4}[A-Z]?$/i.test(match)) ||
      (amount != null &&
        (!/^\d{1,9}(\.\d{1,2})?$/.test(amount) || +amount <= 0))
    )
      throw Error("请核对附加房型或航班号，每行一个，可在竖线后填目标金额");
    if (known.has(compact(match))) throw Error("同一批中有重复的房型或航班号");
    known.add(compact(match));
    products.push({
      match,
      target: amount == null ? proposed.target : +amount,
    });
  }
  const links = String(p.links || "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!hotel && p.ctrip)
    links.unshift(
      "https://flights.ctrip.com/online/list/oneway-" +
        proposed.from.toLowerCase() +
        "-" +
        proposed.to.toLowerCase() +
        "?depdate=" +
        proposed.date +
        "&adult=" +
        proposed.adults,
    );
  if (!links.length || links.length > 6)
    throw Error("每批 1 到 6 条链接，酒店也可填携程酒店编号");
  if (links.length * products.length > 12)
    throw Error("页面数乘以房型或航班数，每批最多 12 项");
  if ((t.watches?.length || 0) + links.length * products.length > 20)
    throw Error("每队最多 20 项监控，请先清理旧任务");
  const draft = { ...t, pageSources: { ...t.pageSources } };
  const identity = (w) =>
    JSON.stringify([
      draft.pageSources[w.id],
      w.hotel,
      w.date,
      w.end,
      w.adults,
      w.match.toLowerCase().replace(/\s/g, ""),
      w.terms || [],
      w.from,
      w.to,
    ]);
  const keys = new Set(
    (t.watches || [])
      .filter((w) => w.page === "price" && !w.reference)
      .map(identity),
  );
  const at = Date.now();
  const list = links.flatMap((text, i) => {
    try {
      const link =
        hotel && /^\d{1,18}$/.test(text)
          ? "https://hotels.ctrip.com/hotels/" +
            text +
            ".html?checkin=" +
            proposed.date +
            "&checkout=" +
            proposed.end +
            "&adult=" +
            proposed.adults +
            "&rooms=1"
          : text;
      const target = sourceLink(link, "price");
      if (!isListing(target.safe)) throw Error("请提供酒店或单程航班详情链接");
      const u = new URL(target.safe);
      if (
        hotel
          ? /^(flights?|air)\./.test(u.hostname) || /\/flight/.test(u.pathname)
          : /^hotels?\./.test(u.hostname) || /\/hotel/.test(u.pathname)
      )
        throw Error("链接与查价类型不一致");
      return products.map((product) => {
        const w = pageWatch(draft, {
          ...p,
          ...product,
          link: target.safe,
          observe: true,
          reference: false,
          currency: t.currency,
        });
        const key = identity(w);
        if (keys.has(key)) throw Error("相同链接与查询条件已经在监控中");
        keys.add(key);
        w.next = at + i * 60000;
        return w;
      });
    } catch (e) {
      throw Error("第 " + (i + 1) + " 条 · " + e.message);
    }
  });
  t.pageSources = draft.pageSources;
  t.watches = [...list, ...(t.watches || [])];
}
export function confirmPrice(t, w, p) {
  if (
    !p.checkedPrice ||
    !(+p.amount > 0 && +p.amount <= 1000000) ||
    !clean(p.detail) ||
    w.page !== "price" ||
    w.reference ||
    t.currency !== (w.currency || "CNY") ||
    (p.currency && p.currency !== t.currency)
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
  delete w.observing;
  delete w.lead;
  delete w.change;
  w.failures = 0;
  w.lastSuccess = q.at;
  w.history = [q, ...w.history].slice(0, 60);
  w.error = "";
  delete w.loginRequired;
  delete w.candidates;
  delete w.notice;
  delete w.alert;
  if (q.price <= w.target) w.alert = q;
  w.version = randomUUID();
}
// Only compare like units. A unit projection can be a private prompt to
// investigate, never a verified quote, historical total or plan budget.
export function projectedRate(w, o) {
  if (
    w.reference ||
    w.page === "deal" ||
    o.reference ||
    o.unstructured ||
    !Number.isFinite(o.price) ||
    o.price <= 0 ||
    /会员专享|新客|首单|券后|领券|补差|仅会员|限会员|仅限学生|学生专享/.test(
      o.snippet,
    ) ||
    o.label === "优惠或原价"
  )
    return null;
  if (o.label === "含税总价") return { amount: o.price, label: o.label };
  const nights = (Date.parse(w.end) - Date.parse(w.date)) / 86400000;
  const units = w.hotel ? nights : w.adults;
  if (!Number.isInteger(units) || units <= 0) return null;
  if (units === 1) return { amount: o.price, label: o.label };
  const text = o.label + " " + o.snippet;
  if (/原价|立减|返现|优惠券|补贴|满减|税费另计|划线/.test(text)) return null;
  if (w.hotel ? !/每晚|单晚|\/晚/.test(text) : !/每人|\/人|人均/.test(text))
    return null;
  return {
    amount: (Math.round(o.price * 100) * units) / 100,
    label: o.label + " × " + units + (w.hotel ? " 晚" : " 人") + " 估算",
  };
}
export function leadFor(w) {
  const first = (w.candidates || [])
    .filter((x) => !x.eligible)
    .map((x) => ({
      x,
      total:
        w.page === "deal" && x.dealMatch && x.price > 0
          ? { amount: x.price, label: "直播券标价 · " + x.check }
          : projectedRate(w, x),
    }))
    .filter((v) => v.total && v.total.amount <= w.target)
    .sort((a, b) => a.total.amount - b.total.amount)[0];
  if (!first) {
    delete w.lead;
    return;
  }
  const { x, total } = first;
  const stamp = [total.amount, total.label, x.snippet].join("|");
  if (w.lead?.stamp !== stamp)
    w.lead = { price: total.amount, label: total.label, stamp, at: w.checked };
  if (w.page === "deal") w.lead.expires = w.checked + 900000;
}
// Match only the terms on this exact rate. A hotel amenity, nearby rate or
// room name mentioning breakfast is not a promise attached to this offer.
function matchesRate(w, o) {
  if (!w.hotel || !w.terms?.length) return true;
  if (!o.hotel || !o.name) return false;
  const s = (o.detail || "").replace(/\s/g, "");
  return w.terms.every((key) => {
    if (key === "含早")
      return (
        !/无早|不含|未含|另付|另购|自费|加购|不提供|0份早|可选|需加|无餐|早餐另/.test(
          s,
        ) &&
        /(?:含(?:双|单|两份?|[1-9一二]份?)?早|[1-9一二两]份早餐|双早|单早)/.test(
          s,
        )
      );
    if (key === "免费取消")
      return (
        !/不可|不支持|无法|非免费|不能|不含|付费取消|取消收费|已过|有偿/.test(
          s,
        ) && /(免费取消|免费退订)/.test(s)
      );
    if (key === "到店付")
      return (
        !/不支持|不可|无法|不能|不含|仅限预付|不允许/.test(s) &&
        /(到店付|酒店现付|前台付)/.test(s)
      );
    return false;
  });
}
const compact = (x) =>
  String(x || "")
    .toLowerCase()
    .replace(/\s+/g, "");
function hasDealPair(w) {
  const store = compact(w.query),
    item = compact(w.match);
  return store.length >= 2 && item.length >= 2 && store !== item;
}
export function filterPage(w, data) {
  if (data.reason) throw Error(data.reason);
  const found = [];
  let rejectedTerms = false;
  if (data.productLink && ["美团", "大众点评"].includes(w.platform)) {
    const u = new URL(data.productLink);
    const dates = {
      checkin: w.date,
      checkindate: w.date,
      checkout: w.end,
      checkoutdate: w.end,
      depdate: w.date,
    };
    for (const [key, value] of u.searchParams) {
      const k = key.toLowerCase();
      if (
        Object.hasOwn(dates, k) &&
        dates[k] &&
        /^\d{4}-?\d\d-?\d\d$/.test(value) &&
        dates[k].replaceAll("-", "") !== value.replaceAll("-", "")
      )
        throw Error("页面日期已变，请重新查价");
      if (["adult", "adults"].includes(k) && +value !== w.adults)
        throw Error("页面人数已变，请重新查价");
      if (w.hotel && k === "rooms" && +value !== 1)
        throw Error("页面房间数已变，请重新查价");
    }
  }
  if (data.productLink && w.platform === "携程")
    checkCtrip(w, new URL(data.productLink));
  for (const o of data.offers) {
    if ((o.currency || "CNY") !== (w.currency || "CNY")) continue;
    if (w.reference) {
      if (o.reference && compact(o.name) === compact(w.match))
        found.push({
          ...o,
          eligible: false,
          check: "页面推荐，日期或房型可能变化",
        });
      continue;
    }
    const info = compact(o.snippet);
    const name = compact([data.title, o.snippet].join(" "));
    if (o.flightNumber && compact(w.match) !== compact(o.flightNumber))
      continue;
    if (o.hotel && w.hotel && !compact(o.hotel).includes(compact(w.query)))
      continue;
    if (
      !info.includes(compact(w.match)) &&
      compact(o.flightNumber) !== compact(w.match)
    )
      continue;
    if (!w.hotel && w.page === "price") {
      const numbers =
        String(o.snippet)
          .toLowerCase()
          .match(/\b[a-z0-9]{2}\s*\d{3,4}[a-z]?\b/g) || [];
      if (
        !o.flightNumber &&
        !numbers.some((n) => compact(n) === compact(w.match))
      )
        continue;
    }
    if (w.page === "deal") {
      const flags = [
        /预约|提前预订/.test(info) ? "需预约" : "",
        /周末|节假日|不可用|限平日|工作日|限时/.test(info) ? "核日期" : "",
        /补差|加价|另收费/.test(info) ? "核补差" : "",
        /新客|会员|首单/.test(info) ? "核资格" : "",
      ].filter(Boolean);
      // A keyword may point to another merchant in a rotating live room.
      const dealMatch =
        hasDealPair(w) &&
        info.includes(compact(w.query)) &&
        o.label === "直播优惠线索";
      found.push({
        ...o,
        eligible: false,
        dealMatch,
        check:
          (!dealMatch ? "门店未匹配 · " : "") +
          (flags.join("、") || "核对使用门店与有效期"),
      });
      continue;
    }
    if (!w.hotel) {
      const pairs = [
        ...o.snippet.matchAll(
          /\b([A-Z]{3})\s*(?:→|->|-|至|到)\s*([A-Z]{3})\b/g,
        ),
      ];
      if (
        /往返|多程/.test(o.snippet) ||
        pairs.some(([, a, b]) => a !== w.from || b !== w.to)
      )
        continue;
    }
    const dates = Array.from(
      o.snippet.matchAll(/(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})/g),
      (m) => m[1] + "-" + m[2].padStart(2, "0") + "-" + m[3].padStart(2, "0"),
    );
    const allAdults = [
      ...o.snippet.matchAll(/(\d+)\s*(?:位|名|个)?\s*(?:成人|大人)/g),
    ].map((x) => +x[1]);
    if (
      allAdults.some((n) => n !== w.adults) ||
      (w.hotel &&
        [...o.snippet.matchAll(/(\d+)\s*间房/g)].some((x) => +x[1] !== 1))
    )
      continue;
    const adults = o.snippet.match(
      /(\d+)\s*(?:位|名|个)?\s*(?:成人|大人)/,
    )?.[1];
    const rooms = o.snippet.match(/(\d+)\s*间房/)?.[1];
    if (
      (adults && +adults !== w.adults) ||
      (o.adults != null && Number(o.adults) !== w.adults) ||
      (w.hotel && rooms && +rooms !== 1) ||
      (dates.length && dates[0] !== w.date) ||
      (w.hotel && dates[1] && dates[1] !== w.end)
    )
      continue;
    // Month/day shown in the search form can rule out a different stay.
    // It is insufficient evidence of year or total tax-inclusive cost.
    if (w.hotel && o.hotel && o.dates?.length === 2) {
      const day = (date) =>
        Number(date.slice(5, 7)) + "月" + Number(date.slice(8, 10)) + "日";
      const normalize = (s) =>
        s.replace(
          /^(\d{1,2})月(\d{1,2})日$/,
          (_, m, d) => Number(m) + "月" + Number(d) + "日",
        );
      if (
        normalize(o.dates[0]) !== day(w.date) ||
        normalize(o.dates[1]) !== day(w.end)
      )
        continue;
    }
    if (!matchesRate(w, o)) {
      rejectedTerms = true;
      continue;
    }
    // A stale price can remain visible behind an unavailable rate.
    if (
      /已售罄|已售完|暂不可订|不可预订|无可用房|暂时无票|已满房|sold\s*out|no longer available/i.test(
        o.snippet,
      )
    )
      continue;
    const missing = [];
    if (w.hotel && !name.includes(compact(w.query))) missing.push("酒店全名");
    if (!w.hotel) {
      const origin = info.indexOf(compact(w.from)),
        destination = info.indexOf(compact(w.to));
      if (
        origin < 0 ||
        destination <= origin ||
        !info.includes("单程") ||
        info.includes("往返")
      )
        missing.push("单程航线");
    }
    if (dates.length !== (w.hotel ? 2 : 1)) missing.push("日期");
    if (
      !adults ||
      /[1-9]\d*\s*(?:名|位|个)?\s*(?:儿童|小童|婴儿)/.test(o.snippet)
    )
      missing.push("人数");
    if (w.hotel && !rooms) missing.push("房间数");
    if (
      /会员专享|新客|首单|券后|领券|补差|仅会员|限会员|仅限学生|学生专享/.test(
        o.snippet,
      )
    )
      missing.push("优惠资格");
    if (
      /不含税|未含税|另收税费|税费另计|服务费另计|未含服务费|另付清洁费|不含机建|不含燃油|税前|excl(?:uding)?\.? taxes/i.test(
        o.snippet,
      )
    )
      missing.push("另计费用");
    if (
      /仅限App|APP专享|手机客户端专享|学生价|仅新用户|限新用户|银卡专享|金卡专享|登录后享|需用券|限时抢券|平台补贴/i.test(
        o.snippet,
      )
    )
      missing.push("购买限制");
    if (o.unstructured || o.label !== "含税总价" || o.reference)
      missing.push("含税总价");
    found.push({
      ...o,
      projection: missing.some((x) => ["另计费用", "购买限制"].includes(x))
        ? null
        : projectedRate(w, o),
      eligible: !missing.length,
      check: missing.length
        ? "待核对" + missing.join("、")
        : "条件相符，仍需确认可订",
    });
  }
  if (!found.length && rejectedTerms)
    throw Error(
      "页面未明确满足" + w.terms.join("、") + "，请展开对应房价条款后复查",
    );
  if (!found.length)
    throw Error("未见币种、日期、人数与关键词相符的报价，保留上次记录");
  return found
    .sort(
      (a, b) =>
        Number(b.eligible) - Number(a.eligible) ||
        (w.page === "deal"
          ? Number(b.dealMatch) - Number(a.dealMatch) || a.price - b.price
          : 0) ||
        (a.projection?.amount ?? Infinity) - (b.projection?.amount ?? Infinity),
    )
    .slice(0, 8);
}
export function parseQuote(w, json, currency = w.currency) {
  // Providers sometimes return a fallback set of results. Reject explicit
  // contradictions even when an offer happens to match the price threshold.
  const params = json.search_parameters || {};
  const expected = {
    currency,
    adults: w.adults,
    children: 0,
    ...(w.hotel
      ? {
          engine: "google_hotels",
          check_in_date: w.date,
          check_out_date: w.end,
        }
      : {
          engine: "google_flights",
          departure_id: w.from,
          arrival_id: w.to,
          outbound_date: w.date,
          type: 2,
        }),
  };
  for (const [key, value] of Object.entries(expected)) {
    if (
      value != null &&
      params[key] != null &&
      String(params[key]).trim().toUpperCase() !== String(value).toUpperCase()
    )
      throw Error("报价条件与监控不一致，保留上次记录");
  }
  const offers = [];
  if (w.hotel) {
    const hotels = [...(json.properties || [])];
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
      const depart = f[0].departure_airport,
        arrive = f.at(-1).arrival_airport;
      if (
        (w.from && depart?.id && !covers(w.from, depart.id)) ||
        (w.to && arrive?.id && !covers(w.to, arrive.id)) ||
        (w.date &&
          /^\d{4}-\d\d-\d\d/.test(depart?.time) &&
          !depart.time.startsWith(w.date))
      )
        continue;
      const requested = w.match?.toUpperCase().replace(/\s/g, "");
      if (
        requested &&
        (/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(requested)
          ? !f.some(
              (x) =>
                x.flight_number?.toUpperCase().replace(/\s/g, "") === requested,
            )
          : !name.toLowerCase().includes(w.match.toLowerCase()))
      )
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
  if (!r.ok) {
    const problem = serviceError(r.status, r.headers?.get("retry-after"));
    if (problem) throw Object.assign(Error(problem.reason), { problem });
    throw Error("报价服务返回 " + r.status + "，请检查密钥或额度");
  }
  const json = await r.json();
  if (json.error) throw Error("报价请求失败，请检查日期、参数与服务额度");
  return parseQuote(w, json, t.currency);
}
// A page trend is private and never becomes a booked or verified total.
function observePage(w, offers) {
  if (!offers?.length || w.reference || w.coupon) return;
  const grouped = new Map();
  for (const o of offers) {
    if (!((o.hotel && o.name) || o.flightNumber || o.eligible)) continue;
    const identity = [
      o.hotel || "",
      o.name || o.flightNumber || w.match,
      o.currency,
      o.label,
      o.snippet.replace(moneyPattern(), "金额").replace(/\s+/g, " "),
    ].join("|");
    const old = grouped.get(identity);
    if (!old || old.price > o.price)
      grouped.set(identity, { identity, label: o.label, price: o.price });
  }
  const current = [...grouped.values()].sort((a, b) => a.price - b.price)[0];
  if (!current) return;
  const prev = w.observations?.[0];
  w.observations = [
    { ...current, at: w.checked },
    ...(w.observations || []),
  ].slice(0, 30);
  if (prev?.identity !== current.identity || prev.price < current.price)
    delete w.change;
  else if (prev.price > current.price)
    w.change = {
      at: w.checked,
      note:
        current.label +
        " · " +
        w.currency +
        " " +
        prev.price +
        " → " +
        current.price +
        "，需核对库存、税费及限制。",
    };
}
// Reuse a public listing snapshot only inside one scheduler pass for this
// team and the exact same dates/party. Evaluate every watched rate separately.
export function liveSession(t, w, start, now = Date.now()) {
  if (w.page !== "deal" || w.platform !== "抖音直播")
    throw Error("请选择具体抖音直播间的优惠监控");
  if (start) {
    if (!w.active || w.date < tripClock(t, now).date)
      throw Error("请先确认监控未过期且已开启");
    if (!hasDealPair(w))
      throw Error("请分别填写门店名和不同的商品关键词，至少两个字");
    if (challenged(t, w, tripClock(t, now).date) || gate(t, w, now))
      throw Error("该平台需要验证或正在等待恢复");
    if (t.watches.some((x) => x.liveWindow?.until > now && x.liveWindow.left))
      throw Error("小队已有一条短时盯券在运行");
    w.liveWindow = {
      until: now + 3600000,
      left: 4,
      normal: w.liveWindow?.normal ?? w.next,
      started: now,
    };
    w.next = now;
  } else {
    if (!w.liveWindow) return;
    w.next = w.liveWindow.normal;
    delete w.liveWindow;
  }
  w.version = randomUUID();
}

export function afterLiveRead(w, stop = false, now = Date.now()) {
  const run = w.liveWindow;
  if (!run) return;
  // The ordinary cadence resumes after the last actual read. A stopped
  // service never needs to catch up on expired live streams.
  run.normal = w.next;
  const again = now + 15 * 60000;
  if (stop || --run.left <= 0 || again >= run.until) {
    delete w.liveWindow;
    return;
  }
  w.next = again;
}

export function pageBatch(watches) {
  return {
    versions: new Map(watches.map((w) => [w.id, w.version])),
    pages: new Map(),
  };
}
function batchKey(w, link) {
  return JSON.stringify([
    w.platform,
    w.page,
    link,
    w.hotel,
    w.date,
    w.end,
    w.adults,
    w.from,
    w.to,
    w.currency,
    !!w.reference,
  ]);
}
export function attachPrices(db, read, save, readPage = browse, cooldown) {
  const providerGate = (trip, w, now = Date.now()) => {
    const saved = gate(trip, w, now);
    if (!w.page || !cooldown) return saved;
    const shared = cooldown(trip.code, w.platform, now);
    return !saved || shared?.until > saved.until ? shared : saved;
  };
  // An interrupted network request can already have consumed quota. Use a
  // separate, durable claim so claiming does not invalidate an open form.
  let claims;
  if (db?.exec) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS price_claims(code TEXT,watch TEXT,version TEXT,token TEXT,until INTEGER,PRIMARY KEY(code,watch))",
    );
    claims = {
      take: db.prepare(
        "INSERT INTO price_claims(code,watch,version,token,until) VALUES (?,?,?,?,?) ON CONFLICT(code,watch) DO UPDATE SET version=excluded.version,token=excluded.token,until=excluded.until WHERE price_claims.until<=? OR price_claims.version<>excluded.version",
      ),
      read: db.prepare(
        "SELECT until,token FROM price_claims WHERE code=? AND watch=? AND version=?",
      ),
      drop: db.prepare(
        "DELETE FROM price_claims WHERE code=? AND watch=? AND token=?",
      ),
      prune: db.prepare("DELETE FROM price_claims WHERE until<=?"),
    };
  }
  const claim = (code, w) => claims?.read.get(code, w.id, w.version || "");
  const pending = new Set();
  const waiting = new Map();
  const waiter = (code, id) => code + ":" + id;
  async function run(code, id, manual = false, batch = null) {
    const t = read(code),
      w = t.watches?.find((x) => x.id === id);
    if (
      !w ||
      (batch && batch.versions.get(w.id) !== w.version) ||
      pending.has(code + ":" + id) ||
      (!manual && !w.active)
    )
      return;
    if (tripClock(t).date > w.date) {
      w.active = false;
      w.error = "日期已过，监控结束";
      save(t);
      return;
    }
    if (w.liveWindow && w.liveWindow.until <= Date.now()) {
      w.next = w.liveWindow.normal;
      delete w.liveWindow;
      save(t);
      if (!manual && w.next > Date.now()) return;
    }
    const block = providerGate(t, w);
    if (manual && block?.issue === "limit")
      throw Error("平台限流中，请在提醒页查看下次复查时间");
    if (
      !manual &&
      (block ||
        challenged(t, w, tripClock(t).date) ||
        nextTime(code, w) > Date.now())
    )
      return;
    const began = Date.now();
    const token = randomUUID();
    const until =
      began + (w.page ? 10 * 60000 : Math.max(1, w.hours || 1) * 3600000);
    if (
      claims &&
      !claims.take.run(code, id, w.version || "", token, until, began).changes
    ) {
      if (manual)
        throw Error("上次请求可能仍在处理，已保留复查间隔，请稍后再试");
      return;
    }
    pending.add(code + ":" + id);
    try {
      let result,
        problem,
        responded = false,
        loginRequired = false,
        personal = false,
        reused = false,
        snapshotAt,
        error = "";
      try {
        if (w.page) {
          const link = t.pageSources[w.id];
          const key = batchKey(w, link);
          const saved = batch?.pages.get(key);
          reused = !!saved && !manual && saved.at + 90000 > Date.now();
          const data = reused
            ? saved.data
            : await readPage(code, { link, kind: w.page }, true);
          if (data.busy) {
            if (!manual) {
              const k = waiter(code, id);
              const delays = (waiting.get(k)?.delays || 0) + 1;
              waiting.set(k, {
                delays,
                until: Date.now() + Math.min(delays, 5) * 60000,
              });
              return;
            }
            throw Error("请先关闭本次浏览或登录窗口，再复查");
          }
          snapshotAt = reused ? saved.at : Date.now();
          if (
            batch &&
            !manual &&
            !reused &&
            !data.reason &&
            !data.loginRequired &&
            data.offers?.length
          ) {
            const { offers, title, personal, productLink } = data;
            batch.pages.set(key, {
              at: snapshotAt,
              data: { offers, title, personal, productLink },
            });
          }
          if (data.issue)
            problem = {
              issue: data.issue,
              retry:
                data.retryAfterMs ??
                (typeof data.retry === "number" ? data.retry : 0),
            };
          responded = !problem;
          loginRequired = !!data.loginRequired;
          personal = !!data.personal;
          result = filterPage(w, data);
        } else {
          result = await quote(w, t);
          responded = true;
        }
      } catch (e) {
        problem ??= e.problem;
        if (
          !responded &&
          !problem &&
          (["TimeoutError", "TypeError", "AbortError", "SyntaxError"].includes(
            e.name,
          ) ||
            /net::|ECONN|ETIMEDOUT|Target page|context.*closed/i.test(
              e.message,
            ))
        )
          problem = { issue: "network" };
        error =
          problem?.issue === "network"
            ? "平台连接或响应异常，稍后自动复查"
            : /https?:\/\/|api_key|token=|cookie|Authorization/i.test(e.message)
              ? "未完成复查，请核对平台连接和授权"
              : String(e.message || "复查失败").slice(0, 180);
      }
      if (manual && error.startsWith("请先关闭本次")) throw Error(error);
      const fresh = read(code),
        now = fresh.watches.find((x) => x.id === id);
      if (
        !now ||
        (claims && claim(code, w)?.token !== token) ||
        now.version !== w.version ||
        (reused && now.checked > snapshotAt)
      )
        return;
      if (!reused && (responded || problem))
        recordProvider(fresh, now, problem, Date.now());
      waiting.delete(waiter(code, id));
      now.checked = snapshotAt ?? Date.now();
      now.failures = error ? (now.failures || 0) + 1 : 0;
      if (!error) now.lastSuccess = now.checked;
      now.attempts = [
        {
          at: now.checked,
          elapsed: Date.now() - began,
          reused,
          manual: !!manual,
          state: problem
            ? statusText(problem)
            : loginRequired
              ? "待验证"
              : error
                ? "失败"
                : w.page
                  ? "页面待核实"
                  : "接口已返回",
          count: error ? 0 : w.page ? result?.length || 0 : 1,
        },
        ...(now.attempts || []),
      ].slice(0, 20);
      const base = w.hours * 3600000;
      const interval = error
        ? Math.min(base, 900000 * 2 ** Math.min(6, now.failures - 1))
        : base;
      now.next = Math.max(
        now.checked + interval,
        providerGate(fresh, now)?.until || 0,
      );
      now.error = error;
      if (now.liveWindow)
        afterLiveRead(
          now,
          !!(
            problem ||
            loginRequired ||
            /直播已结束|无法展示作品|平台要求|验证|已下架/.test(error)
          ),
        );
      if (w.page) {
        now.loginRequired = loginRequired;
        now.personal = personal;
        now.candidates = result || [];
        observePage(now, result);
        leadFor(now);
        if (error) delete now.change;
        if (w.reference && result?.length) {
          const price = Math.min(...result.map((x) => x.price));
          now.samples = [
            { price, at: now.checked },
            ...(now.samples || []),
          ].slice(0, 60);
        }
        now.notice = now.candidates.some(
          (x) => x.price <= w.target && x.eligible === true,
        );
      } else if (result) {
        const old = now.history[0];
        if (
          result.price > w.target ||
          (now.alert && result.price !== now.alert.price)
        )
          delete now.alert;
        if (
          result.price <= w.target &&
          (!old || old.price > result.price || old.name !== result.name)
        )
          now.alert = result;
        now.history = [result, ...now.history].slice(0, 60);
      }
      save(fresh);
    } finally {
      pending.delete(code + ":" + id);
      claims?.drop.run(code, id, token);
    }
  }
  const heartbeat = { started: 0, finished: 0, failed: 0 };
  function nextTime(code, w) {
    return Math.max(
      w.next || 0,
      waiting.get(waiter(code, w.id))?.until || 0,
      claim(code, w)?.until || 0,
    );
  }
  run.hold = providerGate;
  run.status = (code) => {
    const trip = read(code),
      watches = trip?.watches || [],
      now = Date.now(),
      date = trip ? tripClock(trip, now).date : "";
    const blocked = (w) => challenged(trip, w, date);
    const expected = (w) =>
      Math.max(providerGate(trip, w, now)?.until || 0, nextTime(code, w));
    const list = watches.filter((w) => w.active && w.date >= date);
    const next = list
      .filter((w) => !blocked(w) && expected(w) > now)
      .map(expected);
    return {
      ...heartbeat,
      recovering: list.filter(
        (w) => !pending.has(waiter(code, w.id)) && claim(code, w)?.until > now,
      ).length,
      busy: list.filter((w) => pending.has(code + ":" + w.id)).length,
      blocked: list.filter(blocked).length,
      cooling: list.filter((w) => !blocked(w) && providerGate(trip, w, now))
        .length,
      due: list.filter(
        (w) =>
          !blocked(w) && expected(w) <= now && !pending.has(waiter(code, w.id)),
      ).length,
      waiting: list.filter((w) => waiting.get(waiter(code, w.id))?.until > now)
        .length,
      sources: [...new Set(list.map((w) => w.platform || "SerpApi"))].map(
        (name) => {
          const rows = list.filter((w) => source(w) === name);
          const hold = providerGate(trip, rows[0], now);
          const recent = rows
            .flatMap((w) => w.attempts || [])
            .filter((a) => !a.reused && a.at >= now - 86400000);
          const successful = recent.filter((x) => x.count > 0);
          const delays = successful
            .map((x) => x.elapsed)
            .filter(Number.isFinite)
            .sort((a, b) => a - b);
          return {
            name,
            recent: recent.length,
            returned: successful.length,
            medianMs: delays.length
              ? delays[Math.floor((delays.length - 1) / 2)]
              : null,
            total: rows.length,
            blocked: rows.filter(blocked).length,
            hold: hold
              ? { until: hold.until, reason: statusText(hold) }
              : undefined,
            failed: rows.filter((w) => !w.loginRequired && w.error).length,
            success: Math.max(0, ...rows.map((w) => w.lastSuccess || 0)),
            review: rows.filter((w) => w.candidates?.length).length,
          };
        },
      ),
      next: next.length ? Math.min(...next) : null,
    };
  };
  let polling = false;
  async function tick() {
    if (polling) return;
    polling = true;
    heartbeat.started = Date.now();
    for (const [k, v] of waiting)
      if (v.until < Date.now() - 600000) waiting.delete(k);
    try {
      claims?.prune.run(Date.now());
      const queues = db
        .prepare(
          "SELECT code FROM trips WHERE json_array_length(json,'$.watches')>0",
        )
        .all()
        .map(({ code }) => {
          const trip = read(code),
            date = tripClock(trip).date;
          const due = trip.watches
            .filter(
              (w) =>
                w.active &&
                (date > w.date ||
                  (!challenged(trip, w, date) &&
                    !providerGate(trip, w) &&
                    nextTime(code, w) <= Date.now())),
            )
            .sort((a, b) => (a.next || 0) - (b.next || 0));
          return { code, due, batch: pageBatch(due) };
        })
        .filter((x) => x.due.length);
      // Round robin, with at most two simultaneous teams and one browser per team.
      async function worker() {
        while (queues.length) {
          const q = queues.shift();
          const w = q.due.shift();
          try {
            await run(q.code, w.id, false, q.batch);
          } catch {
            heartbeat.failed = Date.now();
            console.warn("单项监控跳过，本轮继续");
          }
          if (q.due.length) queues.push(q);
        }
      }
      await Promise.all([worker(), worker()]);
      heartbeat.finished = Date.now();
    } catch {
      heartbeat.failed = Date.now();
      console.warn("监控调度中断，下一轮重试");
    } finally {
      polling = false;
    }
  }
  run.tick = tick;
  setInterval(
    () => tick().catch(() => console.warn("价格轮询暂时中断，下轮继续")),
    60000,
  ).unref();
  if (db?.prepare) setTimeout(() => void tick(), 5000).unref();
  return run;
}
