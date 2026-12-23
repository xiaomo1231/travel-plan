import { phoneUI } from "./phone.js";
const stamp = (n) =>
  new Date(n).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const labels = {
  team: "小队",
  weather: "天气",
  journey: "行程",
  brief: "简报",
  price: "价格",
  private: "队长待办",
  depart: "本人出门",
  arrival: "本人接驳",
};
export function inboxUI({
  get,
  esc,
  btn,
  row,
  grid,
  field,
  choice,
  select,
  modal,
  mutate,
  request,
  act,
  dialog,
  remember,
}) {
  let state;
  const phone = phoneUI({
    get,
    esc,
    btn,
    row,
    modal,
    choice,
    dialog,
    remember,
    request,
  });
  function bell(t) {
    const count = t.inbox?.count || 0;
    return `<button type="button" data-a="inbox" class="noteBell" aria-label="旅行提醒，${count} 条未读"><i data-lucide="bell"></i>${count ? "<b>" + (count > 99 ? "99+" : count) + "</b>" : ""}</button>`;
  }
  async function open(chat = false) {
    const t = get();
    const box = await request("inbox");
    if (get()?.code !== t.code || get()?.me !== t.me) return;
    state = box;
    if (chat) {
      if (!t.captain) throw Error("请由队长管理会话");
      const status = (channel, label) => {
        const x = box.pulses[channel];
        const active = x && box.now - x.at < 300000;
        return `<div class="dispatch"><b>${label}</b><small>${!x ? "未收到网关心跳" : active ? "网关在线 · " + (x.push ? "允许订阅" : "仅回复") : "上次连接 " + stamp(x.at)}</small></div>`;
      };
      modal(
        "聊天连接",
        status("qqbot", "QQ 群与私聊") +
          status("openclaw-weixin", "微信私聊") +
          `<small>网关在线只表示它能访问旅行服务。账号能否收发，请看会话记录。普通微信群可从当天行程分享只读页。创建链接时可指定哪些会话能用 /trip 路书 索取。解绑会使该会话获准索取的分享链接失效。</small>
       ${box.links
         .map(
           (
             v,
           ) => `<section class="dispatchRow"><div class="line"><b>${esc(v.label)}</b><span class="fill"></span>${btn("linkPrefs", "设置", "settings", "link", v.id)}${btn("unlinkChat", "解除", "", "link", v.id)}</div>
       <small>${v.kind} · ${v.subscribed ? "已订阅" : v.topics ? "等待订阅" : "仅查询"}${v.slips ? " · 可晒单" : ""}<br>${v.lastIn ? "最近指令 " + stamp(v.lastIn) : "绑定后还没收到指令"}${v.lastOut ? " · 网关已提交 " + stamp(v.lastOut) : ""}</small>${v.relayIssue ? `<p class="warn">${esc(v.relayIssue)}</p>` : v.subscribed ? `<small>${v.lastPoll ? "最近轮询 " + stamp(v.lastPoll) + " · 送达以聊天记录为准" : "等待网关首次轮询"}</small>` : ""}${v.lastFail > (v.lastOut || 0) ? `<p class="warn">${stamp(v.lastFail)} 投递未确认，可发 /trip 提醒 查询。</p>` : ""}
      ${v.queue?.length ? `<details><summary>待处理的提醒 · ${v.queue.length}</summary>${v.queue.map((x) => `<p>${{ ready: "等待发送", claimed: "网关处理中", failed: "提交失败", unknown: "未收到回执" }[x.status]} · ${esc(x.send)}</p>${["failed", "unknown"].includes(x.status) ? btn("retryNote", "核对后重发", "refresh-cw", "soft", v.id + ":" + x.seq) : ""}`).join("")}</details>` : ""}</section>`,
         )
         .join("")}
       <details class="dispatchHelp"><summary>可用的聊天指令</summary><p>/trip 简报　 /trip 备选<br>/trip 第1天第2站 打车<br>私聊发 /trip 下一站 后，十分钟内可追问 /trip 再下一站呢、/trip 打车要多久。晚餐垫付可发 /trip 晚餐我付了68元，再按提示确认。<br>/trip 路书 1　 /trip 到站情况<br>认领后在私聊发 /trip 到站、/trip 等我、/trip 在路上 或 /trip 撤回到站，再按提示确认<br>/trip 明天下雨去哪　 /trip 提交避雨 2　 /trip 午餐吃什么<br>/trip 还剩几站<br>/trip 集合　 /trip 下一站　 /trip 交通<br>/trip 方案　 /trip 对照 2<br>认领后可发 /trip 选日 2 1、/trip 分摊名单、/trip 我垫付 68 晚餐 分给 1,3、/trip 我的垫付<br>/trip 比价　 /trip 提醒<br>/trip 送查价 酒店 链接（也可填机票、优惠）<br>/trip 今日站点　 /trip 换站<br>/trip 通勤 2　 /trip 住宿 2　 /trip 查价<br>/trip 收集 多条链接　 /trip 攻略 分享链接　 /trip 攻略进度　 /trip 监控<br>私聊发 /trip 认领，在旅行页「集合报到 → 关联私聊」确认后可用 /trip 迟到 11:40、/trip 到了、/trip 我的住宿、/trip 我的出发 2、/trip 我的接驳<br>个人结算用 /trip 我的账单，提交草稿用 /trip 我垫付 68 晚餐<br>/trip 需求进度　 /trip 我的需求　 /trip 适合我 2<br>/trip 我的投票　 /trip 投票 2　 /trip 撤票<br>/trip 报告现场 2 排队 35<br>/trip 建议换站 2 交通茶馆 避雨<br>/trip 赞同换站 1　 /trip 撤回赞同 1<br>投票、垫付、现场报告和换站操作需在私聊二次确认，5 分钟内有效。<br>/trip 记账 68 晚餐 小林垫付<br>/trip 晒单　 /trip 订阅状态　 /trip 订阅　 /trip 退订</p></details>` +
          (t.gateway
            ? `<h3>添加会话</h3><p>在已授权的会话里发送 /trip 绑定。群聊请先提及机器人。绑定后，整个会话可查询行程、集合点与报价，提交攻略和消费草稿。</p>` +
              grid(
                field(
                  "pin",
                  "会话码 · 10 分钟有效",
                  "",
                  "text",
                  'required autocomplete="off" maxlength="12"',
                ) +
                  field(
                    "label",
                    "会话备注",
                    "",
                    "text",
                    'required placeholder="例如，重庆出游群" maxlength="50"',
                  ),
              )
            : "<p>尚未启用网关。部署机可运行 npm run qq -- init 或 npm run wechat -- init，再按接入文档登录、授权并启动。</p>"),
        t.gateway ? "linkChat" : "",
        "确认绑定",
      );
      return;
    }
    const count = (t.watches || []).filter((w) => w.active).length;
    modal(
      "旅行提醒",
      row(
        (box.count
          ? btn("seeAll", "全部已读 · " + box.count, "check", "soft")
          : btn("inbox", "刷新", "refresh-cw", "link")) +
          btn("phoneSettings", "手机通知", "bell", "soft") +
          (t.captain
            ? btn("remind", "提醒设置", "settings", "link") +
              btn("chat", "聊天连接", "messages-square", "link")
            : ""),
      ) +
        `<div class="dispatchList">${box.rows.map((x) => `<button type="button" class="dispatchItem" data-a="seeNote" data-id="${x.seq}"><span><small>${labels[x.topic]}　${stamp(x.at)}</small><strong>${x.unread ? "<em>未读</em>" : ""}${esc(x.title)}</strong><small>${esc(x.detail)}</small></span><i data-lucide="chevron-right"></i></button>`).join("") || "<p>目前没有待处理的提醒。</p>"}</div>
      ${row(btn("watches", count ? "监控中 · " + count + " 项" : "酒店与机票", "bed", "link") + (t.captain ? btn("watch", t.weather ? "天气 · " + t.weather.city : "开启天气提醒", "cloud-sun", "link") : ""))}
      ${box.rows.some((x) => x.send) ? btn("shareAlerts", "整理群提醒", "messages-square", "soft") : ""}
      ${box.scheduler && count ? `<small>${!box.scheduler.started ? "后台已启动，等待首轮检查" : box.scheduler.started > box.scheduler.finished ? "正在检查到期任务" : "最近一轮后台检查 " + stamp(box.scheduler.finished)}${box.scheduler.failed && box.now - box.scheduler.failed < 3600000 ? " · 一小时内有任务中断" : ""}</small>` : ""}
      ${box.scheduler && count ? `<p>${box.scheduler.recovering ? box.scheduler.recovering + " 项上次请求未返回，保留间隔后复查 · " : ""}${box.scheduler.waiting ? "浏览器占用，" + box.scheduler.waiting + " 项排队 · " : ""}${box.scheduler.cooling ? box.scheduler.cooling + " 项延后 · " : ""}${box.scheduler.busy} 项检查中 · ${box.scheduler.due} 项到期 · ${box.scheduler.blocked} 项需登录${box.scheduler.next ? "<br>下次计划复查 " + stamp(box.scheduler.next) : ""}</p>` : ""}
      ${box.scheduler?.sources?.length ? `<details class="dispatchHelp"><summary>按平台查看复查情况</summary>${box.scheduler.sources.map((s) => `<div class="dispatchRow"><b>${esc(s.name)} · ${s.total} 项</b><p>${s.review} 待核实　${s.blocked} 需登录　${s.failed} 失败</p>${s.recent ? `<p>近 24 小时日志 · ${s.returned}/${s.recent} 次读到结果${s.medianMs != null ? " · 通常 " + (s.medianMs / 1000).toFixed(1) + " 秒" : ""}</p><small>每项最多 20 条，排除同页复用。读到结果仍需核价。</small><br>` : ""}<small>${s.success ? "最近读到报价 " + stamp(s.success) : "还未读到报价"}</small>${s.hold ? `<p class="warn">${esc(s.hold.reason)}，${stamp(s.hold.until)} 后恢复调度</p>` : ""}${s.blocked ? btn("accounts", "处理登录", "key-round", "soft") : ""}</div>`).join("")}</details>` : ""}
      ${box.backups?.enabled ? `<p>自动备份 · ${box.backups.active ? "正在校验" : box.backups.success ? "上次通过 " + stamp(box.backups.success) : "等待首次备份"}${box.backups.next ? "<br>下次检查 " + stamp(box.backups.next) : ""}</p>${box.backups.issue ? '<p class="warn">' + esc(box.backups.issue) + "</p>" : ""}` : ""}
      ${box.past.length ? `<details class="dispatchHelp"><summary>最近结束的提醒</summary>${box.past.map((x) => `<p>${esc(x.title)}<br><small>${stamp(x.at)} · ${esc(x.detail)}</small></p>`).join("")}</details>` : ""}`,
    );
  }
  async function inspectSetup() {
    const t = get();
    if (!t?.captain) throw Error("请由队长检查部署");
    const [inbox, accounts] = await Promise.allSettled([
      request("inbox"),
      t.browser ? request("platforms") : null,
    ]);
    if (get()?.code !== t.code || get()?.me !== t.me) return;
    const box = inbox.value,
      profiles = accounts.value?.accounts;
    const status = (name, value) =>
      '<div class="line"><span>' +
      esc(name) +
      "</span><b>" +
      esc(value) +
      "</b></div>";
    const section = (name, summary, body) =>
      '<section class="keepsake"><h3>' +
      name +
      "</h3>" +
      summary +
      body +
      "</section>";
    const recent = (id) => {
      const x = box?.pulses?.[id];
      return !x
        ? "未收到心跳"
        : box.now - x.at > 300000
          ? "心跳中断"
          : x.push
            ? "网关在线 · 可订阅"
            : "网关在线 · 仅回复";
    };
    const device =
      location.protocol === "https:"
        ? "HTTPS"
        : globalThis.isSecureContext
          ? "本机访问"
          : "缺少 HTTPS";
    modal(
      "部署与连接检查",
      '<div class="afterTrip">' +
        '<p class="finePrint">只读本机配置和最近记录。不会打开第三方页面、发送消息或消耗模型额度。已配置的服务仍需实测。</p>' +
        section(
          "先让朋友连得上",
          status("当前浏览器", device) +
            status(
              "离线页面",
              navigator.serviceWorker?.controller ? "已接管" : "尚未接管",
            ) +
            status(
              "远程登录窗口",
              t.virtual ? "内置窗口" : t.window ? "部署机桌面" : "未启用",
            ) +
            status(
              "自动备份",
              !box
                ? "状态不可用"
                : !box.backups?.enabled
                  ? "未启用"
                  : box.backups.issue ||
                    (box.backups.success
                      ? "已校验 " + stamp(box.backups.success)
                      : "等待首次备份"),
            ),
          btn("devices", "设备与恢复码", "key-round", "link") +
            btn("offlineSettings", "离线准备", "download", "link"),
        ) +
        section(
          "规划需要哪些服务",
          status("聊天模型", t.ai ? "已配置" : "未配置") +
            status("联网检索", t.search ? "已配置" : "未配置") +
            status(
              "语音转写",
              t.voice ? "独立设置" : t.ai ? "尝试共用模型密钥" : "未配置",
            ) +
            status("高德路线", t.amap ? "已配置" : "未配置") +
            status("海外公交", t.googleRoutes ? "已配置" : "未配置") +
            status("报价接口", t.prices ? "已配置" : "未配置"),
          btn("config", "模型与搜索", "sliders-horizontal", "link") +
            btn("services", "路线与报价", "map", "link"),
        ) +
        section(
          "平台与定时复查",
          status(
            "专用浏览器",
            !t.browser ? "未启用" : !profiles ? "读取失败" : "已启用",
          ) +
            (profiles || [])
              .map((p) =>
                status(
                  p.name || p.id,
                  p.blocked
                    ? "待验证"
                    : p.saved
                      ? p.background
                        ? "已授权后台"
                        : "仅手动"
                      : "未登录",
                ),
              )
              .join("") +
            (box?.scheduler?.sources || [])
              .map((s) =>
                status(
                  s.name + " · " + s.total + " 项",
                  s.hold
                    ? s.hold.reason
                    : s.blocked
                      ? "等待登录"
                      : s.failed
                        ? s.failed + " 项失败"
                        : s.review
                          ? s.review + " 项待核价"
                          : s.success
                            ? "读到结果"
                            : "等待复查",
                ),
              )
              .join(""),
          (t.browser ? btn("accounts", "管理登录", "key-round", "link") : "") +
            btn("inbox", "复查记录", "bell", "link"),
        ) +
        section(
          "微信和 QQ",
          status("聊天网关", t.gateway ? "已配置" : "未启用") +
            status("微信私聊", recent("openclaw-weixin")) +
            status("QQ", recent("qqbot")) +
            status("已绑定", String(box?.links?.length ?? "未知")),
          btn("chat", "聊天连接", "messages-square", "link"),
        ) +
        btn("inspectSetup", "重新检查", "refresh-cw", "soft") +
        "</div>",
    );
  }
  async function run(a, id) {
    if (a === "inspectSetup") {
      await inspectSetup();
      return true;
    }
    if (await phone(a)) return true;
    if (a === "inbox" || a === "chat") {
      await open(a === "chat");
      return true;
    }
    if (a === "shareAlerts") {
      const text = [
        "出逃计划 · 旅行提醒",
        ...state.rows.filter((x) => x.send).map((x) => x.send),
      ].join("\n");
      modal(
        "整理群提醒",
        '<p>可补充地点和集合细节，再自行选择微信或 QQ 会话。</p><label>发送前请核对<textarea id="shareNotices" rows="8">' +
          esc(text) +
          "</textarea></label>" +
          row(
            (navigator.share
              ? btn("shareNotices", "系统分享", "send", "primary")
              : "") +
              btn("copyNotices", "复制文字", "copy", "soft") +
              btn("inbox", "返回", "", "link"),
          ),
      );
      return true;
    }
    if (a === "shareNotices" || a === "copyNotices") {
      const field = dialog.querySelector("#shareNotices");
      if (a === "shareNotices")
        await navigator.share({ text: field.value }).catch((e) => {
          if (e.name !== "AbortError") throw e;
        });
      else {
        field.select();
        const ok = await navigator.clipboard?.writeText(field.value).then(
          () => true,
          () => false,
        );
        dialog.querySelector("[role=alert]").textContent = ok
          ? "已复制，可粘贴到聊天。"
          : "请手动复制选中的文字。";
      }
      return true;
    }
    if (a === "seeAll") {
      await mutate("seen", { seq: state.top });
      await open();
      return true;
    }
    if (a === "seeNote") {
      const x = state.rows.find((x) => x.seq === +id);
      if (!x) return true;
      if (x.unread) await mutate("seen", { seq: x.seq, one: true });
      dialog.close();
      if (x.action === "day") await act("tab", "0");
      await act(x.action, x.ref);
      return true;
    }
    if (a === "retryNote") {
      const [link, seq] = id.split(":");
      const v = state.links.find((x) => x.id === link),
        x = v?.queue.find((n) => n.seq === +seq);
      if (!x) throw Error("请刷新会话");
      modal(
        "确认重新投递",
        `<p>${esc(v.kind)} · ${esc(v.label)}</p><blockquote>${esc(x.send)}</blockquote><small>未收到回执也可能已经送达，先在会话中确认，避免重复发送。重发遵守免打扰设置。</small><input type="hidden" name="id" value="${link}"><input type="hidden" name="seq" value="${seq}"><input type="hidden" name="content" value="${esc(x.send)}">`,
        "retryDelivery",
        "重新加入队列",
      );
      return true;
    }
    if (a === "linkPrefs") {
      const v = state.links.find((x) => x.id === id);
      const on = (k) => v.topics?.split(",").includes(k);
      modal(
        "会话权限",
        `<input type="hidden" name="id" value="${esc(v.id)}"><p>${esc(v.label)} · ${v.kind}</p><h3>允许分享的提醒</h3>` +
          choice("journey", "出发、汇合、航班、余票与现场变化", on("journey")) +
          choice("brief", "每日简报（含集合点、首站和退房时间）", on("brief")) +
          choice("price", "已核实或接口返回的目标价、降幅", on("price")) +
          choice("team", "候选投票与主线变更（不发个人意见）", on("team")) +
          choice("weather", "降雨与高温", on("weather")) +
          (v.personalChat
            ? choice(
                "arrival",
                "本人接驳 · 可能迟到、到港或航班异常（含到场时间及行李转盘）",
                on("arrival"),
              ) +
              choice("depart", "本人出门前 30 分钟", on("depart")) +
              "<small>按本人在出行需求填写的时区、发车或集合时间、路程和预留计算。仅本人私聊收到，不含起点。取消认领会停订该会话。</small>"
            : "") +
          (v.captainChat
            ? choice(
                "private",
                "队长待办 · 验证中断、待核价、规划和收件箱",
                on("private"),
              ) +
              "<small>只发送事项类别，不发价格、账号、备注或链接。发 /trip 队长待办 或 /trip 规划进度 查看事项和核价进度。解除个人认领会停订本会话。</small>"
            : v.kind === "QQ群"
              ? ""
              : "<small>队长本人在此私聊认领后，可单独开启队长待办。</small>") +
          `<small>会话可用 /trip 提醒 查看所选内容。更改范围后须重新发送 /trip 订阅。主动推送还需部署者打开 TRIP_CHAT_PUSH。可用 /trip 退订 停止。</small>
       <h3>消费凭证</h3>${state.slips ? choice("slips", "允许用 /trip 晒单 申请一次性链接", v.slips) + "<small>持链接的人可提交一笔草稿，若配置了模型，还能调用一次图片识别。可能产生费用。</small>" : "<small>请先配置可访问的 HTTPS 地址 TRIP_PUBLIC_URL。</small>"}`,
        "chatPrefs",
        "保存会话权限",
      );
      return true;
    }
    if (a === "remind") {
      const t = get(),
        cfg = t.monitor || {};
      modal(
        "提醒设置",
        field(
          "zone",
          "目的地时区",
          cfg.zone || t.weather?.zone || "Asia/Shanghai",
          "text",
          "required maxlength=64",
        ) +
          grid(
            select(
              "lead",
              "提前出发与汇合（分钟）",
              ["0", "10", "20", "30", "60"],
              String(cfg.lead ?? 0),
            ) +
              field(
                "rain",
                "降水概率达到（%）",
                cfg.rain ?? 50,
                "number",
                "required min=10 max=100",
              ),
          ) +
          choice("heat", "预报最高气温达到 35°C 时提醒", cfg.heat) +
          `<small>提前时间填 0 可关闭出发和汇合提醒。出发时间按下一站和已排交通估算。天气提醒覆盖今天到后天的旅行日。${t.weather ? "正在跟踪 " + esc(t.weather.place) : "尚未开启城市天气跟踪。"}</small>
       <h3>每日简报</h3><small>留空即关闭。汇总集合、第一站、退房和预约提醒。要送到手机或群聊，还需在对应订阅里勾选「每日简报」。</small>` +
          grid(
            field("morning", "当天安排", cfg.morning || "", "time") +
              field("evening", "次日准备", cfg.evening || "", "time"),
          ) +
          "<small>按目的地当地时间生成，保留 3 小时，最晚到当晚午夜。请避开免打扰时段。</small><h3>手机与聊天免打扰</h3>" +
          grid(
            field(
              "quietStart",
              "开始",
              cfg.quietStart || "22:30",
              "time",
              "required",
            ) +
              field(
                "quietEnd",
                "结束",
                cfg.quietEnd || "07:30",
                "time",
                "required",
              ),
          ) +
          "<small>按目的地时区生效，设为相同时间可取消。免打扰期间仍可在网页查看，结束后仅发送仍有效的提醒。</small>",
        "monitor",
        "保存设置",
      );
      return true;
    }
    return false;
  }
  return {
    bell,
    run,
    async submit(a, p) {
      if (!["retryDelivery", "chatPrefs", "linkChat", "monitor"].includes(a))
        return false;
      await mutate(a, p);
      await open(a !== "monitor");
      return true;
    },
  };
}
export async function slip(ticket) {
  history.replaceState(null, "", "/");
  const main = document.querySelector("main");
  const post = async (action, p = {}) => {
    const r = await fetch("/api", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket, action, ...p }),
    });
    const data = await r.json();
    if (!r.ok) throw Error(data.error);
    return data;
  };
  main.className = "slip";
  document.querySelector("header").hidden = true;
  try {
    const info = await post("slipInfo");
    main.innerHTML = `<h1>提交消费草稿</h1><p>请核对金额和付款人，队长确认后才会计入账本。</p><form autocomplete="off">
   ${info.ai ? `<details><summary>从付款截图识别</summary><p>请先遮住账号等敏感内容。点击识别后，截图会发给队长配置的模型。旅行服务不保存原图。</p><input aria-label="付款截图" type="file" accept="image/*"><button type="button" class="soft">同意识别一次</button></details>` : ""}
   <label>金额 · <span></span><input required type="number" inputmode="decimal" name="amount" step="0.01" min="0.01" max="9999999.99"></label>
   <label>用途和付款人<input name="text" required maxlength="80" placeholder="晚餐，小林垫付"></label>
   ${info.personal ? '<label class="choice"><input type="checkbox" name="myPayment">由本私聊认领的成员垫付，按目的地今天记账</label>' : ""}
   <small>有效至 ${stamp(info.exp)}，仅可提交一次。请勿转发链接。</small>
   <button type="submit" class="primary submit">送交队长</button><p role="alert"></p></form>`;
    const form = main.querySelector("form"),
      msg = form.querySelector("[role=alert]"),
      send = form.querySelector("[type=submit]"),
      scan = form.querySelector("button[type=button]");
    form.querySelector("span").textContent = info.currency;
    if (scan)
      scan.onclick = async () => {
        const f = form.querySelector("[type=file]").files[0];
        if (!f || f.size > 15000000) {
          msg.textContent = "请选择 15 MB 以内的图片";
          return;
        }
        scan.disabled = send.disabled = true;
        msg.textContent = "正在识别凭证…";
        try {
          const pic = await createImageBitmap(f);
          const c = document.createElement("canvas"),
            r = Math.min(1, 1400 / Math.max(pic.width, pic.height));
          c.width = pic.width * r;
          c.height = pic.height * r;
          c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
          pic.close();
          const d = await post("slipScan", {
            img: c.toDataURL("image/jpeg", 0.86),
          });
          form.elements.amount.value = d.amount || "";
          form.elements.text.value = [d.title, d.payer]
            .filter(Boolean)
            .join(" ")
            .slice(0, 80);
          msg.textContent = "已填入识别结果，请核对后再提交。";
        } catch (e) {
          msg.textContent = e.message;
        } finally {
          send.disabled = false;
        }
      };
    form.onsubmit = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (send.disabled) return;
      send.disabled = true;
      try {
        await post("slipSend", Object.fromEntries(new FormData(form)));
        main.innerHTML =
          "<h1>已送交队长</h1><p>这笔消费还未入账，可以关闭页面了。</p>";
      } catch (e) {
        msg.textContent = e.message;
        send.disabled = false;
      }
    };
  } catch (e) {
    main.textContent = e.message;
  }
}
