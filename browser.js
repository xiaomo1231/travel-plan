import { serviceError } from "./availability.js";
import {
  searchTarget,
  searchPage,
  candidates,
  visibleLinks,
} from "./discovery.js";
import { dianpingPage, readDianping, dianpingGuide } from "./dianping.js";
import { virtual, createDisplay, authorizeWindow } from "./display.js";
import { createServer } from "node:http";
import { connect } from "node:net";
import { lookup } from "node:dns/promises";
import { randomUUID } from "node:crypto";
import ipaddr from "ipaddr.js";
import { chromium } from "playwright-core";
import { profile, platforms, platformFor } from "./profiles.js";
import {
  activePlayer,
  readDocument,
  readClip,
  offersFrom,
  guideFrom,
} from "./reader.js";

export function isListing(link) {
  const u = new URL(link);
  const route = decodeURIComponent(u.pathname + u.hash);
  if (
    /passport|login|card|invoice|order|payment|account|profile|usercenter|checkout\/|wallet|member|favorite|messag|refund|cancel|个人|订单/i.test(
      route,
    )
  )
    return false;
  if (
    [...u.searchParams.keys()].some((k) =>
      /password|token|session|auth|orderid|payment|phone/i.test(k),
    )
  )
    return false;
  return (
    ["shop", "short"].includes(dianpingPage(u)) ||
    /^(?:hotels?|flights?|mhotel|hotels-m)\./i.test(u.hostname) ||
    /hotel|flight|airticket|jiudian|住宿|酒店|机票/i.test(route)
  );
}
// Short links can only be pinned after their first redirect. Never keep
// share tokens or search strings in the retry identity.
export function pageIdentity(target) {
  const u = new URL(target.safe);
  const path = u.pathname.replace(/\/$/, "");
  const { source } = target;
  const last = path.split("/").pop();
  if (source === "B站" && /\/video\//.test(path)) {
    const p = u.searchParams.get("p") || "1";
    return { source, id: last, part: p };
  }
  if (
    (source === "小红书" && u.hostname !== "xhslink.com") ||
    (source === "抖音" && u.hostname !== "v.douyin.com") ||
    source === "抖音直播"
  )
    return { source, id: last };
  if (source === "大众点评") {
    const type = dianpingPage(u);
    if (type && type !== "short") return { source, id: type + "/" + last };
  }
  if (source === "携程" || source === "美团") {
    const byPath =
      source === "携程"
        ? /^\/hotels\/(\d+)\.html$/i.exec(path)
        : /^\/(?:awp\/h5\/)?hotel\/(?:(?:poi|detail)\/)?(\d+)(?:\.html)?$/i.exec(
            path,
          ) ||
          (/^hotels?\./.test(u.hostname) && /^\/(\d+)$/.exec(path));
    const id =
      byPath?.[1] ||
      u.searchParams.get("hotelId") ||
      u.searchParams.get("hotelid");
    if (id && /^\d+$/.test(id)) return { source, id };
  }
  return null;
}
export function samePage(request, landing) {
  if (!request) return true;
  if (!landing || request.part !== landing.part) return false;
  if (request.source !== landing.source)
    return request.source === "抖音" && landing.source === "抖音直播";
  // The platform redirects legacy numeric av IDs to a BV path.
  return (
    request.id === landing.id ||
    (request.source === "B站" &&
      /^av\d+$/i.test(request.id) &&
      /^BV/.test(landing.id))
  );
}

