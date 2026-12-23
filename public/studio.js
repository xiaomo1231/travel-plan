import { mealReview } from "./review.js";
import {
  audit,
  personalFit,
  rainText,
  combine,
  evidence,
  mentions,
  support,
  sourceInfo,
  venueNotes,
  preflight,
} from "./review.js";
import { canPlanWith, watchTitle, quoteState } from "./quotes.js";
import { day, days } from "./core.js";
import { describe } from "./rhythm.js";
const stamp = (n) =>
  n
    ? new Date(n).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "日期待查";
const indices = (t) => Array.from({ length: days(t) }, (_, i) => i);
const labels = ["路线", "攻略", "住宿与查价"];

export function workshop({
  get,
  esc,
  btn,
  icon,
  join,
  cap,
  area,
  choice,
  modal,
  dialog,
  row,
  money,
  mutate,
  request,
  act,
  render,
  lodging,
  art,
  name,
}) {
  let section = 0,
    owner = "",
    mix = [],
    draft;
  const hide = (k, v) => `<input type="hidden" name="${k}" value="${esc(v)}">`;
  const details = (key, title, body, open = false) =>
    `<details data-fold="${key}" ${open ? "open" : ""}><summary>${title}</summary>${body}</details>`;
  function ref(x) {
    const v = sourceInfo(x.url);
    return v
      ? `<a href="${esc(v.url)}" target="_blank" rel="noreferrer">${Number.isInteger(x.id) ? "#" + x.id + "　" : ""}${esc(v.platform)} · ${esc(x.title || "打开原文")}${icon("external-link")}</a><small>${stamp(x.at || x.date)}${x.times?.length ? " · 原文时间标记 " + esc(x.times.join("、")) : ""}${x.ad ? " · 可能含推广" : ""}</small>`
      : "";
  }
  function checks(report) {
    return `<div class="routeFacts"><span>已知路程 ${report.minutes} 分钟</span><span>${report.cost ? "已列人均约 " + money(report.cost * 100) : "人均金额待查"}</span>${report.count ? `<strong>${report.count} 处需留意</strong>` : ""}${report.unknown ? `<strong>${report.unknown} 段待查</strong>` : ""}</div>${join(report.issues, (x) => `<p class="warn">${esc(x)}</p>`)}`;
  }
  function changes(j) {
    if (!j.changes?.length) return "";
    return `<details class="draftDelta"><summary>初稿与复核稿 · ${j.changes.length} 天的路程或提醒有变化</summary>
      ${join(j.changes, (z) => `<p><b>第 ${z.d + 1} 天</b>　已知路程 ${z.minutes.join(" → ")} 分钟<br>待查 ${z.unknown.join(" → ")} 段　提醒 ${z.warnings.join(" → ")} 处</p>`)}
      <small>从左到右为初稿、复核稿。待查路段未计入时长。</small></details>`;
  }
  function stages(j) {
    return `${j.priceWarning ? `<p class="warn">${esc(j.priceWarning)}</p>` : ""}<small>模型请求 ${j.calls || 0} 次${j.usage ? "（其中 " + j.usage.count + " 次报告共 " + Number(j.usage.tokens).toLocaleString("zh-CN") + " token）" : ""} · ${j.lookups || 0} 次检索${j.budget ? "（追加上限 " + j.budget + " 次）" : ""} · 复用 ${j.hits || 0} 组资料 · 请求 ${j.checks || 0} 段交通</small>${changes(j)}${j.findings?.length ? `<details><summary>待核对的地点 · ${j.findings.length}</summary><small>按同名原文去重，已排除疑似推广。编号可在审阅草稿或共享路线的资料目录中核对。</small>${join(j.findings, (x) => `<p><b>第 ${x.d + 1} 天 · ${esc(x.title)}</b><br>${esc(x.problems.join("，"))}<br><small>${x.refs.map((n) => "#" + n).join(" ") || "暂缺原文"}</small></p>`)}</details>` : ""}${join(j.notes || [], (s) => `<p>${esc(s)}</p>`)}`;
  }
  function priceChecks(j) {
    if (!j.priceChecks?.length) return "";
    const pending = j.priceChecks.filter((x) => x.reason);
    const waiting = j.waitingPrices && !j.changed;
    return details(
      "priceChecks",
      "重点报价 · " +
        (j.priceChecks.length - pending.length) +
        " / " +
        j.priceChecks.length +
        " 项可用",
      join(
        j.priceChecks,
        (x) =>
          '<div class="entry"><strong>' +
          esc(x.label) +
          "</strong><p>" +
          esc(x.reason || x.value + " · " + stamp(x.expires) + " 后待更新") +
          "</p>" +
          (waiting && x.review
            ? btn("reviewPage", "核对网页总价", "check", "soft", x.id)
            : waiting && x.login
              ? btn("accounts", "处理验证", "key-round", "soft")
              : "") +
          "</div>",
      ) +
        (waiting && pending.length
          ? row(
              btn("watches", "查看监控", "bed", "link") +
                btn(
                  "continueWithoutPrices",
                  "跳过未确认项",
                  "play",
                  "link",
                  j.id,
                ),
            )
          : ""),
      waiting,
    );
  }
  function job(t) {
    const j = t.planning;
    if (!j) return "";
    const running = j.state === "running",
      ready = j.state === "ready";
    return `<section class="draftStatus" aria-live="polite"><div class="line"><strong>${running ? "正在规划" : ready ? "草稿已完成" : "规划已暂停"} · ${esc(j.depth)}</strong><small>${stamp(j.updated)}</small></div>
   <p>${esc(j.message || j.stage)}${running ? "，可以离开页面。" : ""}</p>
   ${priceChecks(j)}${stages(j)}${j.changed ? '<p class="warn">队伍要求、收藏或主线有变化，旧稿只能查看，请重新规划。</p>' : ""}
   ${row((ready ? btn("previewDraft", "审阅草稿", "book-open", "primary", j.id) : running ? btn("pausePlan", "暂停", "pause", "soft", j.id) : !j.changed && (!j.waitingPrices || j.pricesReady) ? btn("resumePlan", j.waitingPrices ? "继续深度规划" : "从断点继续", "play", "soft", j.id) : "") + (j.shorter && !j.changed ? btn("shortenPlan", "拆短这一段再试", "split", "link", j.id) : "") + (j.recoverable && !running ? btn("recoverDraft", "恢复上一稿", "history", "link", j.id) : "") + btn("discardPlan", "放弃草稿", "", "link", j.id))}</section>`;
  }
  function itinerary(t, p, k, catalog, privateView = false) {
    const a = audit({ ...t, reviewCatalog: catalog }, p.items),
      round = t.round;
    const score = privateView ? null : round?.scores[k];
    const extra = [
      ["summary", "取舍"],
      ["food", "吃什么"],
      ["hotel", "住哪里"],
      ["rain", "下雨时"],
      ["access", "抵达与返程"],
    ].filter(([key]) => p[key]);
    const scene =
      p.items.find(
        (x) => x.title !== t.meet && !/车站|北站|集合|入住/.test(x.title),
      ) || p.items[0];
    const header = `<div class="routeName">${scene ? art(scene) : ""}<span class="serial">${String(k + 1).padStart(2, "0")}</span><b>${esc(p.name)}</b>${score ? `<small>${score.total} 票</small>` : ""}${icon("chevron-down")}</div>
    <div class="routeSample">${p.items
      .slice()
      .sort((a, b) => a.d - b.d || a.time.localeCompare(b.time))
      .slice(0, 5)
      .map((x) => esc(x.title))
      .join(" → ")}${p.items.length > 5 ? " …" : ""}</div>${checks(a)}`;
    const meals = mealReview(t, p.items);
    const content = `<div class="routeBody">
    ${
      meals.length
        ? details(
            "mealReview" + k,
            "用餐待核对 · " + meals.length + " 项",
            join(
              meals,
              (x) => "<p>第 " + (x.d + 1) + " 天 · " + esc(x.text) + "</p>",
            ),
          )
        : ""
    }
    <details class="draftDelta"><summary>人均预算明细 · ${p.items.length} 站</summary>
    <p>吃玩等 ${money(a.spending.stops * 100)}　交通 ${money(a.spending.rides * 100)}　住宿 ${money(a.spending.rooms * 100)}</p>
    <small>按全队平均分摊。房费取自已安排住处，含 ${a.spending.pricedNights} 人晚。${a.spending.missingNights ? "另有 " + a.spending.missingNights + " 人晚缺少有效房价。" : ""}${a.priceGaps ? a.priceGaps + " 段交通未计。" : ""}${a.spending.unpricedStops ? a.spending.unpricedStops + " 站未列正价，需核对是否免费。" : ""}金额仅用于规划，不计入账本。</small></details>
    ${join(extra, ([key, label]) => `<p><b>${label}</b>　${esc(p[key])}</p>`)}
    ${score?.notes.length ? `<h3>大家的意见</h3>${join(score.notes, (x) => `<p>${esc(x)}</p>`)}` : ""}
    ${!privateView ? row((round && !round.closed ? btn("ballotForm", "选这套", "check", "soft", k) : "") + cap(btn("buildMix", "核对后采用", "layers", "link", k) + (!t.planning && t.ai ? btn("generate", "从这套细化", "sliders-horizontal", "link", k) : ""))) : ""}
    ${join(a.daily, (z) => {
      const items = p.items
        .map((x, i) => ({ x, i }))
        .filter(({ x }) => x.d === z.d)
        .sort((a, b) => a.x.time.localeCompare(b.x.time));
      const fit = personalFit(t, p.items, z.d, t.me, t.profile?.rhythm);
      return `<section class="routeDay"><div class="line"><b>${day(t, z.d).slice(5)}　第 ${z.d + 1} 天</b><small>${z.minutes} 分钟在路上${score?.days[z.d] ? " · " + score.days[z.d] + " 人偏爱这天" : ""}</small></div>
      ${fit ? `<p class="stayHint">按我的偏好 · ${esc(fit.summary)}</p>` : ""}
      ${join(z.timeIdeas || [], (v) => `<p class="stayHint">按攻略时段，可试把${esc(v.title)}从 ${v.from} 改到 ${v.to}，停留 ${v.stay} 分钟。按原路程余 ${v.slack} 分钟，改后需重查交通。</p>`)}
      ${z.deadline ? `<p class="stayHint">${esc(z.deadline)}</p>` : ""}
      ${join(z.hotel, (s) => `<p class="stayHint">${esc(s)}</p>`)}
      ${join(z.warnings, (x) => `<p class="warn">${esc(x)}</p>`)}
      ${join(items, ({ x, i }, n) => {
        const leg = z.routes[n - 1];
        const { related: sources, cited: refs, reason } = support(catalog, x);
        const checkSource = ["游玩", "用餐", "交通"].includes(x.category);
        const route = !leg
          ? ""
          : leg.mode
            ? `${esc(leg.mode)} ${leg.minutes} 分钟 · ${leg.total == null ? "价格待查" : leg.total ? esc(leg.currency) + " " + leg.total + " / 全队" : "免费"}${leg.detour ? " · 留意绕路" : ""}`
            : "路程待查";
        return `${route ? `<div class="between">${route}${leg.checked ? " · " + stamp(leg.checked) : ""}</div>` : ""}
        <div class="routeStop"><time>${x.time}</time><div><b>${esc(x.title)}</b>${x.cost ? `　<small>约 ${money(x.cost * 100)} / 人</small>` : ""}<p>${esc(x.note)}</p>${x.match ? `<small>高德自动匹配 · ${esc(x.match)}，请核对</small>` : ""}
        ${x.guide || sources.length || leg?.source || checkSource ? details("info-" + k + "-" + i, "指引与依据" + (checkSource ? " · " + reason : ""), `<p>${esc(x.guide)}</p>${leg?.source ? "<small>交通 · " + esc(leg.source) + "</small>" : ""}${sources.length ? "<p>" + (refs.length ? "含模型引用。请核对日期、分店和原文" : "同名资料，仅供对照") + "</p>" : ""}${join(sources, ref)}`) : ""}
        ${privateView ? "" : cap(btn("pick", "单独加入", "plus", "link", k + "-" + i))}</div></div>`;
      })}</section>`;
    })}</div>`;
    return `<details class="routeSheet" data-fold="route-${round?.id || "local"}-${k}"><summary>${header}</summary>${content}</details>`;
  }
  function routes(t) {
    const r = t.round,
      concerns = preflight(t);
    const pending = t.members.filter((m) => !t.submitted.includes(m.id));
    const catalog = r?.report?.catalog || evidence(t);
    return `<div class="crewBrief">${details(
      "ready",
      `小队需求已交 ${t.submitted.length} / ${t.size} 人`,
      `<p>${pending.length ? "还差 " + pending.map((m) => esc(m.name)).join("、") : "已加入的成员都填好了"}${t.members.length < t.size ? " · 另有 " + (t.size - t.members.length) + " 人未加入" : ""}</p><small>只有选择交给 AI 的个人需求会用于规划，仅队长可见的内容需由队长自行协调。</small>${row(btn("profile", "我的需求", "edit", "link") + btn("invite", "邀请队友", "user-plus", "link"))}`,
    )}
     ${!t.profile ? btn("profile", "填写需求", "edit", "soft") : ""}</div>
   ${cap(row(btn("criteria", "路线要求", "sliders-horizontal") + btn("traffic", "通勤与作息", "clock") + btn("config", t.ai ? "模型设置" : "接入 AI", "settings")))}
   ${describe(t.rhythm) ? `<p>${esc(describe(t.rhythm))}</p>` : ""}
   ${concerns.length ? details("conflicts", "需要商量的安排 · " + concerns.length + " 处", join(concerns, (x) => `<p class="warn">${esc(x)}</p>`) + row(btn("pocket", "核对预约", "tickets", "link") + cap(btn("criteria", "改要求", "edit", "link")))) : ""}
   ${job(t)}
   ${
     t.plans.length
       ? `<div class="workHeading"><h3>${r?.closed ? "本轮已发布" : r ? "小队选路线" : "候选路线"}</h3><small>${r ? r.count + " 人已选" : "展开查看每天的安排"}</small></div>
    ${r?.priceWarning ? `<p class="warn">${esc(r.priceWarning)}</p>` : ""}
    ${r?.changed ? '<p class="warn">出行要求、资料或主线有更新，请重新核对候选。</p>' : ""}
    ${r?.closed ? `<p>${stamp(r.closed)} 已更新主线。${r.picks ? esc(r.picks.map((k, d) => "第 " + (d + 1) + " 天" + (k === -1 ? "保留原线" : "用方案 " + (k + 1))).join("，")) : ""}</p>` : ""}
    ${r?.report ? details("report", "规划记录 · " + stamp(r.report.at), stages(r.report) + join(r.report.catalog, ref)) : ""}
    ${row((t.plans.length > 1 ? btn("compareDays", "逐日对照", "calendar-days", "soft", 0) : "") + (r && !r.closed ? btn("ballotForm", r.my ? "已选方案 " + (r.my.pick + 1) + " · 修改" : "投票选路线", "check", "soft") : "") + cap(btn("buildMix", "按天拼路线", "layers", "soft") + btn("history", "历史版本", "history", "link")))}
    ${join(t.plans, (p, i) => itinerary(t, p, i, catalog))}`
       : `<div class="emptyStudio"><h3>${t.captain ? "从想去的地方开始" : "等队长发起选路线"}</h3><p>${t.captain ? "先用快速规划看看每天去哪，再挑一套细化。" : "先填自己的出行需求，也可以把想去的店放进攻略。"}</p>${btn("openLibrary", "去收集攻略", "bookmark-plus", "soft")}</div>`
   }`;
  }
  function library(t) {
    const refs = evidence(t);
    const spots = venueNotes(t);
    const support = new Map((t.hearts || []).map((x) => [x.title, x]));
    const batch = t.guideBatch || [];
    const chat = (t.guideInbox || []).filter(
      (x) => !batch.some((y) => y.original === x.url || y.link === x.url),
    );
    const retryMessage = (x) =>
      x.state === "deferred"
        ? x.reason + " · " + stamp(x.next) + " 后自动重试"
        : x.state === "verification"
          ? "等你验证并授权后台读取"
          : x.reason;
    const failed = batch.filter((x) => x.state === "failed");
    return `${row((t.captain ? btn("findGuidePages", "找攻略", "search", "soft") + btn("video", "链接与视频", "clapperboard") : "") + btn("shareLinks", t.captain ? "存链接" : "给队长发链接", "inbox", t.captain ? "" : "soft") + btn("myGuideProgress", "投递进度", "", "link") + btn("dianping", "大众点评", "bookmark-plus", "soft") + btn("note", "手动收藏", "plus") + cap((t.browser ? btn("batchForm", "批量读取", "layers") : "") + btn("search", "联网查资料", "search")))}
   ${
     chat.length
       ? `<div class="workHeading"><h3>攻略收件箱 · ${chat.length} 条待处理</h3>${btn("video", "查看全部", "inbox", "link")}</div>
   <p>${esc([...new Set(chat.map((x) => x.source))].join("、"))} · 仅队长可见，选好链接后再读取。</p>${t.browser ? btn("chatBatch", "核对收到的链接", "layers", "soft") : ""}`
       : ""
   }
   ${failed.length && t.browser ? btn("retryBatch", "重试未成功的 " + Math.min(failed.length, 6) + " 条", "refresh-cw", "link") : ""}
   ${batch.length ? `<div class="workHeading"><h3>待处理的攻略</h3><small>仅队长可见</small></div>${join(batch, (x) => `<div class="sourceRow"><div><b>${esc(x.source)} · ${esc(x.title || x.link)}</b><p>${x.state === "ready" ? x.count + " 个地点 · " + esc(x.scope) : x.state === "waiting" ? "排队中" : x.state === "reading" ? esc(x.stage || "正在读取") : esc(retryMessage(x))}</p></div>${btn("guideReview", x.state === "ready" ? "核对" : "查看", "chevron-right", "link", x.id)}</div>`)}` : ""}
   <div class="workHeading"><h3>收藏地点</h3><small>${spots.length} 个</small></div>
   ${
     spots.length
       ? `<small>点「我想去」会计入下一轮规划，队友只见人数。平台提及可能是转载，分店和推广需另查。</small>${join(
           spots,
           (s, i) => {
             const v = support.get(s.title);
             const m = mentions(refs, s.title);
             const count = new Set(m.map((x) => x.platform)).size;
             return details(
               "spot" + i,
               `${esc(s.title)}　<small>${v?.count ? v.count + " 人想去 · " : ""}${count ? count + " 个平台提及" : "手动记录"}${m.some((x) => x.ad) ? " · 留意推广" : ""}</small>`,
               btn(
                 "favoriteSpot",
                 v?.mine ? "已选想去 · 取消" : "我想去",
                 "heart",
                 v?.mine ? "soft" : "link",
                 i,
               ) +
                 (s.range
                   ? `<p>${esc(s.range)}${s.disagree ? " · 资料不一致，请核对分店和日期" : ""}</p>`
                   : "") +
                 join(
                   s.entries,
                   (x) =>
                     `<p>${name(x.by)} · ${esc(x.note)}${cap(btn("pickSpot", "加入主线", "plus", "link", x.i + "-" + x.j))}</p>`,
                 ) +
                 join(m, ref),
             );
           },
         )}`
       : "<p>把门店、景点或视频里的地点收藏到这里，规划时可以一起参考。</p>"
   }
   <h3>原始资料</h3>
   ${join(t.notes, (x, i) => details("note" + i, esc(x.text.split("\n")[0].slice(0, 66)), `<small>${name(x.by)} · ${stamp(x.at)}</small><p class="sourceCopy">${esc(x.text)}</p>${t.captain || x.by === t.me ? btn("removeGuide", "移除这条收藏", "trash-2", "link", i) : ""}`))}
   ${join([...t.sources].reverse(), (x) => `<div class="entry">${ref(x)}<p>${esc(x.text)}</p></div>`)}`;
  }
  function setOwner(t) {
    if (owner !== t.code + t.me) {
      section = 0;
      owner = t.code + t.me;
      mix = [];
      draft = null;
    }
  }
  function view(t, offline) {
    setOwner(t);
    const b = t.guideBatch || [];
    return `<div class="studio"><div class="workHeading"><h2>路线工坊</h2>${offline ? "" : section === 0 ? cap(!t.planning ? btn("generate", t.plans.length ? "再规划" : "开始规划", "sparkles", "primary") : "") : section === 1 ? cap(btn("accounts", "平台登录", "key-round", "link")) : btn("watches", "查看监控", "bell", "primary")}</div>
   <p>${esc(t.origin)}${t.origin ? " → " : ""}${esc(t.city)} · ${days(t)} 天 · ${t.size} 人</p>
   <div class="studioTabs">${join(labels, (l, i) => btn("studioTab", l + (i === 1 && b.length ? " " + b.length : i === 2 && t.priceInbox?.length ? " " + t.priceInbox.length : ""), "", i === section ? "selected" : "", i))}</div>
   ${
     offline
       ? "<p>回到网络后再核对路线和报价。已发布的行程可离线查看。</p>" +
         btn("tab", "查看行程", "map", "soft", 0)
       : section === 0
         ? routes(t)
         : section === 1
           ? library(t)
           : `${row(cap(btn("roomForm", "分房与房费", "users", "soft") + btn("findHotelPages", "找酒店", "bed") + btn("webPrice", "浏览器查价", "search") + btn("deals", "直播优惠", "video") + btn("accounts", "平台登录", "key-round")) + btn("pulse", "出行动态", "radio") + btn("sendListings", "分享查价链接", "send", "link") + btn("inbox", "提醒设置", "bell"))}${cap(t.priceInbox?.length ? btn("listingInbox", "查价收件箱 · " + t.priceInbox.length + " 条待核对", "inbox", "wide") : "")}<p>${(t.watches || []).filter((x) => x.active).length} 项监控中。酒店按一间全程、机票按单程比较。</p>${lodging()}`
   }</div>`;
  }

  function generate(t, id, parent) {
    const selected = id !== "" && id != null;
    const watches = (t.watches || []).filter(canPlanWith);
    const local = !parent && t.notes.some((x) => x.spots?.length);
    const dates = (key, label, d) =>
      `<label>${label}<select name="${key}">${join(indices(t), (n) => `<option value="${n}" ${n === d ? "selected" : ""}>${n + 1} · ${day(t, n).slice(5)}</option>`)}</select></label>`;
    const scope =
      selected && days(t) > 1
        ? `<div class="refineDates">${choice("partial", "只重排指定日期")}<div class="refineWindow" hidden><div class="grid">${dates("firstDay", "从哪天开始", 0)}${dates("lastDay", "排到哪天", 0)}</div><small>其余日期保留原方案的站点和已查交通。模型会看到全程概要，以便衔接。餐宿和备选说明只为重排日期生成。</small></div><p class="refineCount" aria-live="polite"></p></div>`
        : "";
    const options = [
      ["快速", "先看几条走法", t.ai ? "1 次模型请求" : "本地模板或收藏"],
      ...(t.ai
        ? [
            [
              "认真",
              "细排餐食、住宿和交通",
              Math.ceil(days(t) / 5) + " 次模型请求",
            ],
            [
              "深度",
              "用路段和预约再修一稿",
              Math.ceil(days(t) / 5) * 2 + " 次模型请求",
            ],
          ]
        : []),
      ...(local
        ? [["用收藏排路线", "只按收藏和已填规则排序", "本地，不调用 AI"]]
        : []),
    ];
    modal(
      "规划候选路线",
      `<p>已交需求 ${t.submitted.length} / ${t.size} 人。${selected ? "在「" + esc((parent || t).plans[id].name) + "」上继续调整。" : ""}</p>
   ${join(preflight(t).slice(0, 4), (x) => `<p class="warn">${esc(x)}</p>`)}
   <fieldset class="depthChoice"><legend>规划深度</legend>${join(options, ([key, title, text]) => `<label><input name="depth" type="radio" value="${key}" ${key === (selected ? "认真" : "快速") ? "checked" : ""}><span><b>${key}</b>　${title}<small>${text}</small></span></label>`)}</fieldset>
   ${
     t.ai
       ? `${hide("seed", selected ? id : "")}${parent ? hide("fromDraft", parent.id) : ""}<div class="aiOptions">${scope}${area("q", "想补充或改动什么？", parent?.q || "", "maxlength=2000")}${t.round?.count ? choice("feedback", "把本轮票数和不署名意见交给模型参考") : ""}
   <div class="networkOptions">${t.search ? choice("research", "检索交通、美食、住宿等资料", true) + choice("fresh", "跳过 12 小时内的同题缓存") + '<small>先查目的地、日期和公开路线要求，认真最多 3 次，深度最多 6 次。</small><label class="followup">深度规划 · 按初稿补查<select name="followup"><option value="0">不追加搜索</option><option value="3">最多再查 3 站</option><option value="6">最多再查 6 站</option><option value="12">最多再查 12 站</option><option value="9">自主调查 · 再查至多 9 次</option><option value="18">自主调查 · 再查至多 18 次</option><option value="36">自主调查 · 再查至多 36 次</option></select><small>把城市、日期和共享资料里出现的站名发给搜索服务，查入口、预约、分店或餐费。优先已关联预约的站点。自主调查先分配三分之二的额度查各站，再追查停开、分店价格差异和来源不足。</small></label>' : "<small>未接入搜索，将使用已有资料。</small>"}
   ${
     t.browser
       ? details(
           "directResearch",
           "直接查平台攻略（可选）",
           area(
             "platformLinks",
             "指定攻略链接（可直接粘贴分享文案）",
             "",
             "maxlength=8192 placeholder='小红书、抖音、B 站或大众点评'",
           ) +
             (t.guideInbox?.length
               ? details(
                   "guidePicks",
                   "从队友发来的 " + t.guideInbox.length + " 条里选",
                   join(t.guideInbox, (x) =>
                     choice(
                       "guidePick_" + esc(x.id),
                       "<span>" +
                         esc(
                           x.source +
                             " · " +
                             stamp(x.at) +
                             " · " +
                             (x.kind || "分享") +
                             (x.inPlanAt ? " · 已收录" : ""),
                         ) +
                         "<small>" +
                         esc(x.url) +
                         "</small></span>",
                     ),
                   ),
                 )
               : "") +
             "<small>链接和收件箱合计最多 3 篇。读取后仍保留在收件箱。</small>" +
             choice("planAudio", "转写指定视频开头最多 45 秒") +
             "<small>仅针对上方指定作品。每篇最多发送一段音频到语音服务，可能额外计费。搜到的视频只读页面文字。</small>" +
             '<label>公开搜索词<input name="platformTopic" maxlength="60" placeholder="例如 重庆 胶片 茶馆"></label>' +
             choice("siteRed", "小红书") +
             choice("siteDy", "抖音") +
             choice("siteBili", "B 站") +
             choice(
               "useNoteParam",
               "临时使用小红书笔记访问参数（粘贴的参数可跨核价等待保留最多 30 分钟）",
             ) +
             '<label>大众点评门店或搜索结果页<input name="researchStore" maxlength="4096" placeholder="门店详情或公开列表"></label><small>使用点评列表时，公开搜索词里请写店名和分店关键词。多家同样匹配时会跳过。</small>' +
             "<small>每个勾选的平台另搜一次，打开一篇相关作品。只使用获准后台使用的登录状态。文字摘录和选中的转写片段会提交模型，分享候选后队友可见。遇到验证先跳过。</small>",
         )
       : ""
   }
   ${
     watches.length
       ? details(
           "requiredPrices",
           "先核对酒店和机票（可选）",
           "<small>最多选 4 项。已到复查时间的监控先按原设置查询，可能消耗接口额度。缺少有效总价时先暂停，由你核实或跳过后再规划。</small>" +
             join(watches, (w) =>
               choice(
                 "pricePick_" + esc(w.id),
                 "<span>" +
                   esc(watchTitle(w)) +
                   "<small>" +
                   esc(
                     quoteState(w) ||
                       (w.currency || t.currency) + " " + w.history[0].price,
                   ) +
                   "</small></span>",
               ),
             ),
         )
       : ""
   }
   ${t.amap || t.osrm ? choice("checkRoutes", "查询候选地点和交通") + "<small>将候选名称发给高德（地点上限为路段数加 4），候选与计划住处坐标发给路线服务（默认最多 12 段，每段至多 3 种方式）。自动标点仍需核对。</small><label class='routeBudget'>深度规划 · 交通查询上限<select name='routeLimit'><option>12</option><option>24</option><option>48</option></select></label>" + '<div class="orderCheck">' + choice("orderCheck", "额外查路，试试调换相邻景点能省多久") + "<small>深度规划最多追加 9 段，逐段查步行、公交和打车。只向路线服务发送相关站点坐标和出发条件。</small>" + (t.amap ? choice("mealCheck", "找更顺路的餐厅，比较两段交通和全队开销") + "<small>向高德发送行程中公开地点的标点，最多查 3 次附近餐厅，另外查 6 段路。餐厅名称、地址、参考人均和评分会交给模型复核。</small>" : "") + "</div>" : "<small>未接入路线服务，使用已有路网和标点。</small>"}</div>
   <p>${esc(t.model)} 会收到行程、共享资料和同意交给 AI 的需求。可能产生费用。草稿仅你可见，核对后再发给小队。</p></div>`
       : ""
   }
   <p class="localHint">本地排序不理解补充说明，生成后将替换上一轮候选和投票。主线不变。</p>`,
      "planForm",
      "开始规划",
    );
    const update = () => {
      const depth = dialog.querySelector("[name=depth]:checked").value;
      const local = !t.ai || depth === "用收藏排路线";
      dialog.querySelector(".localHint").hidden = !local;
      if (t.ai) {
        dialog.querySelector(".aiOptions").hidden = local;
        dialog.querySelector(".networkOptions").hidden = depth === "快速";
        const panel = dialog.querySelector(".refineDates");
        if (panel) {
          const partial = panel.querySelector("[name=partial]");
          const enabled = !local && depth !== "快速";
          panel.hidden = !enabled;
          partial.disabled = !enabled;
          const active = enabled && partial.checked;
          panel.querySelector(".refineWindow").hidden = !active;
          const first = panel.querySelector("[name=firstDay]"),
            last = panel.querySelector("[name=lastDay]");
          if (+last.value < +first.value) last.value = first.value;
          for (const opt of last.options)
            opt.disabled = +opt.value < +first.value;
          const n = +last.value - +first.value + 1;
          for (const radio of dialog.querySelectorAll(
            ".depthChoice [name=depth]",
          )) {
            if (["认真", "深度"].includes(radio.value))
              radio.nextElementSibling.querySelector("small").textContent =
                Math.ceil((active ? n : days(t)) / 5) *
                  (radio.value === "认真" ? 1 : 2) +
                " 次模型请求";
          }
          panel.querySelector(".refineCount").textContent = active
            ? "重排 " +
              n +
              " 天，预计请求模型 " +
              Math.ceil(n / 5) * (depth === "深度" ? 2 : 1) +
              " 次"
            : "";
        }
        const direct = dialog.querySelector('[data-fold="directResearch"]');
        if (direct) direct.hidden = depth !== "深度";
        const prices = dialog.querySelector('[data-fold="requiredPrices"]');
        if (prices) prices.hidden = depth !== "深度";
        const order = dialog.querySelector(".orderCheck");
        const budget = dialog.querySelector(".routeBudget");
        if (budget)
          budget.hidden =
            depth !== "深度" ||
            !dialog.querySelector("[name=checkRoutes]").checked;
        if (order)
          order.hidden =
            depth !== "深度" ||
            !dialog.querySelector("[name=checkRoutes]").checked;
        const more = dialog.querySelector(".followup");
        if (more)
          more.hidden =
            depth !== "深度" ||
            !dialog.querySelector("[name=research]").checked;
      }
    };
    const network = dialog.querySelector(".networkOptions");
    if (network) {
      const direct = network.querySelector(
        '[data-fold="directResearch"] > summary',
      );
      const prices = network.querySelector(
        '[data-fold="requiredPrices"] > summary',
      );
      const reflect = () => {
        if (direct) {
          const picked = network.querySelectorAll(
            '[name^="guidePick_"]:checked',
          ).length;
          const pasted = new Set(
            network
              .querySelector("[name=platformLinks]")
              .value.match(/https?:\/\/[^\s，。！？、]+/gi),
          ).size;
          const sites = network.querySelectorAll(
            ":is([name=siteRed],[name=siteDy],[name=siteBili]):checked",
          ).length;
          const summary = [
            picked && "收件箱 " + picked + " 篇",
            pasted && "粘贴 " + pasted + " 条",
            sites && "另搜 " + sites + " 站",
            network.querySelector("[name=researchStore]").value.trim() &&
              "点评",
            network.querySelector("[name=planAudio]").checked &&
              "转写开头（可能计费）",
          ].filter(Boolean);
          direct.innerHTML =
            "直接查平台攻略" +
            (summary.length
              ? "<small>" + summary.join(" · ") + "</small>"
              : "（可选）");
        }
        if (prices) {
          const n = network.querySelectorAll(
            '[name^="pricePick_"]:checked',
          ).length;
          prices.innerHTML =
            "先核对酒店和机票" +
            (n ? "<small>已选 " + n + " / 4 项</small>" : "（可选）");
        }
      };
      network.addEventListener("input", reflect);
      reflect();
    }
    dialog.querySelector(".depthChoice").onchange = update;
    dialog.querySelector(".refineDates")?.addEventListener("change", (e) => {
      if (e.target.name === "firstDay")
        dialog.querySelector("[name=lastDay]").value = e.target.value;
      update();
    });
    dialog
      .querySelector("[name=checkRoutes]")
      ?.addEventListener("change", update);
    dialog.querySelector("[name=research]")?.addEventListener("change", update);
    update();
  }
  function compareDays(t, d) {
    modal(
      "逐日对照",
      `<div class="compareDates">${d ? btn("compareDays", "前一天", "chevron-left", "link", d - 1) : "<span></span>"}<strong>${day(t, d)}</strong>${d + 1 < days(t) ? btn("compareDays", "后一天", "chevron-right", "link", d + 1) : "<span></span>"}</div>
     <div class="studio">${join(t.plans, (p, k) => {
       const list = p.items
         .filter((x) => x.d === d)
         .sort((a, b) => a.time.localeCompare(b.time));
       if (!list.length) return `<p>${esc(p.name)} · 当天没有安排</p>`;
       const z = audit(t, p.items).daily[d];
       const total = list
         .filter((x) => x.category !== "住宿")
         .reduce((sum, x) => sum + (x.cost || 0), 0);
       return `<section class="compareDay"><strong>${esc(p.name)}</strong>
       <p>${list.map((x) => x.time + " " + esc(x.title)).join(" → ")}</p>
       <div class="routeFacts"><span>已知交通 ${z.minutes} 分钟</span><span>${total ? "站点人均约 " + money(total * 100) : "站点费用待查"}</span>${z.unknown ? `<strong>${z.unknown} 段待查</strong>` : ""}</div>
       ${join(z.warnings, (x) => `<p class="warn">${esc(x)}</p>`)}
       ${t.round && !t.round.closed ? btn("preferDay", "这天选它，继续填票", "check", "link", d + "-" + k) : ""}</section>`;
     })}</div>`,
    );
  }
  function ballot(t, id) {
    const prev = t.round.my;
    const pick = id !== "" && id != null ? +id : prev?.pick;
    modal(
      "选喜欢的路线",
      `<p>每人一票，可以改选。小队只看到票数和不署名的意见，部署机保留投票关联。小队人数少时仍可能猜出作者。</p>
   ${hide("round", t.round.id)}${hide("previous", prev?.id || "")}
   <fieldset class="depthChoice"><legend>整体更喜欢</legend>${join(t.plans, (x, k) => `<label><input type="radio" name="pick" value="${k}" required ${pick === k ? "checked" : ""}><span>${esc(x.name)}<small>${x.items.length} 站</small></span></label>`)}</fieldset>
   ${details(
     "daily",
     "按天单独选（可选）",
     join(indices(t), (d) => selectDay(t, d, prev?.days[d] ?? -1, false)),
     prev?.days.some((x) => x >= 0),
   )}
   ${area("note", "希望怎么改？可以给出替代地点或时间", prev?.note || "", "maxlength=380")}
   <small>意见会显示在所选方案下，队长可选择交给 AI 参考。请勿填写私密信息。</small>${prev ? btn("withdraw", "撤回我的选择", "", "link", prev.id) : ""}`,
      "ballot",
      "提交选择",
    );
  }
  function selectDay(t, d, selected, build) {
    const options = t.plans.map((x, i) => {
      const items = x.items.filter((y) => y.d === d);
      if (!items.length) return "";
      const n = t.round?.scores[i].days[d];
      return `<option value="${i}" ${selected === i ? "selected" : ""}>${i + 1} · ${esc(x.name)}${n ? "（" + n + " 票）" : ""}</option>`;
    });
    return `<label>${day(t, d)}<select name="pick${d}"><option value="-1">${build ? "保留当天主线" : "这天都可以"}</option>${options.join("")}</select></label>`;
  }
  function builder(t, from) {
    if (from !== "back") {
      mix = indices(t).map((d) => {
        if (from != null && from !== "") {
          try {
            combine(
              t,
              t.plans,
              indices(t).map((i) => (i === d ? +from : -1)),
            );
            return +from;
          } catch {
            return -1;
          }
        }
        return -1;
      });
    }
    modal(
      "拼一条小队路线",
      `<p>只替换选中的日期。全程保留已打卡地点，新安排从最后打卡时刻之后接上。</p>${t.round?.count ? btn("useVotes", "按每日最高票填入", "check", "soft") + "<small>同票或无人选择的日期保留主线。</small>" : ""}
   ${join(indices(t), (d) => `<section class="mixDay">${selectDay(t, d, mix[d], true)}<p data-mix="${d}"></p></section>`)}`,
      "checkMix",
      "核对拼好的路线",
    );
    const update = () => {
      indices(t).forEach((d) => {
        const k = Number(dialog.querySelector("[name=pick" + d + "]").value);
        mix[d] = k;
        const list = (k < 0 ? t : t.plans[k]).items
          .filter((x) => x.d === d)
          .sort((a, b) => a.time.localeCompare(b.time));
        dialog.querySelector("[data-mix='" + d + "']").textContent =
          list.map((x) => x.title).join(" → ") || "当天暂无安排";
      });
    };
    dialog.querySelectorAll("select").forEach((el) => (el.onchange = update));
    update();
  }
  function confirmMix(t) {
    if (mix.every((k) => k === -1)) throw Error("请至少挑一天使用候选路线");
    const list = combine(t, t.plans, mix),
      a = audit(t, list);
    const removed = t.items.filter((x) => !list.includes(x));
    modal(
      "确认更新主线",
      `${checks(a)}<p>保留 ${t.items.length - removed.length} 项，替换 ${removed.length} 项，新增 ${list.filter((x) => !t.items.includes(x)).length} 项。原版会进入历史。</p>
   ${t.round?.priceWarning ? `<p class="warn">${esc(t.round.priceWarning)}</p>` : ""}
   ${t.round?.changed ? '<p class="warn">候选生成后队伍有更新。</p>' : ""}
   ${join(
     a.daily,
     (
       z,
     ) => `<section class="mixDay"><b>${day(t, z.d)} · ${mix[z.d] === -1 ? "沿用主线" : esc(t.plans[mix[z.d]].name)}</b>
   <p>${
     list
       .filter((x) => x.d === z.d)
       .map((x) => x.time + " " + esc(x.title))
       .join(" → ") || "暂无安排"
   }</p>${join(z.warnings, (w) => `<p class="warn">${esc(w)}</p>`)}
   ${z.unknown ? `<p>${z.unknown} 段交通还未确认</p>` : ""}</section>`,
   )}
   ${
     removed.length
       ? details(
           "remove",
           "将移入历史的安排",
           join(
             removed,
             (x) => `<p>${day(t, x.d)}　${x.time} ${esc(x.title)}</p>`,
           ),
         )
       : ""
   }
   ${a.count || a.unknown || t.round?.changed || t.round?.report?.prices?.length ? choice("confirmed", "已核对变动、报价与待查项，确认发布") : ""}
   ${btn("buildMix", "返回调整", "arrow-left", "link", "back")}`,
      "publishPlan",
      "发布到主线",
    );
  }
  async function run(a, id) {
    const { t } = get();
    if (t) setOwner(t);
    switch (a) {
      case "compareDays":
        compareDays(t, +id);
        return true;
      case "preferDay": {
        const [d, k] = id.split("-").map(Number);
        ballot(t, t.round.my?.pick ?? "");
        const select = dialog.querySelector("[name=pick" + d + "]");
        select.value = String(k);
        select.closest("details").open = true;
        return true;
      }
      case "favoriteSpot": {
        const x = venueNotes(t)[+id];
        if (!x) throw Error("地点已变化");
        const value = !t.hearts?.find((y) => y.title === x.title)?.mine;
        await mutate("bookmark", { title: x.title, value });
        const detail = document.querySelector(
          "main [data-fold='spot" + id + "']",
        );
        if (detail) detail.open = true;
        return true;
      }
      case "removeGuide":
        if (
          confirm(
            "从小队攻略移除这条收藏？已规划、发布或离线保存的内容会保留。",
          )
        )
          await mutate(a, { index: +id });
        return true;
      case "studioTab":
        section = +id;
        render();
        return true;
      case "goPlans":
        section = 0;
        await act("tab", "1");
        return true;
      case "showHousing":
        section = 2;
        await act("tab", "1");
        return true;
      case "openLibrary":
        section = 1;
        await act("tab", "1");
        return true;
      case "generate":
        generate(t, id);
        return true;
      case "ballotForm":
        ballot(t, id);
        return true;
      case "withdraw":
        if (confirm("撤回本轮选择和意见？"))
          await mutate("ballot", {
            remove: true,
            round: t.round.id,
            previous: id,
          });
        return true;
      case "buildMix":
        builder(t, id);
        return true;
      case "useVotes":
        mix = indices(t).map((d) => {
          const votes = t.round.scores.map((x) => x.days[d]),
            max = Math.max(...votes);
          return max && votes.indexOf(max) === votes.lastIndexOf(max)
            ? votes.indexOf(max)
            : -1;
        });
        builder(t, "back");
        return true;
      case "shortenPlan": {
        const j = t.planning;
        if (!j?.shorter || j.id !== id) throw Error("请刷新后重新查看规划进度");
        const [a, b] = j.shorter;
        if (
          confirm(
            "将第 " +
              (a + 1) +
              " 至 " +
              (b + 1) +
              " 天拆成两段，再从断点继续？与直接继续相比，预计多请求模型 " +
              (j.depth === "深度" ? 2 : 1) +
              " 次，可能产生费用。",
          )
        )
          await mutate("resumePlan", { id, shorten: true, stamp: j.stamp });
        return true;
      }
      case "continueWithoutPrices":
        if (
          t.planning?.waitingPrices &&
          confirm(
            "跳过缺少有效总价的项目并继续规划？后续模型和检索可能产生费用。",
          )
        )
          await mutate("resumePlan", {
            id,
            stamp: t.planning.stamp,
            skipPrices: true,
            skipIds: t.planning.priceChecks
              .filter((x) => x.reason)
              .map((x) => x.id),
          });
        return true;
      case "pausePlan":
      case "resumePlan":
      case "discardPlan":
        if (
          a === "discardPlan" &&
          !confirm("删除这份后台草稿和进度？已经发出的请求可能计费。")
        )
          return true;
        if (
          a === "resumePlan" &&
          !confirm("从上次保存处继续？未完成的请求会重新发出，可能产生费用。")
        )
          return true;
        await mutate(a, { id });
        return true;
      case "recoverDraft":
        if (confirm("用上一稿替换当前草稿？")) await mutate(a, { id });
        return true;
      case "refineDraft":
        if (!draft || draft.id !== t.planning?.id || draft.changed)
          throw Error("请重新打开草稿");
        generate(t, id, draft);
        return true;
      case "previewDraft": {
        const j = await request("planDraft");
        if (get().t !== t || j.id !== id || !j.plans)
          throw Error("草稿已变化，请刷新");
        draft = j;
        modal(
          "审阅规划草稿",
          `<div class="studio"><p>仅队长可见。发起讨论会替换上一轮候选和投票，主线保持不变。请检查草稿中是否有个人信息。</p>
       ${stages(j)}${
         j.rainIdeas?.length
           ? details(
               "rainIdeas",
               "按逐时天气试排的备选",
               join(
                 j.rainIdeas,
                 (x) =>
                   `<p>第 ${x.d + 1} 天 · ${esc(x.city)}<br>${esc(rainText(x))}<br><small>${stamp(x.checked)} 的预报，${Date.now() - x.checked >= 10800000 ? "已经过期" : "出发前请复查"}。</small></p>`,
               ),
             )
           : ""
       }${
         j.scheduleIdeas?.length
           ? details(
               "scheduleTrial",
               "初稿时间调整建议 · " + j.scheduleIdeas.length + " 天",
               join(
                 j.scheduleIdeas,
                 (x) =>
                   `<div class="entry"><b>第 ${x.d + 1} 天</b>${join(x.shifts, (s) => `<p>${esc(s.title)}　${esc(s.from)} → ${esc(s.to)}</p>`)}<small>整组调整才能衔接。按初稿路程保留原停留时间，班次与营业需再查。请对照复核稿。</small></div>`,
               ),
             )
           : ""
       }${
         j.mealIdeas?.length
           ? details(
               "nearMeals",
               "顺路吃饭 · " + j.mealIdeas.length + " 个备选",
               join(
                 j.mealIdeas,
                 (x) =>
                   `<div class="entry"><small>${x.date}　${x.time}　高德附近餐厅</small><p>${esc(x.from)} → <b>${esc(x.alternative)}</b> → ${esc(x.to)}</p><p>${esc(x.address || "请核对分店")} · ${x.rating ? x.rating + " 分" : "评分待查"} · ${x.perPersonCNY ? "参考人均 ¥" + x.perPersonCNY : "人均待查"}</p><p>与「${esc(x.original)}」相比，${x.saved == null ? "原路程待查，备选两段约 " + x.alt.minutes + " 分钟" : "两段合计 " + x.prior.minutes + " → " + x.alt.minutes + " 分钟"}。全队交通和用餐${x.groupDeltaCNY == null ? "差价待查" : !x.groupDeltaCNY ? "预估持平" : (x.groupDeltaCNY > 0 ? "约多花" : "约少花") + " ¥" + Math.abs(x.groupDeltaCNY)}。</p><small>${esc(x.week || "请核对营业时间")} · 口味、过敏原和排队请到店前确认。</small></div>`,
               ),
             )
           : ""
       }${join(j.plans, (p, k) => itinerary({ ...t, checkLinks: j.hotelLinks || {}, legs: { ...t.legs, ...j.legs } }, p, k, j.catalog, true) + (j.changed ? "" : row(choice("plan" + k, "分享方案 " + (k + 1), true) + btn("refineDraft", "从这套继续规划", "edit", "link", k))))}
       ${
         j.platformSources?.length
           ? details(
               "platformResults",
               "核对本次平台摘录",
               join(
                 j.catalog.filter(
                   (x) => j.platformSources.includes(x.url) && !x.spots?.length,
                 ),
                 (x) =>
                   '<div class="entry">' +
                   ref(x) +
                   "<p>" +
                   esc(x.text) +
                   "</p></div>",
               ),
             )
           : ""
       }
       ${details("catalog", "资料目录 · " + j.catalog.length, join(j.catalog, ref) || "<p>没有引用资料。</p>")}
       ${j.changed ? '<p class="warn">队伍要求或主线已更新，请重新规划。</p>' : hide("id", id)}</div>`,
          j.changed ? "" : "sharePlan",
          "发给小队投票",
        );
        return true;
      }
      case "myGuideProgress": {
        const out = await request("myGuideProgress");
        if (get().t?.code === t.code)
          modal(
            "我发的链接",
            '<p class="sourceCopy">' +
              esc(out.text.replace("本会话", "我在网页")) +
              "</p>",
          );
        return true;
      }
      case "chatBatch":
      case "retryBatch":
      case "retryOne":
      case "batchForm": {
        const fresh = (t.guideInbox || []).filter(
          (x) =>
            !(t.guideBatch || []).some(
              (y) => y.original === x.url || y.link === x.url,
            ),
        );
        const retry = (t.guideBatch || []).filter(
          (x) => x.state === "failed" && (a !== "retryOne" || x.id === id),
        );
        const links = (
          a === "chatBatch"
            ? fresh.map((x) => x.url)
            : a === "batchForm"
              ? []
              : retry.map((x) => x.original)
        )
          .slice(0, 6)
          .join("\n");
        modal(
          "批量收集攻略",
          area(
            "links",
            "核对 1 至 6 条分享链接，删去暂时不读的",
            links,
            "maxlength=24576 required",
          ) +
            (fresh.length && a === "batchForm"
              ? btn(
                  "pasteInbox",
                  "填入收件箱最近的 6 条",
                  "messages-square",
                  "link",
                )
              : "") +
            ((t.guideInbox || []).some((x) => x.temporary)
              ? choice("useShared", "使用收件箱中尚未过期的小红书访问参数")
              : "") +
            "<p>支持大众点评、抖音、小红书和 B 站。部署机依次读取，只有允许后台使用的平台会带上登录状态。验证时会暂停该平台，其他链接继续。</p>" +
            (t.ai
              ? choice("useAI", "同时发送可读文案给模型提取地点") +
                choice(
                  "pictures",
                  "提取时附带最多 6 张可读画面（需支持图片）",
                ) +
                "<small>每条最多调用一次聊天模型。</small>"
              : "") +
            (t.ai || t.voice
              ? choice("audio", "读取视频讲解并发送给转写服务") +
                choice(
                  "continuous",
                  "改为从头连续听，最多 3 分钟（需开启上项）",
                ) +
                "<small>默认开头、中间、结尾各听约 15 秒。连续听按实际播放时间读取，期间会占用平台浏览器。将可读取的 WebM 片段交给配置的转写服务，每条最多 3 次，可能产生费用。只保存转写文字。</small>"
              : "") +
            choice("recover", "网络恢复或我确认登录后自动继续", true) +
            "<small>每条最多尝试读取 3 次，最长等待 24 小时。已开始的模型和转写调用不会自动重发。临时链接过期后需重新提交。</small>" +
            "<p>结果放在队长草稿。失败后可用原链接重试，登录或验证需本人完成。若分享参数已过期，请重新粘贴完整链接。</p>",
          "batchRead",
          "开始读取",
        );
        return true;
      }
      case "pasteInbox":
        dialog.querySelector("[name=links]").value = t.guideInbox
          .filter(
            (x) =>
              !t.guideBatch.some(
                (y) => y.original === x.url || y.link === x.url,
              ),
          )
          .slice(0, 6)
          .map((x) => x.url)
          .join("\n");
        return true;
      case "guideReview": {
        const x = await request("guideDraft", { id });
        if (get().t !== t) throw Error("资料有更新，请重试");
        modal(
          "核对" + esc(x.source) + "攻略",
          ref({ url: x.link, title: x.title, at: x.at, ad: x.ad }) +
            hide("id", id) +
            (x.state === "ready"
              ? `<p>${esc(x.scope)} · ${x.summarized ? "模型已整理，附图 " + x.frames + " 张" : "原文提取"}${x.personal ? " · 使用专用账号" : ""}</p><p>${esc(x.warning)}</p>${x.transcript ? `<details><summary>核对讲解时段</summary><p class="sourceCopy">${esc(x.transcript)}</p></details>` : ""}
       ${
         x.support?.length
           ? `<details><summary>对照原文 · ${x.support.filter((s) => s.found).length} / ${x.support.length} 处找到同名文字</summary>
       <small>时段来自原文或讲解片段。图片识别、简称和同名分店需人工核对。此对照仅队长可见。</small>
       ${join(x.support, (s) => `<p class="${s.found ? "" : "warn"}"><b>${esc(s.name)}</b>　${s.times.length ? esc(s.times.join("、")) : s.found ? "原文提及，未找到时段" : "未在文字里找到"}</p>`)}</details>`
           : ""
       }
       ${area("text", "分享给小队的内容", x.text, "required maxlength=5000")}${area("spots", "每行一个地点，格式为 名称｜玩法", x.spots.join("\n"), "maxlength=6000")}`
              : ["deferred", "verification"].includes(x.state)
                ? `<p>${esc(x.reason)} · 已尝试 ${x.attempts} 次</p>${x.next ? "<p>" + stamp(x.next) + " 后自动重试</p>" : btn("accounts", "处理登录与后台授权", "key-round", "soft")}${btn("pauseGuide", "停止自动重试", "pause", "link", id)}`
                : `<p>${esc(x.reason || "还在处理中")}</p>${x.reason ? (t.browser ? btn("retryOne", "重新读取", "refresh-cw", "soft", x.id) : "") + btn("singleGuide", "改为单条读取", "external-link", "soft", x.id) : ""}`) +
            btn("dropGuide", "移除草稿", "", "link", id),
          x.state === "ready" ? "shareGuide" : "",
          "保存到小队攻略",
        );
        return true;
      }
      case "singleGuide": {
        const x = t.guideBatch.find((x) => x.id === id);
        await act("video");
        dialog.querySelector("[name=link]").value = x.link;
        return true;
      }
      case "pauseGuide":
        await mutate(a, { id });
        return true;
      case "dropGuide":
        if (confirm("从列表移除？已发出的读取或模型请求可能仍会完成。"))
          await mutate(a, { id });
        return true;
    }
    return false;
  }
  async function submit(a, p) {
    const { t } = get();
    if (a === "planForm") {
      const local = !t.ai || p.depth === "用收藏排路线";
      if (local && t.round && !confirm("这会替换候选和投票，确定继续？"))
        throw Error("已保留原候选。");
      if (local || p.depth === "快速") delete p.partial;
      await mutate(local ? "generate" : "startPlan", p);
      return true;
    }
    if (a === "sharePlan") {
      p.picks = draft.plans.flatMap((x, i) => (p["plan" + i] ? [i] : []));
      if (!p.picks.length) throw Error("请勾选要分享的方案");
      if (
        t.round?.count &&
        !confirm("发起新一轮投票将结束当前讨论并清空原票数，确认继续？")
      )
        throw Error("尚未分享，保留原投票。");
      await mutate(a, p);
      draft = null;
      return true;
    }
    if (a === "ballot") {
      await mutate(a, {
        ...p,
        pick: +p.pick,
        days: indices(t).map((d) => +p["pick" + d]),
      });
      return true;
    }
    if (a === "checkMix") {
      confirmMix(t);
      return true;
    }
    if (a === "publishPlan") {
      await mutate(a, {
        round: t.round?.id || "",
        picks: mix,
        confirmed: !!p.confirmed,
      });
      return true;
    }
    if (a === "batchRead" && p.pictures && !p.useAI)
      throw Error("请先勾选发送给模型提取");
    return false;
  }
  return { view, run, submit, select: (n) => (section = n) };
}
