import { wavData } from "./video.js";
import { coords } from "./map.js";
export function imports(
  {
    get,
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
  let result, product;
  const info = (t) =>
    !t.browser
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
  const controls = (r) =>
    row(
      (r.loginRequired
        ? btn("accounts", "管理平台登录", "key-round", "soft")
        : "") +
        (r.retry
          ? btn("retryPage", "重新读取当前页", "refresh-cw", "soft") +
            btn("endPage", "关闭浏览窗口", "x")
          : "") +
        btn(actionFor(r.kind), "换个链接", "link"),
    );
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
        deal ? "券或套餐标价 · 元" : "核实后含税总价 · 元",
        amount,
        "number",
        'required min="0.01" max="1000000" step="0.01"',
      ) +
      (!deal
        ? choice("checkedPrice", "已确认日期、人数、可订状态及全程总价")
        : "")
    );
  }
  function saveOffer(t, i, w) {
    const deal = product === "优惠",
      hotel = product === "酒店",
      q = result.offers[i];
    const anchor = hotel
      ? `<label>酒店附近地标，供行李路线估算<select name="anchor"><option value="">${w?.history[0]?.loc ? "保留上次位置" : "暂不定位"}</option>${join(
          t.items.filter((x) => coords(x, t)),
          (x) => `<option value="${esc(x.id)}">${esc(x.title)}附近</option>`,
        )}</select></label>`
      : "";
    modal(
      w
        ? deal
          ? "更新优惠条件"
          : "更新已核实报价"
        : deal
          ? "收藏直播优惠"
          : "核对" + product + "报价",
      `<p>${esc(result.source)} · ${esc(q.label)} ¥${q.price}</p><small>${esc(q.snippet)}</small>` +
        (w
          ? `<p>${esc(w.query || w.from + " → " + w.to)} · ${esc(w.date)} ${esc(w.end)} · ${w.adults} 成人</p>`
          : (hotel || deal
              ? field(
                  "query",
                  deal ? "商品与适用门店" : "酒店全名",
                  "",
                  "text",
                  "required",
                )
              : grid(
                  field("from", "出发机场三字码", "", "text", "required") +
                    field("to", "到达机场三字码", "", "text", "required"),
                )) +
            field(
              "match",
              deal ? "商品关键词" : hotel ? "房型关键词" : "航班号",
              "",
              "text",
              "required",
            ) +
            grid(
              field(
                "dateIn",
                deal ? "追踪截止" : hotel ? "入住" : "出发",
                deal ? t.end : t.start,
                "date",
                "required",
              ) +
                (hotel
                  ? field("dateOut", "退房", t.end, "date", "required")
                  : ""),
            ) +
            grid(
              (deal
                ? ""
                : field(
                    "adults",
                    "成人数",
                    1,
                    "number",
                    'required min="1" max="9"',
                  )) +
                field(
                  "target",
                  "提醒金额 · 元",
                  q.price,
                  "number",
                  'required min="0.01" step="0.01"',
                ),
            )) +
        anchor +
        quoteFields(t, deal, deal ? q.price : "") +
        (w
          ? ""
          : `<details><summary>定时复查</summary>${choice("auto", "自动复查网页，提醒候选金额")}${select("hours", "每隔多少小时", ["12", "24", "6", "3"])}<p>部署机需保持运行。开启平台后台授权后，复查沿用已保存的登录。价格、日期或房型变化后需要重新核实。</p></details>`) +
        `<p>${deal ? "优惠不会计入房价或行程预算。" : "酒店按一间全程，机票按所有人单程。"}保存后小队可见。</p>`,
      w ? "updateWeb" : "saveWeb",
      deal ? "收藏线索" : "保存已核实报价",
    );
  }
  function show(r) {
    result = r;
    const { t } = get();
    if (r.reason)
      return modal(
        "暂时没读到",
        `<p>${esc(r.source)} · ${esc(r.reason)}</p><p>${info(t)}</p>${controls(r)}${r.kind !== "rooms" ? btn("pastePage", "改用已复制的页面内容", "clipboard", "link") : ""}`,
      );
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
      return modal(
        "核对提取内容",
        `<b>${esc(r.title)}</b><p>${esc(r.source)} · ${esc(r.scope)}。${esc(r.audioNote || "本次未转写音轨。")}</p>${frames ? `<div class="filmstrip">${join(r.frames, (f) => `<figure><img src="${esc(f.url)}"><figcaption>${esc(f.second)} 秒</figcaption></figure>`)}</div>` : ""}${area("text", "公开内容 · 可删改后再整理", r.text, 'maxlength="45000"')}${t.ai ? choice("ai", "交给队伍模型提取地点、交通与费用", true) + (frames ? choice("frames", "同时发送抽帧画面，需要视觉模型", true) : "") : "<p>未配置 AI，可直接整理为文字笔记。</p>"}${controls(r)}`,
        "organize",
        t.ai ? "整理并预览" : "预览笔记",
      );
    }
    modal(
      product === "优惠" ? "直播间里的优惠" : "核对页面金额",
      `<b>${esc(r.title)}</b><p>${esc(r.source)} · ${new Date(r.at).toLocaleString()}。页面可能同时出现原价、优惠、起价和单价，点击对应项核对。</p>${join(r.offers, (o, i) => `<section class="option"><b>¥${o.price}　${esc(o.label)}</b><p>${esc(o.snippet)}</p>${btn("saveOffer", "核对这一项", "check", "soft", i)}</section>`)}${controls(r)}`,
    );
  }
  async function read(p, type, watch) {
    product = type;
    modal(
      "正在读取",
      "<p>正在打开页面并核对可见内容，通常需要几秒到半分钟。</p>",
    );
    const current = document.querySelector("dialog form");
    if (p.audio)
      current.querySelector("[role=alert]").textContent =
        "正在读取 " + p.seconds + " 秒讲解，完成后将转写…";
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
            btn(actionFor(p.kind || watch?.page), "返回", "arrow-left", "soft"),
        );
      return;
    }
    if (!current.isConnected || !current.closest("dialog").open) return;
    if (p.audio && r.kind === "guide" && !r.reason) {
      try {
        const data = r.clip?.data;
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
            r.clip.from +
            "–" +
            r.clip.to +
            " 秒\n" +
            transcript.text;
          r.scope = [r.scope, "片段转写"].filter(Boolean).join("、");
          r.audioNote = "已转写 " + r.clip.from + "–" + r.clip.to + " 秒。";
        } finally {
          await ctx.close();
        }
      } catch (e) {
        r.audioNote = "未能转写讲解。" + e.message;
      }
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
  function accounts(t, list) {
    const open = list.find((a) => a.open);
    if (open) {
      modal(
        "登录" + esc(open.name),
        `<p>在部署电脑打开的 ${esc(open.name)} 窗口内登录。平台支持时可扫码。确认已回到登录后的首页，再点下方按钮。</p><p>登录窗口保留 10 分钟。请勿向出逃计划输入密码、短信码或发送二维码。</p>${choice("background", "允许这次旅行的定时监控使用该登录", open.saved ? open.background : true)}${row(btn("confirmAccount", "我已登录，保存并关闭窗口", "check", "primary", open.id) + btn("cancelAccount", "取消", "x", "link", open.id))}`,
      );
      return;
    }
    modal(
      "平台登录",
      `<p>${t.browser && t.window ? "在部署电脑上扫码或按平台提示登录。每个平台都有独立的浏览器资料，限本次旅行使用。" : "要开启登录窗口，请在部署电脑安装 Chrome，设置 TRAVEL_BROWSER=chrome 和 BROWSER_WINDOW=1 后重启。"}</p>${join(list, (v) => `<section class="option"><div class="line"><b>${esc(v.name)}</b><span class="fill"></span><small class="${v.blocked ? "warn" : ""}">${v.blocked ? "需要验证" : v.saved ? (v.background ? "已保存 · 允许后台" : "已保存 · 仅手动") : v.exists ? "待确认" : "未连接"}</small></div>${v.saved ? `<small>确认于 ${when(v.at)}${v.lastRead ? " · 最近读取 " + when(v.lastRead) : ""}</small>` : ""}${row((t.browser && t.window ? btn("startAccount", v.saved ? "重新登录" : "打开登录窗口", "external-link", "soft", v.id) : "") + (v.saved ? btn(v.background ? "disableAccount" : "enableAccount", v.background ? "停用后台" : "允许后台", "", "link", v.id) : "") + (v.exists ? btn("forgetAccount", "清除", "", "link", v.id) : ""))}</section>`)}<small>已保存表示你确认过登录，实际有效期由平台决定。停用后台后，定时任务只读取公开页面。清除会移除本次旅行在这台机器上的该平台资料。</small>`,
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
      if (["confirm", "forget", "background"].includes(op))
        await get().refresh(true);
      if (
        t.code === get().t.code &&
        (!state || (state.isConnected && state.closest("dialog").open))
      )
        accounts(get().t, r.accounts);
    } finally {
      connecting = false;
    }
  }
  Object.assign(actions, {
    accounts: (t) => changeAccount(t),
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
    webPrice: (t) =>
      modal(
        "浏览器查价",
        select("product", "想查什么", ["酒店", "机票"]) +
          link("携程或美团 · 房型、酒店或航班链接") +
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
        { id },
        w.page === "deal" ? "优惠" : w.hotel ? "酒店" : "机票",
        w,
      );
    },
  });
  return {
    guide: (t) =>
      cap(
        link("抖音、小红书或 B 站 · 分享链接") +
          btn("accounts", "管理平台登录", "key-round", "link") +
          `<small>${info(t)} 仅读取有权使用的内容，提交前可核对。</small>` +
          (t.ai || t.voice
            ? `<details><summary>选听一段讲解</summary>${choice("audio", "同时读取片段并发送给语音服务")}${grid(field("start", "从第几秒开始", 0, "number", 'min="0" max="36000"') + select("seconds", "片段时长（秒）", ["15", "45", "90"]))}<small>仅在播放器允许时实时读取，可能产生转写费用。</small></details>`
            : ""),
      ),
    watch: (w) =>
      w.page
        ? `<p>${esc(w.platform)}${w.personal ? " · 专用浏览器" : ""} · ${w.coupon ? "直播优惠 ¥" + w.coupon.amount + " · " + esc(w.coupon.detail) + " · 收藏于 " + new Date(w.coupon.at).toLocaleString() : "浏览器查价"}${w.checked ? " · " + new Date(w.checked).toLocaleString() : ""}</p>${w.candidates?.length ? `<p class="warn">${w.notice ? "发现目标金额，需核实" : "有新金额待核实"} · ${esc([...new Set(w.candidates.map((x) => "¥" + x.price))].join(" / "))}</p>` : ""}${cap(row((w.candidates?.length ? btn("reviewPage", "核对候选金额", "check", "soft", w.id) : "") + btn("reopenPage", "重新打开页面", "external-link", "link", w.id)))}`
        : "",
    async submit(a, p) {
      const { t } = get();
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
          link: p.link,
          audio: p.audio,
          start: p.start,
          seconds: p.seconds,
        });
        return true;
      }
      if (a === "pagePrice" || a === "pageDeal") {
        await read(
          { kind: a === "pagePrice" ? "price" : "deal", link: p.link },
          p.product || "优惠",
        );
        return true;
      }
      if (a === "saveWeb" || a === "updateWeb") {
        if (a === "updateWeb")
          await mutate("confirmPrice", { ...p, id: result.watch.id });
        else
          await mutate("webWatch", {
            ...p,
            kind: product,
            link: result.productLink || result.credit,
            adults: p.adults || 1,
          });
        if (result.retry)
          await request("closePage", { retry: result.retry }).catch(() => {});
        if (!document.querySelector("dialog[open]")) actions.watches(get().t);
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
          ...lines.filter((x) => !spot(x)),
        ].join("\n");
        modal(
          "核对攻略",
          area(
            "text",
            "保存后小队可见" +
              (note.length > 6000 ? " · 已截取前 6000 字" : ""),
            note.slice(0, 6000),
            'required maxlength="6000"',
          ) +
            area(
              "spots",
              "候选地点 · 每行填 名称｜时码与玩法",
              lines
                .filter(spot)
                .map((x) => x.slice(3))
                .join("\n"),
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
