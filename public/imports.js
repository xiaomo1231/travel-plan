import { finder } from "./discover.js";
import { wavData } from "./video.js";
import { coords } from "./map.js";
// Conservative local fallback for a creator's own bullets and time-coded itineraries.
export function listedStops(text) {
  const items = new Map();
  for (const line of text.split("\n")) {
    const m = line
      .trim()
      .match(
        /^(?:(\d{1,2}:\d\d(?::\d\d)?|\d+s)\s*[-—·]?\s*|(?:\d{1,2}(?:\uFE0F?\u20E3|[.、])|🚩|📍|💁(?:‍♀️)?|🍜|🍲|🏨|▫️?|🔸|•)\s*)([^（(：:｜|，,。！!]+)(.*)$/u,
      );
    if (!m) continue;
    const detail = [
      m[1],
      m[3].replace(/^[(（](.*)[）)]$/, "$1").replace(/^[：:，,]/, ""),
    ]
      .filter(Boolean)
      .join(" · ");
    for (let name of m[2].split(/[/／→]/)) {
      name = name.trim();
      if (
        name.length < 2 ||
        name.length > 24 ||
        (!detail &&
          !/[街路山桥馆店镇院寺公园站场坪洞楼湖湾岛塔村区]$/.test(name)) ||
        /https?|广告|关注|点赞|推荐|转发|收藏|链接|优惠|攻略|讲解|准备|预算|交通方式|出发时间|价格|^第.{1,3}天|[¥￥]/.test(
          name,
        )
      )
        continue;
      if (!items.has(name))
        items.set(name, detail.replace(/[|｜]/g, " ").slice(0, 120));
      if (items.size >= 30) break;
    }
    if (items.size >= 30) break;
  }
  return [...items].map(([name, detail]) => name + "｜" + detail);
}
export function imports(
  {
    get,
    act,
    btn,
    field,
    area,
    grid,
    row,
    cap,
    esc,
    modal,
    join,
    request,
    mutate,
    choice,
    select,
  },
  actions,
) {
  let result, product, resume, resumeTimer;
  function clearResume() {
    clearTimeout(resumeTimer);
    resume = null;
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      document.querySelector("#desktopView")?.replaceChildren();
      const input = document.querySelector("#deskKey");
      if (input) input.value = "";
    }
  });
  const info = (t) =>
    t.virtual
      ? "平台要求登录时，先打开内置浏览器扫码，再重新读取原链接。"
      : !t.browser
        ? "管理员需安装 Chrome，在 .env 设置 TRAVEL_BROWSER=chrome 并重启。"
        : t.window
          ? "先在「平台登录」保存账号。浏览窗口位于部署机，5 分钟内可调整条件再读。"
          : "已保存的平台会沿用专用浏览器。需要新登录时，在部署机开启 BROWSER_WINDOW=1 并重启。";
  const link = (label) =>
    area(
      "link",
      label,
      "",
      'maxlength="4096" placeholder="可直接粘贴整段分享文字"',
    );

  const actionFor = (kind) =>
    kind === "guide"
      ? "video"
      : kind === "deal" || kind === "rooms"
        ? "deals"
        : "webPrice";
  const manualWindow = (t) =>
    t.virtual && isSecureContext
      ? choice("interactive", "保留专用窗口 5 分钟，手动调整后重新读取")
      : "";
  const controls = (r) =>
    (r.windowExpires && isSecureContext
      ? `<details class="remote"><summary>调整页面后重新读取</summary>
    <label>部署时生成的窗口口令<input type="password" autocomplete="off" id="deskKey" maxlength="512"></label>
    <span id="deskTime" data-end="${Number(r.windowExpires)}"></span>
    ${btn("connectDesktop", "查看当前页面", "monitor", "soft", r.platformId || "public")}
    <div id="desktopView"></div><small>可选择日期、房型、航班或播放视频。限制 5 分钟，不要在这里下单。要保存登录请使用「平台登录」。</small></details>`
      : "") +
    row(
      (r.reason && r.platformId && get().t.window && (!r.retry || !r.personal)
        ? btn(
            "loginToResume",
            "登录" + r.source + "后再读",
            "key-round",
            "primary",
            r.platformId,
          )
        : r.loginRequired
          ? btn("accounts", "管理平台登录", "key-round", "soft")
          : "") +
        (r.retry
          ? btn(
              "retryPage",
              "重新读取当前页",
              "refresh-cw",
              r.reason && r.personal ? "primary" : "soft",
            ) + btn("endPage", "关闭浏览窗口", "x")
          : "") +
        (r.kind === "discover"
          ? btn("findAgain", "返回查找", "search", "link")
          : btn(actionFor(r.kind), "换个链接", "link")) +
        btn("accounts", "平台登录", "key-round", "link"),
    );
  const display = (o) =>
    (!o.currency || o.currency === "CNY" ? "¥" : esc(o.currency) + " ") +
    o.price;
  function quoteFields(t, deal, amount, detail = "") {
    return (
      field(
        "detail",
        deal
          ? "有效期、适用门店、预约与加价规则"
          : "房型或舱位、税费、取消及使用条件",
        detail,
        "text",
        'required maxlength="120"',
      ) +
      field(
        "amount",
        deal ? "券或套餐标价 · 元" : "核实后含税总价 · " + esc(t.currency),
        amount,
        "number",
        'required min="0.01" max="1000000" step="0.01"',
      ) +
      (!deal
        ? choice("checkedPrice", "已确认日期、人数、可订状态及全程总价")
        : "")
    );
  }
  const rateTerms = () =>
    "<details><summary>只盯符合条件的房价</summary>" +
    choice("breakfast", "含早餐") +
    choice("freeCancel", "标明可免费取消") +
    choice("payAtHotel", "支持到店付") +
    "<small>仅按同一房价卡明确写出的条件筛选。免费取消可能有截止时间，早餐份数和具体期限请在预订前核对。</small></details>";
  function saveOffer(t, i, w, observe = false) {
    const deal = product === "优惠",
      hotel = product === "酒店",
      q = result.offers[i];
    if (q.reference) {
      return modal(
        esc(q.name),
        `<p>${esc(q.label)} · ${display(q)}</p><small>${esc(q.snippet)}</small><p>按酒店或航线跟踪公开推荐，日期、房型和舱位可能变化。单独记录，不触发目标价提醒，不计入预算。</p>` +
          (w
            ? ""
            : field("dateIn", "跟踪到", t.end, "date", "required") +
              select("hours", "每隔多少小时", ["12", "24", "6", "3"]) +
              `<input type="hidden" name="pick" value="${Number(i)}">`),
        w ? "" : "trackReference",
        "跟踪参考价",
      );
    }
    if ((q.currency || "CNY") !== t.currency)
      throw Error("行程币种为 " + t.currency + "，请切换平台币种后再核对");
    result.currency = q.currency || "CNY";
    const checkDate = (key, index, fallback) => {
      if (result.source === "大众点评") return "";
      if (q.flightNumber && result.productLink) {
        const date = new URL(result.productLink).searchParams.get("depdate");
        return /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : "";
      }
      if (!hotel || !q.hotel || !result.productLink) return fallback;
      const d = new URL(result.productLink).searchParams.get(key);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return "";
      return q.dates?.[index] ===
        Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日"
        ? d
        : "";
    };
    const url = result.productLink ? new URL(result.productLink) : null;
    const route = url?.pathname.match(/oneway-([a-z]{3})-([a-z]{3})/i);
    const anchor = hotel
      ? `<label>酒店附近地标，供行李路线估算<select name="anchor"><option value="">${w?.history[0]?.loc ? "保留上次位置" : "暂不定位"}</option>${join(
          t.items.filter((x) => coords(x, t)),
          (x) => `<option value="${esc(x.id)}">${esc(x.title)}附近</option>`,
        )}</select></label>`
      : "";
    modal(
      observe
        ? "跟踪页面金额"
        : w
          ? deal
            ? "更新优惠条件"
            : "更新已核实报价"
          : deal
            ? "收藏直播优惠"
            : "核对" + product + "报价",
      `<p>${esc(result.source)} · ${esc(q.label)} ${display(q)}</p><small>${esc(q.snippet)}</small>` +
        (w
          ? `<p>${esc(w.query || w.from + " → " + w.to)} · ${esc(w.date)} ${esc(w.end)} · ${w.adults} 成人 ${esc((w.terms || []).join("、"))}</p>`
          : (hotel || deal
              ? field(
                  "query",
                  deal ? "门店名称（按商品卡原文填写）" : "酒店全名",
                  hotel ? q.hotel || "" : "",
                  "text",
                  "required",
                )
              : grid(
                  field(
                    "from",
                    "出发城市或机场三字码",
                    route?.[1].toUpperCase() || "",
                    "text",
                    "required",
                  ) +
                    field(
                      "to",
                      "到达城市或机场三字码",
                      route?.[2].toUpperCase() || "",
                      "text",
                      "required",
                    ),
                )) +
            field(
              "match",
              deal
                ? "商品关键词（自动提醒需和门店名同时命中，分别至少两字）"
                : hotel
                  ? "房型关键词"
                  : "航班号",
              hotel ? q.name || "" : q.flightNumber || "",
              "text",
              "required",
            ) +
            grid(
              field(
                "dateIn",
                deal ? "追踪截止" : hotel ? "入住" : "出发",
                deal ? t.end : checkDate("checkin", 0, t.start),
                "date",
                "required",
              ) +
                (hotel
                  ? field(
                      "dateOut",
                      "退房",
                      checkDate("checkout", 1, t.end),
                      "date",
                      "required",
                    )
                  : ""),
            ) +
            grid(
              (deal
                ? ""
                : field(
                    "adults",
                    "成人数",
                    q.hotel
                      ? q.adults || ""
                      : url?.searchParams.get("adult") || 1,
                    "number",
                    'required min="1" max="9"',
                  )) +
                field(
                  "target",
                  "提醒金额 · " + esc(t.currency),
                  q.hotel || q.flightNumber ? "" : q.price,
                  "number",
                  'required min="0.01" step="0.01"',
                ),
            )) +
        (observe
          ? ""
          : anchor +
            quoteFields(
              t,
              deal,
              deal ? q.price : "",
              q.hotel
                ? [q.name, q.detail].filter(Boolean).join(" · ").slice(0, 120)
                : "",
            )) +
        (hotel && !w ? rateTerms() : "") +
        (observe
          ? select("hours", "复查间隔（小时）", ["12", "24", "6", "3"])
          : w
            ? ""
            : `<details><summary>定时复查</summary>${choice("auto", "自动复查网页，提醒候选金额")}${select("hours", "每隔多少小时", ["12", "24", "6", "3"])}<p>部署机需保持运行。开启平台后台授权后，复查沿用已保存的登录。价格、日期或房型变化后需要重新核实。</p></details>`) +
        (observe
          ? "<p>跟踪相同房型或航班的页面金额。每晚均价、起价和未含税机票只作为线索。达到目标的完整报价仍需队长核实后才计入预算。</p>"
          : `<p>${deal ? "优惠不会计入房价或行程预算。" : "酒店按一间全程，机票按所有人单程。"}保存后小队可见。</p>`) +
        btn("backToOffers", "返回报价列表", "arrow-left", "link"),
      observe ? "observeWeb" : w ? "updateWeb" : "saveWeb",
      observe ? "开始跟踪" : deal ? "收藏线索" : "保存已核实报价",
    );
  }
  function show(r) {
    result = r;
    const { t } = get();
    if (r.reason)
      return modal(
        "暂时没读到",
        `<p>${esc(r.source)} · ${esc(r.reason)}</p><p>${r.loginRequired && r.retry ? "请在当前平台窗口亲自完成验证，回到原页面后点「重新读取当前页」。" : info(t)}</p>${controls(r)}${!["rooms", "discover"].includes(r.kind) ? btn("pastePage", "改用已复制的页面内容", "clipboard", "link") : ""}`,
      );
    if (r.kind === "discover") return discovery.present(t, r);
    if (r.rooms)
      return modal(
        "正在播的旅行频道",
        "<p>标题来自抖音旅行分类。点进去检查商品卡，未核实是否有优惠。</p>" +
          join(r.rooms, (room, i) =>
            btn("openRoom", room.name, "video", "wide", i),
          ) +
          controls(r),
      );
    if (r.kind === "guide") {
      const frames = r.frames.length;
      const dp = r.spot
        ? (r.spot.perPerson
            ? "<p>按 " +
              esc(t.size) +
              " 人估算，这顿约 ¥" +
              esc(r.spot.perPerson * t.size) +
              "。实际开销以结账为准。</p>"
            : "") +
          (r.spot.lodging
            ? row(
                btn("dpLodge", "加入住宿比价", "plus", "soft") +
                  btn("dpRoom", "查看房型报价", "search", "link"),
              )
            : "")
        : "";
      return modal(
        "核对提取内容",
        `<b>${esc(r.title)}</b><p>${esc(r.source)} · ${esc(r.scope)}${r.source === "大众点评" ? "" : "。" + esc(r.audioNote || "本次未转写音轨。")}</p>${dp}${frames ? `<div class="filmstrip">${join(r.frames, (f) => `<figure><img src="${esc(f.url)}"><figcaption>${f.picture ? "配图 " + esc(f.picture) : esc(f.second) + " 秒"}</figcaption></figure>`)}</div>` : ""}${area("text", "公开内容 · 可删改后再整理", r.text, 'maxlength="45000"')}${t.ai ? choice("ai", "交给队伍模型提取地点、交通与费用", true) + (frames ? choice("frames", "同时发送上方画面，需要视觉模型", !r.frames[0]?.picture) : "") : "<p>未配置 AI，可直接整理为文字笔记。</p>"}${controls(r)}`,
        "organize",
        t.ai ? "整理并预览" : "预览笔记",
      );
    }
    modal(
      product === "优惠" ? "直播间里的优惠" : "核对页面金额",
      `<b>${esc(r.title)}</b><p>${esc(r.source)} · ${new Date(r.at).toLocaleString()}。页面可能同时出现原价、优惠、起价和单价，点击对应项核对。</p>${join(r.offers, (o, i) => `<section class="option"><b>${display(o)}　${esc(o.label)}</b><p>${esc(o.snippet)}</p>${o.projection?.label?.endsWith("估算") ? `<p>${esc(o.projection.label)} · 约 ${esc(o.currency)} ${esc(o.projection.amount)}，不含可能的额外费用</p>` : ""}${o.check ? `<small>${esc(o.check)}</small>` : ""}${btn("saveOffer", o.reference ? (r.watch ? "查看说明" : "跟踪参考价") : "核对这一项", "check", "soft", i)}${!r.watch && r.kind === "price" && r.productLink && !o.reference && ["携程", "美团", "大众点评"].includes(r.source) ? btn("observeOffer", "只跟踪价格", "", "link", i) : ""}</section>`)}${controls(r)}`,
    );
  }
  async function read(p, type, watch) {
    product = type;
    const code = get().t.code;
    if (!p.retry) clearResume();
    modal(
      "正在读取",
      "<p>正在打开页面并核对可见内容，通常需要几秒到半分钟。</p>",
    );
    const current = document.querySelector("dialog form");
    if (p.audio)
      current.querySelector("[role=alert]").textContent = p.spread
        ? "正在分段读取开头、中间和结尾的讲解…"
        : "正在读取 " + p.seconds + " 秒讲解，完成后将转写…";
    let r;
    try {
      r = await request("readPage", p);
    } catch (e) {
      if (current.isConnected && current.closest("dialog").open)
        modal(
          "未能读取",
          "<p>" +
            esc(e.message) +
            "</p>" +
            btn(
              p.kind === "discover"
                ? "findAgain"
                : actionFor(p.kind || watch?.page),
              "返回",
              "arrow-left",
              "soft",
            ),
        );
      return;
    }
    if (!current.isConnected || !current.closest("dialog").open) return;
    if (code !== get().t.code) return;
    if (r.reason && r.platformId && !p.retry) {
      // Keep the original shared link only in this tab for a short return trip.
      // Audio upload requires fresh consent.
      resume = {
        code,
        id: r.platformId,
        source: r.source,
        type,
        watch,
        p: {
          kind: p.kind,
          mode: p.mode,
          site: p.site,
          keepNote: p.keepNote,
          noteKeys: p.noteKeys,
          query: p.query,
          link: p.link,
          id: p.id,
          interactive: p.interactive,
        },
      };
      resumeTimer = setTimeout(clearResume, 12 * 60 * 1000);
    } else if (!r.reason) clearResume();
    if (p.audio && r.kind === "guide" && !r.reason) {
      const done = [],
        failures = [];
      const clips = r.clips?.length ? r.clips : [r.clip];
      for (const [index, part] of clips.entries()) {
        if (!current.isConnected || !current.closest("dialog").open) return;
        current.querySelector("[role=alert]").textContent =
          "正在转写讲解 " + (index + 1) + " / " + clips.length;
        try {
          const data = part?.data;
          if (!data || !/^data:audio\/webm;base64,/.test(data))
            throw Error("播放器未开放可读音轨或所选时段不可用");
          const ctx = new AudioContext({ sampleRate: 16000 });
          try {
            const clip = await ctx.decodeAudioData(
              Uint8Array.from(atob(data.split(",")[1]), (c) => c.charCodeAt(0))
                .buffer,
            );
            const channel = clip.getChannelData(0);
            if (
              channel.length > 16000 * 110 ||
              !channel.some((x) => Math.abs(x) > 0.005)
            )
              throw Error("没有可用的声音");
            if (!current.isConnected || !current.closest("dialog").open) return;
            const transcript = await request("transcribe", {
              audio: wavData(channel),
            });
            if (!transcript.text.trim()) throw Error("该片段没有识别出讲解");
            r.text +=
              "\n" +
              "讲解片段 " +
              part.from +
              "–" +
              part.to +
              " 秒\n" +
              transcript.text;
            done.push(part.from + "–" + part.to + " 秒");
          } finally {
            await ctx.close();
          }
        } catch (e) {
          failures.push(e.message);
        }
      }
      if (done.length)
        r.scope = [r.scope, "片段转写"].filter(Boolean).join("、");
      r.audioNote =
        (done.length ? "已转写 " + done.join("、") + "。" : "未能转写讲解。") +
        (failures[0] || "") +
        (r.expected > clips.length ? " 部分时段无法读取。" : "");
      delete r.clips;
      delete r.clip;
      if (!current.isConnected || !current.closest("dialog").open) return;
    }
    if (watch) r.watch = watch;
    show(r);
  }
  const when = (ts) =>
    new Date(ts).toLocaleString("zh-CN", {
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  function samples(v) {
    const tests = {
      ctrip: [
        ["按日期查酒店", "hotel"],
        ["按航线查机票", "air"],
      ],
      douyin: [
        ["导入作品", "guide"],
        ["查看直播优惠", "live"],
      ],
      red: [["导入笔记或视频", "guide"]],
      meituan: [["打开酒店搜索", "meituan"]],
      dianping: [["导入门店或笔记", "dianping"]],
      bili: [["导入视频", "guide"]],
    };
    return row(
      join(tests[v.id] || [], ([label, key]) =>
        btn("testPlatform", label, "search", "link", key),
      ),
    );
  }
  function accounts(t, { accounts: list, desktop, serverTime, virtual }) {
    const open = list.find((a) => a.open);
    if (open) {
      modal(
        "登录" + esc(open.name),
        (virtual
          ? `<p>本次旅行的独立浏览器 · ${esc(open.name)}</p>
        ${
          isSecureContext
            ? `<details open class="remote"><summary>查看官方登录窗口</summary>
        <label>部署时生成的窗口口令<input type="password" id="deskKey" autocomplete="off" placeholder="TRAVEL_WINDOW_KEY" maxlength="512"></label>
        ${btn("connectDesktop", "打开专用浏览器", "monitor", "soft", open.id)}
        <div id="desktopView"></div>
        <small>核对浏览器地址，用手机扫描平台页面上的二维码。只支持鼠标或触屏，不能输入密码。切到后台将断开画面。</small></details>`
            : "请用 HTTPS 或在本机访问，才能连接窗口。"
        }`
          : `<p>部署机已打开 ${esc(open.name)}。核对网址，按平台提示扫码或登录，然后回到这里保存。</p>
        <details class="remote"><summary>人在外面，查看登录窗口</summary>
        ${desktop && !isSecureContext ? "<p>远程桌面需要通过 HTTPS 打开旅行页。</p>" : ""}
        ${
          desktop && isSecureContext
            ? `<label>部署者口令<input type="password" autocomplete="off" id="deskKey" maxlength="512" placeholder="仅用于打开远程桌面入口"></label>
        ${btn("connectDesktop", "连接我的桌面", "monitor", "soft", open.id)}
        <div id="desktopView"></div>`
            : ""
        }
        <p>已在 Mac 安装 Chrome 远程桌面？<a target="_blank" rel="noopener noreferrer" href="https://remotedesktop.google.com/access/">在新标签打开 Google 远程访问</a>，选择自己的 Mac。</p>
        <small>需提前在部署机设置远程访问。用另一台设备扫描官方页面的二维码。只在官方窗口完成登录。请勿在旅行页输入平台密码或验证码。</small></details>`) +
          `
        <small id="deskTime" data-end="${open.expires}"></small>
        ${choice("background", "允许这次旅行的定时监控使用该登录", open.saved ? open.background : true)}${row(btn("confirmAccount", "我已登录，保存并关闭窗口", "check", "primary", open.id) + btn("cancelAccount", "取消", "x", "link", open.id))}`,
      );
      const timer = document.querySelector("#deskTime"),
        dialog = timer.closest("dialog");
      const end = Date.now() + open.expires - serverTime;
      const gate = dialog.querySelector("#deskKey");
      if (gate) gate.dataset.until = String(end);
      let checking = false;
      async function checkWindow() {
        if (
          checking ||
          document.hidden ||
          !dialog.querySelector("#desktopView iframe, #desktopView canvas")
        )
          return;
        checking = true;
        try {
          const state = await request("platforms");
          if (!timer.isConnected || !dialog.open) return;
          if (
            !state.accounts.some(
              (x) => x.open && x.id === open.id && x.expires === open.expires,
            )
          ) {
            dialog.querySelector("#desktopView")?.replaceChildren();
            accounts(get().t, state);
          }
        } catch {
          if (timer.isConnected)
            dialog.querySelector("#desktopView")?.replaceChildren();
        } finally {
          checking = false;
        }
      }
      function tick() {
        if (!timer.isConnected || !dialog.open) return;
        const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
        timer.textContent = remaining
          ? `窗口剩余 ${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`
          : "登录窗口已过期";
        if (!remaining) {
          dialog.querySelector("#desktopView")?.replaceChildren();
          void changeAccount(t).catch(() => {});
          return;
        }
        if (remaining % 10 === 0) void checkWindow();
        setTimeout(tick, 1000);
      }
      tick();
      dialog.addEventListener(
        "close",
        () => {
          if (timer.isConnected) {
            dialog.querySelector("#desktopView")?.replaceChildren();
            const key = dialog.querySelector("#deskKey");
            if (key) key.value = "";
          }
        },
        { once: true },
      );
      return;
    }
    const affected = (v) =>
      (t.watches || []).filter(
        (w) =>
          w.active &&
          (w.platform === v.name ||
            (v.id === "douyin" && w.platform === "抖音直播")),
      );
    const blocked = (v) =>
      v.blocked || affected(v).some((w) => w.loginRequired);
    list.sort(
      (a, b) =>
        Number(!!blocked(b)) - Number(!!blocked(a)) ||
        Number(b.saved) - Number(a.saved),
    );
    function account(v) {
      const busy = affected(v);
      const summary = blocked(v)
        ? "等待验证"
        : v.saved
          ? v.background
            ? "已保存 · 允许后台"
            : "已保存 · 仅手动"
          : v.exists
            ? "待确认"
            : "未连接";
      const prompt = v.saved
        ? blocked(v)
          ? "去验证"
          : "重新登录"
        : "扫码登录";
      const login =
        t.browser && t.window
          ? btn(
              "startAccount",
              prompt,
              "external-link",
              v.saved && !blocked(v) ? "link" : "soft",
              v.id,
            )
          : "";
      return `<section class="option"><div class="line"><b>${esc(v.name)}</b><span class="fill"></span><small class="${blocked(v) ? "warn" : ""}">${summary}</small></div>
      ${busy.length ? `<small>${busy.length} 项复查${busy.some((w) => w.loginRequired) ? " · 验证并允许后台后可恢复" : ""}</small>` : ""}
      ${row((!v.saved || blocked(v) ? login : "") + (t.browser ? samples(v) : ""))}
      ${
        v.exists
          ? `<details><summary>登录记录与授权</summary>
      ${v.saved ? `<small>确认于 ${when(v.at)}${v.lastRead ? " · 最近读取 " + when(v.lastRead) : ""}</small>` : ""}
      ${row((v.saved && !blocked(v) ? login : "") + (v.saved ? btn(v.background ? "disableAccount" : "enableAccount", v.background ? "停用后台" : "允许后台", "", "link", v.id) : "") + btn("forgetAccount", "清除登录", "", "link", v.id))}</details>`
          : ""
      }
      </section>`;
    }
    modal(
      "平台登录",
      (resume?.code === t.code &&
      list.some((x) => x.id === resume.id && x.saved && !x.blocked)
        ? btn(
            "resumeReading",
            "继续读取刚才的" + resume.source + "页面",
            "refresh-cw",
            "primary",
          )
        : "") +
        `<p>${t.virtual ? "登录页仅在独立浏览器内打开。准备好部署时生成的窗口口令和扫码手机。" : t.browser && t.window ? "打开官方登录窗口后，可在本机操作或连接已配置的远程桌面。每个平台都有独立的浏览器资料，限本次旅行使用。" : "要开启登录窗口，请在部署电脑安装 Chrome，设置 TRAVEL_BROWSER=chrome 和 BROWSER_WINDOW=1 后重启。"}</p><div class="accountList">${join(list, account)}</div><small>已保存表示你确认过登录，实际有效期由平台决定。停用后台后，定时任务只读取公开页面。清除会移除本次旅行在这台机器上的该平台资料。</small>`,
    );
  }
  let connecting = false;
  async function changeAccount(t, op, id, background = false) {
    if (connecting) return;
    if (
      op === "forget" &&
      !confirm(
        "清除该平台的专用浏览器资料？下一次需要重新登录，已核实的报价会保留。",
      )
    )
      return;
    connecting = true;
    try {
      const state = document.querySelector("dialog[open] [role=alert]");
      if (state)
        state.textContent =
          op === "start" ? "正在部署电脑上打开登录页…" : "正在更新…";
      const r = await request(op ? "platform" : "platforms", {
        id,
        op,
        background,
      });
      if (["cancel", "forget"].includes(op) && resume?.id === id) clearResume();
      if (["confirm", "forget", "background"].includes(op))
        await get().refresh(true);
      if (
        t.code === get().t.code &&
        (!state || (state.isConnected && state.closest("dialog").open))
      )
        accounts(get().t, r);
    } finally {
      connecting = false;
    }
  }
  const discovery = finder({
    get,
    btn,
    field,
    esc,
    row,
    choice,
    modal,
    act,
    read,
    request,
    controls,
    actions,
  });
  Object.assign(actions, {
    dianping: (t) => {
      const topics = ["本地美食", "酒店民宿", "游玩攻略"];
      const discovery = topics
        .map(
          (topic) =>
            '<a target="_blank" rel="noreferrer" href="https://www.bing.com/search?q=' +
            encodeURIComponent("site:dianping.com " + t.city + " " + topic) +
            '">' +
            topic +
            "</a>",
        )
        .join("　");
      modal(
        "大众点评",
        "<p>在必应查找" +
          esc(t.city) +
          "的点评公开页面</p>" +
          row(discovery) +
          '<p><a href="https://www.dianping.com/" target="_blank" rel="noreferrer">打开大众点评</a>　选好后复制分享链接。</p>' +
          cap(
            link("门店、酒店或笔记 · 可粘贴整段分享文案") +
              select("mode", "用来做什么", ["收藏门店或攻略", "核对住宿房价"]) +
              btn("accounts", "平台登录", "key-round", "link") +
              "<small>先核对内容，再决定是否分享给小队。若平台需要验证，请在官方页面完成。</small>",
          ) +
          btn("dpManual", "手动记下店名和推荐理由", "bookmark-plus", "soft"),
        t.captain ? "readDP" : "",
        "读取并预览",
      );
    },
    dpManual: () =>
      modal(
        "收藏点评门店",
        field("shop", "店名与分店", "", "text", 'required maxlength="85"') +
          area(
            "details",
            "地址、推荐菜、人均或住宿条件",
            "",
            "required maxlength=420",
          ) +
          field("url", "大众点评原链接（选填）", "", "url"),
        "dpNotes",
        "核对后保存",
      ),
    dpRoom: () =>
      read({ kind: "price", link: result.credit, interactive: true }, "酒店"),
    dpLodge: () =>
      modal(
        "加入住宿比价",
        field("title", "酒店或民宿", result.spot.name, "text", "required") +
          grid(
            field(
              "night",
              "每间每晚（核实后）",
              "",
              "number",
              'min="0.01" step="0.01" required',
            ) +
              field("rooms", "房间或套数", 1, "number", 'min="1" required') +
              field(
                "commute",
                "每人每天往返费用",
                "",
                "number",
                'min="0" step="0.01"',
              ) +
              field("minutes", "每日往返分钟", "", "number", 'min="0"'),
          ) +
          "<small>不清楚交通费和时间可以一起留空，加入后按每天的路线测算。</small>" +
          area(
            "note",
            "报价条件与来源",
            [result.spot.detail, result.credit].filter(Boolean).join("\n"),
          ) +
          btn("backToOffers", "返回门店", "arrow-left", "link"),
        "lodging",
        "保存并比较",
      ),
    sendListings: () =>
      modal(
        "分享查价链接",
        select("type", "分享什么", ["酒店", "机票", "优惠"]) +
          area(
            "links",
            "粘贴 1 到 6 条同类公开链接",
            "",
            "required maxlength=24576",
          ) +
          "<small>酒店和单程航班支持携程、美团、Trip.com，酒店也支持大众点评。优惠请粘贴抖音直播间。请勿发送订单或带个人信息的链接。只有队长能打开收件箱，提交后不会自动查价。</small>",
        "sendListings",
        "送交队长",
      ),
    listingInbox: (t) => {
      const list = t.priceInbox || [];
      modal(
        "查价收件箱",
        list.length
          ? "<p>先核对公开链接。勾选同一家酒店或同一班机的页面，可一起填进监控表。</p>" +
              row(btn("batchListings", "填写监控条件", "bell", "soft")) +
              join(
                list,
                (v) => `<section class="entry swapRow">
        ${v.type === "优惠" ? "<b>抖音直播优惠</b>" : `<label class="choice"><input type="checkbox" name="listing" value="${esc(v.id)}">${esc(v.type)} · ${esc(v.source)}</label>`}
        <small>${esc(v.via)} · ${esc(new Date(v.at).toLocaleString())}</small><p>${esc(v.url)}</p>
        ${row(btn("openListing", "填入查价页", "search", "soft", v.id) + btn("dismissListing", "移出收件箱", "", "link", v.id))}</section>`,
              )
          : "<p>已处理完全部链接。</p>",
      );
    },
    openListing: (t, d, id) => {
      const v = t.priceInbox?.find((x) => x.id === id);
      if (!v) throw Error("链接已处理");
      if (v.type === "优惠") actions.deals(t);
      else {
        actions.webPrice(t);
        document.querySelector("dialog [name=product]").value = v.type;
      }
      const input = document.querySelector("dialog [name=link]");
      input.value = v.url;
      input.focus();
    },
    dismissListing: async (t, d, id) => {
      await mutate("dismissListing", { id });
      actions.listingInbox(get().t);
    },
    batchListings: (t) => {
      const rows = [
        ...document.querySelectorAll("dialog [name=listing]:checked"),
      ].map((input) => t.priceInbox.find((x) => x.id === input.value));
      if (
        !rows.length ||
        rows.length > 6 ||
        rows.some((x) => !x || x.type !== rows[0].type)
      )
        throw Error("请选择 1 到 6 条同类链接");
      const type = rows[0].type;
      actions.monitorBatch(t, 0, type);
      const form = document.querySelector("dialog form"),
        f = form.elements;
      f.links.value = rows.map((v) => v.url).join("\n");
      const ids = document.createElement("input");
      Object.assign(ids, {
        type: "hidden",
        name: "inboxIds",
        value: rows.map((x) => x.id).join(","),
      });
      form.append(ids);
      if (f.ctrip) f.ctrip.checked = false;
      const urls = rows.map((v) => new URL(v.url));
      const all = (fn) => {
        const values = urls.map(fn);
        return values.every((x) => x === values[0]) ? values[0] : null;
      };
      const route = all((u) =>
        u.pathname.match(/oneway-([a-z]{3}-[a-z]{3})/i)?.[1]?.toUpperCase(),
      );
      if (f.from && route) [f.from.value, f.to.value] = route.split("-");
      for (const [field, keys] of [
        ["dateIn", type === "酒店" ? ["checkin", "checkindate"] : ["depdate"]],
        ["dateOut", ["checkout", "checkoutdate"]],
        ["adults", ["adult", "adults"]],
      ]) {
        const value = all(
          (u) =>
            [...u.searchParams].find(([k]) =>
              keys.includes(k.toLowerCase()),
            )?.[1],
        );
        if (!f[field] || !value) continue;
        if (
          field === "adults"
            ? /^[1-9]$/.test(value)
            : /^\d{4}-\d\d-\d\d$/.test(value)
        )
          f[field].value = value;
      }
      const notice = document.createElement("p");
      notice.className = "warn";
      notice.textContent =
        "已带入 " +
        rows.length +
        " 条链接。未识别或不一致的条件沿用行程默认值，请逐项核对。成功后移出已使用的链接。";
      form.querySelector(".line").after(notice);
    },
    fillGuide: (t, d, id) => {
      const input = document.querySelector("dialog [name=link]");
      input.value = t.guideInbox.find((x) => x.id === id).url;
      input.focus();
    },
    dismissGuide: async (t, d, id) => {
      await mutate("dismissGuide", { id });
      actions.video(get().t);
    },
    observeOffer: (t, d, i) => saveOffer(t, i, null, true),
    monitorBatch: (t, d, id) => {
      const stay = t.lodging?.find((x) => x.id === id),
        hotel = id !== "机票";
      const start = stay?.block?.from || t.start,
        end = stay?.block?.until || t.end;
      modal(
        hotel ? "跨平台盯酒店" : "盯单程机票",
        `<input type="hidden" name="kind" value="${hotel ? "酒店" : "机票"}">
       ${hotel ? field("query", "酒店全名（含分店）", stay?.product || stay?.title || "", "text", "required maxlength=100") : grid(field("from", "出发三字码", "", "text", "required maxlength=3") + field("to", "到达三字码", "", "text", "required maxlength=3"))}
       ${grid(field("match", hotel ? "房型关键词" : "航班号", "", "text", "required") + field("adults", hotel ? "每间成人" : "成人", hotel ? Math.min(9, stay?.block?.capacity || 2) : Math.min(9, t.size), "number", "required min=1 max=9"))}
       ${grid(field("dateIn", hotel ? "入住" : "出发", start, "date", "required") + (hotel ? field("dateOut", "离店", end, "date", "required") : ""))}
       <details data-fold="otherMatches"><summary>${hotel ? "再盯其他房型" : "再盯同航线的其他航班"}</summary>${area("otherMatches", hotel ? "每行一个房型，可单独定价" : "每行一个航班，可单独定价", "", "maxlength=390")}<small>例　${hotel ? "江景大床房｜480" : "MU1234｜800"}。最多再加 3 行。不填竖线与金额时沿用下方目标。每个页面分别跟踪所有条件，最多 12 项。</small></details>
       ${hotel ? rateTerms() : choice("ctrip", "按三字码自动添加携程单程搜索", true)}
       ${hotel ? btn("findForMonitor", "从平台找这家酒店", "search", "link", stay?.id || "") : ""}
       ${area("links", hotel ? "每行一条酒店详情链接或携程酒店编号" : "其他航班列表链接 · 每行一条")}
       <small>每批最多 6 页。${hotel ? "支持携程、美团、大众点评。请选同一家酒店。" : "支持携程、美团的航班页面。"} 携程标准酒店详情和单程链接缺少的日期、人数会按表单补齐。其他链接请先选好日期和人数。不会提交订单。</small>
       ${grid(field("target", "提醒金额 · " + esc(t.currency), "", "number", "required min=0.01 step=0.01") + select("hours", "每隔多少小时复查", ["12", "24", "6", "3"]))}
       <p>后台将分批打开这些页面。仅在你允许时使用已保存登录，遇到验证暂停。网页起价和券价不能直接当成总价。</p>${!t.browser ? esc(info(t)) : ""}`,
        "queuePages",
        "开始监控",
      );
    },
    testPlatform: (t, d, id) => {
      if (id === "hotel" || id === "air") {
        const hotel = id === "hotel";
        const out =
          t.end > t.start
            ? t.end
            : new Date(Date.parse(t.start) + 86400000)
                .toISOString()
                .slice(0, 10);
        return modal(
          hotel ? "携程酒店" : "携程单程票",
          (hotel
            ? field(
                "hotel",
                "携程酒店编号或详情链接",
                "",
                "text",
                'required maxlength="1024" placeholder="例如，详情页中 .html 前的数字"',
              )
            : grid(
                field(
                  "from",
                  "出发城市三字码",
                  "",
                  "text",
                  'required maxlength="3" placeholder="SHA"',
                ) +
                  field(
                    "to",
                    "到达城市三字码",
                    "",
                    "text",
                    'required maxlength="3" placeholder="CKG"',
                  ),
              )) +
            grid(
              field(
                "dateIn",
                hotel ? "入住" : "出发",
                t.start,
                "date",
                "required",
              ) +
                (hotel
                  ? field("dateOut", "退房", out, "date", "required")
                  : ""),
            ) +
            field(
              "adults",
              hotel ? "一间房的成人数" : "成人数",
              hotel ? 2 : Math.min(9, t.size),
              "number",
              'min="1" max="9" required',
            ) +
            manualWindow(t) +
            "<p>直接在部署机浏览器打开携程。请核对页面实际采用的日期、人数与币种。</p>",
          hotel ? "findHotel" : "findFlight",
          "查询页面报价",
        );
      }
      if (id === "dianping") return actions.dianping(t);
      if (id === "guide" || id === "red") return actions.video(t);
      if (id === "live") return actions.deals(t);
      const examples = {
        meituan: [
          "酒店",
          "https://i.meituan.com/awp/h5/hotel/search/search.html",
        ],
      };
      const [product, link] = examples[id];
      return read(
        {
          kind: product === "攻略" ? "guide" : "price",
          link,
          interactive: true,
        },
        product,
      );
    },
    accounts: (t) => changeAccount(t),
    loginToResume: (t, d, id) => changeAccount(t, "start", id),
    resumeReading: (t) => {
      if (!resume || resume.code !== t.code)
        throw Error("链接已过期，请重新粘贴");
      return read(resume.p, resume.type, resume.watch);
    },
    connectDesktop: async (t, d, id) => {
      const input = document.querySelector("#deskKey"),
        box = document.querySelector("#desktopView");
      const key = input.value;
      input.value = "";
      const expires = Number(document.querySelector("#deskTime").dataset.end);
      const status = input.closest("dialog").querySelector("[role=alert]");
      status.textContent = "";
      const RFB = t.virtual
        ? (await import("/novnc/core/rfb.js")).default
        : null;
      const r = await request(t.virtual ? "windowTicket" : "desktop", {
        id,
        key,
        expires,
        retry: result?.windowExpires === expires ? result.retry : undefined,
      });
      if (Date.now() >= Number(input.dataset.until)) return;
      if (
        document.hidden ||
        !box.closest("details")?.open ||
        !box.isConnected ||
        !input.closest("dialog").open ||
        get().t.code !== t.code
      )
        return;
      if (RFB) {
        const { releaseCapture } = await import("/novnc/core/util/events.js");
        if (!box.isConnected || !box.closest("dialog[open]")) return;
        box.closest("dialog").addEventListener(
          "close",
          () => {
            box.replaceChildren();
            input.value = "";
          },
          { once: true },
        );
        box.innerHTML = `<p role="status">连接中…</p><div class="browserScreen"></div>${row(btn("zoomWindow", "放大查看", "", "soft") + btn("closeDesktop", "断开画面", "x", "link"))}`;
        const screen = box.querySelector(".browserScreen"),
          label = box.querySelector("[role=status]");
        const ws = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/window",
        );
        let client;
        screen.addEventListener(
          "keydown",
          (e) => {
            e.stopImmediatePropagation();
            e.preventDefault();
            if (e.key === "Escape") screen.closest("dialog")?.close();
          },
          true,
        );
        screen.addEventListener(
          "keyup",
          (e) => e.stopImmediatePropagation(),
          true,
        );
        const cleanup = () => {
          if (screen.isConnected && dialogOpen() && box.closest("details").open)
            return;
          observer.disconnect();
          releaseCapture();
          client?.disconnect();
          ws.close();
        };
        function dialogOpen() {
          return !!box.closest("dialog[open]");
        }
        const observer = new MutationObserver(cleanup);
        observer.observe(box.closest("dialog"), {
          subtree: true,
          childList: true,
          attributes: true,
          attributeFilter: ["open"],
        });
        ws.addEventListener("open", () => {
          if (!screen.isConnected) return ws.close();
          ws.send(r.ticket);
          client = new RFB(screen, ws, { shared: false });
          client.scaleViewport = true;
          client.addEventListener("connect", () => {
            label.textContent = "已连接 · 仅本次浏览窗口";
          });
          box.querySelector("[data-a=zoomWindow]").onclick = (e) => {
            e.stopPropagation();
            client.scaleViewport = !client.scaleViewport;
            client.clipViewport = !client.scaleViewport;
            client.dragViewport = !client.scaleViewport;
            e.currentTarget.textContent = client.scaleViewport
              ? "放大查看"
              : "适应屏幕";
          };
        });
        ws.addEventListener("close", () => {
          if (screen.isConnected) releaseCapture();
          if (screen.isConnected)
            label.textContent = "画面已断开，可在倒计时结束前重新连接。";
        });
        box.closest("details").addEventListener(
          "toggle",
          (e) => {
            if (!e.target.open) box.replaceChildren();
          },
          { once: true },
        );
        return;
      }
      const url = new URL(r.url);
      if (
        !isSecureContext ||
        url.protocol !== "https:" ||
        url.origin === location.origin
      )
        throw Error("请使用独立的 HTTPS 远程桌面");
      box.innerHTML = `<p>核对桌面地址　<b>${esc(url.host)}</b></p>
      <a target="_blank" href="${esc(url.href)}" rel="noreferrer noopener">新标签打开桌面</a>
      ${r.embed ? `<iframe title="部署者远程桌面" referrerpolicy="no-referrer" sandbox="allow-same-origin allow-scripts allow-forms allow-pointer-lock" src="${esc(url.href)}"></iframe><small>若服务禁止嵌入，请在新标签中打开。用完请在远程客户端断开连接。</small>` : ""}
      ${btn("closeDesktop", "收起桌面", "x", "link")}`;
      box.closest("details").addEventListener(
        "toggle",
        (e) => {
          if (!e.target.open) box.replaceChildren();
        },
        { once: true },
      );
    },
    closeDesktop: () =>
      document.querySelector("#desktopView").replaceChildren(),
    startAccount: (t, d, id) => changeAccount(t, "start", id),
    confirmAccount: (t, d, id) =>
      changeAccount(
        t,
        "confirm",
        id,
        !!document.querySelector("dialog [name=background]")?.checked,
      ),
    cancelAccount: (t, d, id) => changeAccount(t, "cancel", id),
    forgetAccount: (t, d, id) => changeAccount(t, "forget", id),
    enableAccount: (t, d, id) => changeAccount(t, "background", id, true),
    disableAccount: (t, d, id) => changeAccount(t, "background", id, false),
    pastePage: () =>
      modal(
        "补充页面内容",
        area(
          "text",
          result.kind === "guide"
            ? "粘贴可分享的作品简介、字幕或作者文案"
            : "粘贴房型、航班或商品说明和金额，保留 ¥ 或元",
          "",
          "required maxlength=10000",
        ) + "<p>请移除姓名、订单号和个人资料。内容将标记为手动提供。</p>",
        "parsePage",
        "提取并核对",
      ),
    sampleHotel: () =>
      read(
        {
          kind: "price",
          link: "https://hk.trip.com/hotels/chongqing-hotels-list-4/",
        },
        "酒店",
      ),
    sampleAir: () =>
      read(
        {
          kind: "price",
          link: "https://hk.trip.com/flights/hong-kong-to-chongqing/airfares-hkg-ckg/",
        },
        "机票",
      ),
    webPrice: (t) =>
      modal(
        "浏览器查价",
        row(
          btn("findHotelPages", "按名称找酒店", "search", "soft") +
            btn("testPlatform", "携程酒店", "bed", "soft", "hotel") +
            btn("testPlatform", "携程机票", "plane", "soft", "air") +
            btn("testPlatform", "美团酒店", "search", "link", "meituan") +
            btn("dianping", "大众点评", "", "link"),
        ) +
          "<h3>已有页面链接</h3>" +
          select("product", "想查什么", ["酒店", "机票"]) +
          link("携程、美团、Trip.com 或大众点评 · 酒店或航班链接") +
          manualWindow(t) +
          (t.city?.includes("重庆")
            ? row(
                btn("sampleHotel", "重庆酒店参考价", "search", "soft") +
                  btn("sampleAir", "香港飞重庆参考价", "search", "soft"),
              ) + "<small>Trip.com 香港站公开推荐，日期以页面为准。</small>"
            : "") +
          btn("accounts", "管理平台登录", "key-round", "link") +
          `<p>${info(t)}</p><small>仅粘贴商品或搜索页，请勿粘贴付款、订单或个人中心链接。</small>`,
        "pagePrice",
        "读取页面金额",
      ),
    deals: (t) =>
      modal(
        "抖音直播优惠",
        link("直播间或商品分享链接") +
          row(btn("liveList", "看看哪些旅行频道在播", "video", "soft")) +
          `<p>仅读取公开商品卡，不从弹幕、口播或礼物金额推断优惠。${info(t)}</p>`,
        "pageDeal",
        "查看商品卡",
      ),
    liveList: () => read({ kind: "rooms" }, "优惠"),
    openRoom: (_, d, i) =>
      read({ kind: "deal", link: result.rooms[i].link }, "优惠"),
    endPage: async () => {
      await request("closePage");
      modal("已关闭", "<p>本次浏览已结束。已确认的平台登录会继续保留。</p>");
    },
    retryPage: () =>
      read({ kind: result.kind, retry: result.retry }, product, result.watch),
    backToOffers: () => show(result),
    saveOffer: (t, d, i) => saveOffer(t, i, result.watch),
    reviewPage: (t, d, id) => {
      const w = t.watches.find((x) => x.id === id);
      product = w.page === "deal" ? "优惠" : w.hotel ? "酒店" : "机票";
      show({
        watch: w,
        kind: w.page,
        source: w.platform,
        title: w.query || w.match,
        at: w.checked,
        offers: w.candidates,
      });
    },
    reopenPage: (t, d, id) => {
      const w = t.watches.find((x) => x.id === id);
      return read(
        { id, interactive: !!t.virtual && isSecureContext },
        w.page === "deal" ? "优惠" : w.hotel ? "酒店" : "机票",
        w,
      );
    },
  });
  return {
    guide: (t) =>
      cap(
        (t.guideInbox?.length
          ? `<details><summary>攻略收件箱 · ${t.guideInbox.length}</summary><small>仅队长可见。确认来源后再读取，短链接可能跳转。</small>${join(t.guideInbox, (x) => `<section class="option"><b>${esc(x.kind)} · ${esc(x.source)}</b><p>${esc(x.url)}</p>${row(btn("fillGuide", "填入链接", "", "soft", x.id) + btn("dismissGuide", "移出列表", "", "link", x.id))}</section>`)}</details>`
          : "") +
          link("抖音、小红书、B 站或大众点评 · 分享链接") +
          manualWindow(t) +
          btn("accounts", "管理平台登录", "key-round", "link") +
          `<small>${info(t)} 仅读取有权使用的内容，提交前可核对。</small>` +
          (t.ai || t.voice
            ? `<details><summary>选听视频讲解</summary>${choice("audio", "同时读取片段并发送给语音服务")}${choice("spread", "开头、中间、结尾各听 15 秒，忽略下方时段")}<small>不足 45 秒的作品从头听到结束。</small>${grid(field("start", "从第几秒开始", 0, "number", 'min="0" max="36000"') + select("seconds", "片段时长（秒）", ["15", "45", "90"]))}<small>仅在播放器允许时实时读取，可能产生转写费用。</small></details>`
            : ""),
      ),
    watch: (w) =>
      w.page
        ? `<p>${esc(w.platform)}${w.personal ? " · 专用浏览器" : ""} · ${w.coupon ? "直播优惠 ¥" + w.coupon.amount + " · " + esc(w.coupon.detail) + " · 收藏于 " + new Date(w.coupon.at).toLocaleString() : "浏览器查价"}${w.checked ? " · " + new Date(w.checked).toLocaleString() : ""}</p>${w.candidates?.length ? `<p class="warn">${w.notice ? "发现目标金额，需核实" : "有新金额待核实"} · ${esc([...new Set(w.candidates.map(display))].join(" / "))}</p>` : ""}${cap(row((w.candidates?.length ? btn("reviewPage", "核对候选金额", "check", "soft", w.id) : "") + btn("reopenPage", "重新打开页面", "external-link", "link", w.id)))}`
        : "",
    async submit(a, p) {
      const { t } = get();
      if (a === "findLinks") {
        await discovery.submit(t, p);
        return true;
      }
      if (a === "queuePages") {
        const lines = (v) =>
          String(v || "")
            .split(/\r?\n/)
            .filter((s) => s.trim()).length;
        const count =
          (lines(p.links) + Number(!!p.ctrip)) * (lines(p.otherMatches) + 1);
        if (
          lines(p.otherMatches) &&
          count > 1 &&
          count <= 12 &&
          !confirm(
            "将创建 " +
              count +
              " 项独立监控，日期、人数和筛选条件相同。确认后分批查价。",
          )
        )
          return true;
        await mutate("queuePages", p);
        if (!document.querySelector("dialog[open]")) actions.watches(get().t);
        return true;
      }
      if (a === "findHotel" || a === "findFlight") {
        const hotel = a === "findHotel";
        let link;
        if (hotel) {
          const id = p.hotel
            .trim()
            .match(
              /^(?:https:\/\/hotels\.ctrip\.com\/hotels\/(\d{1,18})\.html(?:[?#].*)?|(\d{1,18}))$/i,
            );
          if (!id || p.dateOut <= p.dateIn)
            throw Error("请核对酒店编号和退房日期");
          link = `https://hotels.ctrip.com/hotels/${id[1] || id[2]}.html?checkin=${p.dateIn}&checkout=${p.dateOut}&adult=${p.adults}&rooms=1`;
        } else {
          const from = p.from.toLowerCase(),
            to = p.to.toLowerCase();
          if (!/^[a-z]{3}$/.test(from) || !/^[a-z]{3}$/.test(to) || from === to)
            throw Error("请填两个不同的三字码");
          link = `https://flights.ctrip.com/online/list/oneway-${from}-${to}?depdate=${p.dateIn}&adult=${p.adults}`;
        }
        await read(
          { kind: "price", link, interactive: !!p.interactive },
          hotel ? "酒店" : "机票",
        );
        return true;
      }
      if (a === "readDP") {
        const price = p.mode === "核对住宿房价";
        const shared = p.link?.match(
          /https?:\/\/[^\s"'<>【】《》，。！？、（）]+/i,
        )?.[0];
        if (
          !/^https?:\/\/(?:(?:(?:www|m|s)\.)?dianping\.com|dpurl\.cn)\//i.test(
            shared || "",
          )
        )
          throw Error("请粘贴大众点评的门店或笔记分享链接");
        await read(
          { kind: price ? "price" : "guide", link: p.link, interactive: true },
          price ? "酒店" : "攻略",
        );
        return true;
      }
      if (a === "dpNotes") {
        let url = "";
        if (p.url) {
          const u = new URL(p.url);
          if (
            !/^https?:$/.test(u.protocol) ||
            !/^(?:(?:www|m|s)\.)?dianping\.com$|^dpurl\.cn$/.test(u.hostname) ||
            u.port ||
            u.username ||
            u.password
          )
            throw Error("请使用点评公开链接");
          if (
            !(
              u.hostname === "dpurl.cn"
                ? /^\/[\w-]{3,64}\/?$/
                : /^\/(?:shop|shopshare|hotel|discovery|review|note|t|share)\/[\w-]{3,64}\/?$/
            ).test(u.pathname)
          )
            throw Error("请填写门店或笔记链接");
          url = "https://" + u.hostname + u.pathname;
        }
        const shop = p.shop.trim().replace(/[|｜]/g, " ");
        const note = p.details.trim().replace(/[\n\r|｜]+/g, " ");
        if (!shop || !note) throw Error("请填写店名和推荐理由");
        modal(
          "确认分享给小队",
          area(
            "text",
            "点评资料",
            ["大众点评 · 手动记录", url, shop, note].filter(Boolean).join("\n"),
            "required",
          ) + area("spots", "可加入行程的候选地点", shop + "｜" + note),
          "note",
          "保存到攻略",
        );
        return true;
      }
      if (a === "parsePage") {
        const r = {
          ...result,
          reason: "",
          title: "手动粘贴 · " + result.source,
          at: Date.now(),
        };
        if (r.kind === "guide") {
          show({ ...r, scope: "手动提供", text: p.text, frames: [] });
        } else {
          const { offers } = await request("parseOffers", {
            text: p.text,
            kind: r.kind,
          });
          if (!offers.length)
            throw Error(
              "未识别到金额，请保留房型、舱位或套餐名称，例如 双床房 含税总价 ¥380",
            );
          show({ ...r, offers });
        }
        return true;
      }
      if (a === "video" && p.link?.trim()) {
        if (p.file?.size)
          throw Error("一次只处理一项，请清空链接或取消本地文件");
        await read({
          kind: "guide",
          noteKeys: p.noteKeys,
          link: p.link,
          audio: p.audio,
          start: p.start,
          seconds: p.seconds,
          spread: p.spread,
          interactive: !!p.interactive,
        });
        return true;
      }
      if (a === "pagePrice" || a === "pageDeal") {
        await read(
          {
            kind: a === "pagePrice" ? "price" : "deal",
            link: p.link,
            interactive: !!p.interactive,
          },
          p.product || "优惠",
        );
        return true;
      }
      if (a === "trackReference") {
        const o = result.offers[p.pick];
        await mutate("webWatch", {
          ...p,
          kind: product,
          reference: true,
          currency: o.currency,
          query: o.name,
          match: o.name,
          link: result.productLink,
        });
        if (result.retry)
          await request("closePage", { retry: result.retry }).catch(() => {});
        if (!document.querySelector("dialog[open]")) actions.watches(get().t);
        return true;
      }
      if (a === "saveWeb" || a === "updateWeb" || a === "observeWeb") {
        if (a === "updateWeb")
          await mutate("confirmPrice", {
            ...p,
            currency: result.currency,
            id: result.watch.id,
          });
        else
          await mutate("webWatch", {
            ...p,
            kind: product,
            currency: result.currency,
            observe: a === "observeWeb",
            link: result.productLink || result.credit,
            adults: p.adults || 1,
          });
        if (result.retry)
          await request("closePage", { retry: result.retry }).catch(() => {});
        const current = get().t;
        if (
          !document.querySelector("dialog[open]") &&
          !(
            a === "updateWeb" &&
            current.planning?.waitingPrices &&
            current.planning.priceChecks?.some((x) => x.id === result.watch.id)
          )
        )
          actions.watches(current);
        return true;
      }
      if (a === "organize") {
        let content = p.text;
        if (p.ai)
          content = (
            await request("extractGuide", {
              text: p.text,
              frames: p.frames ? result.frames : [],
            })
          ).text;
        const lines = content.split("\n"),
          spot = (x) => /^地点[｜|]/.test(x);
        const note = [
          result.source + " · " + result.scope,
          result.credit,
          ...(result.text?.includes("可能涉及推广")
            ? ["原文包含可能的推广内容，请交叉核对。"]
            : []),
          ...lines.filter((x) => !spot(x)),
        ].join("\n");
        const candidates = p.ai
          ? lines.filter(spot).map((x) => x.slice(3))
          : listedStops(content);
        if (
          result.spot &&
          !candidates.some((x) => x.split(/[|｜]/)[0] === result.spot.name)
        )
          candidates.unshift(
            [result.spot.name, result.spot.detail]
              .map((s) => s.replace(/[|｜\n\r]/g, " "))
              .join("｜"),
          );
        modal(
          "核对攻略",
          (result.receipt
            ? `<input type="hidden" name="receipt" value="${esc(result.receipt)}"><small>30 分钟内保存可保留原文出处。只标记页面里实际出现的同名地点，补写内容和单独转写的讲解请另行核对。</small>`
            : "") +
            area(
              "text",
              "保存后小队可见" +
                (note.length > 6000 ? " · 已截取前 6000 字" : ""),
              note.slice(0, 6000),
              'required maxlength="6000"',
            ) +
            area(
              "spots",
              p.ai
                ? "候选地点 · 每行填 名称｜时码与玩法"
                : "从列表与时间标记提取的候选地点 · 可删改",
              candidates.join("\n"),
            ),
          "note",
          "保存攻略",
        );
        return true;
      }
      return false;
    },
  };
}
