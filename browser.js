import { createServer } from "node:http";
import { connect } from "node:net";
import { lookup } from "node:dns/promises";
import { randomUUID } from "node:crypto";
import ipaddr from "ipaddr.js";
import { chromium } from "playwright-core";
import { readDocument, readClip, offersFrom, guideFrom } from "./reader.js";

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
  const path = u.pathname;
  const source =
    h === "live.douyin.com" && path === "/category/3_10000_2_2751"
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
                : /^(i|hotel|hotels|m|www|flight|awp|mhotel)\.meituan\.com$/.test(
                      h,
                    )
                  ? "美团"
                  : "";
  const kinds = {
    rooms: ["旅行直播"],
    guide: ["B站", "小红书", "抖音"],
    deal: ["抖音直播", "抖音"],
    price: ["美团", "携程"],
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
      /^(city|cityid|hotelid|checkin|checkout|checkindate|checkoutdate|depdate|adult|adults|room|rooms|date|from|to|keyword|destination|p)$/i.test(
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
export const headed = process.env.BROWSER_WINDOW === "1";
export const enabled =
  process.env.TRAVEL_BROWSER !== "off" &&
  (!process.env.HOST_KEY || !!process.env.TRAVEL_BROWSER);
export async function closeReader(code) {
  const session = sessions.get(code);
  if (!session) return;
  sessions.delete(code);
  clearTimeout(session.timer);
  session.proxy.close();
  await session.browser.close().catch(() => {});
}
async function open(code, target, kind, visible) {
  await closeReader(code);
  if (sessions.size >= 3) throw Error("浏览器正在使用中，请稍后再试");
  const proxy = await tunnel();
  let browser;
  try {
    const channel = process.env.TRAVEL_BROWSER || "chrome";
    browser = await chromium.launch({
      channel,
      headless: !visible,
      chromiumSandbox: true,
      timeout: 15000,
      proxy: { server: proxy.server, bypass: "<-loopback>" },
      args: [
        "--disable-quic",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      ],
    });
    const context = await browser.newContext({
      locale: "zh-CN",
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
    });
    const page = await context.newPage();
    const session = {
      context,
      page,
      proxy,
      browser,
      kind,
      source: target.source,
      safe: target.safe,
      credit: target.credit,
      id: randomUUID(),
    };
    sessions.set(code, session);
    session.timer = setTimeout(() => closeReader(code), 300000).unref();
    browser.on("disconnected", () => {
      if (sessions.get(code) === session) void closeReader(code);
    });
    page.setDefaultTimeout(8000);
    await page
      .goto(target.url, { waitUntil: "domcontentloaded", timeout: 30000 })
      .catch(() => {});
    return session;
  } catch {
    proxy.close();
    await browser?.close().catch(() => {});
    throw Error(
      "浏览器启动失败。请在部署机器安装 Chrome，或设置 TRAVEL_BROWSER=msedge 使用 Edge。",
    );
  }
}
export async function browse(code, p, scheduled = false) {
  const visible = headed && !scheduled;
  if (!enabled) throw Error("请服务器管理员配置 TRAVEL_BROWSER=chrome 后重启");
  if (active.has(code) || active.size >= 3)
    throw Error("上一页还在读取中，请稍后再试");
  const kind = p.kind;
  active.add(code);
  try {
    const session = p.retry
      ? sessions.get(code)
      : await open(
          code,
          sourceLink(
            kind === "rooms"
              ? "https://live.douyin.com/category/3_10000_2_2751"
              : p.link,
            kind,
          ),
          kind,
          visible,
        );
    if (
      !session ||
      session.kind !== kind ||
      (p.retry && session.id !== p.retry)
    )
      throw Error("浏览窗口已过期，请重新打开链接");
    const page = session.context.pages().at(-1);
    if (!page || page.isClosed()) throw Error("浏览窗口已关闭，请重新打开链接");
    await page.waitForTimeout(p.retry ? 500 : 5500);
    const out = {
      source: session.source,
      credit: session.credit,
      productLink: session.safe,
      retry: visible ? session.id : undefined,
      at: Date.now(),
      kind,
    };
    const fail = (reason) => ({ ...out, reason });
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
        ? { ...out, rooms }
        : fail("暂无可读旅行直播，试试粘贴具体房间链接");
    }
    const data = await page.evaluate(readDocument, kind).catch(() => null);
    if (!data) return fail("页面还在加载或发生了跳转");
    if (data.reason) return fail(data.reason);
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
        out.clip = await page
          .evaluate(readClip, { start: +p.start, seconds: +p.seconds })
          .catch(() => null);
      }
      if (!result.text && !data.frames.length && !out.clip?.data)
        return fail("没有读到正文、字幕或可用画面，可能仅在客户端展示");
      return { ...out, ...result, frames: data.frames };
    }
    const offers = offersFrom(data.body, kind);
    if (!offers.length)
      return fail(
        kind === "deal"
          ? "未发现带金额的公开商品卡，直播间可能未挂券、已结束或仅在客户端可见"
          : "未发现带人民币金额的房型或航班。请选日期并展开报价",
      );
    return { ...out, offers };
  } finally {
    active.delete(code);
    if (!visible) await closeReader(code);
  }
}
