// Only public search pages and links rendered in them. No arbitrary target,
// signed URL, page HTML, account name or price snippet goes to the shared trip.
const sites = {
  携程: {
    domain: "ctrip.com",
    start: "https://hotels.ctrip.com/hotels/",
    mode: "酒店",
  },
  美团: {
    domain: "meituan.com",
    start: "https://i.meituan.com/awp/h5/hotel/search/search.html",
    mode: "酒店",
  },
  大众点评: { domain: "dianping.com", start: "https://www.dianping.com/" },
  小红书: {
    domain: "xiaohongshu.com",
    start: "https://www.xiaohongshu.com/search_result",
    mode: "攻略",
  },
  抖音: {
    domain: "douyin.com",
    start: "https://www.douyin.com/search/",
    mode: "攻略",
  },
  B站: {
    domain: "bilibili.com",
    start: "https://search.bilibili.com/all",
    mode: "攻略",
  },
};
function input(mode, source, query) {
  const site = Object.hasOwn(sites, source) && sites[source];
  if (
    !site ||
    !["酒店", "攻略"].includes(mode) ||
    (site.mode && site.mode !== mode)
  )
    throw Error("请重新选择平台和用途");
  query = String(query || "").trim();
  if (query.length < 2 || query.length > 100 || /https?:|[\r\n]/i.test(query))
    throw Error("请填写 2 至 100 个字的地名和关键词，分享链接请直接导入");
  return { mode, source, query, domain: site.domain, start: site.start };
}
// List URLs may contain the sender's tracking and sign-in parameters. Rebuild
// an allowlisted public list, never navigate the pasted URL verbatim.
export function listTarget(mode, raw, query) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw Error("请粘贴完整的公开列表链接");
  }
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    u.href.length > 4096 ||
    /%2f|%5c|%25|order|account|passport|profile|wallet|member|usercenter|payment|refund/i.test(
      u.pathname,
    )
  )
    throw Error("请使用公开的 HTTPS 搜索结果页");
  let source;
  const series =
    mode === "攻略" &&
    /^(www\.)?bilibili\.com$/.test(u.hostname) &&
    /^\/(?:zh-Hans\/)?video\/(BV[0-9a-z]+|av\d+)\/?$/i.exec(u.pathname)?.[1];
  if (series) source = "B站";
  else
    source = Object.keys(sites).find((source) =>
      searchPage({ source }, u.href),
    );
  if (!source) throw Error("暂不支持这个列表，请改用平台搜索或粘贴详情链接");
  const path = decodeURIComponent(u.pathname);
  if (
    (source === "美团" &&
      !/^\/(?:(?:awp\/h5\/)?hotel\/)?(?:search|list|hotellist)(?:\/(?:search|list|hotellist))?(?:\.html)?\/?$/i.test(
        path,
      )) ||
    (source === "大众点评" &&
      !/^\/(?:(?:search|shoplist)\/(?:keyword\/)?\d{1,8}(?:\/[\p{L}\p{N}_· -]{1,72}){0,3}|hotel\/list(?:\/\d{1,8})?)\/?$/iu.test(
        path,
      )) ||
    (source === "抖音" &&
      !/^\/search\/[\p{L}\p{N}（）()· -]{1,76}\/?$/u.test(path))
  )
    throw Error("请使用公开搜索页，或改用关键词搜索");
  const meta = input(mode, source, query),
    url = new URL(u.origin + u.pathname);
  for (const [name, value] of u.searchParams) {
    if (series || url.searchParams.has(name) || value.length > 90) continue;
    if (
      (/^(city|cityId|destinationId|page|pageIndex|adult|adults|room|rooms)$/i.test(
        name,
      ) &&
        /^\d{1,8}$/.test(value)) ||
      (/^(checkin|checkout|checkindate|checkoutdate)$/i.test(name) &&
        /^20\d\d-?\d\d-?\d\d$/.test(value)) ||
      (/^(keyword|query|cityName|destination)$/i.test(name) &&
        /^[\p{L}\p{N}·（）() -]{1,70}$/u.test(value) &&
        !/\d{7}/.test(value))
    )
      url.searchParams.set(name, value);
  }
  return {
    ...meta,
    url: url.href,
    credit: meta.start,
    safe: meta.start,
    manual: false,
    series: series || undefined,
  };
}
export function searchTarget(p) {
  if (p.link) return listTarget(p.mode, p.link, p.query);
  const item = input(p.mode, p.site, p.query);
  const u = new URL(item.start);
  const manual = ["携程", "美团", "大众点评"].includes(item.source);
  if (!manual) {
    if (item.source === "抖音") {
      if (/^[.]+$/.test(item.query)) throw Error("请填写目的地关键词");
      u.pathname += encodeURIComponent(item.query);
    } else u.searchParams.set("keyword", item.query);
  }
  return { ...item, manual, url: u.href, safe: item.start, credit: item.start };
}
export function searchPage(target, raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    return false;
  const h = u.hostname,
    path = u.pathname;
  if (target.series)
    return (
      /^(www\.)?bilibili\.com$/.test(h) &&
      path.match(/^\/(?:zh-Hans\/)?video\/(BV[0-9a-z]+|av\d+)\/?$/i)?.[1] ===
        target.series
    );
  switch (target.source) {
    case "B站":
      return h === "search.bilibili.com" && /^\/(all|video)\/?$/.test(path);
    case "小红书":
      return h === "www.xiaohongshu.com" && /^\/search_result\/?$/.test(path);
    case "抖音":
      return h === "www.douyin.com" && /^\/search\/[^/]+\/?$/.test(path);
    case "大众点评":
      return (
        /^(www|m)\.dianping\.com$/.test(h) &&
        /^\/(?:search\/|shoplist\/|hotel\/list)/i.test(path)
      );
    case "美团":
      return (
        /^(?:i|hotel|hotels|m|www|mhotel)\.meituan\.com$/.test(h) &&
        /^\/(?:(?:awp\/h5\/)?hotel\/)?(?:search|list|hotellist)(?:[./]|$)/i.test(
          path,
        )
      );
    case "携程":
      return (
        /^(?:hotels|hotels-m|m\.hotels)\.ctrip\.com$/.test(h) &&
        /^\/hotels\/(?:list|[a-z-]+\d+\.html)\/?$/i.test(path)
      );
  }
  return false;
}
function detail(raw, mode, parse) {
  const hotel = mode === "酒店";
  const x = parse(raw, hotel ? "price" : "guide");
  const u = new URL(x.url);
  if (!hotel) {
    const part = u.searchParams.get("p");
    const url = new URL(x.credit);
    if (x.source === "B站" && /^[1-9]\d{0,3}$/.test(part || ""))
      url.searchParams.set("p", part);
    return { source: x.source, link: url.href };
  }
  if (x.source === "携程") {
    const match = u.pathname.match(/^\/hotels\/(\d{1,18})\.html\/?$/i);
    const id =
      match?.[1] ||
      (/^\/hotels\/detail\/?$/i.test(u.pathname) &&
        (u.searchParams.get("hotelid") || u.searchParams.get("hotelId")));
    if (
      /^[1-9]\d{0,17}$/.test(id || "") &&
      /^(?:hotels|hotels-m|m\.hotels)\.ctrip\.com$/.test(u.hostname)
    )
      return {
        source: x.source,
        link: "https://hotels.ctrip.com/hotels/" + id + ".html",
        hotel: id,
      };
  }
  if (
    x.source === "大众点评" &&
    /^\/(shop|hotel|shopshare)\//i.test(u.pathname)
  )
    return { source: x.source, link: x.credit };
  if (x.source === "美团") {
    if (
      /^\/(?:awp\/h5\/)?hotel\/(?:poi\/|detail\/)?\d+\/?(?:\.html)?$/i.test(
        u.pathname,
      ) ||
      (/^hotels?\./.test(u.hostname) && /^\/\d+\/?$/.test(u.pathname))
    )
      return { source: x.source, link: x.credit };
    const id = u.searchParams.get("hotelId") || u.searchParams.get("hotelid");
    if (
      /^\/(?:awp\/h5\/)?hotel\/(?:detail|poi)(?:\/(?:detail|poi))?(?:\.html|\/)?$/i.test(
        u.pathname,
      ) &&
      /^\d{1,18}$/.test(id || "")
    ) {
      const url = new URL(x.credit);
      url.searchParams.set(
        u.searchParams.has("hotelId") ? "hotelId" : "hotelid",
        id,
      );
      return { source: x.source, link: url.href };
    }
  }
}
export function candidates(rows, mode, source, parse, remember) {
  const list = new Map();
  for (const row of rows.slice(0, 250)) {
    try {
      const item = detail(row.url, mode, parse);
      if (!item || item.source !== source || list.has(item.link)) continue;
      const title = String(row.title || "")
        .replace(/https?:\/\/\S+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 100);
      if (!title) continue;
      if (remember && source === "小红书")
        item.noteKey = remember({ ...item, url: row.url });
      list.set(item.link, {
        ...item,
        title,
        promo: /推广|广告|带货|合作|团购|返现|优惠券|佣金/.test(title),
      });
      if (list.size >= 15) break;
    } catch {
      /* Ignore malformed or private routes. */
    }
  }
  return [...list.values()];
}
export async function discovery(p, search, parse) {
  if (!Array.isArray(p.sites) || !p.sites.length || p.sites.length > 3)
    throw Error("每次请选择 1 到 3 个平台");
  const inputs = [...new Set(p.sites)].map((s) => input(p.mode, s, p.query));
  const groups = await Promise.all(
    inputs.map(async (x) => {
      try {
        const raw = await search(x.query + " " + x.mode + " " + x.source, [
          x.domain,
        ]);
        const items = candidates(raw, x.mode, x.source, parse);
        return { source: x.source, items };
      } catch {
        return { source: x.source, items: [], failed: true };
      }
    }),
  );
  return { groups, query: inputs[0].query, mode: p.mode };
}
// Runs in a tab. Only look at visible links. Filter again on the server.
export function visibleLinks(options = {}) {
  const needsLogin =
    /请先登录|请完成安全验证|访问过于频繁|登录后查看|请拖动滑块|登录后可查看|人机验证|完成验证后/.test(
      document.body?.innerText?.slice(0, 3500) || "",
    );
  if (needsLogin) return { needsLogin };
  const rows = [];
  const visible = (a) =>
    !!a.getClientRects().length &&
    (!a.checkVisibility ||
      a.checkVisibility({ opacityProperty: true, visibilityProperty: true })) &&
    getComputedStyle(a).visibility === "visible" &&
    !a.closest(
      "aside,[hidden],[aria-hidden=true],[class*='comment' i],[class*='recommend' i],header,footer",
    );
  for (const a of document.querySelectorAll("a[href]")) {
    if (!visible(a) || a.href.length > 4096) continue;
    if (options.series) {
      const u = new URL(a.href);
      if (
        u.protocol !== "https:" ||
        u.username ||
        u.password ||
        u.port ||
        !/^(www\.)?bilibili\.com$/.test(u.hostname) ||
        u.pathname.match(
          /^\/(?:zh-Hans\/)?video\/(BV[0-9a-z]+|av\d+)\/?$/i,
        )?.[1] !== options.series ||
        !/^[1-9]\d{0,3}$/.test(u.searchParams.get("p") || "")
      )
        continue;
    }
    const title = (
      a.getAttribute("title") ||
      a.innerText ||
      a.querySelector("img")?.alt ||
      a.getAttribute("aria-label") ||
      ""
    ).trim();
    if (title) rows.push({ url: a.href, title: title.slice(0, 150) });
    if (rows.length >= 250) break;
  }
  // Some mobile search cards are buttons, not anchors. Only consider
  // explicit public product IDs attached to visible, named result cards.
  if (!options.series && rows.length < 250) {
    const ids = {
      携程: ["data-hotel-id", "data-hotelid"],
      美团: ["data-hotel-id", "data-hotelid", "data-poi-id"],
      大众点评: ["data-shop-id", "data-shopid"],
      抖音: ["data-aweme-id", "data-video-id"],
      小红书: ["data-note-id", "data-noteid"],
      B站: ["data-bvid"],
    }[options.source];
    if (ids)
      for (const card of document.querySelectorAll(
        ids.map((x) => "[" + x + "]").join(","),
      )) {
        if (
          !visible(card) ||
          card.closest("a[href]") ||
          card.querySelector("a[href]")
        )
          continue;
        const titles = [
          ...card.querySelectorAll(
            "h2,h3,[class*=hotel-name i],[class*=hotelName i],[class*=shop-name i],[data-testid=hotel-name],[data-e2e=video-desc],[class*=video-title],[data-testid=note-title],.note-title",
          ),
        ].filter(visible);
        const title = titles.length === 1 && titles[0].innerText.trim();
        if (
          !title ||
          title.length > 100 ||
          /订单|个人中心|手机号|\d{9}|[\r\n]/.test(title)
        )
          continue;
        const keys = [
          ...new Set(ids.map((x) => card.getAttribute(x)).filter(Boolean)),
        ];
        if (keys.length !== 1) continue;
        const key = keys[0];
        let url;
        if (options.source === "携程" && /^[1-9]\d{0,17}$/.test(key))
          url = "https://hotels.ctrip.com/hotels/" + key + ".html";
        if (
          options.source === "美团" &&
          /^[1-9]\d{0,17}$/.test(key) &&
          options.mode === "酒店"
        )
          url = "https://hotel.meituan.com/" + key + "/";
        if (options.source === "大众点评" && /^[a-zA-Z0-9]{3,48}$/.test(key))
          url = "https://www.dianping.com/shop/" + key;
        if (options.source === "抖音" && /^\d{12,24}$/.test(key))
          url = "https://www.douyin.com/video/" + key;
        if (options.source === "小红书" && /^[a-f0-9]{16,32}$/i.test(key))
          url = "https://www.xiaohongshu.com/explore/" + key;
        if (options.source === "B站" && /^BV[a-zA-Z0-9]{10}$/.test(key))
          url = "https://www.bilibili.com/video/" + key + "/";
        if (url) rows.push({ url, title });
        if (rows.length >= 250) break;
      }
  }
  return { rows };
}