export function sourceLink(raw, kind) {
  const text = String(raw || "")
    .trim()
    .slice(0, 4096);
  const match = text.match(/https?:\/\/[^\s"'<>【】《》，。！？、（）]+/i);
  let u;
  try {
    u = new URL(match?.[0].replace(/[.,;!)]*$/, ""));
  } catch {
    throw Error("请粘贴平台分享链接，可以带分享文案");
  }
  if (
    u.username ||
    u.password ||
    u.port ||
    !["https:", "http:"].includes(u.protocol)
  )
    throw Error("链接格式不支持");
  u.protocol = "https:";
  const h = u.hostname;
  // A shared Douyin feed URL sometimes points at one explicit video via modal_id.
  if (
    kind === "guide" &&
    h === "www.douyin.com" &&
    /^\d{12,24}$/.test(u.searchParams.get("modal_id") || "") &&
    /^\/(?:recommend|jingxuan)?\/?$/.test(u.pathname)
  ) {
    u.pathname = "/video/" + u.searchParams.get("modal_id");
    u.search = "";
    u.hash = "";
  }
  const path = u.pathname;
  const dp = dianpingPage(u);
  if (dp) {
    if (
      u.hash &&
      /order|passport|login|profile|wallet|account|payment/i.test(u.hash)
    )
      throw Error("请分享点评门店或笔记详情");
    // Do not forward invitation IDs or session parameters on shared merchant URLs.
    u.hash = "";
    for (const key of [...u.searchParams.keys()])
      if (!/^(checkin|checkout|adult|rooms)$/i.test(key))
        u.searchParams.delete(key);
  }
  const source =
    dp && (kind === "guide" || (kind === "price" && dp !== "article"))
      ? "大众点评"
      : /^(hk|www)\.trip\.com$/.test(h) &&
          /^\/(hotels|flights)\//.test(path) &&
          isListing(u.href)
        ? "Trip.com"
        : h === "live.douyin.com" && path === "/category/3_10000_2_2751"
          ? "旅行直播"
          : (/^(www\.|m\.)?bilibili\.com$/.test(h) &&
                /^(\/zh-Hans)?\/video\/(BV[\w]+|av\d+)\/?$/i.test(path)) ||
              (h === "b23.tv" && /^\/[\w-]+\/?$/.test(path))
            ? "B站"
            : (/^(www\.|m\.|www\.ies)?(xiaohongshu|rednote)\.com$/.test(h) &&
                  /^\/(explore|discovery\/item|search_result)\/[a-f0-9]{16,32}\/?$/i.test(
                    path,
                  )) ||
                (h === "xhslink.com" && /^\/(?:[a-z]\/)?[\w-]+\/?$/.test(path))
              ? "小红书"
              : (/^(www\.|m\.|www\.ies)?douyin\.com$/.test(h) &&
                    /^\/(share\/)?(video|note)\/\d+\/?$/.test(path)) ||
                  (h === "v.douyin.com" && /^\/[\w-]+\/?$/.test(path))
                ? "抖音"
                : h === "live.douyin.com" && /^\/\d+\/?$/.test(path)
                  ? "抖音直播"
                  : /^(hotels|flights|m|t|hotels-m|m\.hotels|hotel)\.ctrip\.com$/.test(
                        h,
                      )
                    ? "携程"
                    : /^(i|hotel|hotels|m|www|flight|flights|awp|mhotel)\.meituan\.com$/.test(
                          h,
                        )
                      ? "美团"
                      : "";
  const kinds = {
    rooms: ["旅行直播"],
    guide: ["大众点评", "B站", "小红书", "抖音"],
    deal: ["抖音直播", "抖音"],
    price: ["大众点评", "美团", "携程", "Trip.com"],
  };
  if (
    !kinds[kind]?.includes?.(source) ||
    !source ||
    /login|passport|account|order|payment|cashier|profile|usercenter/i.test(
      decodeURIComponent(path),
    )
  )
    throw Error("请使用对应平台的作品、商品、酒店、机票或直播间详情页");
  const safe = new URL(u.origin + u.pathname);
  for (const [key, value] of u.searchParams) {
    if (
      /^(city|currency|cityid|hotelid|checkin|checkout|checkindate|checkoutdate|depdate|adult|adults|room|rooms|date|from|to|keyword|destination|p)$/i.test(
        key,
      ) &&
      value.length <= 90
    )
      safe.searchParams.append(key, value);
  }
  return {
    url: u.href,
    source,
    credit: u.origin + u.pathname,
    safe: safe.href,
  };
}

// Resolve once per HTTPS tunnel. Never let a redirect or a subresource reach the host LAN.
export function publicAddress(ip) {
  try {
    return ipaddr.IPv4.isValid(ip) && ipaddr.parse(ip).range() === "unicast";
  } catch {
    return false;
  }
}
async function tunnel() {
  const server = createServer((_, res) => {
    res.writeHead(403);
    res.end();
  });
  const sockets = new Set();
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
    s.on("error", () => s.destroy());
    s.setTimeout(45000, () => s.destroy());
  });
  server.on("connect", async (req, s, head) => {
    const m = /^([a-z0-9.-]{1,253}):443$/i.exec(req.url);
    if (!m || !m[1].includes(".") || sockets.size > 180) return s.destroy();
    try {
      const { address } = await lookup(m[1], { family: 4 });
      if (!publicAddress(address) || s.destroyed) return s.destroy();
      const remote = connect(443, address, () => {
        s.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) remote.write(head);
        s.pipe(remote).pipe(s);
      });
      remote.on("error", () => s.destroy());
      remote.on("close", () => s.destroy());
      s.on("close", () => remote.destroy());
    } catch {
      s.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  return {
    server: "http://127.0.0.1:" + server.address().port,
    close() {
      server.close();
      for (const s of sockets) s.destroy();
    },
  };
}

const sessions = new Map();
const active = new Set();
export const windowTicket = (code, p) => authorizeWindow(sessions.get(code), p);
export const headed = virtual || process.env.BROWSER_WINDOW === "1";
export const enabled =
  process.env.TRAVEL_BROWSER !== "off" &&
  (!process.env.HOST_KEY || !!process.env.TRAVEL_BROWSER);
export async function closeReader(code, expectedId) {
  const session = sessions.get(code);
  if (!session || (expectedId && session.id !== expectedId)) return;
  sessions.delete(code);
  clearTimeout(session.timer);
  await session.context.close().catch(() => {});
  session.display?.close();
  await session.browser?.close().catch(() => {});
  session.proxy.close();
}
async function open(code, target, kind, visible, account) {
  await closeReader(code);
  if (sessions.size >= 3) throw Error("浏览器正在使用中，请稍后再试");
  const proxy = await tunnel();
  let browser, context, display;
  try {
    const channel = process.env.TRAVEL_BROWSER || "chrome";
    if (virtual && visible) display = await createDisplay();
    const launch = {
      ...(virtual
        ? {
            executablePath:
              process.env.TRAVEL_CHROMIUM_PATH || "/usr/bin/chromium",
            env: {
              PATH: process.env.PATH,
              HOME: process.env.HOME,
              LANG: "C.UTF-8",
              ...display?.env,
            },
          }
        : { channel }),
      headless: !visible,
      chromiumSandbox: true,
      timeout: 15000,
      proxy: { server: proxy.server, bypass: "<-loopback>" },
      args: [
        ...(display
          ? [
              "--window-size=1240,850",
              "--window-position=0,0",
              "--ozone-platform=x11",
              "--disable-session-crashed-bubble",
            ]
          : []),
        "--disable-quic",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      ],
    };
    const options = {
      ...(display ? { viewport: null } : {}),
      locale: "zh-CN",
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
    };
    if (account) {
      context = await chromium.launchPersistentContext(account.ensure(), {
        ...launch,
        ...options,
      });
    } else {
      browser = await chromium.launch(launch);
      context = await browser.newContext(options);
    }
    const page = context.pages()[0] || (await context.newPage());
    const session = {
      context,
      page,
      proxy,
      display,
      browser,
      kind,
      account,
      source: target.source,
      safe: target.safe,
      identity: ["price", "guide", "deal"].includes(kind)
        ? pageIdentity(target)
        : null,
      credit: target.credit,
      expires: Date.now() + (kind === "login" ? 600000 : 300000),
      id: randomUUID(),
    };
    sessions.set(code, session);
    session.timer = setTimeout(
      () => closeReader(code),
      kind === "login" ? 600000 : 300000,
    ).unref();
    context.once("close", () => {
      if (sessions.get(code) === session) sessions.delete(code);
      clearTimeout(session.timer);
      display?.close();
      proxy.close();
      if (browser) void browser.close().catch(() => {});
    });
    page.setDefaultTimeout(8000);
    const response = await page
      .goto(target.url, { waitUntil: "domcontentloaded", timeout: 30000 })
      .catch(() => null);
    if (response)
      session.problem = serviceError(
        response.status(),
        response.headers()["retry-after"],
      );
    else if (!/^https:\/\//.test(page.url()))
      session.problem = {
        issue: "network",
        reason: "页面连接未完成，请检查部署机网络后再读",
      };
    return session;
  } catch {
    proxy.close();
    await context?.close().catch(() => {});
    display?.close();
    await browser?.close().catch(() => {});
    throw Error(
      virtual
        ? "内置浏览器未能启动，请检查容器权限和虚拟显示。"
        : "浏览器启动失败。请在部署机器安装 Chrome，或设置 TRAVEL_BROWSER=msedge 使用 Edge。",
    );
  }
}
export function logins(code) {
  const session = sessions.get(code);
  return platforms.map((s) => ({
    ...profile(code, s.id).status(),
    ...(session?.kind === "login" && session.account.platform.id === s.id
      ? { expires: session.expires }
      : {}),
    open: session?.kind === "login" && session.account?.platform.id === s.id,
  }));
}
export async function loginAction(code, p) {
  if (!enabled && p.op !== "forget") throw Error("请在部署机启用浏览器");
  if (active.has(code)) throw Error("浏览器正在读取，请稍后再试");
  const account = profile(code, p.id);
  const current = sessions.get(code);
  const isOpen =
    current?.kind === "login" && current.account?.platform.id === p.id;
  if (current?.kind === "login" && !isOpen)
    throw Error("请先完成或关闭当前登录窗口");
  active.add(code);
  try {
    switch (p.op) {
      case "start":
        if (!headed) throw Error("请在部署机器设置 BROWSER_WINDOW=1 并重启");
        if (isOpen) throw Error("登录窗口已打开，请在部署机器上完成");
        if (account.status().saved) account.change({ blocked: Date.now() });
        await open(
          code,
          { source: account.platform.name, url: account.platform.home },
          "login",
          true,
          account,
        );
        break;
      case "confirm": {
        if (!isOpen) throw Error("窗口已关闭，请重新打开核对登录状态");
        const page = current.context.pages().at(-1);
        if (!page || page.isClosed()) throw Error("登录窗口已关闭");
        const url = new URL(page.url());
        const allowed = {
          dianping: ["dianping.com"],
          ctrip: ["ctrip.com"],
          meituan: ["meituan.com"],
          douyin: ["douyin.com"],
          red: ["rednote.com", "xiaohongshu.com"],
          bili: ["bilibili.com"],
        };
        if (
          url.protocol !== "https:" ||
          !allowed[p.id].some(
            (d) => url.hostname === d || url.hostname.endsWith("." + d),
          ) ||
          /passport|captcha|\/login|\/verify/.test(url.hostname + url.pathname)
        )
          throw Error("请先在平台完成登录，回到首页再确认");
        const blocked = await page
          .evaluate(() =>
            /验证码中间页|请完成安全验证|请拖动滑块|验证码登录|扫码登录后|验证后继续|扫码登录|安全校验|whaleguard/.test(
              document.title + " " + document.body.innerText.slice(0, 4000),
            ),
          )
          .catch(() => true);
        if (blocked)
          throw Error("当前页面仍在登录或验证，请先回到已登录的首页");
        if (sessions.get(code) !== current || Date.now() >= current.expires)
          throw Error("登录窗口已过期");
        await closeReader(code, current.id);
        account.change({
          saved: true,
          at: Date.now(),
          background: !!p.background,
          blocked: 0,
          lastRead: 0,
        });
        break;
      }
      case "cancel":
        if (!isOpen) throw Error("窗口已关闭");
        await closeReader(code);
        if (!account.status().saved) await account.forget();
        break;
      case "background":
        if (!account.status().saved) throw Error("尚未确认登录");
        account.change({ background: !!p.background });
        break;
      case "forget":
        if (current?.account?.platform.id === p.id) await closeReader(code);
        await account.forget();
        break;
      default:
        throw Error("不支持的操作");
    }
    return logins(code);
  } finally {
    active.delete(code);
  }
}
// Keep a bounded listening budget. Do not silently replace a missing segment
// with audio from another point or another work.
export function narrationWindows(duration) {
  if (!Number.isFinite(duration) || duration < 1) return [];
  const length = Math.min(Math.floor(duration), 180);
  const n = Math.ceil(length / 60);
  return Array.from({ length: n }, (_, i) => {
    const start = Math.floor((length * i) / n);
    return { start, seconds: Math.floor((length * (i + 1)) / n) - start };
  });
}
// Two matching readings of a visible rate guard against stale placeholder
// amounts during hydration. Never join fields across snapshots.
export async function stableRates(first, readAgain) {
  if (first.reason || !first.cards?.length) return first;
  let prev = first;
  for (let i = 0; i < 3; i++) {
    const curr = await readAgain();
    if (!curr) return { reason: "报价页正在跳转，请确认页面后再读" };
    if (curr.reason) return curr;
    if (prev.title === curr.title) {
      const keys = new Set((prev.cards || []).map((c) => JSON.stringify(c)));
      const cards = (curr.cards || []).filter((c) =>
        keys.has(JSON.stringify(c)),
      );
      if (cards.length && (cards.length === curr.cards.length || i === 2))
        return { ...curr, cards };
    }
    prev = curr;
  }
  return { reason: "页面报价仍在变化，请等日期、人数和价格稳定后重读" };
}
// Some sites serve their busy screen as HTTP 200, including stale cards
// underneath a modal. Report only status and delay, never the page text.
export function visibleBarrier() {
  const top = (document.body?.innerText || "").trim();
  const blocks = [
    document.title,
    ...(top.length < 480 ? [top] : []),
    ...Array.from(
      document.querySelectorAll(
        "dialog[open],[role=alert],[role=dialog],.error-page,.error-message,[data-testid=error-message]",
      ),
    )
      .filter(
        (el) =>
          el.getClientRects().length &&
          getComputedStyle(el).visibility !== "hidden" &&
          (!el.checkVisibility ||
            el.checkVisibility({ opacityProperty: true })),
      )
      .slice(0, 12)
      .map((el) => el.innerText?.slice(0, 500)),
  ].filter(Boolean);
  const match = blocks.find((s) =>
    /(?:请求|访问|操作|查询)(?:过于|太|过)?频繁|请求次数已达上限|too many requests|rate limit exceeded/i.test(
      s,
    ),
  );
  if (!match) return null;
  if (
    /验证|验证码|滑块|请先登录|重新登录|captcha|verify/i.test(blocks.join(" "))
  )
    return { login: true };
  const wait = match.match(
    /(\d{1,5})\s*(秒钟?|分钟|小时|seconds?|minutes?|hours?)\s*(?:后|再|重试|$|[.。])/i,
  );
  return {
    seconds: wait
      ? Number(wait[1]) *
        (/小时|hour/i.test(wait[2])
          ? 3600
          : /分钟|minute/i.test(wait[2])
            ? 60
            : 1)
      : 0,
  };
}
export async function browse(code, p, scheduled = false) {
  const visible =
    headed && !scheduled && (!virtual || !!p.interactive || !!p.retry);
  if (!enabled) throw Error("请服务器管理员配置 TRAVEL_BROWSER=chrome 后重启");
  if (scheduled && (sessions.has(code) || active.has(code) || active.size >= 3))
    return { busy: true };
  if (sessions.get(code)?.kind === "login") throw Error("请先确认或取消登录");
  if (active.has(code) || active.size >= 3)
    throw Error("上一页还在读取中，请稍后再试");
  let player;
  const kind = p.kind;
  active.add(code);
  try {
    let session = sessions.get(code);
    if (!p.retry) {
      const target =
        kind === "discover"
          ? searchTarget(p)
          : sourceLink(
              kind === "rooms"
                ? "https://live.douyin.com/category/3_10000_2_2751"
                : p.link,
              kind,
            );
      if (target.manual && !visible)
        throw Error(
          "这家平台需要在专用窗口选择城市和搜索条件。请开启浏览窗口，或改用联网找链接。",
        );
      const site = platformFor(target.source);
      const account = site && profile(code, site.id);
      const policy = account?.status();
      const use = policy?.saved && (!scheduled || policy.background);
      if (use && kind === "price" && !isListing(target.url))
        throw Error("使用已保存登录时，请粘贴酒店、机票搜索或详情页。");
      if (scheduled && use && policy.blocked)
        return { reason: "需要重新登录或验证", loginRequired: true };
      session = await open(code, target, kind, visible, use ? account : null);
      if (kind === "discover")
        session.search = { ...target, remember: p.keepNote === true };
    }
    if (
      !session ||
      session.kind !== kind ||
      (p.retry && session.id !== p.retry)
    )
      throw Error("浏览窗口已过期，请重新打开链接");
    const page = session.context.pages().at(-1);
    if (!page || page.isClosed()) throw Error("浏览窗口已关闭，请重新打开链接");
    if (!p.retry && session.problem)
      return {
        ...session.problem,
        retryAfterMs: session.problem.retry,
        source: session.source,
        platformId: platformFor(session.source)?.id,
        personal: !!session.account,
        kind,
        at: Date.now(),
        retry: visible ? session.id : undefined,
        windowExpires: session.display ? session.expires : undefined,
      };
    await page.waitForTimeout(p.retry ? 500 : 5500);
    if (!p.retry && kind === "price" && session.source === "携程") {
      // The date strip often renders several seconds before the actual offers.
      await page
        .waitForFunction(
          () =>
            !["hotels.ctrip.com", "flights.ctrip.com"].includes(
              location.hostname,
            ) ||
            /安全验证|验证码登录|请拖动滑块|人机验证|验证后继续|暂无航班|已售罄/.test(
              document.body.innerText.slice(0, 4000),
            ) ||
            [
              ...document.querySelectorAll(
                '.flight-box .flight-operate .price,[class*="saleRoomItemBox-priceBox-displayPrice__"]',
              ),
            ].some(
              (el) => el.getClientRects().length && /[¥￥]/.test(el.innerText),
            ),
          undefined,
          { timeout: 9500, polling: 400 },
        )
        .catch(() => {});
    }
    const out = {
      source: session.source,
      platformId: platformFor(session.source)?.id,
      personal: !!session.account,
      credit: session.credit,
      productLink: session.safe,
      retry: visible ? session.id : undefined,
      windowExpires: session.display ? session.expires : undefined,
      at: Date.now(),
      kind,
    };
    const fail = (reason) => {
      const loginRequired =
        /登录或验证|登录或安全验证|重新登录|需要.*验证/.test(reason);
      if (loginRequired && session.account) {
        session.awaitingVerification = true;
        session.account.change({ blocked: Date.now() });
      }
      const issue = loginRequired
        ? null
        : /还在加载|页面正在跳转|连接未完成/.test(reason)
          ? "network"
          : null;
      return { ...out, reason, loginRequired, ...(issue ? { issue } : {}) };
    };
    const readBarrier = async () => {
      const barrier = await page.evaluate(visibleBarrier).catch(() => null);
      if (barrier?.login) return fail("平台要求登录或验证");
      if (barrier) {
        const problem = serviceError(429, String(barrier.seconds));
        return {
          ...out,
          reason: problem.reason,
          issue: problem.issue,
          retryAfterMs: problem.retry,
        };
      }
    };
    const firstBarrier = await readBarrier();
    if (firstBarrier) return firstBarrier;
    function success(result) {
      if (session.account)
        session.account.change({
          lastRead: Date.now(),
          // Only a user-driven retry that recovered the challenged page can clear it.
          ...(visible && p.retry && session.awaitingVerification
            ? { blocked: 0 }
            : {}),
        });
      session.awaitingVerification = false;
      return result;
    }
    if (kind === "discover") {
      const meta = session.search;
      const remember = meta.remember ? p.onNote : undefined;
      Object.assign(out, { mode: meta.mode, query: meta.query });
      const here = page.url();
      const denied = () => fail("平台要求登录或验证");
      if (
        /login|passport|verify|captcha/i.test(new URL(here).pathname) ||
        /^(passport|login|verify)\./i.test(new URL(here).hostname)
      )
        return denied();
      const guide = meta.mode === "攻略";
      const tip =
        "请在窗口中搜索「" +
        meta.query +
        "」，打开" +
        (guide ? "作品或门店" : "酒店") +
        "详情或列表，再重新读取当前页。";
      if (!searchPage(meta, here)) {
        if (p.retry && !meta.series) {
          const items = candidates(
            [{ url: here, title: await page.title() }],
            meta.mode,
            meta.source,
            sourceLink,
            remember,
          );
          if (items.length && here === page.url())
            return success({ ...out, items });
        }
        return fail(visible ? tip : "未到达搜索页，请用平台分享链接导入。");
      }
      if (meta.manual && !p.retry) return fail(tip);
      // Wait for actual detail links, not just the search page shell.
      let items = [];
      for (let n = 0; n < 4; n++) {
        if (n) await page.waitForTimeout(900);
        if (page.url() !== here)
          return fail("页面已跳转，请确认当前页面再读。");
        const snapshot = await page
          .evaluate(visibleLinks, {
            series: meta.series,
            mode: meta.mode,
            source: meta.source,
          })
          .catch(() => null);
        if (page.url() !== here)
          return fail("页面已跳转，请确认当前页面再读。");
        if (snapshot?.needsLogin) return denied();
        if (!snapshot) continue;
        items = candidates(
          snapshot.rows,
          meta.mode,
          meta.source,
          sourceLink,
          remember,
        );
        if (items.length) break;
      }
      if (!items.length && meta.series)
        return fail("没有读到当前作品的公开分集链接。可直接导入单集分享链接。");
      if (!items.length)
        return fail(
          visible
            ? tip
            : "未找到可见的详情链接，可换关键词或直接粘贴平台分享链接。",
        );
      return success({ ...out, items });
    }
    let target;
    try {
      target = sourceLink(page.url(), kind);
    } catch {
      return fail(
        /login|passport|verify|captcha/i.test(page.url())
          ? "平台要求登录或验证"
          : "未到达作品或报价详情页，可能需要登录、打开客户端或检查网络",
      );
    }
    if (
      target.source !== session.source &&
      !(kind === "deal" && target.source === "抖音直播")
    )
      return fail("页面跳到了其他平台，停止读取");
    const landing = pageIdentity(target);
    if (!samePage(session.identity, landing))
      return fail(
        "页面已切换，当前酒店、作品、分集或直播间与原链接不一致。请回到原详情页再读。",
      );
    session.identity = landing;
    if (session.account && kind === "price" && !isListing(target.url))
      return fail("请回到酒店或机票页面再读取");
    if (
      !p.retry &&
      ((kind === "price" && ["美团", "大众点评"].includes(target.source)) ||
        kind === "deal")
    ) {
      await page
        .waitForFunction(
          () =>
            /请完成安全验证|验证码登录|人机验证|请拖动滑块|暂无房型|直播已结束|查找酒店/.test(
              document.body?.innerText?.slice(0, 2600) || "",
            ) ||
            [
              ...document.querySelectorAll(
                '[class*="price" i],[data-testid*="price" i],[class*="amount" i]',
              ),
            ].some(
              (el) =>
                el.getClientRects().length && /[¥￥元]/.test(el.innerText),
            ),
          undefined,
          { timeout: 7500, polling: 500 },
        )
        .catch(() => {});
      if (page.url() !== target.url)
        return fail(
          /login|passport|verify|captcha/i.test(page.url())
            ? "平台要求登录或验证"
            : "页面有跳转，请重新读取最终详情页",
        );
    }
    if (
      kind === "price" &&
      target.source === "美团" &&
      new URL(target.url).pathname === "/awp/h5/hotel/search/search.html" &&
      (await page
        .getByRole("button", { name: "查找酒店", exact: true })
        .first()
        .isVisible()
        .catch(() => false))
    ) {
      return fail(
        visible
          ? "已打开美团酒店搜索。选择目的地和入住日期，点击「查找酒店」。若美团再次要求登录，请在该窗口完成，看到报价后点「重新读取当前页」。"
          : "当前是美团搜索表单。请打开专用窗口选好目的地和日期，或粘贴酒店详情链接。",
      );
    }
    if (kind === "rooms") {
      const rooms = await page.locator("a").evaluateAll((links) =>
        links
          .map((a) => ({
            link: a.href.split("?")[0],
            name: a.innerText
              .replace(/^\s*\d+\s*/, "")
              .trim()
              .slice(0, 80),
          }))
          .filter(
            (v) =>
              /^https:\/\/live\.douyin\.com\/\d+\/?$/.test(v.link) &&
              /酒店|景区|门票|旅游|旅行|文旅|民宿|游玩|度假|团购|优惠|纯玩|天[几一二三四五六七八九0-9]+晚/.test(
                v.name,
              ),
          )
          .slice(0, 30),
      );
      return rooms.length
        ? success({ ...out, rooms })
        : fail("暂无可读旅行直播，试试粘贴具体房间链接");
    }
    if (target.source === "大众点评") {
      const type = dianpingPage(new URL(target.url));
      if (type === "short")
        return fail("点评分享链接尚未到达详情页，请在平台打开后再读");
      const readShop = async () => {
        const shop = await page.evaluate(readDianping, type).catch(() => null);
        if (kind !== "price" || !shop?.title || shop.reason) return shop;
        const rates = await page
          .evaluate(readDocument, { merchant: shop.title })
          .catch(() => null);
        if (!rates || rates.reason) return rates;
        return rates.multiRate || rates.cards?.length
          ? { ...shop, rooms: rates.cards }
          : shop;
      };
      let data = await readShop();
      for (
        let n = 0;
        n < 3 &&
        kind === "price" &&
        !p.retry &&
        data &&
        !data.reason &&
        !data.rooms?.length;
        n++
      ) {
        await page.waitForTimeout(1200);
        if (page.url() !== target.url)
          return fail(
            /login|passport|captcha|verify/i.test(page.url())
              ? "平台要求登录或验证"
              : "点评页面正在跳转，请核对门店和日期",
          );
        data = await readShop();
      }
      if (
        !data ||
        new URL(page.url()).origin + new URL(page.url()).pathname !==
          target.credit
      )
        return fail("点评页面正在跳转，请在详情页加载完成后再读");
      if (data.reason) return fail(data.reason);
      out.title = data.title;
      out.credit = target.credit;
      if (kind === "guide") {
        const result = dianpingGuide(data);
        if (result.reason) return fail(result.reason);
        return success({ ...out, ...result });
      }
      const settled = await stableRates(
        { title: data.title, cards: data.rooms || [] },
        async () => {
          await page.waitForTimeout(750);
          if (page.url() !== target.url) return null;
          const r = await readShop();
          if (!r || page.url() !== target.url) return null;
          return { ...r, cards: r.rooms || [] };
        },
      );
      const delayed = await readBarrier();
      if (delayed) return delayed;
      if (settled.reason) return fail(settled.reason);
      out.title = settled.title;
      const offers = offersFrom("", kind, settled.cards);
      if (!offers.length)
        return fail(
          "没有读到带房型的可订报价。可以先收藏这家店，或展开房型后再读。餐饮人均和团购券不计入房费。",
        );
      return success({ ...out, productLink: target.safe, offers });
    }
    if (
      kind === "guide" &&
      !p.retry &&
      ["小红书", "抖音", "B站"].includes(target.source)
    ) {
      // Wait for hydration without navigating, clicking a consent wall or reading cookies.
      await page
        .waitForFunction(
          () => {
            if (
              /登录后|验证码|滑块|安全验证|访问过于频繁/.test(
                document.body?.innerText?.slice(0, 2600) || "",
              )
            )
              return true;
            const node = document.querySelector(
              '#detail-desc,.video-desc-container,[data-e2e="video-desc"],[data-e2e="detail-video-desc"],.note-content .desc,[data-e2e="aweme-desc"],[data-testid="note-desc"],.video-desc .desc-info,.note-detail .note-text',
            );
            const video = document.querySelector("video");
            return video
              ? video.readyState >= 2 && video.videoWidth > 0
              : (node?.innerText?.trim().length || 0) > 8;
          },
          undefined,
          { timeout: 6500, polling: 400 },
        )
        .catch(() => {});
      if (page.url() !== target.url)
        return fail(
          /login|passport|verify|captcha/i.test(page.url())
            ? "平台要求登录或验证"
            : "页面发生跳转，请确认正在查看的作品再重读",
        );
    }
    player =
      kind === "guide"
        ? await page.evaluateHandle(activePlayer).catch(() => null)
        : null;
    if (kind === "guide" && !player) return fail("页面还在加载，请稍后再读");
    let data = await page
      .evaluate(readDocument, player ? { player } : kind)
      .catch(() => null);
    if (
      !p.retry &&
      ((["美团", "携程"].includes(target.source) && kind === "price") ||
        kind === "deal") &&
      data?.cards?.length === 0 &&
      !data.reason
    ) {
      // Hydration can replace the placeholder card after the first visible price.
      // Stay on this exact listing. Do not navigate or submit a second search.
      for (
        let n = 0;
        n < 3 && !data?.reason && data?.cards?.length === 0;
        n++
      ) {
        await page.waitForTimeout(1800);
        if (page.url() !== target.url)
          return fail(
            /login|passport|verify|captcha/i.test(page.url())
              ? "平台要求登录或验证"
              : "页面发生跳转，请核对查询条件后再读",
          );
        data = await page.evaluate(readDocument, kind).catch(() => null);
      }
    }
    if (!data || page.url() !== target.url)
      return fail("页面还在加载或发生了跳转");
    if (data.reason) return fail(data.reason);
    if (
      ((kind === "price" && ["美团", "携程"].includes(target.source)) ||
        kind === "deal") &&
      data.cards?.length
    ) {
      data = await stableRates(data, async () => {
        await page.waitForTimeout(750);
        if (page.url() !== target.url) return null;
        const r = await page.evaluate(readDocument, kind).catch(() => null);
        return page.url() === target.url ? r : null;
      });
      const delayed = await readBarrier();
      if (delayed) return delayed;
      if (data.reason) return fail(data.reason);
    }
    out.credit = target.credit;
    if (kind === "price" || kind === "deal") out.productLink = target.safe;
    out.source = target.source;
    out.title = data.title;
    if (kind === "guide") {
      const result = guideFrom(data);
      if (
        p.audio &&
        Number.isInteger(+p.start) &&
        +p.start >= 0 &&
        +p.start <= 36000 &&
        [15, 45, 90].includes(+p.seconds)
      ) {
        if (scheduled && p.continuous) {
          const slots = narrationWindows(data.duration);
          out.clips = [];
          out.expected = slots.length;
          out.duration = data.duration;
          for (const interval of slots) {
            if (page.url() !== target.url)
              return fail("作品已切换，停止读取讲解");
            if (
              p.cancelled?.() ||
              Date.now() + interval.seconds * 1000 + 10000 > session.expires
            )
              break;
            const clip = await page
              .evaluate(readClip, { ...interval, player })
              .catch(() => null);
            if (!clip) break;
            out.clips.push(clip);
          }
        } else if (p.spread && data.duration >= 45) {
          out.clips = [];
          for (const start of [
            0,
            Math.floor((data.duration - 15) / 2),
            data.duration - 15,
          ]) {
            const clip = await page
              .evaluate(readClip, { start, seconds: 15, player })
              .catch(() => null);
            if (page.url() !== target.url)
              return fail("播放期间页面已切换，请重新打开原作品");
            if (clip) out.clips.push(clip);
          }
          out.expected = 3;
        } else
          out.clip = await page
            .evaluate(readClip, {
              player,
              start: p.spread ? 0 : +p.start,
              seconds: p.spread ? 45 : +p.seconds,
            })
            .catch(() => null);
      }
      if (page.url() !== target.url)
        return fail("播放期间页面已切换，请重新打开原作品");
      if (
        !result.text &&
        !data.frames.length &&
        !out.clip?.data &&
        !out.clips?.length
      )
        return fail("没有读到正文、字幕或可用画面，可能仅在客户端展示");
      if (target.source === "B站") {
        const part = new URL(target.safe).searchParams.get("p");
        if (/^[1-9]\d{0,3}$/.test(part)) out.credit += "?p=" + part;
      }
      return success({ ...out, ...result, frames: data.frames });
    }
    let offers = offersFrom(data.body, kind, data.cards);
    // Plain body text has no safe rate boundary. Keep only a private
    // clue and never qualify it as a structured offer or unit estimate.
    if (kind === "price" && !data.cards)
      offers = offers
        .filter(
          (o) => !/订单|支付|手机号|乘机人|身份证|1[3-9]\d{9}/.test(o.snippet),
        )
        .map((o) => ({
          ...o,
          unstructured: true,
          label: "页面文字 · 待查房型或航班",
        }));
    if (!offers.length)
      return fail(
        kind === "deal"
          ? "未发现带金额的公开商品卡，直播间可能未挂券、已结束或仅在客户端可见"
          : "未发现可识别的房型或航班报价。请核对日期、人数并展开报价",
      );
    return success({ ...out, offers });
  } finally {
    await player?.dispose().catch(() => {});
    if (!visible) await closeReader(code);
    active.delete(code);
  }
}
// Only read the visible result table for the exact train and requested stations.
// Never follow a booking link, inspect a private API or reuse a personal account.
export async function railTable(page, w) {
  const site = "https://kyfw.12306.cn";
  const checkPage = async () => {
    if (
      new URL(page.url()).origin !== site ||
      (await page
        .getByText(/请完成.*验证|访问受限|请进行.*核验|滑动验证|请先登录/)
        .first()
        .isVisible())
    )
      throw Error("rail-block");
  };
  await checkPage();
  for (const [id, station] of [
    ["from", w.from],
    ["to", w.to],
  ]) {
    const input = page.locator("#" + id + "StationText");
    await input.click();
    await input.fill("");
    await input.pressSequentially(station, { delay: 90 });
    const choice = page
      .locator(
        "#panel_cities:visible, #panel_cities2:visible, .citybox:visible",
      )
      .getByText(station, { exact: true })
      .first();
    await choice.click({ timeout: 3500 });
  }
  const date = page.locator("#train_date");
  if ((await date.inputValue()) !== w.date) {
    if (await date.isEditable()) {
      await date.fill(w.date);
      await date.press("Tab");
    } else {
      await date.click();
      const day = page
        .locator(
          '[data-date="' +
            w.date +
            '"]:visible, [title="' +
            w.date +
            '"]:visible, [date="' +
            w.date +
            '"]:visible',
        )
        .first();
      await day.click({ timeout: 3000 });
    }
  }
  async function verify() {
    await checkPage();
    for (const [selector, expected] of [
      ["#train_date", w.date],
      ["#fromStationText", w.from],
      ["#toStationText", w.to],
    ]) {
      if ((await page.locator(selector).inputValue()).trim() !== expected)
        throw Error("rail-context");
    }
  }
  await verify();
  const body = page.locator("#queryLeftTable");
  if (await body.locator("tr:visible").count()) throw Error("rail-context");
  await page.locator("#query_ticket").click();
  await body
    .locator("tr:visible .number:visible")
    .first()
    .waitFor({ timeout: 9000 })
    .catch(() => {});
  await verify();
  const rows = await body.locator("tr:visible").evaluateAll((nodes) =>
    nodes.map((tr) => {
      const values = (selector) =>
        [...tr.querySelectorAll(selector)]
          .filter((x) => x.getClientRects().length)
          .map((x) => x.innerText.trim());
      return {
        train: values(".number")[0],
        stations: values(".cdz strong"),
        times: values(".cds strong"),
        seats: Object.fromEntries(
          ["ZE", "ZY", "SWZ", "YZ", "YW", "RW", "WZ"].map((k) => [
            k,
            values('[id^="' + k + '_"]')[0],
          ]),
        ),
      };
    }),
  );
  await verify();
  return rows;
}
export async function readRail(code, w) {
  if (!enabled) throw Error("rail-disabled");
  if (
    sessions.has(code) ||
    active.has(code) ||
    active.size >= 3 ||
    sessions.size >= 3
  )
    return { busy: true };
  active.add(code);
  let session;
  try {
    session = await open(
      code,
      { source: "铁路12306", url: "https://kyfw.12306.cn/otn/leftTicket/init" },
      "rail",
      false,
    );
    if (session.problem) throw Error("rail-block");
    try {
      return await railTable(session.page, w);
    } catch (e) {
      if (
        e.message === "rail-block" ||
        (await session.page
          .getByText(/滑动验证|访问受限|请先登录|完成验证/)
          .first()
          .isVisible()
          .catch(() => false))
      )
        throw Error("rail-block");
      throw Error("rail-context");
    }
  } finally {
    if (session) await closeReader(code, session.id);
    active.delete(code);
  }
}
